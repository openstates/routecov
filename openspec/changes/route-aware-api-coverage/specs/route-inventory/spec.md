# route-inventory Specification

## Purpose

Defines how routecov builds the set of API routes that coverage is measured against,
and their auth posture, using each framework's own route table so routes without tests
are still counted.

## ADDED Requirements

### Requirement: Discover routes from the framework route table

The system SHALL build the route inventory from each attached application's runtime
route table, including routes that no test requests. The inventory SHALL NOT be derived
from the requests tests make.

#### Scenario: Untested route is listed

- **WHEN** an attached application registers a route and no test requests it
- **THEN** the report lists the route as discovered and not exercised

#### Scenario: Route registered after the application is attached

- **GIVEN** an application attached in a test file
- **WHEN** the application registers another route before that test file finishes
- **THEN** the inventory includes the later route

### Requirement: Identify routes by application, method and framework template

The system SHALL identify each route by application name, HTTP method and the path
template exactly as the framework stores it. Templates SHALL NOT be rewritten between
framework syntaxes.

#### Scenario: Same template in two applications

- **WHEN** two applications attached with different names each register `GET /health`
- **THEN** the report lists two separate routes

#### Scenario: Application attached without a name

- **WHEN** an application is attached without a name
- **THEN** its routes use the application name `default`

#### Scenario: Framework template syntax is preserved

- **WHEN** a Hapi application registers the path `/users/{id}`
- **THEN** the report shows the template `/users/{id}`

### Requirement: Record each route's auth posture

The system SHALL record for each discovered route an auth posture of `public`,
`optional`, `protected` or `unknown`, as determined by its adapter, together with any
strategies, scopes or roles the adapter can read. Configuration selectors SHALL be able
to match on posture.

#### Scenario: Protected and public routes

- **WHEN** an application has one route that requires authentication and one that
  disables it
- **THEN** the report shows the first as `protected` and the second as `public`

#### Scenario: Adapter cannot determine posture

- **WHEN** an adapter cannot determine a route's auth configuration
- **THEN** the route's posture is `unknown`, never `public`

### Requirement: Combine inventories from every application instance

The system SHALL report the union of routes discovered from every attached instance of
an application, across all test files and workers in the run.

#### Scenario: Route registered only behind a feature flag

- **GIVEN** one test file builds the application with a feature flag on and another
  builds it with the flag off
- **WHEN** a route is registered only while the flag is on
- **THEN** the inventory includes that route once

### Requirement: Fail on discovery errors

The system SHALL fail the run with a diagnostic naming the adapter, the application and
the cause when route discovery throws, and SHALL NOT report the remaining routes as a
complete inventory.

#### Scenario: Discovery throws

- **WHEN** an adapter's route discovery throws during a coverage run
- **THEN** the run fails with an error naming the adapter, the application name and the
  original error
- **AND** no route report is written

### Requirement: Report when no routes were discovered

The system SHALL state in the route report when no application was attached in any test
file, instead of presenting an empty inventory as fully covered.

#### Scenario: No application attached

- **WHEN** a coverage run completes and no test file attached an application
- **THEN** the route summary states that no routes were discovered and how to attach an
  application
- **AND** it does not report the run as fully covered
