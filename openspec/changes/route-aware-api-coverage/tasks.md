# Tasks: Route-aware API coverage

## 1. Project setup

- [ ] 1.1 Choose a license (MIT or Apache-2.0); verify by committing `LICENSE` and a
  README note that the code is clean-room.
- [ ] 1.2 Reserve the `routecov` npm name (placeholder publish or scope); verify
  `npm view routecov` returns the placeholder.
- [ ] 1.3 Scaffold the package: TypeScript, ESM-only with no top-level await, subpath
  exports (`.`, `./vitest/v8`, `./vitest/istanbul`, `./hapi`, `./nestjs`) with matching
  `typesVersions`, a `routecov` bin, and optional peer dependencies per design D9; verify
  `npm pack --dry-run` lists every entry point and a CommonJS fixture can `require()`
  each one on Node 22.12.
- [ ] 1.4 Add CI for lint, typecheck and unit tests on Node 22, 24 and 26; verify a pull
  request runs all jobs green.
- [ ] 1.5 Add consumer type-check fixtures that import every entry point on TypeScript
  4.7 with `moduleResolution: "node"` and on current TypeScript with `node16` and
  `bundler`; verify all three type-check in CI.

## 2. Verify design assumptions

- [ ] 2.1 Spike the Vitest pipeline: in a fixture project on Vitest 5.1.2, a throwaway
  custom provider wraps `@vitest/coverage-v8`, and a module imported by a test writes to
  `globalThis[Symbol.for('routecov.recorder')]`; verify the data reaches
  `onAfterSuiteRun` with `forks` and `threads`, with `isolate` on and off, and that V8
  source reports are unchanged. Keep the fixture for group 4.
- [ ] 2.2 Spike Vitest run shapes on the same fixture: record what `onTestRunStart` and
  `globTestSpecifications()` return for a full run, a file filter, `-t`, `--project`
  and `--shard`, and confirm a wrapped `generateCoverage` result survives the blob
  reporter and `--merge-reports`; verify the findings are recorded in design.md Context.
- [ ] 2.3 Verify the Hapi behavior listed in design Context on Hapi 20.2 and 21 with a
  spike test, including the API used for effective auth settings; verify the spike test
  passes in CI on both versions.
- [ ] 2.4 Verify the NestJS behavior listed in design Context on Nest 10 with
  platform-express 9 and Express 4, and on Nest 12 with Express 5, with a spike test.
  Include whether Nest metadata joins exactly to Express routes (design D5), and how
  routes registered on Express outside Nest controllers appear; verify the spike test
  passes in CI on both stacks.
- [ ] 2.5 Spike how `routecov.config.{ts,mts,js,mjs}` is loaded in Vitest 5's main
  process (design Open Questions); verify the spike provider loads a TS config that
  imports another TS module, a JS config, and no config.
- [ ] 2.6 Checkpoint: update design.md with the verified versions and findings from 2.1
  to 2.5, and revise the design and specs wherever an assumption failed; verify
  `openspec validate route-aware-api-coverage --strict` passes and design.md has no
  unverified items left.

## 3. Core model and recorder

- [ ] 3.1 Implement route identity (`app`, `method`, `template`), its string key, auth
  details (posture, strategies, scopes, roles) kept outside the key, and deterministic
  ordering; verify unit tests for same template in two apps, default app name
  `default`, and stable sort.
- [ ] 3.2 Implement the process-global recorder at `Symbol.for('routecov.recorder')`
  with discovery callbacks, counts keyed by route, status and case, capped unmatched
  examples, request errors, and drain-and-clear; verify unit tests that two separately
  loaded module copies share one recorder, that attaching without a recorder does
  nothing, and that drain empties state.
- [ ] 3.3 Implement the outcome classifier with the default mapping and an override map;
  verify unit tests for every default class, a custom class and raw status retention.
- [ ] 3.4 Implement `x-routecov-case` parsing (comma-separated, name validation) and the
  `caseHeader()` helper exported from `routecov`; verify unit tests for one and several
  cases, an invalid name recorded as a request error, and the helper output.
- [ ] 3.5 Implement the run aggregator: store drained data by project, environment and
  test files, replace on rerun, union inventories, deduplicate by inventory fingerprint,
  report request errors with their test files, and reject malformed payloads; verify
  unit tests for two workers on one route, two projects, rerun replacement, flag-gated
  union, an invalid case error naming its test file, and a malformed payload error.
- [ ] 3.6 Fail on discovery callback errors with adapter, app and cause; verify a unit
  test where a throwing callback makes drain fail with that message.
- [ ] 3.7 Write `docs/concepts.md` (route identity, auth posture, exercised vs tested,
  outcome classes, declared cases, unmatched requests); verify every term matches the
  specs.

## 4. Vitest integration

- [ ] 4.1 Implement the wrapper's worker hooks: create the recorder in `startCoverage`,
  return `{ routecov: 1, base, routes }` from `takeCoverage`, delegate `stopCoverage`;
  verify unit tests with a fake base module, including a base that returns `undefined`.
- [ ] 4.2 Implement the wrapper provider: delegate every required and optional
  `CoverageProvider` method, unwrap payloads in `onAfterSuiteRun`, combine
  `generateCoverage` results, compose `name` and `version`; verify unit tests that each
  method reaches the fake base with unchanged arguments.
- [ ] 4.3 Add the `routecov/vitest/v8` and `routecov/vitest/istanbul` entry points:
  resolve the base package from the project root, fail clearly when it is missing, and
  repeat Vitest's two provider-name guards; verify tests for missing base, V8 in browser
  mode and Istanbul with `viteModuleRunner: false`.
- [ ] 4.4 In `reportCoverage` and `mergeReports`, run base reporting first, then write the
  aggregated route data to `routecov.json` (provisional format until 8.1); verify a real
  Vitest run on the 2.1 fixture writes both the V8 reports and the route data.
- [ ] 4.5 Implement full-run detection per design D8 (`onTestRunStart` files vs
  `globTestSpecifications()`, test name pattern, shard, merged shards) and record it in
  the run metadata; verify integration tests where a file filter, `-t` and one shard are
  partial, and `--project integration` and two merged shards are full.
- [ ] 4.6 Add integration tests that run the fixture once per base provider; verify
  source coverage reports are byte-identical to a plain-provider run apart from
  timestamps, and source threshold failures behave the same.
- [ ] 4.7 Add integration tests for `forks` and `threads` pools, `isolate: false`, and a
  TypeScript fixture with two projects, forks, isolate, no file parallelism and a
  `ts.transpileModule` Vite plugin; verify each matches its vitest-integration scenario.
- [ ] 4.8 Add integration tests for a watch-mode rerun and two shards merged with
  `--merge-reports`; verify rerun data replaces earlier data and the merged route data
  matches an unsharded run.
- [ ] 4.9 Add integration tests for a failing base provider, a throwing discovery
  callback, a run without `--coverage`, and a run with the plain `@vitest/coverage-v8`
  provider while tests attach apps; verify the first two fail without writing route
  data and the last two leave no route data.
- [ ] 4.10 Write `docs/vitest.md` with V8 and Istanbul setup, including projects; verify
  the documented config is the one used by the integration fixtures.

## 5. Hapi adapter

- [ ] 5.1 Implement `routecov/hapi` attach with optional app name, a version check for
  20 and 21, and discovery from the route table; verify fixture tests on both versions
  for plugin prefix `/v1`, a route with several methods, method `*`, routes added after
  attach, and an unsupported version.
- [ ] 5.2 Implement Hapi auth posture; verify fixture tests for a server default
  strategy, `auth: false`, modes `optional` and `try`, a scope requirement, and a route
  whose auth settings cannot be read reported as `unknown`.
- [ ] 5.3 Implement Hapi response attribution, unmatched detection and case recording;
  verify fixture tests with `server.inject`, run through the routecov provider, for path
  params, overlapping `/users/{id}` and `/users/me`, 401 from auth, 403 from scope, 400
  from validation, 500 from a throwing handler, an unmatched 404, and a declared case.
- [ ] 5.4 Write `docs/adapters/hapi.md`; verify its example is the fixture test setup.

## 6. NestJS adapter

- [ ] 6.1 Implement `routecov/nestjs` attach with optional app name and options
  (`authKeys`, `publicKeys`, `globalAuth`), Express-platform, before-init and version
  checks; verify fixture tests on both stacks for a testing-module app with `listen(0)`,
  the after-init error and the Fastify-platform error.
- [ ] 6.2 Implement discovery from the Express router on Express 4 and 5; verify fixture
  tests for global prefix `v2`, URI versioning and `RouterModule` prefixes, including
  `GET /api/v2/users/:id`.
- [ ] 6.3 Implement auth posture by joining Nest metadata to Express routes per the
  design as revised in 2.6; verify fixture tests for guards, a custom `roles` decorator,
  `globalAuth` with an `isPublic` marker, and a deliberately broken join.
- [ ] 6.4 Implement finish-time attribution, unmatched detection and case recording;
  verify fixture tests with `fetch`, run through the routecov provider, for path params,
  overlapping templates, guard 403, `ValidationPipe` 400, an exception filter mapping to
  409, 500 from a throwing handler, an unmatched 404, and a declared case.
- [ ] 6.5 Write `docs/adapters/nestjs.md`; verify its example is the fixture test setup.

## 7. Configuration and policy

- [ ] 7.1 Implement `defineConfig` and config validation (non-empty exemption and
  allowlist reasons, known outcome classes, a status mapped to only one class, valid case
  names, valid selectors); verify unit tests that each invalid case fails with a message
  naming the offending entry.
- [ ] 7.2 Implement route selectors (exact `METHOD template`, `*` method, trailing
  `/**`, optional `app` and `auth` posture, predicate); verify unit tests including
  `/users/{id}` braces, which must not be treated as glob syntax.
- [ ] 7.3 Evaluate exemptions and expected outcomes and cases per route; verify unit
  tests for the missing-authorization, missing other-tenant case and per-application auth
  expectation scenarios.
- [ ] 7.4 Assign labels and detect stale exemptions, expectations, labels and allowlist
  entries; verify unit tests for several labels on one route, `unlabeled`, and each kind
  of stale entry.
- [ ] 7.5 Implement the public-route policy (posture `public`, `optional` or `unknown`
  must match an allowlist entry) that runs on full and partial runs; verify unit tests
  for an unlisted public route, an allowlisted route and an unknown posture.
- [ ] 7.6 Implement the policy result: baseline comparison (new untested routes,
  removable entries, missing file), unmet-expectation and stale-config failures, and
  skipping gap policies on partial runs; verify unit tests for each route-coverage-policy
  scenario, including default no-fail.
- [ ] 7.7 Load and validate the config in the provider's `initialize` using the
  mechanism settled in 2.5; verify real Vitest runs with a TS config importing another TS
  module, a JS config and no config, and that an invalid config fails before tests start.
- [ ] 7.8 Write `docs/configuration.md`, `docs/baseline.md` and `docs/auth-and-cases.md`
  (posture, public allowlist, per-application auth expectations, declaring cases); verify
  each example config in them passes validation in a test.

## 8. Reports and baseline command

- [ ] 8.1 Replace the provisional output with the final `routecov.json` writer
  (`schemaVersion: 1`, run metadata including full or partial, policy results,
  unmatched requests, per-route identity, posture, labels, statuses, cases, test files,
  expectations and reasons) and ship its JSON Schema; verify fixture output validates
  against the schema and two runs produce identical output apart from run metadata.
- [ ] 8.2 Implement the summary's counts sections: per-application and per-label counts,
  routes not exercised up to `summaryLimit`, the partial-run notice, the no-routes
  message and the zero-requests hint; verify a snapshot test for each.
- [ ] 8.3 Implement the summary's findings sections: unmet expectations and cases, public
  routes not allowlisted, stale entries, removable baseline entries, unmatched requests
  and 5xx routes; verify a snapshot test for each and a test that the summary never uses
  the words "tested", "secure" or "authorized".
- [ ] 8.4 Wire policies into `reportCoverage` and `mergeReports` after the route report
  and summary, with a policy failure setting `process.exitCode`; verify real Vitest runs
  where a route policy failure exits 1 with source thresholds unaffected, and a source
  threshold failure leaves route results unchanged.
- [ ] 8.5 Implement `routecov baseline update`, which writes the baseline from the
  latest `routecov.json` and refuses partial-run reports; verify CLI tests against
  fixture reports for both cases, with the baseline file unchanged on refusal.
- [ ] 8.6 Write `docs/reports.md` describing every JSON field and summary section;
  verify it lists each property in the JSON Schema.

## 9. End-to-end and release

- [ ] 9.1 Add a scheduled CI job that runs the integration and adapter tests against the
  latest Vitest 5.x and the latest Hapi and NestJS majors; verify one scheduled run
  completes and reports failures to the maintainers.
- [ ] 9.2 Add `examples/hapi`, `examples/nestjs` and `examples/hapi-proxy-nestjs` (Hapi
  proxying to NestJS in one process) that run `vitest run --coverage` in CI with policies
  on; verify CI asserts both source and route reports exist, a case header is recorded
  on both proxied routes, and adding an untested route fails the run.
- [ ] 9.3 Measure route-collection overhead on a generated 2,000-route app across 200
  test files against a plain-provider run; verify results are recorded in
  `docs/performance.md` and investigate if overhead exceeds 10% of run time.
- [ ] 9.4 Write the README quick start (install, two Vitest options, attach call, sample
  summary); verify each command and snippet runs as written in a fresh project.
- [ ] 9.5 Install routecov from a packed tarball in a real Hapi and NestJS project and
  adopt it in its integration suite per the design Migration Plan (report only, then
  public-route, stale-config and baseline policies, then expectations); verify its report
  matches the project's existing endpoint checks and file any gaps as issues.
- [ ] 9.6 Publish `0.1.0` after 9.5 runs with policies enabled; verify `npm install
  routecov` in a fresh project runs the README quick start successfully.
- [ ] 9.7 Switch that project from the tarball to the published `0.1.0`; verify its
  integration run passes with the same policies enabled.

## Workflow follow-up

- Archive this change with `openspec archive route-aware-api-coverage` after release, so
  the seven capability specs become the project's main specs.
- Start the next roadmap change (Express and Fastify adapters) from the archived specs.
