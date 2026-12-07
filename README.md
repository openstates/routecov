# routecov

routecov reports which API routes a test run exercised, and which response outcomes and
declared test cases each route produced. It runs inside the test runner's coverage run,
next to the V8 or Istanbul source coverage the run already collects.

> **Status:** pre-release. The package does not yet record or report routes. The design
> and work plan are in [`openspec/`](openspec/).

## Planned scope

- Vitest 5 integration that wraps `@vitest/coverage-v8` or `@vitest/coverage-istanbul`.
- Adapters for Hapi 20 and 21, and NestJS 10 to 12 on Express.
- A terminal summary and a versioned JSON report, with opt-in policies such as failing
  when a new route has no test.

See [`openspec/changes/route-aware-api-coverage/proposal.md`](openspec/changes/route-aware-api-coverage/proposal.md)
for the full scope.

## Development

Requires Node.js 22.12 or later.

```sh
npm install
npm ci --prefix test/stacks/nest-10   # NestJS 10 on Express 4, for the nest-10 test project
npm run lint
npm run typecheck
npm test
npm run check:package   # packs the package and checks it as a consumer would
```

The projects under `compat/` check the framework and test-runner behavior that the design
relies on, using pinned versions:

| Project | Checks |
| --- | --- |
| `compat/vitest` | Vitest 5 coverage-provider pipeline, run shapes and config loading |
| `compat/hapi` | Hapi 20 and 21 route table, response event and auth lookup |
| `compat/nest-10` | NestJS 10 on Express 4, using the checks in `compat/nest-shared` |
| `compat/nest-12` | NestJS 12 on Express 5, using the checks in `compat/nest-shared` |

Each project has its own dependencies; run `npm ci && npm test` inside it.

## Provenance

routecov is a clean-room implementation. It is written from public framework and
test-runner APIs and the specifications in `openspec/`, and contains no code from
proprietary codebases.

## License

Licensed under the [Apache License, Version 2.0](LICENSE).
