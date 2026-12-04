# Tasks

Start after route-aware-api-coverage task groups 5–8 are complete, so the Jest
integration targets the real adapters, the final report and the policies.

## 1. Verify design assumptions

- [ ] 1.1 Add `compat/jest` with a Jest 30 fixture that reproduces the design's verified
  behavior: an ESM environment and reporter, a CommonJS test requiring an ESM-only
  package, recorder visibility through a registered symbol, `teardown()` finishing
  before `onTestFileResult`, and errors from `teardown()`, `onRunStart` and
  `getLastError()`; verify each "Verified Jest behavior" item in design.md on Node
  22.12, 24 and 26 against the latest Jest 30.
- [ ] 1.2 Spike watch mode and worker state in the same fixture: rerun one test file
  through Jest's watch API, and run several test files in one worker; verify that each
  rerun gets new reporter instances and that environment module state persists across
  test files in a worker.
- [ ] 1.3 Verify native `import()` of `routecov.config.ts` and `.mts` on Node 22.12, on
  the first Node 22 release that strips types without a flag, and on 24 and 26; verify
  `.js`, `.mjs` and `.cjs` load on all of them.
- [ ] 1.4 Checkpoint: update design.md with the versions and findings from 1.1–1.3, and
  revise any decision they contradict before starting group 2.

## 2. CommonJS builds

- [ ] 2.1 Add the CommonJS build in `dist/cjs/` for `routecov`, `routecov/hapi` and
  `routecov/nestjs`, with a `"type": "commonjs"` marker, its own declarations, and
  `require` export conditions with `types`; verify `npm run check:package` loads each
  entry point through `import()` and `require()` with the same export names, and
  type-checks a CommonJS consumer fixture with `node16` resolution and the existing
  TypeScript 4.7 `node` fixture.
- [ ] 2.2 Make the adapters' per-application attach markers registered symbols and
  remove `instanceof` checks that would cross builds; verify a test that attaches one
  application through the ESM and CommonJS builds records each request once.
- [ ] 2.3 Update the packaging constraint in `openspec/config.yaml` (ESM with CommonJS
  builds for entry points used by test code); verify `openspec validate --strict`
  passes.

## 3. Shared run finishing

- [ ] 3.1 Move the Vitest provider's reporting step (route report, summary, policies,
  exit status) into a runner-neutral core module that takes suites, failures and a run
  shape; verify the existing Vitest unit and integration suites pass unchanged.
- [ ] 3.2 Let recorder installation target a given global object; verify a unit test
  that installs the recorder on a `vm` context's global, records through code running
  in that context, and drains it.

## 4. Jest environment and reporter

- [ ] 4.1 Implement `routecov/jest/environment` per design D2–D4: create the recorder
  when coverage is collected, drain and write the record in `teardown()`, remember
  written fingerprints per worker, throw drain errors, and fail `setup()` when the
  reporter is missing; verify unit tests with fake configs and a `vm` context.
- [ ] 4.2 Implement `routecov/jest/reporter` per design D3–D5: clear the record
  directory in `onRunStart`, read and delete records in `onTestFileResult`, report
  missing records and test files that failed to run, call the shared pipeline in
  `onRunComplete` without throwing, and return errors from `getLastError()`; verify
  unit tests with fake test results.
- [ ] 4.3 Implement full-run detection per design D6; verify unit tests for each
  narrowing option, a watch rerun, `--bail`, and `--selectProjects`.
- [ ] 4.4 Load and validate `routecov.config.*` in `onRunStart` per design D7; verify
  unit tests for each supported extension and for a validation error.
- [ ] 4.5 Add the `routecov/jest/environment` and `routecov/jest/reporter` entry points
  and the optional peers `jest` and `jest-environment-node` (`^30`); verify
  `npm run check:package` and that a missing `jest-environment-node` fails with an error
  naming the package and the version to install.

## 5. Jest integration tests and docs

- [ ] 5.1 Add `test/fixtures/jest-app` (CommonJS, two Jest projects, the fake adapter
  from `vitest-app`) and run it with the Babel and the V8 coverage provider; verify
  source coverage reports are byte-identical to a plain Jest run apart from timestamps,
  source threshold failures behave the same, and the route report is written.
- [ ] 5.2 Add integration tests for workers, `--runInBand` and two projects; verify the
  route data is equal across them and one report combines both projects.
- [ ] 5.3 Add integration tests for partial runs; verify a file pattern, `-t`,
  `--shard=1/2`, `--onlyChanged` and a `--bail` stop are partial, and
  `--selectProjects integration` is full.
- [ ] 5.4 Add integration tests for errors; verify a throwing discovery callback, a
  `@jest-environment` docblock override, a missing reporter, an invalid configuration
  and an unreadable record each fail as the spec states, and a run without `--coverage`
  writes no route report.
- [ ] 5.5 Add an integration test for a watch-mode rerun; verify the rerun's report
  lists only the rerun file's requests and counts as partial.
- [ ] 5.6 Add an integration test that runs ESM test files with
  `--experimental-vm-modules` on Node 24 and 26; verify the route data equals the
  CommonJS run.
- [ ] 5.7 Run the Hapi and NestJS adapter fixture suites under Jest through the
  CommonJS build, on Hapi 20 and 21 and on NestJS 10 and 12; verify prefixes,
  parameters, overlapping templates, auth and validation rejections and unmatched
  requests match the Vitest results.
- [ ] 5.8 Run one shared set of fixture tests under Vitest and under Jest; verify both
  route reports are equal apart from run metadata.
- [ ] 5.9 Write `docs/jest.md` (requirements, setup, projects, full and partial runs,
  errors, limitations including shards and concurrent runs) and link it from the
  README; verify the documented config is the one used by `test/fixtures/jest-app`.

## Workflow follow-up

- Archive the change after review, once route-aware-api-coverage is archived.
