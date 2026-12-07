# Reports

After each coverage run, routecov writes `routecov.json`, prints a summary, and applies the
route policies enabled in the [configuration](configuration.md). Terms such as route
identity, auth posture, outcome class and declared case are described in
[Concepts](concepts.md).

## routecov.json

The report is written to `coverage.reportsDirectory`, next to the source coverage reports,
after the base provider writes them. A report from an earlier run is removed first, so a
run that cannot produce a report never leaves a stale one in place.

The format is described by a JSON Schema (draft 2020-12) in the package, at
`schema/report.schema.json`, also exported as `routecov/report.schema.json`.

### Versioning and determinism

- `schemaVersion` is `1`. A change that breaks readers of the format increments it.
- Every list has a fixed order, described with each field below. Two runs that record the
  same requests produce the same report apart from `run`.
- Routes are ordered by application, then template, then method.

### Counts

Each discovered route is counted in exactly one of `exercised`, `notExercised` and
`exempt`, so the three always add up to `discovered`. An exempt route is counted as exempt
whether or not tests exercised it.

### Top level

| Field | Contents |
| --- | --- |
| `schemaVersion` | The format version, `1` |
| `run` | Metadata about the run; the only part of the report that differs between runs with the same requests |
| `totals` | Route counts and the request count across every application |
| `applications` | Each attached application, ordered by name |
| `routes` | Every discovered route with what the run recorded for it |
| `unmatched` | Requests that matched no discovered route |
| `policies` | The results of every route policy |

### run

| Field | Contents |
| --- | --- |
| `run.full` | Whether every test file of the selected projects ran with no test name filter; [Vitest](vitest.md#full-and-partial-runs) lists which runs count as full |
| `run.configFile` | The [configuration file](configuration.md) the run loaded, relative to the project root, or `null` when the project has none |

### totals

| Field | Contents |
| --- | --- |
| `totals.discovered` | Every discovered route |
| `totals.exercised` | Routes that are not exempt and received at least one request |
| `totals.notExercised` | Routes that are not exempt and received no request |
| `totals.exempt` | Exempt routes, exercised or not |
| `totals.requests` | Requests recorded against discovered routes; unmatched requests are counted in `unmatched.total` instead |

### applications

| Field | Contents |
| --- | --- |
| `applications[].app` | The application name given when it was attached |
| `applications[].adapters` | The adapters that attached it, such as `hapi` or `nestjs`, ordered by name |
| `applications[].routes` | The application's route counts |
| `applications[].routes.discovered` | Every route discovered in the application |
| `applications[].routes.exercised` | Its routes that are not exempt and received a request |
| `applications[].routes.notExercised` | Its routes that are not exempt and received no request |
| `applications[].routes.exempt` | Its exempt routes |
| `applications[].labels` | Counts per [label](configuration.md#labels) of the application's routes, ordered by label name; empty when no labels are configured. Routes that match no label are counted under `unlabeled` |
| `applications[].labels[].name` | The label name |
| `applications[].labels[].routes` | Route counts for the application's routes with this label |
| `applications[].labels[].routes.discovered` | Routes with the label |
| `applications[].labels[].routes.exercised` | Routes with the label that are not exempt and received a request |
| `applications[].labels[].routes.notExercised` | Routes with the label that are not exempt and received no request |
| `applications[].labels[].routes.exempt` | Exempt routes with the label |

A route with two labels is counted under both, so label counts can add up to more than the
application's counts.

### routes

| Field | Contents |
| --- | --- |
| `routes[].app` | The application the route belongs to |
| `routes[].method` | The HTTP method, in uppercase |
| `routes[].template` | The path template as the framework declares it, such as `/users/{id}` or `/users/:id` |
| `routes[].auth` | The route's auth details, read by its adapter |
| `routes[].auth.posture` | `public`, `optional`, `protected` or `unknown` |
| `routes[].auth.strategies` | Auth strategies, when the framework names them, ordered by name |
| `routes[].auth.scopes` | Required scopes, when the framework declares them, ordered by name |
| `routes[].auth.roles` | Required roles, when the framework declares them, ordered by name |
| `routes[].labels` | The route's labels in configuration order, `["unlabeled"]` when labels are configured and none match, or empty when no labels are configured |
| `routes[].exercised` | Whether any request reached the route, including for an exempt route |
| `routes[].requests` | The number of requests the route received |
| `routes[].statuses` | Request counts per response status, ordered by status |
| `routes[].statuses[].status` | The response status |
| `routes[].statuses[].outcome` | The status's [outcome class](configuration.md#outcome-classes) |
| `routes[].statuses[].count` | Requests that received the status |
| `routes[].cases` | Request counts per [declared case](auth-and-cases.md#declared-cases) and status, ordered by case name, then status |
| `routes[].cases[].name` | The case name |
| `routes[].cases[].status` | The response status of the requests that declared the case |
| `routes[].cases[].count` | Requests that declared the case and received the status |
| `routes[].testFiles` | The test files that sent requests to the route, as Vitest names them, ordered by path |
| `routes[].expected` | The outcome classes and cases that [expectations](configuration.md#expected-outcomes-and-cases) require of the route; empty for an exempt route |
| `routes[].expected.outcomes` | Required outcome classes |
| `routes[].expected.cases` | Required case names |
| `routes[].unmet` | The expected outcome classes and cases that no request produced |
| `routes[].unmet.outcomes` | Outcome classes no request received |
| `routes[].unmet.cases` | Case names no request declared |
| `routes[].exemptReason` | The reason of the first matching [exemption](configuration.md#exemptions), or `null` |
| `routes[].publicReason` | The reason of the first matching [public route allowlist](auth-and-cases.md#public-route-allowlist) entry, or `null` |

### unmatched

| Field | Contents |
| --- | --- |
| `unmatched.total` | Every request that matched no route |
| `unmatched.examples` | Up to 20 examples, one per distinct application, method, path and status, ordered by application, path, method and status; the first 20 in that order are kept |
| `unmatched.examples[].app` | The application that received the request |
| `unmatched.examples[].method` | The HTTP method |
| `unmatched.examples[].path` | The request path |
| `unmatched.examples[].status` | The response status |
| `unmatched.examples[].count` | Requests with this application, method, path and status |
| `unmatched.examples[].testFiles` | The test files that sent them, ordered by path |

### policies

Each policy's section is present whether or not the policy is enabled; `enforced` says
whether it can fail the run. [Policies and partial runs](configuration.md#policies-and-partial-runs)
describes when each policy runs.

| Field | Contents |
| --- | --- |
| `policies.failures` | Every policy failure of the run; the run fails when this list is not empty |
| `policies.failures[].policy` | `public-routes`, `unmet-expectations`, `stale-config` or `baseline` |
| `policies.failures[].message` | The failure, naming the route or configuration entry |
| `policies.skipped` | Enabled policies that a partial run skipped: `baseline`, `unmet-expectations` and `stale-config` run on full runs only |
| `policies.publicRoutes` | The public route check, which runs on every run |
| `policies.publicRoutes.enforced` | The value of `publicRoutes.enforce` |
| `policies.publicRoutes.notAllowlisted` | Routes that are not exempt, have posture `public`, `optional` or `unknown`, and match no allowlist entry |
| `policies.publicRoutes.notAllowlisted[].app` | The route's application |
| `policies.publicRoutes.notAllowlisted[].method` | The route's method |
| `policies.publicRoutes.notAllowlisted[].template` | The route's template |
| `policies.publicRoutes.notAllowlisted[].posture` | The route's auth posture |
| `policies.unmetExpectations` | Routes whose expectations are not met |
| `policies.unmetExpectations.enforced` | The value of `failOnUnmetExpectations` |
| `policies.unmetExpectations.routes` | Routes with unmet outcome classes or cases; `routes[].unmet` lists what is missing |
| `policies.unmetExpectations.routes[].app` | The route's application |
| `policies.unmetExpectations.routes[].method` | The route's method |
| `policies.unmetExpectations.routes[].template` | The route's template |
| `policies.staleConfig` | Configuration entries that match no discovered route |
| `policies.staleConfig.enforced` | The value of `failOnStaleConfig` |
| `policies.staleConfig.entries` | Stale entries, named by location and selector such as `exempt[0] (route "GET /health")`; `null` on a partial run, which does not check |
| `policies.baseline` | The comparison with the [baseline file](baseline.md); `null` when no baseline is configured, and on a partial run |
| `policies.baseline.file` | The baseline file, relative to the project root |
| `policies.baseline.enforced` | The value of `baseline.failOnNewUntested` |
| `policies.baseline.missing` | Whether the baseline file does not exist |
| `policies.baseline.newUntested` | Routes that are not exercised, not exempt and not in the baseline |
| `policies.baseline.newUntested[].app` | The route's application |
| `policies.baseline.newUntested[].method` | The route's method |
| `policies.baseline.newUntested[].template` | The route's template |
| `policies.baseline.removable` | Baseline entries that no longer describe a gap, ordered as routes are |
| `policies.baseline.removable[].app` | The entry's application |
| `policies.baseline.removable[].method` | The entry's method |
| `policies.baseline.removable[].template` | The entry's template |
| `policies.baseline.removable[].reason` | `exercised`, `exempt` or `not-discovered` |

## Terminal summary

The summary is printed after Vitest's test results, once `routecov.json` is written:

```text
Route coverage: 7 discovered, 6 exercised, 1 not exercised, 0 exempt
  api: 7 discovered, 6 exercised, 1 not exercised, 0 exempt

Routes not exercised (1):
  api GET /v1/reports

Routes that returned a 5xx status (1):
  api GET /crash: 500 (1 request)

Public routes not allowlisted (2):
  api GET /crash: posture public
  api GET /health: posture public

Unmatched requests (1 request):
  api GET /missing: 404 (1 request)
```

Sections appear in this order, and a section with nothing to list is left out. Each list
shows at most `summaryLimit` entries (default 20), followed by `and N more in routecov.json`.

| Section | Contents |
| --- | --- |
| Route coverage | Totals, then counts per application, then counts per label under each application when labels are configured |
| Partial run | Printed for a partial run: routes listed as not exercised may be covered by tests that did not run. Names the enabled policies the run skipped |
| No requests were recorded | Printed for a full run with no requests at all, which usually means the server runs in another process; see [Limitations](vitest.md#limitations) |
| Routes not exercised | Routes that are not exempt and received no request |
| Routes with unmet expectations | Each route with the outcome classes and cases it is missing |
| Routes that returned a 5xx status | Each route with its 5xx statuses and their request counts |
| Public routes not allowlisted | Each route with its auth posture |
| Stale configuration entries | Entries that match no discovered route, on full runs |
| Baseline entries that can be removed | Each entry with its reason: now exercised, now exempt or no longer discovered |
| Unmatched requests | The total, then each example with its status and request count |

When no route was discovered, the summary is a single line saying that no test attached an
application, with the functions that attach one.

The summary describes what requests reached; it never calls a route tested, secure or
authorized. See [Exercised, not tested](concepts.md#exercised-not-tested).

## Exit status

routecov sets the exit code to 1, without changing anything the base provider reports, in
these cases:

| Situation | routecov.json | Summary | Error |
| --- | --- | --- | --- |
| A policy fails | Written, with the failures in `policies.failures` | Printed | `routecov: route policies failed:` followed by each failure as `- <policy>: <message>` |
| Route data is incomplete | Not written | Not printed | Each problem, with the test files involved; see [Errors](vitest.md#errors) |
| Policies cannot be evaluated, because a route predicate threw or returned a non-boolean, or the baseline file cannot be read | Not written | Not printed | `routecov: route policies could not be evaluated` followed by the cause |

Source coverage thresholds are checked by the base provider as without routecov. A
threshold failure does not change the route report, and a policy failure does not change
source coverage reports or threshold results. When both fail, both are reported.
