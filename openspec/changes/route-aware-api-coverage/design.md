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
  `ts.transpileModule` in place of Vite's own transform (`oxc: false`).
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
  bypasses those guards. For browser-mode projects Vitest loads the custom module inside
  the browser.
- After `initialize`, Vitest replaces `vitest.config.coverage` with the provider's
  `resolveOptions()` result. The root project shares that config object, so its workers
  load whichever module the returned `provider` names; named projects keep their own
  resolved options.
- Neither the worker's `onAfterSuiteRun` RPC call nor the main process's call to the
  provider's `onAfterSuiteRun` is awaited, so an error thrown there does not reliably
  fail the run.
- Both built-in packages declare `vitest` as an exact-version peer dependency
  (`5.1.2`).

`compat/vitest` confirms the following by running a fixture project with a provider that
wraps `@vitest/coverage-v8`, on Node 22.12, 24 and 26 with Vite 8.4.1:

- Data that a test-imported module writes to the recorder reaches `onAfterSuiteRun` in
  the main process inside the `takeCoverage` payload, once per test file, with `forks`
  and `threads`, `isolate` on and off, and a single shared worker. The base V8 payload
  arrives as a file path string.
- The wrapped provider's `coverage-final.json` is byte-identical to plain
  `provider: 'v8'`.
- What the provider sees for each run shape (`allTestsRun` is `true` in every case):

  | Run | Files passed to `onTestRunStart` | `globTestSpecifications()` | Other signal |
  | --- | --- | --- | --- |
  | Full | All files | All files | None |
  | File filter | The filtered files | All files | None |
  | `-t` | All files | All files | `config.testNamePattern` |
  | `--project` | The project's files | The project's files | None |
  | `--shard` | The shard's files | All files | `config.shard` |

- `--merge-reports` calls only `initialize` and `mergeReports` on the provider, never
  `onTestRunStart` or `reportCoverage`. The wrapped `generateCoverage` results arrive
  intact, and the merged V8 report equals the unsharded run's.
- A TypeScript `routecov.config.ts` that imports another TypeScript module (extensionless,
  with an `enum`) loads with Vite's `runnerImport(file, { configFile: false })` in every
  case. `vitest.import()` fails once the project turns off Vite's built-in TypeScript
  transform (`oxc: false`). Node's native `import()` fails, as it cannot load `.ts` on
  22.12 or resolve extensionless imports. JavaScript configs load with all three. Vite
  6.4 and 7 export the same `runnerImport` signature.
- routecov's integration tests (`test/integration/routecov-config.test.ts`) confirm that a
  config loaded this way can import `routecov` by package name, and that an error thrown
  from the provider's `initialize` ends the run with exit code 1 before any test file
  runs or any coverage report is written.

### Verified Hapi behavior

`compat/hapi` checks these on Hapi 20.2.2 and 21.4.14:

- `server.table()` lists a route with several methods once per method, with lowercase
  methods, `*` for wildcard-method routes and plugin prefixes included in `path`. It
  does not list built-in special routes.
- In the server `'response'` event, `request.route.method` and `.path` give the matched
  route's method and template, and `request.response.statusCode` the final status. Boom
  errors have already become responses by then. A HEAD request reports its GET route.
- Built-in not-found responses, including those for malformed paths, come from a special
  route with method `_special` and path `/{p*}`. An application's own catch-all route
  keeps its real method.
- `server.auth.lookup(route)` returns a route's effective auth: `false` for
  `auth: false`, the route's settings merged with the default strategy, the default for
  routes added before `server.auth.default()` (whose `settings.auth` is `undefined`),
  and `null` when there is neither. Modes are `required`, `optional` and `try`; scopes
  are in `access[].scope.selection`. Both versions expose the method on `server.auth`
  at runtime, but neither Hapi 21's bundled declarations nor `@types/hapi__hapi` 20.0.13
  declare it; they mention it only in the comment on `server.auth.default()`.
- A missing credential is rejected with 401 and a missing scope with 403.

The Hapi adapter's tests in `test/hapi` also check these on the same two versions:

- Scope prefixes are stored separately: `scope: ['a', '+b', '!c']` becomes
  `{ selection: ['a'], required: ['b'], forbidden: ['c'] }`, and a rule without scopes
  has `scope: false`.
- A failing validation function responds with 400.
- A response sent by an `onRequest` extension that takes over the request, before
  routing, comes from the `_special` route.
- When Hapi has detected that the client disconnected, the `'response'` event's
  `request.response` is a Boom "Request aborted" error (output status 499) with no
  `statusCode`, not `null` as Hapi's API reference describes. A response written before
  Hapi notices the disconnect is reported with its normal status.

### Verified NestJS behavior

`compat/nest-10` (Nest 10.2.10, `@nestjs/platform-express` 9.4.3, Express 4.18.2) and
`compat/nest-12` (Nest 12.6.3, Express 5.3.0) run the same checks:

- Nest registers each handler on the Express app's own router with its full path
  (`app._router` on Express 4, `app.router` on Express 5). Nest registers `@All()` with
  `app.all()`, which flags every method in `http.METHODS` on both Express versions;
  `route.all()` and `router.all()` flag `_all` instead. Nest 12 rewrites legacy wildcards
  for Express 5 through the adapter's `normalizePath` (`files/*` becomes
  `/files/{*path}`).
- Middleware added with `app.use()` before `init()` reads `req.route.path` and the status
  at `res` `'finish'`, including guard rejections (403) and exception responses (409).
  A HEAD request matches its GET route. Middleware added after `init()` never sees a
  matched request. A listener on the HTTP server's `'request'` event sees the same as
  early middleware, whenever it is added.
- Responses from routes on the app router have `req.baseUrl` `''`. Unmatched requests
  differ by version. Nest 10 leaves `req.route` unset. Nest 12 with a global prefix
  mounts a router at the prefix whose `*path` route answers 404, so `req.baseUrl` is the
  prefix. It also adds an all-methods route at each path excluded from the prefix, to
  answer method misses. Requests outside the prefix get no route.
- `new DiscoveryService(app.get(ModulesContainer))` lists controllers without the app
  importing `DiscoveryModule`, while `app.get(DiscoveryService)` throws. Both versions use
  the same metadata keys: `path`, `method`, `__version__`, `__guards__`, and
  `__module_path__` plus the container's `applicationId` for `RouterModule` paths.
- Nest's `RoutePathFactory` reproduces every Express route that Nest registers for a
  handler, with global prefix exclusions, URI versioning on controllers and handlers,
  `RouterModule`, `@All()` and wildcards. It is fed that metadata and
  `app.get(ApplicationConfig)`, followed by the adapter's `normalizePath` where it
  exists. It is a deep import (`@nestjs/core/router/route-path-factory.js`) with the
  same constructor and `create()` on both versions.
- Routes added directly to the Express app appear on the router with no Nest handler.
  Routes in a mounted Express router keep paths relative to the mount, and Express
  stores the mount path only as a matcher.
- Nest 12 is published as ESM; Nest 10 is CommonJS.

The adapter tests in `test/nestjs` run on the same two stacks (Nest 10 from
`test/stacks/nest-10`) and verify:

- Nest's `RoutesResolver` feeds `RoutePathFactory` every controller and handler path
  through `addLeadingSlash()` (`@nestjs/common/utils/shared.utils.js`, the same on both
  versions), the global prefix the same way, and the versioning `defaultVersion` for
  controllers without a version. Fed the same, the factory reproduces handler-level
  versions, version arrays, controller path arrays and `RouterModule` paths.
- Nest 12 adds its all-methods routes at the paths `RoutePathFactory.getExcludedRoutePaths()`
  returns, and only under a global prefix. A factory that has created every handler's
  paths returns the same paths. Nest 10 has no such method and adds no such routes.
- `isInitialized` is set at the end of `init()` and stays set after `close()`.
  `app.get(ModulesContainer)` works before `init()`, and it and `app.get(ApplicationConfig)`
  work after `close()`, so discovery at the end of a test file sees a closed application's
  routes. An application from another copy of `@nestjs/core` does not resolve routecov's
  `ModulesContainer`.
- Middleware that answers a request before routing, and Express routes registered with a
  regular expression or an array of paths, leave `req.route.path` unset or not a string.
- When the client disconnects before the response is written, `res` never emits
  `'finish'`.
- Named ESM imports of `@nestjs/core`, `@nestjs/common`, their `constants.js`, the
  deep-imported `RoutePathFactory`, and `@nestjs/core/package.json` as a JSON module work
  natively on Node 22.12, 24 and 26 with both stacks, without warnings.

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
- The wrapper repeats Vitest's Istanbul guard for `experimental.viteModuleRunner:
  false`. It rejects browser mode in every project, which also covers Vitest's V8 guard,
  because the recorder cannot run inside the browser.
- The wrapper's `name` is `routecov+v8` or `routecov+istanbul`; Vitest prints it.
- `resolveOptions()` returns the base provider's options with `provider: 'custom'`
  kept. With the base's own name there, the root project's workers would load the base
  module directly and record no routes; a run without `projects` confirms this.
- The base package is never bundled. routecov imports it by name on first use; as an
  optional peer dependency it resolves to the project's installed copy, which matches
  the project's Vitest version. When it is missing, the run fails with the package name
  and the Vitest version to install.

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

`generateCoverage` returns `{ routecov: 1, base, routes, run }`, where `run` is the run
shape that full-run detection needs (D8). `routes` is a snapshot of the stored per-suite
data, with each inventory stored once by fingerprint, plus any collection failures. Blob
files therefore carry route data and run shapes. `mergeReports` unwraps both halves and
adds every shard's suites to one aggregator, so a merged report is combined exactly as
an unsharded one.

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
- Errors are sent, not thrown, because Vitest does not await the calls that deliver
  the payload. A drain error travels as `{ routecov: 1, base, error }`, so the base
  provider still receives its source coverage. The provider stores it, and any
  unreadable payload, as a failure for that suite. After the base provider reports,
  failures and request errors are printed, the exit code is set to 1 as Vitest's
  thresholds do, and `routecov.json` is not written.

Alternative considered: *a module-level singleton*. Rejected because of the
duplicate-instance problem above.

### D4. Route identity is `{ app, method, template }`, with one source per framework

Discovery and attribution read the same framework structure, so the two sides always
produce identical keys. Templates are kept in the framework's syntax (Hapi `{id}`,
Express `:id`) and never normalized.

- **Hapi:** discovery uses `server.table()`, which already lists one entry per method;
  attribution uses `request.route` in the `'response'` event. Responses from the
  built-in `_special` route are unmatched.
- **NestJS on Express:** discovery walks the Express router after `init()`, with a small
  accessor for `app._router` (Express 4) and `app.router` (Express 5). Attribution uses
  a middleware added at the first attach, before `init()`, that reads `req.route` on
  `res` `'finish'`. The middleware must also precede the application's own middleware
  and Express routes, which can answer a request before it runs. Reading at finish
  captures guard, pipe and filter outcomes; Nest interceptors would miss guard
  rejections because guards run before them.
- **Express methods:** an all-methods route (`_all`, or every method in `http.METHODS`)
  is keyed `*`. A HEAD request on a route without HEAD is keyed by its GET route, as Hapi
  does.
- A request is recorded against a route only when the framework matched a route in the
  inventory. For Express, `req.route` must be one of the inventory's route objects, read
  once the application is initialized. That leaves out routes in mounted routers, such
  as Nest 12's `*path` not-found route under the global prefix, and Nest 12's not-found
  routes at excluded paths, without relying on `req.baseUrl`. Everything else is
  recorded as unmatched, never guessed.
- A request passing through two attached apps (such as a Hapi route proxying to NestJS)
  is recorded against both apps' routes. Both routes did run.

Alternatives considered:

- *Nest `DiscoveryService` metadata as the identity source*: rejected; Express routes
  added outside Nest would be missing, and any error in composing paths would change
  keys. Metadata is still read for auth posture (D5) and joined to Express routes.
- *Listen to the HTTP server's `'request'` event, which works whenever attached*:
  deferred. Middleware also sees requests sent to the Express instance through a server
  other than Nest's.
- *OpenTelemetry `http.route`*: rejected; it adds a dependency, Express instrumentation
  is known to report `/`, and NestJS support is unconfirmed.
- *OpenAPI document as the inventory*: rejected for the MVP; it needs a spec file and can
  drift from the code.

### D5. Auth posture comes from adapter metadata

Each discovered route carries `auth: { posture, strategies?, scopes?, roles? }` with
posture `public | optional | protected | unknown`. Policies and selectors read it
(spec: route-coverage-policy).

- **Hapi:** posture comes from `server.auth.lookup(route)`, which applies the server
  default strategy. `false` or `null` is public, modes `optional`/`try` are optional,
  and `required` is protected. Strategies are copied, and so are the scopes of every
  access rule, with Hapi's `+` (required) and `!` (forbidden) prefixes restored. When
  `lookup()` throws or returns an unrecognized mode, the posture is `unknown`.
- **NestJS:** `DiscoveryService`, built from `ModulesContainer` so the app needs no
  `DiscoveryModule`, lists controllers and handlers. For each handler the adapter
  computes its registered paths with Nest's own `RoutePathFactory` and the application
  config, given the same input as Nest's `RoutesResolver` (see Context), applies the
  HTTP adapter's `normalizePath` where present, and joins each path to exactly one
  Express route: the first remaining route with that method and path, in the order
  Express matches them, so duplicate registrations each join one route. A path that
  joins to none fails discovery, naming the controller and handler, so a wrong path
  calculation never mislabels posture. A handler is protected when it or its controller
  has guards metadata or an auth key given at attach, such as `roles`, whose string
  values are recorded as roles. A public key given at attach, such as `isPublic`, makes
  it public, even with guards: reporting a guarded route as public only costs an
  allowlist entry, while the reverse would hide a public route. Keys are
  read as `Reflector.getAllAndOverride()` reads them, handler before controller. With
  `globalAuth: true` (global guards can't be read per route), routes are protected
  unless public-keyed.
- **Express routes without a Nest handler** were added to the Express app directly and
  get posture `unknown`. The exception is an all-methods route at a path excluded from
  the global prefix: Nest 12 adds those to answer method misses, so they are not listed.
  The adapter finds them with the factory's `getExcludedRoutePaths()`, as Nest 12 does.
  Routes inside mounted Express routers are not listed, because Express keeps no mount
  path string. Their responses are unmatched (D4).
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

- **Selector syntax:** an uppercase method or `*`, one or more spaces, and a template
  starting with `/`. Only a trailing `/**` is special; `**` elsewhere is rejected, and
  every other character is literal, so `{id}`, `:id` and `*` never act as globs. `/**`
  keeps its `/`, so `* /admin/**` matches `/admin/users` but not `/admin` or
  `/administrators`. A predicate must return a boolean; one that throws or returns
  anything else fails evaluation, naming the entry.
- **Validation** collects every problem and names each entry by its location and selector
  (`exempt[0] (route "GET /health")`). It also rejects unknown options, because a
  misspelled option would otherwise disable a policy silently, and reserves the label name
  `unlabeled`.
- **Evaluation:** a route takes the first matching exemption's reason and the first
  matching allowlist entry's reason, every matching label (in configuration order, or
  `unlabeled` when labels are configured and none match) and the union of every matching
  expectation. Exempt routes keep their labels and get no expectations. An expected class
  or case is met when any request to the route produced it.
- **Baseline file:** `{ "schemaVersion": 1, "routes": [{ app, method, template }] }`. On a
  full run, routes that are not exercised, not exempt and not listed are new; listed
  routes that are exercised, exempt or no longer discovered are reported as removable and
  never fail the run.
- The JSON report's run metadata records the configuration file the run loaded
  (`run.configFile`), or `null`.

The provider and the CLI load the file with Vite's `runnerImport(file, { configFile:
false })`. It compiles TypeScript with Vite's built-in transform and ignores the
project's Vite config. Loading therefore works when a project replaces that transform
with its own plugin. Aliases and plugins from the project's config
do not apply to the config file or its imports, so those imports cannot rely on
decorator metadata or path aliases. `vite` is an optional peer with Vitest 5's own range
(`^6.4.0 || ^7.0.0 || ^8.0.0`).

Adapter options are passed when attaching, not in this file, because adapters run in
workers and Vitest passes no custom options to them. A shared test helper typically calls
`attachNest(app, { name: 'nest', authKeys: ['roles'] })` once.

Alternatives considered:

- *A Vitest plugin that writes coverage options*: deferred as convenience sugar. It
  would still need this file or another channel to reach the provider.
- *Load the file with `vitest.import()`*: rejected; it runs through the project's
  transform pipeline and fails when the project turns off Vite's TypeScript transform.
- *Node's native `import()` with type stripping*: rejected; Node 22.12 cannot load
  `.ts` files, and no Node version resolves extensionless TypeScript imports.

### D8. Reports, policies and full-run detection

`reportCoverage` and `mergeReports` call the base provider first, then evaluate the
policies, write `routecov.json` to the coverage reports directory with the policy
results, and print the summary through Vitest's logger. Policy failures are printed after
the summary and set `process.exitCode = 1`, as Vitest's own thresholds do, and never
touch source results; a source threshold failure likewise leaves route results unchanged.
Two kinds of error fail the run without writing a report, so a report never describes
data routecov knows is wrong: incomplete route data (including requests recorded for a
route no adapter discovered), and policies that cannot be evaluated because a route
predicate threw or the baseline file cannot be read.

A run is full when the files passed to `onTestRunStart` equal
`vitest.globTestSpecifications()` for the selected projects, no test name pattern is
set, no shard is set, and `allTestsRun` is not false. `--merge-reports` calls neither
`onTestRunStart` nor `reportCoverage` on the provider, so each shard records its run
shape (files run, files of the selected projects, test name pattern, shard) in its
`generateCoverage` result (D2). A merged report is full when no shard had a test name
pattern and the shards' files together equal the selected projects' files. Coverage-gap
policies (baseline, unmet expectations, stale config) run only on full runs. The
public-route policy depends only on discovery, so it runs on every run. On a partial run
the result lists the enabled gap policies it skipped, and stale entries and the baseline
comparison are not computed, because a partial run may not attach every application.

The JSON report has `schemaVersion: 1` and a JSON Schema (draft 2020-12) shipped in the
package and exported as `routecov/report.schema.json`. Breaking schema changes increment
the version. Every list in the report has a fixed order, so two runs with the same
requests produce the same report apart from `run`. Route counts partition the inventory:
each route is exactly one of exercised, not exercised or exempt, and an exempt route
counts as exempt even when a test reached it, so the three counts always add up to the
discovered count. The summary reports what requests reached and
never calls a route tested, secure or authorized.

`routecov baseline update` reads `coverage/routecov.json` unless `--report` names another
file, and writes the baseline file from the configuration. It reads the report rather
than running tests, so it never decides on its own what a full run is; it refuses a
report whose `run.full` is false and leaves the baseline unchanged.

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

Adapter entry points describe framework objects with small structural types instead of
importing the framework's types, so their declarations compile without those types
installed. Hapi 20 ships no declarations, and neither Hapi version declares
`server.auth.lookup()`, so the Hapi type leaves it out and `attachHapi()` checks for it
at runtime. The repository's type check confirms that servers typed with Hapi 21's
declarations and with `@types/hapi__hapi` 20 are accepted, and that applications typed
with Nest 10's and Nest 12's declarations are accepted by `attachNest()`.

`routecov/nestjs` reads route metadata through Nest's own classes, so it imports
`@nestjs/core` and `@nestjs/common` when it loads, resolved like any peer dependency.
Attaching checks the version in that `@nestjs/core`'s `package.json`, and that the
application resolves routecov's `ModulesContainer`, which fails when the application
uses another copy. Tests run against the older Nest stack through Vite aliases to
`test/stacks/nest-10`, because Nest packages import one another by name and cannot be
installed twice under npm aliases.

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
- [The NestJS join relies on Nest internals: the deep-imported `RoutePathFactory`,
  metadata keys, and the not-found routes Nest 12 adds] → A handler path that joins to
  no Express route fails discovery, never mislabels posture (D5). The `compat/nest-10`
  and `compat/nest-12` suites cover global prefix exclusions, versioning, `RouterModule`,
  `@All()` and wildcards in CI.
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

- Web coverage scope (backend routes from web e2e, or frontend page routes). It affects
  only the roadmap after this change.
