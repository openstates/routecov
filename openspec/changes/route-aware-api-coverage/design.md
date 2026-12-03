# Design: Route-aware API coverage

## Context

See proposal.md for motivation and scope, and the specs for required behavior.

### Target setups

The design must hold for backend projects such as these:

- The oldest supported stacks: Hapi 20 and NestJS 10 with `@nestjs/platform-express` 9
  on Express 4, as well as the latest majors.
- TypeScript consumers that resolve with `moduleResolution: "node"`, which ignores
  package `exports` when looking up types.
- Vitest with several projects, `pool: 'forks'`, `isolate: true`,
  `fileParallelism: false`, and a custom Vite plugin that compiles TypeScript with
  `ts.transpileModule`.
- Two attached applications in one process, where one proxies requests to the other.
- Tests that reach Hapi through `server.inject`, and NestJS through
  `Test.createTestingModule().createNestApplication()`, `listen(0)` and `fetch`.

### Verified Vitest behavior

Verified against `vitest`, `@vitest/coverage-v8` and `@vitest/coverage-istanbul`
5.1.2 (installed type declarations and `dist` source):

- `coverage.provider: 'custom'` loads `coverage.customProviderModule`, resolved with
  module resolution from the project root, so a package subpath such as
  `routecov/vitest/v8` works. Its default export implements `CoverageProviderModule`:
  `getProvider()` in the main process, plus optional worker hooks `startCoverage`,
  `takeCoverage` and `stopCoverage`.
- Each worker imports the custom module through Vitest's module runner. After each
  batch of test files, it calls `takeCoverage({ moduleExecutionInfo,
  coverageFilesDirectory })` and sends the return value over RPC to the provider's
  `onAfterSuiteRun({ coverage, testFiles, environment, projectName })`.
- Both built-in modules expose `startCoverage` and `takeCoverage`, and V8 also has
  `stopCoverage`. Their `takeCoverage` writes a file and returns its path.
  `BaseCoverageProvider.onAfterSuiteRun` throws unless `coverage` is that string. It
  stores results by project, environment and test-file list, and overwrites an earlier
  result for the same key on rerun.
- `Vitest.start()` passes `allTestsRun: true` to `generateCoverage` even when file
  filters, `-t` or `--shard` narrow the run. It is `false` only for programmatic or
  watch-mode subset reruns, so it cannot detect partial runs on its own.
- `onTestRunStart(specifications)` receives the files about to run, and the public
  `vitest.globTestSpecifications()` lists every test file of the selected projects.
- The blob reporter serializes whatever `generateCoverage` returns, and
  `--merge-reports` passes those values to `mergeReports(coverages[])`.
- In Vitest 5 every provider shares one `CoverageOptions` type with no extension point,
  so route options cannot be typed inside `test.coverage`.
- Vitest checks `provider === 'v8' | 'istanbul'` only for configuration guards (V8 with
  browser mode; Istanbul with `experimental.viteModuleRunner: false`). A custom provider
  bypasses those guards.
- Both built-in packages declare `vitest` as an exact-version peer dependency
  (`5.1.2`).

### Framework behavior not yet verified

Tasks 2.3 and 2.4 verify these on the oldest supported and the latest major:

- Hapi 20 and 21: `server.table()`, including how routes with several methods appear;
  `request.route.method` and `.path`; the server `'response'` event; how built-in
  not-found responses are identified; how to read a route's effective auth settings,
  including the server default strategy.
- NestJS 10 to 12 on Express 4 and 5: handlers are registered on the Express app's own
  router with full paths (`app._router` on Express 4, `app.router` on Express 5);
  `req.route.path` is set at `res` `'finish'`; middleware added with `app.use()` before
  `init()` runs before route handlers; controller and handler metadata (path, method,
  version, guards, custom keys) can be read through Nest's discovery services.

## Goals / Non-Goals

**Goals:**

- Source coverage output is byte-identical to the base provider's, apart from
  timestamps.
- A project can replace its own route coverage summary, public-route allowlist check and
  per-endpoint case tracking with routecov configuration, without routecov containing
  project-specific logic.
- The core (identity, recorder, merge, policy, reports) has no framework or runner
  imports. A new adapter only implements discovery, auth posture and attribution behind
  one small interface.

**Non-Goals:**

- Vitest browser mode, and servers running outside the Vitest worker (including apps
  built in `globalSetup`, which runs in the main process).
- Per-test attribution. Test files are recorded; individual tests label requests through
  declared cases instead.
- Inferring test cases or authorization correctness from status codes.
- Classifying routes beyond auth posture (e.g. criticality tiers are user labels).
- Vitest 4 and Hapi 19 or earlier.

## Decisions

### D1. Wrap Vitest's provider rather than build on raw V8 or Istanbul

A generic wrapper takes a base `CoverageProviderModule` and returns a module that
delegates every source-coverage call to it. Two entry points, `routecov/vitest/v8` and
`routecov/vitest/istanbul`, bind the wrapper to the user's installed base package. The
base is chosen by module path because worker hooks receive no custom options.

- **V8 is the default** in docs and examples. It is Vitest's default and needs no
  transform. With a project's own TypeScript plugin it relies on that plugin's source
  maps, as plain V8 coverage does.
- **Istanbul** also needs `onFileTransform`, `requiresTransform`,
  `getModuleCacheData`, `restoreModuleCacheData` and `version` delegated. The wrapper's
  `version` combines the base and routecov versions, because Vitest uses it in the
  transform cache key.
- The wrapper repeats the two provider-name guards Vitest skips for custom providers.
- The wrapper's `name` is `routecov+v8` or `routecov+istanbul`; Vitest prints it.
- The base package is resolved from the project root, never bundled, so it always
  matches the project's exact Vitest version.

Alternatives considered:

- *Fork `@vitest/coverage-v8`*: rejected; every Vitest release would need a re-merge.
- *Run c8/nyc plus a separate route tool*: rejected; it needs two runs and loses the
  runner's worker and merge handling.
- *Represent routes as an Istanbul `FileCoverage` so existing HTML/LCOV reporters show
  them*: rejected for the MVP. Route counts would mix into source totals and thresholds,
  and Istanbul has nowhere to put outcomes or cases. A separate LCOV export for CI
  services stays on the roadmap.
- *Statically scan test files for declared endpoint keys*: rejected; it proves a test
  names a route, not that a request reached it. The usual objections to a runtime
  registry are handled by D2 (state across workers) and D8 (partial runs).

### D2. Send route data inside the `takeCoverage` payload

The worker hook returns
`{ routecov: 1, base: <base payload>, routes: <drained recorder data> }`. The provider
unwraps it, passes `base` to the base provider's `onAfterSuiteRun` only when it is
defined, and stores `routes` under the same project, environment and test-file key that
Vitest uses. Storing by that key makes watch-mode reruns replace earlier data (spec:
vitest-integration). The base payload is opaque to routecov.

`generateCoverage` returns `{ routecov: 1, base, routes }`, so blob files carry route
data and `mergeReports` unwraps both halves.

Alternative considered: *one JSON file per worker in the coverage temp directory* (the
earlier draft). Rejected because Vitest already provides this channel; files add
cleanup, locking and crash handling. File-based collection returns with out-of-process
servers, which have no RPC channel.

### D3. One recorder per process through a registered symbol

The recorder lives at `globalThis[Symbol.for('routecov.recorder')]`. The custom module
is loaded by Vitest's module runner while adapters are imported by user code, possibly
externalized, so two module instances can exist in one worker. A registered symbol gives
them one shared recorder.

- `startCoverage` creates the recorder. Adapters attached when no recorder exists do
  nothing (spec: stay inert without coverage).
- The recorder holds discovery callbacks, aggregated counts keyed by
  `app + method + template + status + case`, unmatched requests (distinct examples
  capped, total count kept), and errors raised during requests, such as invalid case
  names.
- `takeCoverage` drains it: it runs every discovery callback, returns the inventory,
  counts and errors, then clears all of them. Discovery runs at the end of each test
  file, so routes registered after attaching are included. Any error fails the run in
  the main process with the test files named.

Alternative considered: *a module-level singleton*. Rejected because of the
duplicate-instance problem above.

### D4. Route identity is `{ app, method, template }`, with one source per framework

Discovery and attribution read the same framework structure, so the two sides always
produce identical keys. Templates are kept in the framework's syntax (Hapi `{id}`,
Express `:id`) and never normalized.

- **Hapi:** discovery uses `server.table()`, expanded to one entry per method;
  attribution uses `request.route` in the `'response'` event.
- **NestJS on Express:** discovery walks the Express router after `init()`, with a small
  accessor for `app._router` (Express 4) and `app.router` (Express 5). Attribution uses
  a middleware added before `init()` that reads `req.route.path` on `res` `'finish'`.
  Reading at finish captures guard, pipe and filter outcomes; Nest interceptors would
  miss guard rejections because guards run before them.
- A request with no matched route is recorded as unmatched, never guessed.
- A request passing through two attached apps (such as a Hapi route proxying to NestJS)
  is recorded against both apps' routes. Both routes did run.

Alternatives considered:

- *Nest `DiscoveryService` metadata as the identity source*: rejected; it re-implements
  Nest's path composition, which could disagree with the path Express matches. Metadata
  is still read for auth posture (D5) and joined to Express routes.
- *OpenTelemetry `http.route`*: rejected; it adds a dependency, Express instrumentation
  is known to report `/`, and NestJS support is unconfirmed.
- *OpenAPI document as the inventory*: rejected for the MVP; it needs a spec file and can
  drift from the code.

### D5. Auth posture comes from adapter metadata

Each discovered route carries `auth: { posture, strategies?, scopes?, roles? }` with
posture `public | optional | protected | unknown`. Policies and selectors read it
(spec: route-coverage-policy).

- **Hapi:** posture comes from the route's effective auth settings, including the server
  default strategy. `false` is public, modes `optional`/`try` are optional, and
  `required` is protected. Strategies and `access.scope` are copied.
- **NestJS:** discovery services list controllers and handlers. For each handler the
  adapter computes its registered path (global prefix, module path, controller path,
  version, handler path) and joins it to exactly one Express route. Any handler or
  Express route left unmatched fails discovery, so a wrong path calculation never mislabels
  posture. A handler is protected when it or its controller has guards metadata or an
  auth key given at attach, such as `roles`. A public key given at attach,
  such as `isPublic`, makes it public. With `globalAuth: true` (global guards can't be
  read per route), routes are protected unless public-keyed.
- An adapter that cannot read the settings reports `unknown`, which the public-route
  policy treats as needing an allowlist entry, never as public.

Missing-credential statuses differ between frameworks (Hapi rejects a missing credential
with 401, while a NestJS guard rejects with 403), so auth expectations are written per
application with posture selectors (D7). routecov never assumes which status means
unauthenticated.

Alternative considered: *treat routes as protected by default and require an allowlist
for exceptions, without reading metadata*. Rejected; a new public route would look
protected, which is the error the policy exists to catch.

### D6. Declared cases travel in a request header

Tests declare cases with `x-routecov-case: other-tenant` (comma-separated for several).
`caseHeader('other-tenant')` from `routecov` returns that header object. Adapters read
the header when recording and validate names against `^[a-z0-9][a-z0-9-]*$`. The header
is left on the request; applications ignore unknown headers.

- A header works the same for `server.inject`, real sockets (`listen(0)` + `fetch`) and
  proxies that forward headers, including a Hapi route proxying to NestJS.
- Cases are recorded with the status, so the report can show `other-tenant → 404`. Tests
  still assert correctness; routecov only proves the case was exercised.

Alternatives considered:

- *AsyncLocalStorage scope around test code*: rejected; the context is lost across the
  socket boundary when tests call a listening server.
- *Infer cases from test names*: rejected; it is implicit, and per-test attribution is
  not available in the worker payload.

### D7. Configuration in `routecov.config.*`

Since Vitest 5 coverage options cannot be extended (see Context), route options live in
`routecov.config.{ts,mts,js,mjs}` at the project root, exporting `defineConfig({...})`.
The same file serves the `routecov` CLI and future runner integrations. A missing file
means defaults: report only, no policies. A TypeScript config can import a project's own
route classification and map it to labels and expectations.

```ts
export default defineConfig({
  outcomes: { conflict: [409] },            // added to or overriding the defaults
  labels: [{ name: 'tier-0', route: '* /v2/admin/**' }],
  exempt: [{ route: 'GET /health', reason: 'probed by the load balancer' }],
  expect: [
    { app: 'hapi', auth: 'protected', route: '* /**', outcomes: ['unauthenticated'] },
    { app: 'nest', auth: 'protected', route: '* /**', outcomes: ['forbidden'] },
    { auth: 'protected', route: '* /v2/organizations/**', cases: ['other-tenant'] },
  ],
  publicRoutes: { enforce: true, allow: [{ route: 'POST /login', reason: 'sign-in' }] },
  baseline: { file: 'routecov.baseline.json', failOnNewUntested: true },
  failOnUnmetExpectations: false,
  failOnStaleConfig: true,
  summaryLimit: 20,
})
```

Selectors are strings (`METHOD template`, `*` method, trailing `/**`) with optional
`app` and `auth`, or predicate functions over the route and its auth details. Config is
validated in the provider's `initialize`, before tests run.

Adapter options are passed when attaching, not in this file, because adapters run in
workers and Vitest passes no custom options to them. A shared test helper typically calls
`attachNest(app, { name: 'nest', authKeys: ['roles'] })` once.

Alternatives considered: *a Vitest plugin that writes coverage options*. Deferred as
convenience sugar. It would still need this file or another channel to reach the
provider.

### D8. Reports, policies and full-run detection

`reportCoverage` and `mergeReports` call the base provider first, then write
`routecov.json` to the coverage reports directory, print the summary, and evaluate
policies. Policy failures set `process.exitCode = 1`, as Vitest's own thresholds do, and
never touch source results.

A run is full when the files passed to `onTestRunStart` equal
`vitest.globTestSpecifications()` for the selected projects, no test name pattern is
set, no shard is set, and `allTestsRun` is not false. A merged shard report is full
when every shard's file list together equals the selected projects' files. Coverage-gap
policies (baseline, unmet expectations, stale config) run only on full runs. The
public-route policy depends only on discovery, so it runs on every run.

The JSON report has `schemaVersion: 1` and a JSON Schema file shipped in the package.
Breaking schema changes increment the version.

Alternative considered: *trust `allTestsRun`*. Rejected after verification; Vitest sets
it to true for filtered CLI runs.

### D9. One ESM package with optional peers and TypeScript 4.7 types

`routecov` is published as ESM only, with subpath exports per integration, and avoids
top-level await. CommonJS apps load it through Node's `require(esm)`, available from
Node 22.12, the minimum Node version for Vitest 5. Every framework, runner and provider
is an optional peer dependency.

For TypeScript consumers on `moduleResolution: "node"`, which ignores
`exports`, the package also ships `typesVersions` mapping each subpath to its
declarations. Declarations are checked to parse and type-check under TypeScript 4.7.
CI type-checks consumer fixtures on TypeScript 4.7 with `node` resolution and on current
TypeScript with `node16` and `bundler` resolution.

Alternatives considered: *a monorepo of `@routecov/*` packages*. Deferred until adapters
need independent release cycles. *A dual CJS/ESM build*. Rejected as unnecessary on the
supported Node range. *Require TypeScript 5*. Rejected; TypeScript 4.7 consumers are in
scope.

## Risks / Trade-offs

- [Vitest changes provider internals in a minor release, e.g. the string payload] →
  The wrapper treats base payloads and results as opaque, the peer range is `^5.1`, and
  CI runs the integration suite against the latest 5.x on a schedule.
- [Framework internals change, e.g. the Express router stack between 4 and 5] → Each
  adapter checks the framework version at attach and fails clearly outside the tested
  range. CI runs adapter tests on the oldest supported and the latest major.
- [Nest path computation for auth metadata disagrees with registered paths] → The join
  must be exact in both directions or discovery fails (D5). Tests cover global prefix,
  versioning and `RouterModule` on Nest 10 and 12.
- [Supporting two majors per framework doubles the test matrix] → The matrix is limited
  to the oldest supported and the latest major. Majors in between (Nest 11) are
  declared in peer ranges but tested only on demand.
- [The case header changes app behavior, e.g. strict header allowlists or CORS] → The
  header is opt-in per request and documented; an app that rejects it shows the
  rejection status in the report.
- [Large APIs send the full inventory from every test file over RPC] → The recorder
  sends an inventory fingerprint and the full list only the first time a worker sees
  that fingerprint. Task 9.3 measures overhead on a 2,000-route app.
- [Teams treat the exercised-route count as a quality target] → There is no percentage
  threshold, report wording says exercised rather than tested, and docs pitch
  expected outcomes, cases and the baseline instead.
- [The server under test runs in another process, so no requests are recorded] → When
  routes are discovered but zero requests are recorded across a full run, the summary
  says so and links the out-of-process limitation in the docs.

## Migration Plan

New package; nothing to migrate. Rollout:

1. Build behind `0.x` versions. Breaking changes are allowed until 1.0.
2. Install a packed tarball in a real Hapi and NestJS project and adopt it in its
   integration suite (task 9.5): report only first, then enable the public-route,
   stale-config and baseline policies, then expectations. The project's existing checks
   stay until routecov's report matches them.
3. Publish `0.1.0` once that project runs with policies enabled, then switch it to the
   published version (tasks 9.6 and 9.7). Wider validation, such as a write-up with a
   sample report, follows as a bonus, not a gate.

Rollback for users: remove the two coverage options and the attach calls. Vitest then
runs the base provider exactly as before.

## Open Questions

- How the provider loads a TypeScript `routecov.config.ts` in Vitest 5's main process:
  through Vitest's module loading, or Node's native type stripping (on by default from
  Node 22.18). A project's config can need its own TypeScript compiler (decorator
  metadata), so loading must not depend on the project's Vite plugin. Task 2.5 settles
  this; JS and MJS config files work regardless.
- License (MIT or Apache-2.0). It does not affect the design; task 1.1 records it.
- Web coverage scope (backend routes from web e2e, or frontend page routes). It affects
  only the roadmap after this change.
