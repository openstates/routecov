# route-coverage-policy Specification

## Purpose

Defines the opt-in rules that turn route coverage into pass/fail checks: reasoned
exemptions, expected outcomes and cases, auth posture checks, stale configuration, and a
baseline that blocks new untested routes.

## ADDED Requirements

### Requirement: Report without failing by default

The system SHALL NOT change the run's exit status because of route coverage results
unless a route policy is enabled.

#### Scenario: Routes not exercised and no policy enabled

- **WHEN** routes are not exercised and no route policy is enabled
- **THEN** the run's exit status depends only on test results and source coverage
  settings

### Requirement: Select routes for exemptions, expectations, labels and allowlists

Route selectors SHALL match an exact `METHOD template`, `*` as any method, or a template
ending in `/**` as any route under that prefix, optionally narrowed by application name
and auth posture. Users SHALL also be able to supply a predicate over route identity and
auth details.

#### Scenario: Prefix selector

- **WHEN** an expectation uses the selector `* /admin/**`
- **THEN** it applies to every route whose template starts with `/admin/`, for all methods

#### Scenario: Posture selector

- **WHEN** a selector matches posture `protected` in application `api`
- **THEN** it applies to every protected route of `api` and to no other route

#### Scenario: Invalid selector

- **WHEN** a selector has no method part
- **THEN** the run fails before tests start with a configuration error naming the selector

### Requirement: Exempt routes with a reason

The system SHALL let users exempt routes with a required non-empty reason. Exempt routes
SHALL be shown separately with their reasons and excluded from policy checks.

#### Scenario: Exempt route

- **WHEN** `GET /health` is exempted with the reason "probed by the load balancer"
- **THEN** the report lists it as exempt with that reason
- **AND** it is not listed among routes not exercised

#### Scenario: Exemption without a reason

- **WHEN** an exemption has an empty or missing reason
- **THEN** the run fails before tests start with a configuration error naming the
  exemption

### Requirement: Check expected outcomes and cases

The system SHALL let users declare expected outcome classes and case names for selected
routes and SHALL report, per route, expected classes and cases not observed. When the
unmet-expectation policy is enabled, unmet expectations in a full run SHALL fail the run.

#### Scenario: Missing authorization tests

- **GIVEN** `POST /admin/users` expects `success`, `validation`, `unauthenticated` and
  `forbidden`
- **WHEN** tests observe only statuses 201 and 400 on that route
- **THEN** the report lists `unauthenticated` and `forbidden` as unmet for that route

#### Scenario: Missing tenant-isolation case

- **GIVEN** every protected route under `/organizations/**` expects case `other-tenant`
- **WHEN** a route under that prefix is exercised but no request declared `other-tenant`
- **THEN** the report lists `other-tenant` as an unmet case for that route

#### Scenario: Auth rejection expected per application

- **GIVEN** protected routes of application `hapi` expect `unauthenticated` and protected
  routes of application `nest` expect `forbidden`
- **WHEN** a protected `nest` route is called without credentials and returns 403
- **THEN** that route has no unmet auth expectation

#### Scenario: Unmet-expectation policy enabled

- **WHEN** the unmet-expectation policy is enabled and a full run has unmet expectations
- **THEN** the run fails and lists each route with its unmet classes and cases

### Requirement: Require public routes to be allowlisted

When the public-route policy is enabled, every discovered non-exempt route with posture
`public`, `optional` or `unknown` SHALL match a public allowlist entry with a non-empty
reason, or the run SHALL fail naming the route and its posture.

#### Scenario: New unauthenticated route

- **WHEN** the policy is enabled and a route with posture `public` matches no allowlist
  entry
- **THEN** the run fails and names the route

#### Scenario: Allowlisted public route

- **WHEN** a public route matches an allowlist entry with a reason
- **THEN** the report lists it as public with that reason and the run does not fail
  because of it

#### Scenario: Unknown posture

- **WHEN** the policy is enabled and an adapter reports posture `unknown` for a route that
  matches no allowlist entry
- **THEN** the run fails and says the route's auth posture could not be determined

### Requirement: Report stale configuration

In a full run, the system SHALL list exemptions, expectations, labels and allowlist
entries whose selectors match no discovered route as stale. When the stale-configuration
policy is enabled, stale entries SHALL fail the run.

#### Scenario: Removed route is still exempted

- **WHEN** a full run discovers no route matching an exemption's selector
- **THEN** the report lists that exemption as stale

#### Scenario: Stale-configuration policy enabled

- **WHEN** the stale-configuration policy is enabled and a full run finds a stale entry
- **THEN** the run fails and names the entry

### Requirement: Fail on new untested routes against a baseline

When baseline checking is enabled, a full run SHALL fail if a discovered, non-exempt
route is not exercised and is absent from the baseline file. Baseline entries that are
now exercised SHALL be reported as removable without failing the run.

#### Scenario: New route without a test

- **WHEN** baseline checking is enabled and a new route is neither exercised, exempt nor
  in the baseline
- **THEN** the run fails and names the route

#### Scenario: Known gap remains

- **WHEN** a route that is not exercised is listed in the baseline
- **THEN** the run does not fail because of that route

#### Scenario: Baseline gap now tested

- **WHEN** a route listed in the baseline is exercised
- **THEN** the report says the entry can be removed and the run does not fail because of
  it

#### Scenario: Baseline file missing

- **WHEN** baseline checking is enabled and the baseline file does not exist
- **THEN** the run fails with instructions to create it with `routecov baseline update`

### Requirement: Update the baseline only by explicit command

The baseline file SHALL change only through the `routecov baseline update` command, which
writes it from the latest route report. Test runs SHALL NOT modify the baseline.

#### Scenario: Update after a full run

- **WHEN** the user runs `routecov baseline update` after a full run
- **THEN** the baseline lists exactly the non-exempt routes not exercised in that run

#### Scenario: Update after a partial run

- **WHEN** the latest route report comes from a partial run
- **THEN** the command exits with an error explaining that a full run is required
- **AND** the baseline file is unchanged

### Requirement: Skip coverage-gap policies on partial runs

A run SHALL count as full only when every test file of the selected projects ran with no
test name filter. In a partial run the system SHALL NOT fail for routes not exercised,
unmet expectations or stale configuration, and SHALL say these checks were skipped.

#### Scenario: Filtered run with baseline checking enabled

- **WHEN** the user runs a subset of test files with baseline checking enabled
- **THEN** the run does not fail because of routes not exercised
- **AND** the summary states that route policies were skipped for a partial run

#### Scenario: Test name filter

- **WHEN** the user runs every test file but filters tests by name
- **THEN** the run counts as partial

#### Scenario: One project selected

- **WHEN** the user runs all test files of one selected project, such as
  `vitest run --project integration`
- **THEN** the run counts as full and the coverage-gap policies apply

#### Scenario: Public-route policy on a partial run

- **WHEN** the public-route policy is enabled in a partial run
- **THEN** it still checks every discovered route, because it depends on discovery and
  not on which tests ran
