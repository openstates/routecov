import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  createWorkDirectory,
  readRouteReport,
  readSourceReport,
  routeData,
  runVitest,
  type ChildRun,
} from './run-vitest.js';

const work = createWorkDirectory();
let runCount = 0;

// A line threshold the fixture meets; its tests never request an unknown path, so the 404
// branch in src/routes.ts stays uncovered and a branch threshold of 100 fails.
const MET_THRESHOLD = { FIXTURE_THRESHOLDS: '{"lines":100}' };
const FAILED_THRESHOLD = { FIXTURE_THRESHOLDS: '{"branches":100}' };

async function fixtureRun(env: Record<string, string>): Promise<{ run: ChildRun; reports: string }> {
  runCount += 1;
  const reports = path.join(work.directory, `run-${runCount}`, 'coverage');
  const run = await runVitest('vitest-typescript', ['run', '--coverage'], { ...env, FIXTURE_REPORTS_DIR: reports });
  return { run, reports };
}

function routeDataText(reports: string): string {
  return JSON.stringify(routeData(readRouteReport(reports)));
}

function thresholdLines(output: string): string[] {
  return output.split('\n').filter((line) => line.includes('does not meet'));
}

let passing: { run: ChildRun; reports: string };

beforeAll(async () => {
  passing = await fixtureRun(MET_THRESHOLD);
});

afterAll(() => work.remove());

describe('route report and policies in a real Vitest run', () => {
  it('passes with the summary printed when every route policy and source threshold passes', () => {
    expect(passing.run.exitCode, passing.run.output).toBe(0);
    expect(passing.run.output).toContain('Route coverage: 2 discovered, 2 exercised, 0 not exercised, 0 exempt');
    expect(readRouteReport(passing.reports)).toMatchObject({
      run: { full: true, configFile: 'routecov.config.ts' },
      policies: { failures: [], publicRoutes: { enforced: true, notAllowlisted: [] } },
    });
  });

  it('writes the same report in two full runs, apart from run metadata', async () => {
    const second = await fixtureRun(MET_THRESHOLD);

    expect(second.run.exitCode, second.run.output).toBe(0);
    // Compared as text, so key order and list order must match as well.
    expect(routeDataText(second.reports)).toBe(routeDataText(passing.reports));
  });

  it('fails the run when a route policy fails, with source coverage and thresholds unaffected', async () => {
    const failing = await fixtureRun({ ...MET_THRESHOLD, FIXTURE_ALLOW_PUBLIC: 'false' });

    expect(failing.run.exitCode, failing.run.output).toBe(1);
    expect(failing.run.output).toContain(
      'routecov: route policies failed:\n' +
        '- public-routes: GET /status in application "accounts" has auth posture public and matches no public route allowlist entry',
    );
    expect(thresholdLines(failing.run.output)).toEqual([]);
    expect(readSourceReport(failing.reports)).toBe(readSourceReport(passing.reports));
    expect(readRouteReport(failing.reports)).toMatchObject({
      policies: {
        failures: [{ policy: 'public-routes' }],
        publicRoutes: { notAllowlisted: [{ app: 'accounts', method: 'GET', template: '/status', posture: 'public' }] },
      },
    });
  });

  it('fails the run when a source threshold fails, with route results unchanged', async () => {
    const failing = await fixtureRun(FAILED_THRESHOLD);

    expect(failing.run.exitCode, failing.run.output).toBe(1);
    expect(thresholdLines(failing.run.output)).toHaveLength(1);
    expect(failing.run.output).not.toContain('route policies failed');
    expect(routeData(readRouteReport(failing.reports))).toEqual(routeData(readRouteReport(passing.reports)));
  });

  it('reports both a source threshold failure and a route policy failure', async () => {
    const failing = await fixtureRun({ ...FAILED_THRESHOLD, FIXTURE_ALLOW_PUBLIC: 'false' });

    expect(failing.run.exitCode, failing.run.output).toBe(1);
    expect(thresholdLines(failing.run.output)).toHaveLength(1);
    expect(failing.run.output).toContain('routecov: route policies failed:');
  });
});
