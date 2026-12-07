import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createWorkDirectory, hasRouteReport, readRouteReport, routeData, runVitest } from './run-vitest.js';

const work = createWorkDirectory();
const USERS_TEST = 'test/users.test.js';
const ERRORS_TEST = 'test/errors.test.js';
const PROTECTED = { posture: 'protected', strategies: ['token'] };

function request(method: string, template: string, status: number, testFile: string, cases: string[] = []) {
  return { app: 'api', method, template, status, cases, count: 1, testFiles: [testFile] };
}

// Route data that a full run of the hapi-app fixture records, without run metadata.
const HAPI_APP_ROUTE_DATA = {
  provisional: true,
  applications: [{ adapter: 'hapi', app: 'api' }],
  inventory: [
    { app: 'api', method: 'GET', template: '/crash', auth: { posture: 'public' } },
    { app: 'api', method: 'GET', template: '/health', auth: { posture: 'public' } },
    { app: 'api', method: 'POST', template: '/users', auth: PROTECTED },
    { app: 'api', method: 'GET', template: '/users/me', auth: PROTECTED },
    { app: 'api', method: 'DELETE', template: '/users/{id}', auth: { ...PROTECTED, scopes: ['admin'] } },
    { app: 'api', method: 'GET', template: '/users/{id}', auth: PROTECTED },
    { app: 'api', method: 'GET', template: '/v1/reports', auth: PROTECTED },
  ],
  requests: [
    request('GET', '/crash', 500, ERRORS_TEST),
    request('GET', '/health', 200, ERRORS_TEST),
    request('POST', '/users', 201, USERS_TEST),
    request('POST', '/users', 400, USERS_TEST),
    request('GET', '/users/me', 200, USERS_TEST),
    request('DELETE', '/users/{id}', 403, USERS_TEST),
    request('GET', '/users/{id}', 200, USERS_TEST),
    request('GET', '/users/{id}', 401, USERS_TEST),
    request('GET', '/users/{id}', 404, USERS_TEST, ['other-tenant']),
  ],
  unmatched: {
    total: 1,
    examples: [{ app: 'api', method: 'GET', path: '/missing', status: 404, count: 1, testFiles: [ERRORS_TEST] }],
  },
  errors: [],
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
