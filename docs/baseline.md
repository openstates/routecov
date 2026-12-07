# Baseline

The baseline lists the routes a project already knows are not exercised. With baseline
checking on, a full run fails only when a route outside that list has no request, so a
new route without a test fails CI while existing gaps are paid down over time. It
replaces a route coverage percentage, which encourages tests written only to raise a
number.

## Enabling the check

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  baseline: { file: 'routecov.baseline.json', failOnNewUntested: true },
});
```

| Option | Default | Effect |
| --- | --- | --- |
| `baseline.file` | `routecov.baseline.json` | The baseline file, relative to the project root |
| `baseline.failOnNewUntested` | `false` | Fails a full run when a route is not exercised, not exempt and not in the baseline |

With `baseline: {}` or `failOnNewUntested: false`, routecov compares the run with the
baseline and reports the result without failing.

## Creating and updating the file

```sh
vitest run --coverage
routecov baseline update
```

`routecov baseline update` writes the baseline from the latest `routecov.json`: exactly the
routes that run discovered, did not exempt and did not exercise. It refuses a report from a
partial run, because routes covered by tests that did not run would be listed as gaps, and
leaves the baseline file unchanged. Test runs never change the baseline; commit the file
with the code.

The command runs in the project root. It reads `coverage/routecov.json` unless another
report is given with `--report <file>`, and writes the file named by `baseline.file` in
`routecov.config.*`, or `routecov.baseline.json` without one:

```sh
routecov baseline update --report reports/coverage/routecov.json
```

## File format

```json
{
  "schemaVersion": 1,
  "routes": [
    { "app": "api", "method": "GET", "template": "/reports/{id}" },
    { "app": "api", "method": "DELETE", "template": "/users/{id}" }
  ]
}
```

Each entry is a [route identity](concepts.md#route-identity). A file that is not valid JSON,
has another `schemaVersion` or has a malformed entry fails the run with an error naming the
problem.

## What the check reports

The baseline check runs only on full runs, like the other coverage-gap policies; a partial
run skips it and says so. On a full run:

| Situation | Result |
| --- | --- |
| A route is not exercised, not exempt and not in the baseline | A new untested route; fails the run when `failOnNewUntested` is on |
| A route in the baseline is still not exercised | A known gap; never fails the run |
| A route in the baseline is now exercised | Its entry can be removed; never fails the run |
| A route in the baseline is now exempt | Its entry can be removed; never fails the run |
| A route in the baseline is no longer discovered | Its entry can be removed; never fails the run |
| The baseline file does not exist | Fails the run when `failOnNewUntested` is on, with instructions to run `routecov baseline update` |

Removable entries do not fail the run, so a team can remove them when convenient, or by
running `routecov baseline update` after a full run.
