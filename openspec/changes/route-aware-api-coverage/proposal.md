# Proposal: Route-aware API coverage

## Why

Source coverage shows which lines ran, not whether tests exercised each API route
or its failure paths. A single successful request can run every line of a handler
without testing validation, authentication, authorization or tenant isolation.
Existing JavaScript endpoint-coverage tools mostly need an OpenAPI file, support one
framework, or run outside the test runner, and none supports Hapi or NestJS.

routecov adds route, response-outcome and declared-case coverage to the coverage run a
team already has, with no OpenAPI file and no hand-maintained route list. Teams that need
this today keep their own endpoint inventories, auth-posture checks and per-tier
summaries in their repositories; this change should let them replace those with generic
routecov features.

## What Changes

- **Route inventory:** read every route from the framework's runtime route table,
  including each route's auth posture (public, optional or protected), so a new route
  with no test still appears in the report.
- **Request attribution:** record each test request against the route the framework
  matched, with the final response status, including rejections by auth, guards and
  validation. Requests that match no route are reported separately.
- **Outcome classes:** group statuses per route (success, validation, unauthenticated,
  forbidden, not-found, server-error) and keep the raw status codes.
- **Declared test cases:** a test labels a request with a case name (e.g.
  `other-tenant`) through a request header, so routecov can report cases that status
  codes cannot reveal.
- **Vitest integration:** a custom coverage provider that wraps the project's existing
  `@vitest/coverage-v8` (default) or `@vitest/coverage-istanbul`, so one
  `vitest run --coverage` writes the usual source coverage reports plus a route report.
- **Framework adapters:** Hapi 20 and 21; NestJS 10 to 12 on the Express platform
  (Express 4 or 5).
- **Reports:** a terminal summary with optional per-label counts (e.g. tiers), and a
  versioned JSON report listing statuses, cases, auth posture and test files per route.
- **Opt-in policies:**
  - route exemptions that require a reason
  - expected outcome classes and cases per route
  - expected auth rejections on every protected route
  - a reasoned allowlist for public routes
  - failure on configuration that matches no route
  - a baseline check that fails when a new route has no test, updated only through
    `routecov baseline update`

### Deferred to later changes

- Express and Fastify adapters, including NestJS on Fastify.
- Collecting from a server running in a separate process (e.g. e2e against a container).
- Jest and other runners; Vitest browser mode.
- Web coverage. Undecided between backend routes exercised by web e2e tests and
  frontend page routes.
- HTML and Markdown reports; LCOV export for CI coverage services.
- OpenAPI import, schema or parameter coverage, response contract validation.
- A route coverage percentage threshold. The baseline check covers the regression case
  without encouraging tests written only to raise a number.

## Capabilities

### New Capabilities

- `route-inventory`: discover routes and their auth posture from framework route tables,
  and define route identity (application, method, template).
- `route-observation`: attribute requests to framework-matched routes, record final
  statuses and declared cases, classify outcomes, and count unmatched requests.
- `route-coverage-report`: the terminal summary, label grouping and versioned JSON
  report.
- `route-coverage-policy`: exemptions, expected outcomes and cases, auth posture checks,
  stale configuration, baseline checks, and when route results may fail a run.
- `vitest-integration`: run route coverage inside a Vitest coverage run by wrapping the
  V8 or Istanbul provider, including worker, project, watch-mode and shard handling.
- `hapi-adapter`: route discovery, auth posture and attribution for Hapi servers.
- `nestjs-adapter`: route discovery, auth posture and attribution for NestJS on Express.

### Modified Capabilities

- None. This is the first change; there are no existing specs.

## Impact

- New npm package `routecov` (unregistered on npm as of 2026-12-03) with entry points
  `routecov` (config helpers and the case header helper), `routecov/vitest/v8`,
  `routecov/vitest/istanbul`, `routecov/hapi`, `routecov/nestjs`, and a `routecov` CLI.
- Optional peer dependencies: `vitest` ^5.1, the matching `@vitest/coverage-v8` or
  `@vitest/coverage-istanbul` (each pins an exact Vitest version), `@hapi/hapi`
  ^20.2 || ^21, `@nestjs/core` ^10 || ^11 || ^12 with `@nestjs/platform-express`.
- Type declarations must work for TypeScript 4.7 consumers using
  `moduleResolution: "node"`, which ignores package `exports`.
- Users opt in by changing two Vitest coverage options and attaching their app in test
  setup. Removing those lines restores plain provider behavior.
- Framework adapters depend on framework internals (e.g. the Express router stack, Nest
  route metadata) and need compatibility tests on two majors each.
- This work is clean-room: it is built only from public framework and test-runner APIs.

## Success Criteria

- One `vitest run --coverage` writes the same source coverage as the base provider plus
  a route report.
- A route registered without any test appears as not exercised.
- Attribution uses the framework's matched route template, so overlapping templates
  such as `/users/{id}` and `/users/me` are never confused.
- Multiple workers, projects, watch-mode reruns and merged shards produce the same route
  totals as a single full run.
- With baseline checking on, adding an untested route fails CI with the route named.
- A Hapi and NestJS backend's integration suite runs with routecov and its policies on.
  Its report shows, per route, the auth posture, observed outcomes and declared cases
  (including other-tenant), and per-label counts.
