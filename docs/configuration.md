# Configuration

Route coverage options live in `routecov.config.*` in the project root, because Vitest's
coverage options have no place for options of a custom provider. Without a configuration
file, routecov reports route coverage and never fails a run.

routecov loads and validates this file at the start of every coverage run. Policy results
appear in `routecov.json` and the terminal summary, and a failing policy fails the run; see
[Reports](reports.md).

## The configuration file

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  outcomes: { conflict: [409] },
  labels: [{ name: 'tier-0', route: '* /v2/admin/**' }],
  exempt: [{ route: 'GET /health', reason: 'probed by the load balancer' }],
  expect: [
    { app: 'hapi', auth: 'protected', route: '* /**', outcomes: ['unauthenticated'] },
    { app: 'nest', auth: 'protected', route: '* /**', outcomes: ['forbidden'] },
    { auth: 'protected', route: '* /v2/organizations/**', cases: ['other-tenant'] },
  ],
  publicRoutes: { enforce: true, allow: [{ route: 'POST /login', reason: 'sign-in' }] },
  baseline: { file: 'routecov.baseline.json', failOnNewUntested: true },
  failOnUnmetExpectations: false,
  failOnStaleConfig: true,
  summaryLimit: 20,
});
```

- The file is named `routecov.config.ts`, `.mts`, `.js` or `.mjs`, and sits in the project
  root: Vitest's `root`, which defaults to the directory of the Vitest config file. A root
  with more than one of these files is an error.
- The configuration is the file's default export. `defineConfig()` returns it unchanged
  and gives TypeScript and editors its type.
- routecov loads the file with Vite's `runnerImport()`, which compiles TypeScript with
  Vite's built-in transform. The project's Vite config does not apply, so the file loads
  even when the project replaces that transform with its own plugin. For the same reason,
  the file and the modules it imports cannot use the project's path aliases, plugins or
  decorator metadata. Relative imports, including TypeScript files imported without an
  extension, work.
- Loading needs the `vite` package, which Vitest depends on.

A TypeScript configuration can import the project's own route classification and turn it
into labels, exemptions or expectations.

## Options

| Option | Default | Effect |
| --- | --- | --- |
| `outcomes` | `{}` | Outcome classes mapped to statuses, added to or overriding the [default mapping](concepts.md#outcome-classes) |
| `labels` | `[]` | Labels assigned to routes, counted separately in the summary |
| `exempt` | `[]` | Routes left out of every policy check, each with a reason |
| `expect` | `[]` | Outcome classes and declared cases that selected routes must produce |
| `publicRoutes.enforce` | `false` | Fails the run when a route that may answer without credentials matches no `allow` entry; see [Auth and cases](auth-and-cases.md) |
| `publicRoutes.allow` | `[]` | Routes allowed to answer without credentials, each with a reason |
| `baseline.file` | `routecov.baseline.json` | The baseline file, relative to the project root; see [Baseline](baseline.md) |
| `baseline.failOnNewUntested` | `false` | Fails a full run when a route is not exercised, not exempt and not in the baseline |
| `failOnUnmetExpectations` | `false` | Fails a full run when a route has expected outcomes or cases that were not observed |
| `failOnStaleConfig` | `false` | Fails a full run when an entry matches no discovered route |
| `summaryLimit` | `20` | The most routes the terminal summary lists in each section |

Every option that fails a run is off by default.

## Route selectors

Labels, exemptions, expectations and allowlist entries choose routes with a selector in
`route`, optionally narrowed by `app` and `auth`.

| Selector | Matches |
| --- | --- |
| `GET /users/{id}` | The `GET` route with exactly that template |
| `* /users/{id}` | Every method of that template, including a route that accepts every method |
| `* /admin/**` | Every route whose template starts with `/admin/`, but not `/admin` itself |
| `GET /**` | Every `GET` route |

- A selector is an uppercase method or `*`, a space, and a template starting with `/`. A
  selector without a method, such as `/users`, is an error.
- Templates are matched exactly as the framework stores them: `/users/{id}` for Hapi and
  `/users/:id` for Express. Braces, `*`, `:` and `?` are ordinary characters, so
  `GET /users/{id}` never matches `/users/42`.
- `**` is allowed only as the last segment, after `/`.
- `app` limits the entry to one application, and `auth` to routes with one
  [auth posture](concepts.md#auth-posture): `public`, `optional`, `protected` or `unknown`.

### Predicates

`route` can also be a function. It receives each discovered route's identity and auth
details, and returns whether the entry applies:

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  expect: [
    {
      route: (route) => route.auth.roles?.includes('admin') === true,
      outcomes: ['forbidden'],
    },
  ],
});
```

The route has `app`, `method`, `template` and `auth`, which holds `posture` and any
`strategies`, `scopes` and `roles` the adapter reads. `app` and `auth` on the entry still
apply. A predicate that throws, or returns something other than a boolean, fails the run
with an error naming the entry.

## Outcome classes

`outcomes` maps class names to statuses. A class can be new, such as `conflict`, or a
default class that takes another status:

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  outcomes: { conflict: [409], validation: [412] },
});
```

Class names use lowercase letters, digits and hyphens. A status can belong to only one
class across the whole option. Every status is still reported with its raw code.

## Labels

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  labels: [
    { name: 'tier-0', route: '* /v2/admin/**' },
    { name: 'tier-0', route: 'POST /v2/payments' },
    { name: 'billing', route: '* /v2/payments/**' },
  ],
});
```

- A route gets every label whose entry matches it, so it can have several. Several entries
  can assign the same label.
- When labels are configured, a route that matches none is counted under `unlabeled`. The
  name `unlabeled` is reserved.
- Exempt routes keep their labels, so label counts include them.

## Exemptions

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  exempt: [
    { route: 'GET /health', reason: 'probed by the load balancer' },
    { app: 'internal', route: '* /**', reason: 'tested by the platform team' },
  ],
});
```

An exempt route is listed separately with its reason and left out of every policy check:
expectations, the public route allowlist and the baseline. `reason` must be a non-empty
string. When several exemptions match a route, the first one's reason is reported.

## Expected outcomes and cases

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  expect: [
    { route: 'POST /admin/users', outcomes: ['success', 'validation', 'unauthenticated', 'forbidden'] },
    { auth: 'protected', route: '* /organizations/**', cases: ['other-tenant'] },
  ],
});
```

- `outcomes` lists outcome classes: default classes or classes defined in `outcomes`.
  `cases` lists [declared case](concepts.md#declared-cases) names. An entry needs at least
  one of them.
- A route's expectations combine every entry that matches it. An expected class is met
  when any request to the route returned a status in that class; an expected case is met
  when any request to the route declared it, whatever its status.
- Expected classes and cases that no request produced are reported as unmet for that
  route. With `failOnUnmetExpectations: true`, unmet expectations fail a full run.

[Auth and cases](auth-and-cases.md) shows expectations for authentication and tenant
isolation.

## Policies and partial runs

| Policy | Enabled by | Fails when | Runs on |
| --- | --- | --- | --- |
| Public routes | `publicRoutes.enforce` | A non-exempt route with posture `public`, `optional` or `unknown` matches no `allow` entry | Every run |
| Unmet expectations | `failOnUnmetExpectations` | A non-exempt route has unmet outcomes or cases | Full runs |
| Stale configuration | `failOnStaleConfig` | A label, exemption, expectation or allowlist entry matches no discovered route | Full runs |
| Baseline | `baseline.failOnNewUntested` | A route is not exercised, not exempt and not in the baseline, or the baseline file is missing | Full runs |

A run is full when every test file of the selected projects ran with no test name filter;
[Vitest](vitest.md#full-and-partial-runs) lists which runs count. A partial run may leave
out the tests and applications that cover a route, so the last three policies are
skipped and the run says so. The public-route policy depends only on the discovered routes,
so it runs every time.

Stale entries are listed in full runs even when `failOnStaleConfig` is off. An entry that
matches only exempt routes is not stale.

## Validation errors

The configuration is checked before any test runs. An invalid configuration fails the run
with every problem listed, each named by its location and selector:

```text
routecov: routecov.config.ts is not a valid configuration:
- exempt[0] (route "GET /health"): reason must be a non-empty string
```

Validation rejects:

- unknown options, including misspelled ones in entries
- exemptions and allowlist entries without a non-empty reason
- selectors that are not `METHOD /template` strings or functions
- `app` values that are not non-empty strings, and `auth` values that are not postures
- expected outcome classes that are neither default nor defined in `outcomes`
- case names that do not use lowercase letters, digits and hyphens
- a status mapped to two outcome classes, and statuses outside 100 to 599
