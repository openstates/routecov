# Design: Jest integration

## Context

See proposal.md for motivation and scope, and `specs/jest-integration/spec.md` for
required behavior. This change builds on route-aware-api-coverage: the core recorder
(its D3), route identity, the run aggregator, `routecov.config.*` (its D7), and the
final report and policies (its D8). It is implemented after that change's task groups
5–8.

### Verified Jest behavior

Verified against `jest` 30.5.2, `jest-environment-node` 30.5.2 and `@jest/core` 30.5.2
on 2026-12-04, in a scratch fixture on Node 22.12.0, 24.22.1 and 26.12.1, and by reading
the installed sources:

- `coverageProvider` accepts only `babel` or `v8`. There is no custom coverage provider
  to wrap.
- The test result is built from fixed fields in `jest-runner`'s `runTestInternal`
  (counts, console, coverage, V8 coverage, timing). Neither a test environment nor test
  code can add custom data to it.
- In the default CommonJS mode, `require()` of an ESM-only package from test code fails
  with "Must use import to load ES Module" on all three Node versions. It succeeds only
  with `--experimental-vm-modules` on Node 24 and 26.
- Jest loads an ESM test environment and an ESM reporter on all three Node versions.
- The environment constructor receives `globalConfig` (including `collectCoverage`,
  `coverageDirectory` and `reporters` with resolved paths), `projectConfig`, and
  `context.testPath`. Each test file gets a new environment and a new `this.global`.
- A value set at `this.global[Symbol.for(key)]` in `setup()` is visible to CommonJS
  modules loaded by the test file. Registered symbols are shared across realms.
- The environment's `teardown()` finishes before the worker returns the file's result,
  so a file written in `teardown()` exists when the main process calls the reporter's
  `onTestFileResult`. This holds with workers and with `--runInBand`.
- An error thrown from `teardown()` fails that test file as "Test suite failed to run"
  with the error message, and the run exits with status 1.
- An error thrown from a reporter's `onRunStart` stops the run before any test file
  starts; Jest prints it and exits with status 1.
- A reporter whose `getLastError()` returns an error makes the run exit with status 1,
  even when every test passes. Jest prints nothing for it, so the reporter must print
  its own message.
- Custom reporters are registered before Jest's coverage reporter, so their
  `onRunComplete` runs before source coverage reports are written. Reporters are called
  in sequence, so a throw from `onRunComplete` would skip the coverage reporter.
- The reporter constructor receives `(globalConfig, options, context)`; `context` has
  `startRun`, `firstRun` and `previousSuccess`, and no project configs.
- `globalConfig` exposes run selection as `testPathPatterns.patterns`,
  `testNamePattern`, `shard` (`{ shardIndex, shardCount }`), `onlyChanged`,
  `changedSince`, `findRelatedTests`, `onlyFailures`, `filter`, `watch`, `watchAll` and
  `bail`.
- `runJest` creates a new test scheduler, and with it new reporter instances, for every
  run, including each watch-mode rerun (read from source; task 1.2 runs it).

## Goals / Non-Goals

**Goals:**

- The same suite produces the same route data and policy results under Jest as under
  Vitest, apart from run metadata.
- Jest's source coverage output is byte-identical to a run without routecov.
- Only public Jest extension points are used: a test environment, a reporter, and
  documented `globalConfig` fields.

**Non-Goals:**

- Wrapping or replacing Jest's coverage providers.
- Combining sharded Jest runs, environments other than Node, and Jest 29 (proposal,
  deferred list).
- Per-test attribution, as in route-aware-api-coverage.

## Decisions

### D1. Run beside Jest's coverage with a test environment and a reporter

`routecov/jest/environment` extends `jest-environment-node`'s `TestEnvironment`.
`routecov/jest/reporter` is a Jest reporter. Users set both:

```js
// jest.config.js
module.exports = {
  collectCoverageFrom: ['src/**'],
  testEnvironment: 'routecov/jest/environment',
  reporters: ['default', 'routecov/jest/reporter'],
};
```

Jest offers no coverage provider to wrap, so routecov leaves source coverage entirely to
Jest. This keeps the project principle that routecov never instruments source.

Alternatives considered:

- *A `setupFilesAfterEnv` module*: rejected. It runs inside the test sandbox, which has
  no access to `globalConfig`, so it cannot tell whether coverage is on or where to
  write, without passing them through environment variables.
- *A custom `runner` wrapping `jest-runner`*: rejected. It depends on runner internals
  and replaces a component that projects sometimes customize.
- *Carrying route data in `result.coverage` or the sandbox's `__coverage__`*: rejected;
  it would change source coverage.

### D2. One recorder per test file, created by the environment

When `globalConfig.collectCoverage` is true, `setup()` creates the recorder at
`this.global[Symbol.for('routecov.recorder')]`. The core's recorder installation takes
the target global as a parameter instead of always using `globalThis`. Adapters in test
code find the recorder through the registered symbol, whichever build they were loaded
from. Without coverage no recorder exists, so adapters stay inert.

Each test file has its own global, so `teardown()` drains the recorder once per file.
The environment module is loaded once per worker, and it remembers which inventory
fingerprints that worker has already written. Later files write the fingerprint only,
as Vitest workers do (route-aware-api-coverage D3). Task 1.2 verifies that module state
persists across test files in a worker.

### D3. Hand route data to the reporter through per-file JSON files

`teardown()` writes `{ routecov: 1, projectName, testFile, data }` (or `error` in
place of `data`) to `<coverageDirectory>/.routecov/`. The file name is a hash of the
project name and test path. The reporter:

- clears that directory in `onRunStart`, before any test file runs;
- reads and deletes each test file's record in `onTestFileResult`;
- removes the directory in `onRunComplete`.

The aggregator stores each record under `{ projectName, environment: 'node',
testFiles: [testFile] }`. `projectName` is the project's `displayName` name, or its
`rootDir` relative to the global `rootDir`, and `testFile` is relative to the project's
`rootDir`.

Alternatives considered:

- *Environment variables or an in-memory channel*: rejected. Worker results carry no
  custom data (see Context), so files are the only channel that works with workers.
- *A local socket opened by the reporter*: rejected. It adds ports, permissions and
  shutdown ordering for no gain over files, which Jest's own coverage directory
  already holds.

### D4. Errors fail the test file or the run, never silently

- A drain error, such as a throwing discovery callback, is written as the file's
  `error` record and then thrown from `teardown()`. The test file fails as "Test suite
  failed to run" with the error.
- In a coverage run, a test file result with no record means the file ran in another
  environment, for example through a `@jest-environment` docblock. That is an error
  naming the file. A file that failed before its environment was set up already has a
  `testExecError` and is reported as incomplete route data.
- The environment fails `setup()` when `globalConfig.reporters` does not contain
  routecov's reporter. The reporter is identified by its resolved path.
- `onRunComplete` never throws, because a throw would skip Jest's coverage reporter.
  Problems are printed, `getLastError()` returns an error so the run exits with status
  1, any stale `routecov.json` is removed, and no route report is written.

### D5. Share the run-finishing pipeline with the Vitest integration

The Vitest provider's reporting step (load the aggregated data, write `routecov.json`,
print the summary, evaluate policies, decide the exit status) moves into a
runner-neutral core module. Each integration supplies only its suites, failures and run
shape. The Jest reporter calls it in `onRunComplete`; the Vitest provider calls it in
`reportCoverage` and `mergeReports`. Both runners then produce identical reports for
identical data, which the cross-runner integration test checks.

Unlike Vitest, Jest calls routecov's reporter before writing source coverage. The route
report never depends on source reports, so the order has no effect on either output.

### D6. Full-run detection from `globalConfig` and run results

A Jest run is full when all of the following hold:

- none of `testPathPatterns.patterns`, `testNamePattern`, `shard`, `onlyChanged`,
  `changedSince`, `findRelatedTests`, `onlyFailures` or `filter` is set;
- the run is not a watch-mode rerun started by `--watch`;
- every test file Jest scheduled reported a result.

The last check catches `--bail` and interrupted runs. `--selectProjects` restricts the
projects, not the files within them, so it does not make a run partial, matching
Vitest's `--project`.

Alternative considered: *enumerate every test file with `@jest/core`'s `SearchSource`
and compare*. Rejected; the reporter has no project contexts until `onRunComplete`,
and repeating Jest's selection logic risks disagreeing with it.

### D7. Load `routecov.config.*` with native `import()` in `onRunStart`

The reporter loads and validates the configuration in `onRunStart`. A thrown validation
error stops the run before any test file starts (see Context). Loading uses Node's
native `import()`:

- `.js`, `.mjs` and `.cjs` load on every supported Node version.
- `.ts` and `.mts` load where Node strips types by default, with Node's limits:
  erasable syntax only, and explicit file extensions in relative imports.

Alternatives considered:

- *Jest's transform pipeline, as Jest loads `globalSetup`*: rejected. It needs a
  project config, which a reporter does not receive.
- *Vite's `runnerImport`, as the Vitest integration does*: rejected. Jest projects do
  not have Vite installed.

Task 1.3 verifies which Node 22 release first strips types without a flag, and the
documentation names it.

### D8. CommonJS builds for entry points used by test code

The entry points that test code imports (`routecov`, `routecov/hapi`, `routecov/nestjs`,
and later adapters) gain a CommonJS build in `dist/cjs/`. That directory contains a
`package.json` with `"type": "commonjs"` and its own declarations. Each export adds a
`require` condition with its own `types`, so TypeScript's `node16` resolution sees CJS
declarations for CJS consumers. `typesVersions` for TypeScript 4.7 is unchanged.

`routecov/vitest/*` and `routecov/jest/*` stay ESM only, because Vitest and Jest load
them with `import()`.

One process can load both builds, for example the ESM environment and a CommonJS
adapter. Their only shared state is reached through registered symbols: the recorder,
with its protocol check, and the adapters' per-application attach markers. No code
relies on `instanceof` across the two builds.

This replaces route-aware-api-coverage D9's rejection of a dual build. That decision
assumed Node's `require(esm)`, which Jest's module system does not use in its default
mode (see Context).

Alternatives considered:

- *Ask users to transform routecov through `transformIgnorePatterns`*: rejected. It
  depends on each project's Babel or ts-jest setup, and ts-jest does not transform
  JavaScript by default.
- *Support only Jest's ESM mode*: rejected. It is experimental, needs Node 24 or later,
  and excludes most existing Jest suites.

## Risks / Trade-offs

- [Jest changes the environment or reporter API in a minor release] → The peer range is
  `^30`. The scheduled CI job from route-aware-api-coverage task 9.1 also runs the Jest
  integration tests against the latest 30.x.
- [A crashed run leaves files in `.routecov/`] → The reporter clears the directory at
  the start of every run. Records are read only for test files of the current run.
- [Two Jest processes share one coverage directory] → Their route data would mix, as
  their source coverage already does. The docs state that each concurrent run needs
  its own coverage directory.
- [Flag-based detection misses a narrowing mechanism, such as `--testPathIgnorePatterns`
  on the command line or a custom sequencer's `shard`] → Such a run is reported as
  full. The docs list the options that make a run partial. The completion check still
  catches runs that stop early.
- [Sharded CI runs can never use the coverage-gap policies] → Documented. Combining
  shard reports is deferred (proposal).
- [The dual build doubles the code that can drift] → Both builds are compiled from the
  same sources. `check:package` loads every entry point through both `import()` and
  `require()` and compares their exports.

## Migration Plan

- Ship in a `0.x` minor release after route-aware-api-coverage. Vitest users see no
  change.
- Rollback for users: remove `testEnvironment` and the reporter, and Jest runs exactly
  as before.
