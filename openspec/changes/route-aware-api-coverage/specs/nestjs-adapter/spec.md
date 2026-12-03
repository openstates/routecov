# nestjs-adapter Specification

## Purpose

Defines route discovery, auth posture and request attribution for NestJS applications on
the Express platform, including outcomes produced by guards, pipes and exception filters.

## ADDED Requirements

### Requirement: Attach a NestJS application before initialization

The system SHALL export from `routecov/nestjs` a function that attaches a NestJS 10, 11
or 12 application on Express 4 or 5, with an optional application name. It SHALL be
called before the application is initialized and SHALL fail with a clear error otherwise.

#### Scenario: Application from a testing module

- **WHEN** a test creates an application with `Test.createTestingModule(...)` and
  `createNestApplication()`, attaches it, calls `listen(0)`, and sends a request with
  `fetch`
- **THEN** the routes appear in the inventory and the request is recorded

#### Scenario: Attach after init

- **WHEN** a test attaches an application that is already initialized
- **THEN** attaching fails with an error explaining that it must happen before
  initialization

#### Scenario: Fastify platform

- **WHEN** the attached application uses the Fastify platform
- **THEN** attaching fails with an error stating that only the Express platform is
  supported in this version

### Requirement: Discover routes as NestJS registers them

The system SHALL discover routes with the full path NestJS registers on Express,
including the global prefix, URI versioning and module path prefixes, on both Express 4
and Express 5. It SHALL NOT discover routes that NestJS adds to answer requests no
handler matches, or routes inside mounted Express routers; requests to them SHALL be
reported as unmatched.

#### Scenario: Global prefix and parameter

- **GIVEN** global prefix `v2` and a controller `organizations` with a `GET :orgId`
  handler
- **WHEN** the application is attached and initialized
- **THEN** the inventory contains `GET /v2/organizations/:orgId`

#### Scenario: URI versioning

- **GIVEN** global prefix `api`, URI versioning, and a version 2 controller `users` with
  a `GET :id` handler
- **WHEN** the application is attached and initialized
- **THEN** the inventory contains `GET /api/v2/users/:id`

#### Scenario: Route excluded from the global prefix

- **GIVEN** global prefix `v2` excluding `health`, and a controller `health` with a
  `GET` handler
- **WHEN** the application is attached and initialized
- **THEN** the inventory contains `GET /health` and no other route for `/health`
- **AND** a `POST /health` request is reported as unmatched

#### Scenario: Route in a mounted Express router

- **WHEN** the application mounts an Express router at `/mounted` with a
  `GET /thing/:id` route
- **THEN** the inventory contains no route for it, and a request to
  `/mounted/thing/3` is reported as unmatched

### Requirement: Report NestJS auth posture

The system SHALL mark a route `protected` when its handler or controller declares guards
or carries a metadata key given as an auth key when attaching, and `public` when it
carries a given public key or none of these. Global guards SHALL be declared when
attaching, since they cannot be read per route. A route added to Express outside NestJS
controllers SHALL be `unknown`.

#### Scenario: Custom role decorator

- **GIVEN** the application is attached with `roles` as an auth metadata key
- **WHEN** a handler is decorated with a custom decorator that sets `roles` metadata
- **THEN** the route's posture is `protected` and its auth details include those roles

#### Scenario: Global guard with a public marker

- **GIVEN** the application is attached declaring a global auth guard and `isPublic` as
  a public metadata key
- **WHEN** one handler carries `isPublic` metadata and another carries none
- **THEN** the first route is `public` and the second is `protected`

#### Scenario: Route added outside NestJS

- **WHEN** the application registers `GET /legacy/:id` directly on its Express instance
- **THEN** the inventory contains `GET /legacy/:id` with posture `unknown`

#### Scenario: Metadata cannot be matched to a registered route

- **WHEN** a handler's metadata cannot be matched to exactly one route registered on
  Express
- **THEN** discovery fails with an error naming the controller and handler

### Requirement: Attribute guard, pipe and filter outcomes

The system SHALL record the status sent to the client for every request to a matched
NestJS route, including responses from guards, pipes and exception filters.

#### Scenario: Guard denies the request

- **WHEN** a guard rejects a request to a matched route and the client receives 403
- **THEN** that route records status 403

#### Scenario: Validation pipe rejects the body

- **WHEN** a validation pipe rejects a request body and the client receives 400
- **THEN** that route records status 400

#### Scenario: Exception filter maps an error

- **WHEN** an exception filter turns a handler error into a 409 response
- **THEN** that route records status 409

#### Scenario: No route matches

- **WHEN** a request matches no NestJS route and receives 404
- **THEN** the request is reported as unmatched
