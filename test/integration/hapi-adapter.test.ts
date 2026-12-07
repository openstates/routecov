import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { defaultPolicies, expectedRoute } from './expected-report.js';
import { createWorkDirectory, hasRouteReport, readRouteReport, routeData, runVitest } from './run-vitest.js';

const work = createWorkDirectory();
const USERS_TEST = 'test/users.test.js';
const ERRORS_TEST = 'test/errors.test.js';
const PUBLIC = { posture: 'public' };
const PROTECTED = { posture: 'protected', strategies: ['token'] };

// Route data that a full run of the hapi-app fixture records, without run metadata.
const HAPI_APP_ROUTE_DATA = {
  schemaVersion: 1,
  totals: { discovered: 7, exercised: 6, notExercised: 1, exempt: 0, requests: 9 },
  applications: [
    { app: 'api', adapters: ['hapi'], routes: { discovered: 7, exercised: 6, notExercised: 1, exempt: 0 }, labels: [] },
  ],
  routes: [
    expectedRoute('GET', '/crash', PUBLIC, { statuses: [[500, 'server-error']], testFiles: [ERRORS_TEST] }),
    expectedRoute('GET', '/health', PUBLIC, { statuses: [[200, 'success']], testFiles: [ERRORS_TEST] }),
    expectedRoute('POST', '/users', PROTECTED, {
      statuses: [
        [201, 'success'],
        [400, 'validation'],
      ],
      testFiles: [USERS_TEST],
    }),
    expectedRoute('GET', '/users/me', PROTECTED, { statuses: [[200, 'success']], testFiles: [USERS_TEST] }),
    expectedRoute('DELETE', '/users/{id}', { ...PROTECTED, scopes: ['admin'] }, {
      statuses: [[403, 'forbidden']],
      testFiles: [USERS_TEST],
    }),
    expectedRoute('GET', '/users/{id}', PROTECTED, {
      statuses: [
        [200, 'success'],
        [401, 'unauthenticated'],
        [404, 'not-found'],
      ],
      cases: [{ name: 'other-tenant', status: 404, count: 1 }],
      testFiles: [USERS_TEST],
    }),
    expectedRoute('GET', '/v1/reports', PROTECTED),
  ],
  unmatched: {
    total: 1,
    examples: [{ app: 'api', method: 'GET', path: '/missing', status: 404, count: 1, testFiles: [ERRORS_TEST] }],
  },
  policies: defaultPolicies([
    { method: 'GET', template: '/crash', posture: 'public' },
    { method: 'GET', template: '/health', posture: 'public' },
  ]),
};

afterAll(() => work.remove());

describe.each(['hapi20', 'hapi21'])('Hapi adapter through the routecov provider (%s)', (hapiPackage) => {
  it('reports the inventory with auth posture, every response status, declared cases and unmatched requests', async () => {
    const reports = path.join(work.directory, hapiPackage, 'coverage');

    const run = await runVitest('hapi-app', ['run', '--coverage'], {
      FIXTURE_HAPI: hapiPackage,
      FIXTURE_REPORTS_DIR: reports,
    });

    expect(run.exitCode, run.output).toBe(0);
    const report = readRouteReport(reports);
    expect(report.run).toEqual({ full: true, configFile: null });
    expect(routeData(report)).toEqual(HAPI_APP_ROUTE_DATA);
  });

  it('fails the run with the test file named when a request declares an invalid case name', async () => {
    const reports = path.join(work.directory, `${hapiPackage}-invalid-case`, 'coverage');

    const run = await runVitest('hapi-app', ['run', '--coverage'], {
      FIXTURE_HAPI: hapiPackage,
      FIXTURE_INVALID_CASE: 'true',
      FIXTURE_REPORTS_DIR: reports,
    });

    expect(run.exitCode, run.output).toBe(1);
    expect(run.output).toContain('Invalid case name "Other Tenant"');
    expect(run.output).toContain(`Test files: ${ERRORS_TEST}`);
    expect(hasRouteReport(reports)).toBe(false);
  });
});
