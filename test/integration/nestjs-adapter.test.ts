import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { createWorkDirectory, hasRouteReport, readRouteReport, routeData, runVitest } from './run-vitest.js';

const work = createWorkDirectory();
const USERS_TEST = 'test/users.test.ts';
const ERRORS_TEST = 'test/errors.test.ts';
const PROTECTED = { posture: 'protected' };
const ADMIN_ONLY = { posture: 'protected', roles: ['admin'] };

// The fixture runs on the root dependencies (NestJS 12 on Express 5) and on the oldest
// supported stack (NestJS 10 on Express 4) installed in test/stacks/nest-10.
const STACKS: ReadonlyArray<{ readonly stack: string; readonly env: Record<string, string> }> = [
  {
    stack: 'nest-10',
    env: {
      FIXTURE_NEST_MODULES: fileURLToPath(new URL('../stacks/nest-10/node_modules', import.meta.url)),
      FIXTURE_NEST_VERSION: '10.2.10',
    },
  },
  { stack: 'nest-12', env: { FIXTURE_NEST_VERSION: '12.6.3' } },
];

function request(method: string, template: string, status: number, testFile: string, cases: string[] = []) {
  return { app: 'api', method, template, status, cases, count: 1, testFiles: [testFile] };
}

// Route data that a full run of the nest-app fixture records, without run metadata. Nest
// 12's not-found routes for /health and under /v2 are not listed.
const NEST_APP_ROUTE_DATA = {
  provisional: true,
  applications: [{ adapter: 'nestjs', app: 'api' }],
  inventory: [
    { app: 'api', method: 'GET', template: '/health', auth: { posture: 'public' } },
    { app: 'api', method: 'GET', template: '/legacy/status', auth: { posture: 'unknown' } },
    { app: 'api', method: 'GET', template: '/v2/admin/reports', auth: ADMIN_ONLY },
    { app: 'api', method: 'GET', template: '/v2/crash', auth: { posture: 'public' } },
    { app: 'api', method: 'POST', template: '/v2/users', auth: PROTECTED },
    { app: 'api', method: 'DELETE', template: '/v2/users/:id', auth: ADMIN_ONLY },
    { app: 'api', method: 'GET', template: '/v2/users/:id', auth: PROTECTED },
    { app: 'api', method: 'GET', template: '/v2/users/me', auth: PROTECTED },
  ],
  requests: [
    request('GET', '/health', 200, ERRORS_TEST),
    request('GET', '/legacy/status', 200, ERRORS_TEST),
    request('GET', '/v2/crash', 500, ERRORS_TEST),
    request('POST', '/v2/users', 201, USERS_TEST),
    request('POST', '/v2/users', 400, USERS_TEST),
    request('POST', '/v2/users', 409, USERS_TEST),
    request('DELETE', '/v2/users/:id', 403, USERS_TEST),
    request('GET', '/v2/users/:id', 200, USERS_TEST),
    request('GET', '/v2/users/:id', 403, USERS_TEST),
    request('GET', '/v2/users/:id', 404, USERS_TEST, ['other-tenant']),
    request('GET', '/v2/users/me', 200, USERS_TEST),
  ],
  unmatched: {
    total: 1,
    examples: [{ app: 'api', method: 'GET', path: '/v2/missing', status: 404, count: 1, testFiles: [ERRORS_TEST] }],
  },
  errors: [],
};

afterAll(() => work.remove());

describe.each(STACKS)('NestJS adapter through the routecov provider ($stack)', ({ stack, env }) => {
  it('reports the inventory with auth posture, guard, pipe and filter statuses, declared cases and unmatched requests', async () => {
    const reports = path.join(work.directory, stack, 'coverage');

    const run = await runVitest('nest-app', ['run', '--coverage'], { ...env, FIXTURE_REPORTS_DIR: reports });

    expect(run.exitCode, run.output).toBe(0);
    const report = readRouteReport(reports);
    expect(report.run).toEqual({ full: true, configFile: null });
    expect(routeData(report)).toEqual(NEST_APP_ROUTE_DATA);
  });

  it('fails the run with the test file named when a request declares an invalid case name', async () => {
    const reports = path.join(work.directory, `${stack}-invalid-case`, 'coverage');

    const run = await runVitest('nest-app', ['run', '--coverage'], {
      ...env,
      FIXTURE_INVALID_CASE: 'true',
      FIXTURE_REPORTS_DIR: reports,
    });

    expect(run.exitCode, run.output).toBe(1);
    expect(run.output).toContain('Invalid case name "Other Tenant"');
    expect(run.output).toContain(`Test files: ${ERRORS_TEST}`);
    expect(hasRouteReport(reports)).toBe(false);
  });
});
