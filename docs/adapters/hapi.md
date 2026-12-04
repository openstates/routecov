# Hapi adapter

`routecov/hapi` records a Hapi server's routes, their auth posture, and the responses
tests receive from them. It works with `server.inject` and with requests sent to a
listening server, as long as the server runs in the test worker.

## Requirements

- `@hapi/hapi` 20.2 or later 20.x, or 21.
- A routecov coverage run; see [Vitest](../vitest.md). Without one, attaching does
  nothing, so the same test setup works in runs without coverage.

## Attaching a server

Call `attachHapi()` wherever tests build the server, typically a shared test helper:

```js
import { attachHapi } from 'routecov/hapi';
import { createServer } from '../../src/server.js';

// Builds the application's server for one test file and attaches it to routecov.
// Without a routecov coverage run, attachHapi() does nothing.
export async function createTestServer() {
  const server = await createServer();
  attachHapi(server, { name: 'api' });
  await server.initialize();
  return server;
}
```

| Option | Default | Description |
| --- | --- | --- |
| `name` | `default` | Application name used in route identities. Give each attached application its own name. |

- A server can be attached before or after its routes are registered, and before or
  after `server.initialize()` or `server.start()`.
- Attaching the same server again with the same name changes nothing. Attaching it under
  a second name fails, because each response would be counted twice.

## Routes

The inventory is read from `server.table()` at the end of each test file, so routes
added after attaching are included.

- Templates keep Hapi's syntax, such as `/users/{id}` and `/files/{path*}`.
- Plugin route prefixes are part of the template: a route `/users` in a plugin
  registered with prefix `/v1` is `/v1/users`.
- A route registered with several methods is listed once per method. A route with
  method `*` is listed once, with method `*`.

## Auth posture

Posture comes from the route's effective auth settings, as returned by
`server.auth.lookup()`. These include the server's default strategy, even for routes
added before `server.auth.default()` was called.

| Effective auth | Posture |
| --- | --- |
| `auth: false`, or no auth and no default strategy | `public` |
| Mode `optional` or `try` | `optional` |
| Mode `required` | `protected` |
| Settings that cannot be read | `unknown` |

Strategies and scopes are recorded with the posture. Scopes keep Hapi's prefixes:
`+staff` for a required scope and `!guest` for a forbidden one. When a route has several
access rules, the scopes of all rules are listed.

## Responses

Each response is recorded against the route Hapi matched, with the status the client
received. That includes responses produced before or instead of the handler:

- 401 from authentication and 403 from a missing scope;
- 400 from route validation;
- errors thrown or returned by handlers, including Boom errors.

A HEAD request is recorded against the GET route that served it, as Hapi matches it.

Requests are recorded as unmatched, with their method, path without the query string,
and status, when:

- no route matches and Hapi responds with its built-in 404;
- the response is sent before routing, for example by an `onRequest` extension that
  takes over the request.

When Hapi detects that a client disconnected before its response was sent, it reports
no status, so the request is not recorded. A response that Hapi sends before it notices
the disconnect is recorded with its status.

## Declared cases

Tests declare cases with the `x-routecov-case` header, most simply through `caseHeader()`
from `routecov`:

```js
import { caseHeader } from 'routecov';

await server.inject({ url: '/users/7', headers: { ...token, ...caseHeader('other-tenant') } });
```

The case is recorded with the status of that response. See [Concepts](../concepts.md)
for case names and how they differ from statuses.

## Errors

| Error | Cause |
| --- | --- |
| `attachHapi() needs a Hapi server` | The value passed is not a Hapi server. |
| `the Hapi adapter supports @hapi/hapi ^20.2.0 and ^21.0.0` | The server comes from another Hapi version; the message names it. |
| `this Hapi server is already attached as application "…"` | The server was attached under two names. |
| `route discovery failed in the hapi adapter for application "…"` | `server.table()` failed at the end of a test file. The run fails and no route data is written. |
| `Invalid case name "…"` | A request declared a case name that is not lowercase letters, digits and hyphens. The run fails with the test file named. |
