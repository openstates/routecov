# route-observation Specification

## Purpose

Defines how routecov attributes test requests to routes and records the response
outcomes and declared test cases each route produced during a test run.

## ADDED Requirements

### Requirement: Attribute requests to the framework-matched route

The system SHALL attribute each request to the route the framework matched, using the
framework's matched method and template. The system SHALL NOT determine a route by
matching the concrete request URL against route templates.

#### Scenario: Parameterized route

- **WHEN** a test requests `GET /users/42` and the framework matches `GET /users/{id}`
- **THEN** the request is recorded against `GET /users/{id}`

#### Scenario: Overlapping templates

- **GIVEN** an application with routes `GET /users/{id}` and `GET /users/me`
- **WHEN** a test requests `GET /users/me`
- **THEN** the request is recorded only against the route the framework selected

### Requirement: Record the final response status

The system SHALL record the status code of the response sent to the client, including
responses produced by authentication, authorization, validation or error handling before
or instead of the route handler.

#### Scenario: Request rejected before the handler runs

- **WHEN** a request to a matched route is rejected with 403 before its handler runs
- **THEN** the route records status 403

#### Scenario: Handler throws

- **WHEN** a route handler throws and the framework responds with 500
- **THEN** the route records status 500

### Requirement: Report unmatched requests separately

The system SHALL count requests that match no route as unmatched, report their method,
path and status, and SHALL NOT attribute them to any route.

#### Scenario: Test requests a path with no route

- **WHEN** a test requests a path that matches no route and receives 404
- **THEN** the report lists one unmatched request with its method, path and status
- **AND** no route records that request

### Requirement: Record declared test cases

The system SHALL record, per route, the case names a request declares in the
`x-routecov-case` header (comma-separated) along with its status. Case names SHALL match
lowercase letters, digits and hyphens. The system SHALL NOT infer a case from statuses.

#### Scenario: Other-tenant request

- **WHEN** a test sends a request with `x-routecov-case: other-tenant` and receives 404
- **THEN** the matched route records case `other-tenant` with status 404

#### Scenario: Request through a proxy to a second attached app

- **WHEN** a request with a case header passes through one attached application's
  proxy route, configured to forward request headers, to a route in a second attached
  application
- **THEN** both routes record the case

#### Scenario: Invalid case name

- **WHEN** a request declares the case `Other Tenant`
- **THEN** the run fails with an error naming the invalid case and the test file

#### Scenario: Helper produces the header

- **WHEN** a test spreads the headers returned by routecov's case helper for
  `other-tenant` into its request
- **THEN** the request carries `x-routecov-case: other-tenant`

### Requirement: Classify statuses into outcome classes

The system SHALL map each recorded status to an outcome class using a documented default
mapping that users can override, and SHALL report the raw status code alongside its
class.

#### Scenario: Default mapping

- **WHEN** no outcome mapping is configured
- **THEN** statuses are classified as: 2xx `success`, 3xx `redirect`, 400 and 422
  `validation`, 401 `unauthenticated`, 403 `forbidden`, 404 `not-found`, 5xx
  `server-error`, and any other status `other`

#### Scenario: Custom class

- **WHEN** the configuration maps status 409 to a class named `conflict`
- **THEN** a recorded 409 is reported with class `conflict` and raw status 409

#### Scenario: Several statuses on one route

- **WHEN** tests receive 200, 400 and 403 from one route
- **THEN** the route reports all three statuses, each with its class and request count

#### Scenario: Invalid outcome mapping

- **WHEN** the configuration maps one status to two classes
- **THEN** the run fails before tests start with a configuration error naming the status
