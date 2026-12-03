# vitest-integration Specification

## Purpose

Defines how routecov runs inside a Vitest coverage run by wrapping the project's
existing V8 or Istanbul coverage provider, so one run produces source and route reports.

## ADDED Requirements

### Requirement: Wrap the V8 or Istanbul provider

The system SHALL provide Vitest custom coverage provider entry points for V8 and
Istanbul that delegate all source coverage work to the project's installed
`@vitest/coverage-v8` or `@vitest/coverage-istanbul` package.

#### Scenario: V8 run

- **WHEN** a project sets the routecov V8 entry point as its custom coverage provider
  and runs `vitest run --coverage`
- **THEN** the configured source coverage reports and the route reports are both written

#### Scenario: Istanbul run

- **WHEN** a project sets the routecov Istanbul entry point as its custom coverage
  provider and runs `vitest run --coverage`
- **THEN** the configured source coverage reports and the route reports are both written

#### Scenario: Base provider not installed

- **WHEN** the selected base provider package is not installed
- **THEN** the run fails with an error naming the package and the Vitest version it must
  match

### Requirement: Leave source coverage unchanged

Source coverage reports and source threshold results SHALL be identical to those of the
base provider run alone with the same options.

#### Scenario: Compared with the plain provider

- **WHEN** the same suite runs once with the base provider and once with the matching
  routecov entry point
- **THEN** the source coverage reports are identical apart from timestamps

#### Scenario: Source threshold fails

- **WHEN** a source coverage threshold fails and every route is exercised
- **THEN** the run fails exactly as it would with the base provider

### Requirement: Keep route and source results independent

Route results SHALL NOT change source coverage totals or thresholds, and source coverage
results SHALL NOT change route results.

#### Scenario: Routes not exercised while source thresholds pass

- **WHEN** source thresholds pass and some routes are not exercised
- **THEN** the source coverage outcome is unchanged
- **AND** the run fails only if an enabled route policy requires it

### Requirement: Merge observations from every worker

The system SHALL merge route data from all Vitest workers and pools into one report
without losing or double-counting requests, including when test isolation is disabled.

#### Scenario: Two workers hit one route

- **WHEN** test files in two workers each send one request to the same route
- **THEN** the report shows two requests for that route and lists both test files

#### Scenario: Isolation disabled

- **WHEN** the run uses `isolate: false` and several test files share a worker
- **THEN** each request is counted once and attributed to the test file that sent it

#### Scenario: Several Vitest projects

- **WHEN** test files in two Vitest projects attach the same application
- **THEN** one route report combines both projects' observations for that application

### Requirement: Replace results on watch-mode reruns

In watch mode, rerunning a test file SHALL replace that file's earlier route data rather
than add to it.

#### Scenario: File rerun after an edit

- **WHEN** a test file that sent one request to a route is rerun in watch mode
- **THEN** the route still shows one request from that file

### Requirement: Keep route data when merging shard reports

When sharded runs are combined with Vitest's merge-reports, the route report SHALL
combine route data from every shard.

#### Scenario: Two shards merged

- **WHEN** a suite runs as two shards with the blob reporter and the blobs are merged
- **THEN** the merged route report matches an unsharded run apart from run metadata

#### Scenario: Single shard

- **WHEN** one shard's run finishes before merging
- **THEN** its route report counts as a partial run

### Requirement: Surface provider and collection errors

The system SHALL fail the run with the underlying error when the base provider or route
data collection fails, and SHALL NOT write a route report that appears complete.

#### Scenario: Base provider fails

- **WHEN** the base provider throws while generating coverage
- **THEN** the run fails with that provider's error

#### Scenario: Malformed worker data

- **WHEN** route data received from a worker cannot be read
- **THEN** the run fails with an error naming the affected test files

### Requirement: Stay inert without coverage

Attaching an application SHALL have no effect and retain no route data when Vitest runs
without coverage or with a different coverage provider.

#### Scenario: Tests run without coverage

- **WHEN** tests attach an application and Vitest runs without `--coverage`
- **THEN** the tests run normally and no route report is written
