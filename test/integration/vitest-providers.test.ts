import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  createWorkDirectory,
  hasRouteReport,
  readRouteReport,
  readSourceReport,
  routeData,
  runVitest,
} from './run-vitest.js';
import { FULL_RUN_ROUTE_DATA } from './vitest-app-routes.js';

const cleanups: Array<() => void> = [];

function reportsDirectory(): string {
  const { directory, remove } = createWorkDirectory();
  cleanups.push(remove);
  return path.join(directory, 'coverage');
}

function runApp(args: readonly string[], env: Record<string, string>) {
  return runVitest('vitest-app', ['run', ...args], env);
}

function thresholdLines(output: string): string[] {
  return output.split('\n').filter((line) => line.includes('does not meet'));
}

afterEach(() => {
  cleanups.splice(0).forEach((remove) => remove());
});

describe.each(['v8', 'istanbul'])('routecov/vitest/%s', (base) => {
  it('writes the source coverage report and the route data', async () => {
    const reports = reportsDirectory();

    const run = await runApp(['--coverage'], {
      FIXTURE_PROVIDER: `routecov-${base}`,
      FIXTURE_REPORTS_DIR: reports,
      FIXTURE_EXPECT_RECORDER: 'true',
    });

    expect(run.exitCode, run.output).toBe(0);
    expect(run.output).toContain(`Coverage enabled with routecov+${base}`);
    expect(existsSync(path.join(reports, 'coverage-final.json'))).toBe(true);
    expect(readRouteReport(reports)).toEqual({ ...FULL_RUN_ROUTE_DATA, run: { full: true, configFile: null } });
  });

  it('writes the same source coverage report as the plain provider', async () => {
    const wrappedReports = reportsDirectory();
    const plainReports = reportsDirectory();

    const wrapped = await runApp(['--coverage'], { FIXTURE_PROVIDER: `routecov-${base}`, FIXTURE_REPORTS_DIR: wrappedReports });
    const plain = await runApp(['--coverage'], { FIXTURE_PROVIDER: base, FIXTURE_REPORTS_DIR: plainReports });

    expect(wrapped.exitCode, wrapped.output).toBe(0);
    expect(plain.exitCode, plain.output).toBe(0);
    expect(readSourceReport(wrappedReports)).toBe(readSourceReport(plainReports));
  });

  it('fails a source threshold the same way as the plain provider, and still writes route data', async () => {
    const wrappedReports = reportsDirectory();
    const plainReports = reportsDirectory();
    const threshold = { FIXTURE_LINE_THRESHOLD: '100' };

    const wrapped = await runApp(['--coverage'], {
      ...threshold,
      FIXTURE_PROVIDER: `routecov-${base}`,
      FIXTURE_REPORTS_DIR: wrappedReports,
    });
    const plain = await runApp(['--coverage'], { ...threshold, FIXTURE_PROVIDER: base, FIXTURE_REPORTS_DIR: plainReports });

    expect(plain.exitCode).toBe(1);
    expect(wrapped.exitCode).toBe(1);
    expect(thresholdLines(plain.output)).toHaveLength(1);
    expect(thresholdLines(wrapped.output)).toEqual(thresholdLines(plain.output));
    expect(routeData(readRouteReport(wrappedReports))).toEqual(FULL_RUN_ROUTE_DATA);
  });
});

describe('failures', () => {
  it('fails with the base provider error and writes no route data when the base provider fails', async () => {
    const reports = reportsDirectory();

    const run = await runApp(['--coverage'], { FIXTURE_PROVIDER: 'failing-base', FIXTURE_REPORTS_DIR: reports });

    expect(run.exitCode).toBe(1);
    expect(run.output).toContain('base provider failed to generate coverage');
    expect(hasRouteReport(reports)).toBe(false);
  });

  it('fails with the discovery error and test files, keeps source coverage, and writes no route data', async () => {
    const reports = reportsDirectory();

    const run = await runApp(['--coverage'], { FIXTURE_DISCOVERY_FAILS: 'true', FIXTURE_REPORTS_DIR: reports });

    expect(run.exitCode).toBe(1);
    expect(run.output).toContain('routecov: route data has errors, so routecov.json was not written.');
    expect(run.output).toContain(
      'routecov: route discovery failed in the fake adapter for application "api": route table unavailable\n' +
        '  Test files: test/integration/health.test.js',
    );
    expect(run.output).toContain('Test files: test/integration/users.test.js');
    expect(existsSync(path.join(reports, 'coverage-final.json'))).toBe(true);
    expect(hasRouteReport(reports)).toBe(false);
  });
});

describe('without routecov coverage', () => {
  it('runs tests that attach an application normally and writes no route data when coverage is off', async () => {
    const reports = reportsDirectory();

    const run = await runApp([], { FIXTURE_REPORTS_DIR: reports, FIXTURE_EXPECT_RECORDER: 'false' });

    expect(run.exitCode, run.output).toBe(0);
    expect(run.output).toContain('Tests  9 passed');
    expect(hasRouteReport(reports)).toBe(false);
  });

  it('writes no route data with the plain V8 provider while tests attach an application', async () => {
    const reports = reportsDirectory();

    const run = await runApp(['--coverage'], {
      FIXTURE_PROVIDER: 'v8',
      FIXTURE_REPORTS_DIR: reports,
      FIXTURE_EXPECT_RECORDER: 'false',
    });

    expect(run.exitCode, run.output).toBe(0);
    expect(existsSync(path.join(reports, 'coverage-final.json'))).toBe(true);
    expect(hasRouteReport(reports)).toBe(false);
  });
});
