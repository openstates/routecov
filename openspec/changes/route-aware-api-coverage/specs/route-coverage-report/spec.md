# route-coverage-report Specification

## Purpose

Defines the route coverage reports routecov writes after a test run: a terminal summary
for people and a versioned JSON file for tools and CI.

## ADDED Requirements

### Requirement: Write a versioned JSON report

The system SHALL write `routecov.json` to the coverage reports directory, holding a
schema version, run metadata including whether the run was full, unmatched requests,
policy results, and one entry per discovered route.

#### Scenario: Report is written

- **WHEN** a coverage run with route coverage completes
- **THEN** `routecov.json` exists in the coverage reports directory with `schemaVersion`
  set

### Requirement: List per-route details in the JSON report

Each route entry SHALL contain its identity, auth posture, labels, exercised state,
statuses with counts and classes, declared cases with their statuses, the test files
that exercised it, expected and unmet outcomes and cases, and any exemption or allowlist
reason.

#### Scenario: Test files are listed per route

- **WHEN** two test files send requests to the same route
- **THEN** that route's entry lists both test file paths

#### Scenario: Declared case appears with its status

- **WHEN** a test sends a request declaring case `other-tenant` that receives 403
- **THEN** the route entry lists case `other-tenant` with status 403

### Requirement: Produce deterministic JSON output

The system SHALL order routes, statuses and test files deterministically, so that two
runs with the same observations produce identical JSON apart from run metadata such as
timestamps and durations.

#### Scenario: Repeated run

- **WHEN** the same test suite runs twice with no code changes
- **THEN** the two JSON reports differ only in run metadata

### Requirement: Print a terminal summary

The system SHALL print a route summary after the source coverage output. It SHALL give
counts of discovered, exercised, not exercised and exempt routes, then list routes not
exercised, routes with unmet expected outcomes, unmatched requests and routes that
returned a 5xx status.

#### Scenario: Summary lists gaps

- **WHEN** a run finishes with routes not exercised
- **THEN** the summary lists each of them by application, method and template

#### Scenario: More gaps than the summary limit

- **WHEN** the number of routes not exercised exceeds the configured summary limit
- **THEN** the summary lists routes up to the limit and states how many more are in the
  JSON report

### Requirement: Summarize routes by label

The system SHALL let users assign labels to routes with selectors, allowing several
labels per route, and SHALL print discovered, exercised, not exercised and exempt counts
per application and label when labels are configured.

#### Scenario: Tier labels

- **GIVEN** labels `tier-0` and `tier-1` assigned by selectors
- **WHEN** the run completes
- **THEN** the summary prints the four counts for each application and label

#### Scenario: Route matched by no label

- **WHEN** labels are configured and a route matches none of them
- **THEN** the summary counts it under `unlabeled`

### Requirement: Describe hits without overstating them

Reports SHALL describe a route with recorded requests as exercised and SHALL NOT state or
imply that authorization, tenant isolation or business rules were verified. Expected
outcomes SHALL be reported only as observed or unmet outcome classes.

#### Scenario: Route returned only 2xx

- **WHEN** a route has only 2xx observations and no expectations configured
- **THEN** the report shows it as exercised with outcome `success`
- **AND** it makes no claim about unobserved outcomes

### Requirement: Mark partial runs

The system SHALL state in both reports when not all test files ran, because routes shown
as not exercised may be covered by tests that did not run.

#### Scenario: Filtered run

- **WHEN** the user runs a subset of test files
- **THEN** the summary states that the run was partial
- **AND** the JSON report records that not all tests ran
