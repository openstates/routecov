# hapi-adapter Specification

## Purpose

Defines route discovery, auth posture and request attribution for Hapi servers, so Hapi
applications tested in-process get route coverage without listing their routes by hand.

## ADDED Requirements

### Requirement: Attach a Hapi server

The system SHALL export from `routecov/hapi` a function that attaches a Hapi 20 or 21
server with an optional application name. Attaching SHALL work before or after routes
are registered and before or after the server is initialized.

#### Scenario: Attach and inject

- **WHEN** a test attaches a server and calls `server.inject` on one of its routes
- **THEN** the route appears in the inventory and the request is recorded against it

#### Scenario: Unsupported Hapi version

- **WHEN** the attached server comes from a Hapi major version other than 20 or 21
- **THEN** attaching fails with an error naming the detected and supported versions

### Requirement: Discover Hapi routes with plugin prefixes

The system SHALL discover every route in the Hapi server's route table, using the path
Hapi stores after applying plugin route prefixes, with one inventory entry per method.

#### Scenario: Route registered by a prefixed plugin

- **WHEN** a plugin registered with prefix `/v1` adds route `GET /users/{id}`
- **THEN** the inventory contains `GET /v1/users/{id}`

#### Scenario: Route with several methods

- **WHEN** a route is registered with methods `GET` and `POST` on `/v2/{any*}`
- **THEN** the inventory contains `GET /v2/{any*}` and `POST /v2/{any*}`

#### Scenario: Wildcard method

- **WHEN** a route is registered with method `*`
- **THEN** the inventory contains it once with method `*`

### Requirement: Report Hapi auth posture

The system SHALL derive each route's posture from its effective auth configuration,
including the server default strategy: `public` when auth is disabled, `optional` for
modes `optional` and `try`, and `protected` for mode `required`, recording strategies
and scopes.

#### Scenario: Server default strategy

- **WHEN** the server sets a default auth strategy and a route declares no auth settings
- **THEN** the route's posture is `protected` with that strategy

#### Scenario: Auth disabled on a route

- **WHEN** a route sets `auth: false`
- **THEN** the route's posture is `public`

#### Scenario: Scope requirement

- **WHEN** a route requires scope `admin`
- **THEN** the route's posture is `protected` and its auth details include scope `admin`

### Requirement: Attribute Hapi responses including rejections

The system SHALL record the final status of every response from a matched Hapi route,
including authentication, authorization and validation failures, and SHALL treat
responses from Hapi's built-in not-found handling as unmatched.

#### Scenario: Authentication failure

- **WHEN** a request without credentials to a protected route receives 401
- **THEN** that route records status 401

#### Scenario: Validation failure

- **WHEN** a request with an invalid payload receives 400 from route validation
- **THEN** that route records status 400

#### Scenario: No route matches

- **WHEN** a request matches no Hapi route and receives 404
- **THEN** the request is reported as unmatched
