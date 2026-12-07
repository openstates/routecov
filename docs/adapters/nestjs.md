# NestJS adapter

`routecov/nestjs` records a NestJS application's routes, their auth posture, and the
responses tests receive from them. It records requests sent to the application's HTTP
server, such as `fetch` after `listen(0)`, as long as the application runs in the test
worker.

## Requirements

- `@nestjs/core` 10, 11 or 12 on the Express platform (`@nestjs/platform-express`), with
  Express 4 or 5. routecov's tests cover NestJS 10 on Express 4 and NestJS 12 on Express 5.
  The Fastify platform is not supported.
- One copy of `@nestjs/core`, shared by the application and routecov. routecov reads
  Nest's route metadata through it.
- A routecov coverage run; see [Vitest](../vitest.md). Without one, attaching does
  nothing, so the same test setup works in runs without coverage.

## Attaching an application

Call `attachNest()` wherever tests create the application, typically a shared test
helper, right after `createNestApplication()`:

```ts
import { Test } from '@nestjs/testing';
import { attachNest } from 'routecov/nestjs';
import { AppModule, configureApp } from '../../src/app.module.js';

// Starts the application for one test file, attached to routecov before it initializes.
// Without a routecov coverage run, attachNest() does nothing.
export async function startTestApp() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  attachNest(app, { name: 'api', authKeys: ['roles'], publicKeys: ['isPublic'], globalAuth: true });
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  return { app, url: await app.getUrl() };
}
```

| Option | Default | Description |
| --- | --- | --- |
| `name` | `default` | Application name used in route identities. Give each attached application its own name. |
| `authKeys` | `[]` | Metadata keys, such as `roles`, that mark a handler or controller as protected. String values are reported as roles. |
| `publicKeys` | `[]` | Metadata keys, such as `isPublic`, that mark a handler or controller as public when their value is truthy. |
| `globalAuth` | `false` | Set when a global guard, such as one provided as `APP_GUARD`, protects every route without a public key. |

- Attach before the application is initialized, that is, before `app.init()` or
  `app.listen()`. routecov observes responses with middleware, which only sees matched
  requests when it is added before Nest registers its routes.
- Attach before adding other middleware or routes to the application or its Express
  instance. A request that earlier middleware or an earlier route answers never reaches
  routecov's middleware.
- Attaching the same application again with the same name changes nothing, even after it
  is initialized. Attaching it under a second name fails, because each response would be
  counted twice.

## Routes

The inventory is read from the Express application's router at the end of each test file.
An application that was never initialized has no routes.

- Templates keep Express syntax, such as `/users/:id`. NestJS 12 converts wildcards for
  Express 5, so `@Get('files/*')` is `/files/{*path}` there and `/files/*` on NestJS 10.
- Templates are the full paths Nest registers, with the global prefix, URI versions and
  `RouterModule` paths: `@Controller({ path: 'users', version: '2' })` with global prefix
  `api` and a `@Get(':id')` handler is `/api/v2/users/:id`. Routes excluded from the
  global prefix keep their unprefixed path.
- A handler registered at several paths or versions is listed once per path. An `@All()`
  handler is listed once, with method `*`.
- Routes added to the Express instance directly, outside Nest controllers, are listed with
  posture `unknown`.

Each Nest handler must match a route on the Express router. When one does not, discovery
fails instead of guessing (see [Errors](#errors)).

These are not listed, and requests to them are recorded as unmatched:

- Routes inside Express routers mounted with `use()`, because Express does not keep the
  mount path as a string.
- Routes registered with a regular expression or an array of paths on the Express instance.
- The routes NestJS 12 adds to answer requests no handler matches: a not-found route under
  the global prefix, and an all-methods route at each path excluded from it.

## Auth posture

Posture comes from metadata on the handler and its controller. A key is read the way
Nest's `Reflector.getAllAndOverride()` reads it: the handler's value when it has one,
otherwise the controller's.

| Metadata | Posture |
| --- | --- |
| A key from `publicKeys` with a truthy value | `public` |
| Guards from `@UseGuards()`, or a key from `authKeys` | `protected` |
| None of these, with `globalAuth: true` | `protected` |
| None of these | `public` |
| Route added to Express directly | `unknown` |

- routecov cannot see what a guard checks, so any guard on the handler or controller
  counts as auth.
- Global guards, from `APP_GUARD` or `app.useGlobalGuards()`, are not attached to routes,
  so declare them with `globalAuth`.
- A public key takes precedence over guards and auth keys. Reporting a guarded route as
  public only asks for a public-route allowlist entry, while reporting a public route as
  protected would hide it from that check.
- The string values of auth keys are recorded as roles: `@Roles('admin')`, which sets
  `roles` to `['admin']`, reports role `admin` when `authKeys` includes `roles`.

## Responses

Each response is recorded against the route Express matched, with the status the client
received. That includes responses produced before or instead of the handler:

- 403 from guards, including global guards;
- 400 from pipes such as `ValidationPipe`;
- statuses set by exception filters;
- errors thrown by handlers, including Nest's HTTP exceptions.

A HEAD request is recorded against the GET route that served it, as Express matches it.

Requests are recorded as unmatched, with their method, path without the query string,
and status, when no listed route matched them, for example a 404 from Nest's not-found
handling or a response from middleware.

When a client disconnects before the response is sent, the response never finishes, so
the request is not recorded.

## Declared cases

Tests declare cases with the `x-routecov-case` header, most simply through `caseHeader()`
from `routecov`:

```ts
import { caseHeader } from 'routecov';

await fetch(`${url}/v2/users/7`, { headers: { ...token, ...caseHeader('other-tenant') } });
```

The case is recorded with the status of that response. See [Concepts](../concepts.md)
for case names and how they differ from statuses.

## Errors

| Error | Cause |
| --- | --- |
| `attachNest() needs a NestJS application` | The value passed is not a NestJS application. |
| `the NestJS adapter supports only the Express platform` | The application uses another platform, such as Fastify. |
| `the NestJS adapter supports @nestjs/core ^10.0.0, ^11.0.0 and ^12.0.0` | The installed `@nestjs/core` is another version; the message names it. |
| `this NestJS application uses a different copy of @nestjs/core than routecov` | The application and routecov resolve different copies of `@nestjs/core`. Install a single copy. |
| `attachNest() must be called before the NestJS application is initialized` | The first attach happened after `app.init()` or `app.listen()`. |
| `this NestJS application is already attached as application "…"` | The application was attached under two names. |
| `attachNest() option "…" must be …` | An option has the wrong type. |
| `route discovery failed in the nestjs adapter for application "…": … is registered by NestJS at …` | A handler's path, as Nest's route metadata describes it, has no route on the Express router. The run fails and no route data is written. |
| `Invalid case name "…"` | A request declared a case name that is not lowercase letters, digits and hyphens. The run fails with the test file named. |
