# jest-integration Specification

## Purpose

Defines how routecov collects route data in a Jest coverage run, alongside Jest's own
source coverage, so one run produces source and route reports.

## ADDED Requirements

### Requirement: Write route reports from a Jest coverage run

The system SHALL provide a Jest test environment and a Jest reporter that together write
the route report and summary at the end of a Jest run that collects coverage.

#### Scenario: Coverage run

- **WHEN** a project sets routecov's test environment and reporter and runs
  `jest --coverage`
- **THEN** Jest's configured source coverage reports and the route report are both
  written to the coverage directory

#### Scenario: Reporter not configured

- **WHEN** a project sets routecov's test environment without routecov's reporter and
  runs `jest --coverage`
- **THEN** every test file fails before its tests run, with an error saying routecov's
  reporter must be added

### Requirement: Leave Jest's source coverage unchanged

Source coverage reports and coverage threshold results SHALL be identical to those of
the same Jest run without routecov, for both of Jest's coverage providers.

#### Scenario: Compared with plain Jest

- **WHEN** the same suite runs once with Jest's Node environment and default reporters
  and once with routecov's environment and reporter, using the Babel or the V8 coverage
  provider
- **THEN** the source coverage reports are identical apart from timestamps

#### Scenario: Source threshold fails

- **WHEN** a source coverage threshold fails and every route is exercised
- **THEN** the run fails exactly as it would without routecov

### Requirement: Stay inert without coverage

Attaching an application SHALL have no effect and retain no route data when Jest runs
without collecting coverage.

#### Scenario: Tests run without coverage

- **WHEN** tests attach an application and Jest runs without `--coverage`
- **THEN** the tests run normally and no route report is written

### Requirement: Require routecov's environment for every test file

In a coverage run with routecov's reporter, every test file SHALL run in routecov's
test environment. A test file that ran in another environment SHALL fail the run with
an error naming the file, and no route report SHALL be written.

#### Scenario: Environment overridden in a test file

- **WHEN** a test file selects another environment with a `@jest-environment` docblock
- **THEN** the run fails with an error naming that test file

### Requirement: Load from CommonJS and ESM test code

Test code SHALL be able to load routecov's adapters and case header helper both in
Jest's default CommonJS mode and in Jest's ESM mode, and requests SHALL be recorded the
same way in both.

#### Scenario: CommonJS test file

- **WHEN** a CommonJS test file running in Jest's default mode requires an adapter and
  attaches an application
- **THEN** its requests appear in the route report

#### Scenario: ESM test file

- **WHEN** an ESM test file runs with Jest's ESM mode on Node 24 or later and imports an
  adapter
- **THEN** its requests appear in the route report as in the CommonJS case

### Requirement: Combine route data from every test file

The system SHALL combine route data from all test files, workers and Jest projects into
one report without losing or double-counting requests.

#### Scenario: Two workers hit one route

- **WHEN** test files in two workers each send one request to the same route
- **THEN** the report shows two requests for that route and lists both test files

#### Scenario: Run in band

- **WHEN** the same suite runs with `--runInBand`
- **THEN** the route data equals that of the run with workers

#### Scenario: Several Jest projects

- **WHEN** test files in two Jest projects attach the same application
- **THEN** one route report combines both projects' observations for that application

### Requirement: Detect partial Jest runs

A Jest run SHALL count as full only when it ran every test file of the selected
projects to completion with no test name filter. Any other run SHALL count as partial,
with the policy consequences defined for partial runs.

#### Scenario: File pattern

- **WHEN** the user runs `jest --coverage users`
- **THEN** the run counts as partial

#### Scenario: Test name filter

- **WHEN** the user runs `jest --coverage -t "reads a user"`
- **THEN** the run counts as partial

#### Scenario: One shard

- **WHEN** the user runs `jest --coverage --shard=1/2`
- **THEN** the run counts as partial

#### Scenario: Changed files only

- **WHEN** the user runs `jest --coverage --onlyChanged`
- **THEN** the run counts as partial

#### Scenario: Stopped by bail

- **WHEN** `--bail` stops the run before every test file has run
- **THEN** the run counts as partial

#### Scenario: Selected project

- **WHEN** the user runs `jest --coverage --selectProjects integration`
- **THEN** the run counts as full and the coverage-gap policies apply

### Requirement: Report watch-mode reruns as partial runs

In watch mode, each rerun SHALL write a route report for the test files of that rerun
only, and the report SHALL count as partial unless the rerun ran every test file.

#### Scenario: File rerun after an edit

- **WHEN** a test file that sent one request to a route is rerun in watch mode
- **THEN** the route report lists one request from that file and counts as partial

### Requirement: Apply routecov configuration and policies

The system SHALL load and validate `routecov.config.*` before any test file runs, and
SHALL apply the same reports and policies as the Vitest integration.

#### Scenario: Invalid configuration

- **WHEN** the configuration file fails validation
- **THEN** the run fails with the validation error before any test file runs

#### Scenario: Policy failure

- **WHEN** an enabled route policy fails in a full run
- **THEN** the run exits with a non-zero status after printing the policy failures
- **AND** Jest's source coverage reports are still written

### Requirement: Surface collection errors

The system SHALL fail the run when route data cannot be collected from a test file,
naming the test file, and SHALL NOT write a route report that appears complete.

#### Scenario: Discovery callback throws

- **WHEN** an adapter's route discovery throws at the end of a test file
- **THEN** that test file fails with the discovery error, the run exits with a non-zero
  status, and no route report is written

#### Scenario: Unreadable route data

- **WHEN** the route data recorded for a test file cannot be read
- **THEN** the run fails with an error naming that test file and no route report is
  written
