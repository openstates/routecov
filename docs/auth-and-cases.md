# Auth and cases

A request reaching a route proves only that the route answered. This page shows how to
check that routes which should reject callers were tested doing so, that public routes are
public on purpose, and that tests covered cases a status code cannot show, such as another
tenant's data.

## Auth posture

Each discovered route has an [auth posture](concepts.md#auth-posture) read by its adapter
from the framework's auth configuration: `public`, `optional`, `protected` or `unknown`.
The adapters describe how they read it:

- [Hapi](adapters/hapi.md#auth-posture): the route's effective auth settings, including the
  server's default strategy.
- [NestJS](adapters/nestjs.md#auth-posture): guards, plus the metadata keys and
  `globalAuth` option given to `attachNest()`.

`unknown` means the adapter could not tell, and is never treated as `public`.

## Public route allowlist

With `publicRoutes.enforce`, every route that may answer without credentials must be
listed with a reason:

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  publicRoutes: {
    enforce: true,
    allow: [
      { route: 'POST /login', reason: 'sign-in' },
      { route: 'GET /v2/docs/**', reason: 'public API documentation' },
      { app: 'nest', route: 'GET /legacy/status', reason: 'status page served by Express' },
    ],
  },
});
```

- Routes with posture `public`, `optional` or `unknown` need an entry. Exempt routes do not.
- A route that needs an entry and matches none fails the run, named with its posture. For
  posture `unknown` the error says the route's auth posture could not be determined, so a
  route the adapter cannot read is reviewed rather than assumed safe.
- An allowlisted route is reported as public with the entry's reason. When several entries
  match, the first one's reason is reported.
- The check depends only on the discovered routes, so it runs on full and partial runs
  alike.

Without `enforce`, routes that need an entry are still reported, and the run does not fail.

## Expected auth rejections per application

routecov never assumes which status means "not signed in": frameworks differ. Hapi rejects
a missing credential with 401, while a NestJS guard that returns `false` rejects it with
403. Expectations are therefore written per application, with `app` and `auth` selectors:

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  expect: [
    { app: 'hapi', auth: 'protected', route: '* /**', outcomes: ['unauthenticated'] },
    { app: 'nest', auth: 'protected', route: '* /**', outcomes: ['forbidden'] },
  ],
  failOnUnmetExpectations: true,
});
```

A protected `nest` route that returned 403 meets its expectation; a protected `hapi` route
that never returned 401 has `unauthenticated` unmet. Roles that the adapter reads can select
routes too:

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  expect: [
    {
      app: 'nest',
      route: (route) => route.auth.roles?.includes('admin') === true,
      outcomes: ['forbidden'],
      cases: ['non-admin'],
    },
  ],
});
```

## Declared cases

Status codes cannot show which case a test covered: a 404 can mean a missing record or a
tenant boundary. Tests declare cases with the `x-routecov-case` header, which `caseHeader()`
builds:

```ts
import { caseHeader } from 'routecov';

const response = await fetch(`${url}/v2/organizations/${otherOrganizationId}/invoices`, {
  headers: { authorization: `Bearer ${token}`, ...caseHeader('other-tenant') },
});
expect(response.status).toBe(404);
```

[Concepts](concepts.md#declared-cases) describes the header and case names. To require a
case, list it in an expectation:

```ts
// routecov.config.ts
import { defineConfig } from 'routecov';

export default defineConfig({
  expect: [{ auth: 'protected', route: '* /v2/organizations/**', cases: ['other-tenant'] }],
  failOnUnmetExpectations: true,
});
```

Every protected route under `/v2/organizations/` then needs at least one request that
declares `other-tenant`, with any status. The test's own assertions remain the proof that
the response was correct; routecov reports only that the case was exercised.
