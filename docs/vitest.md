# Vitest

routecov runs as a Vitest custom coverage provider that wraps Vitest's own V8 or
Istanbul provider. One `vitest run --coverage` writes the usual source coverage reports
and routecov's route data. Source coverage is produced entirely by the wrapped provider,
so its reports and thresholds are the same as without routecov.

## Requirements

- Vitest 5, version 5.1 or later, on Node.js 22.12 or later.
- The base provider package for the chosen entry point, at the same version as `vitest`:

| Entry point | Base provider package |
| --- | --- |
| `routecov/vitest/v8` | `@vitest/coverage-v8` |
| `routecov/vitest/istanbul` | `@vitest/coverage-istanbul` |

When the base package is missing, the run fails with an error that names the package and
the version to install.

## Setup with V8

V8 is Vitest's default coverage provider and needs no code transform.

```sh
npm install --save-dev routecov @vitest/coverage-v8
```

```js
// vitest.config.js
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'custom',
      customProviderModule: 'routecov/vitest/v8',
      include: ['src/**'],
    },
  },
});
```

Run `vitest run --coverage`, or set `coverage.enabled: true`. Every other coverage option,
such as `include`, `reporter`, `reportsDirectory` and `thresholds`, is passed to the base
provider and behaves as it does with `provider: 'v8'`.

## Setup with Istanbul

```sh
npm install --save-dev routecov @vitest/coverage-istanbul
```

```js
// vitest.config.js
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'custom',
      customProviderModule: 'routecov/vitest/istanbul',
      include: ['src/**'],
    },
  },
});
```

As with `provider: 'istanbul'`, the Istanbul entry point does not work with
`experimental.viteModuleRunner: false`.

## Projects

Coverage options apply to the whole Vitest run, so they are set once in the root
configuration and every project records routes:

```js
// vitest.config.js
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'custom',
      customProviderModule: 'routecov/vitest/v8',
      include: ['src/**'],
    },
    projects: [
      { extends: true, test: { name: 'unit', include: ['test/unit/**/*.test.ts'] } },
      { extends: true, test: { name: 'integration', include: ['test/integration/**/*.test.ts'] } },
    ],
  },
});
```

Route data from all projects is combined into one report. An application attached in two
projects is listed once, with the requests from both.

## Route data

The route data is written to `routecov.json` in `coverage.reportsDirectory`, after the
base provider writes its reports. The file's format is provisional and will change before
the first release.

| Field | Contents |
| --- | --- |
| `run.full` | Whether the run covered every test file; see below |
| `run.configFile` | The [configuration file](configuration.md) the run loaded, or `null` when the project has none |
| `applications` | Each attached application and its adapter |
| `inventory` | Every route discovered in the attached applications, with its auth posture |
| `requests` | Request counts per route, status and declared cases, with the test files that sent them |
| `unmatched` | The number of requests that matched no route, and up to 20 examples |

Terms such as route identity, auth posture and declared cases are described in
[Concepts](concepts.md).

### Full and partial runs

Some route checks are only meaningful when every test ran, so the report records whether
the run was full. Vitest reports every command-line run as complete, so routecov compares
the test files that ran with the test files of the selected projects:

| Run | `run.full` |
| --- | --- |
| `vitest run --coverage` | `true` |
| `vitest run --coverage --project integration` | `true` |
| `vitest run --coverage users` (file filter) | `false` |
| `vitest run --coverage -t "reads a user"` | `false` |
| `vitest run --coverage --shard=1/2` | `false` |
| Merged shards that together ran every test file | `true` |
| A watch-mode rerun of some files | `false` |

## Sharded runs

Route data travels in Vitest's blob reports, so merged shards produce the same route data
as one unsharded run:

```sh
vitest run --coverage --shard=1/2 --reporter=blob
vitest run --coverage --shard=2/2 --reporter=blob
vitest --merge-reports --coverage
```

## Watch mode

A rerun test file replaces its earlier route data, so requests are never counted twice.
With Vitest's default `coverage.cleanOnRerun: true`, a rerun's report contains only the
rerun files, as its source coverage does.

## Errors

The run fails with exit code 1 when route data is incomplete. The error lists each problem
with the test files involved, and `routecov.json` is not written, so a stale report is
never left in place. Source coverage reports are still written. Route data is incomplete
when:

- An adapter cannot read an application's route table.
- A request declares an invalid case name.
- A test worker sends route data that cannot be read.

Errors from the base provider fail the run exactly as they would without routecov, and no
route data is written.

## Limitations

- Vitest browser mode is not supported. routecov records requests in Node.js test
  workers, so a configuration with a browser-mode project fails at startup. Browser-mode
  projects can run in a separate Vitest run.
- Requests are recorded only in the test workers. A server started in another process,
  such as a separately launched API, records nothing.
