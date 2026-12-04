# Proposal: Jest integration

## Why

Many backend test suites run on Jest rather than Vitest. routecov's route inventory,
attribution, declared cases, reports and policies do not depend on the test runner, but
route-aware-api-coverage collects them only through a Vitest coverage provider. This
change lets a Jest coverage run produce the same route report and apply the same
policies. It follows the MVP, so it targets the final report and policies directly.

## What Changes

- **Jest integration:** two pieces that run alongside Jest's own coverage:
  - a test environment, `routecov/jest/environment`, which extends Jest's Node
    environment and gives each test file a route recorder;
  - a reporter, `routecov/jest/reporter`, which combines route data from every test
    file, writes the route report and summary, and evaluates policies.
- Jest's source coverage (Babel or V8) is left untouched. Jest has no pluggable coverage
  provider, so routecov runs beside it instead of wrapping it.
- Route data is collected only when Jest collects coverage (`--coverage` or
  `collectCoverage: true`), as with Vitest.
- **Full-run detection for Jest:** runs narrowed by a file pattern, `-t`, `--shard`,
  `--onlyChanged`, `--changedSince`, `--findRelatedTests`, `--onlyFailures`, a
  `--watch` rerun of changed files, or a `--bail` stop count as partial. Selecting
  projects with `--selectProjects` does not.
- **Configuration:** the reporter loads `routecov.config.*` with the same validation and
  policies as the Vitest integration.
- **Packaging:** CommonJS builds of the entry points that test code imports (`routecov`,
  `routecov/hapi`, `routecov/nestjs`), published through `require` export conditions
  alongside the ESM builds. ESM consumers are unaffected. Jest's default CommonJS mode
  cannot load ESM-only packages from test code, so without these builds Jest users could
  not attach an application.
- **Docs:** `docs/jest.md` with setup, projects, partial runs and limitations.

### Deferred to later changes

- Jest 29 and earlier.
- Combining route data from sharded Jest runs. Jest has no equivalent of Vitest's
  `--merge-reports`, so each shard writes a partial report.
- Test environments other than Node, such as jsdom or a project's custom environment.
- Other test runners, such as `node:test` and Mocha.

## Capabilities

### New Capabilities

- `jest-integration`: collect route data in a Jest coverage run through a test
  environment and a reporter, alongside Jest's own coverage, across workers, projects,
  watch mode and partial runs.

### Modified Capabilities

- None. The report and policy requirements in route-aware-api-coverage do not depend on
  the test runner, so they apply to Jest runs unchanged.

## Impact

- New entry points `routecov/jest/environment` and `routecov/jest/reporter` (ESM; Jest
  loads both with `import()`).
- Every entry point that test code imports gains a CommonJS build and type declarations
  for `require` resolution. This replaces the ESM-only packaging chosen in
  route-aware-api-coverage design D9.
- New optional peer dependencies: `jest` ^30 and `jest-environment-node` ^30.
- Users opt in by setting `testEnvironment` and adding the reporter. Removing both
  restores plain Jest behavior.
- Integration tests and CI gain a Jest 30 fixture suite.
