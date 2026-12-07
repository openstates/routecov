# Concepts

routecov measures API route coverage: which routes a test run sent requests to, which
response statuses they returned, and which test cases the tests declared. It runs inside
the test runner's coverage run and reports routes separately from source coverage, so
route results never change source coverage totals or thresholds.

## Route identity

A route is identified by three values:

| Part | Meaning | Example |
| --- | --- | --- |
| Application name | The name given when an application is attached; `default` when none is given | `nest` |
| Method | The HTTP method in uppercase, or `*` for a route that accepts every method | `GET` |
| Template | The path template exactly as the framework stores it | `/users/{id}` (Hapi), `/v2/users/:id` (Express) |

Templates are never rewritten between framework syntaxes, so the report shows the same
path a developer sees in the route definition. Two applications attached with different
names can register the same template; they are separate routes.

Requests are attributed to the route the framework matched, never by matching the
request URL against templates. A request to `/users/me` counts only against the route the
framework selected, even when `/users/{id}` would also match the URL.

## Route inventory

The inventory is the set of routes coverage is measured against. Adapters read it from
each attached application's runtime route table, so routes without any test are still
listed. The inventory is the union of every attached instance across all test files and
workers: a route registered only while a feature flag is on is listed once.

A run fails when an adapter cannot read its route table, instead of reporting a partial
inventory as complete.

## Auth posture

Each route carries an auth posture, read by its adapter from the framework's auth
configuration:

| Posture | Meaning |
| --- | --- |
| `public` | The route requires no authentication. |
| `optional` | The route accepts but does not require credentials. |
| `protected` | The route requires authentication. |
| `unknown` | The adapter cannot determine the route's auth configuration. |

Routes also carry any strategies, scopes or roles the adapter can read. These details
describe a route but are not part of its identity.

`unknown` is never treated as `public`. When instances of one application disagree about
a route's auth configuration, the route's posture is `unknown`, so a report never shows a
posture that one instance contradicts.

## Exercised, not tested

A route is **exercised** when at least one request to it was recorded. Exercised means a
response was observed; it does not mean authorization, tenant isolation or business
rules were verified. Reports say "exercised" for this reason, and only report expected
outcomes as observed or unmet outcome classes.

Outcome classes and declared cases make coverage more specific than "exercised", but
the tests' own assertions remain the only proof that a response was correct.

## Outcome classes

Every recorded status is reported with its raw status code and an outcome class. The
default mapping is:

| Status | Outcome class |
| --- | --- |
| 2xx | `success` |
| 3xx | `redirect` |
| 400, 422 | `validation` |
| 401 | `unauthenticated` |
| 403 | `forbidden` |
| 404 | `not-found` |
| 5xx | `server-error` |
| Any other status | `other` |

The `outcomes` option in [`routecov.config.*`](configuration.md#outcome-classes) maps
class names to statuses, either adding classes (`conflict: [409]`) or moving a status to
another class. A status can belong to only one class. The status recorded is the one sent
to the client, including responses from authentication, validation and error handling
that run before or instead of the route handler.

## Declared cases

Status codes never imply a test case: a 404 can mean a missing record or a tenant
boundary. Tests declare cases instead, with the `x-routecov-case` request header:

```ts
import { caseHeader } from 'routecov';

await fetch(url, { headers: { ...caseHeader('other-tenant') } });
// sends x-routecov-case: other-tenant
```

- Several cases are comma-separated: `caseHeader('other-tenant', 'expired-token')`.
- Case names use lowercase letters, digits and hyphens, starting with a letter or digit.
  A request that declares an invalid name fails the run with an error naming the case
  and the test file.
- Each case is recorded with the route and status, so the report can show
  `other-tenant → 404`.
- A header works for in-process injection, real sockets and proxies that forward
  headers. A request that passes through a proxy route in one attached application to a
  route in another records the case on both routes.

## Unmatched requests

A request that matches no route is **unmatched**. It is counted and reported with its
method, path and status, and never attributed to a route. Unmatched requests include
responses from a framework's built-in not-found handling, and requests to routes outside
the inventory, such as routes inside a mounted Express router.

The report keeps up to 20 distinct unmatched examples and always counts every unmatched
request.
