import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { defaultPolicies, expectedRoute } from './expected-report.js';
import { createWorkDirectory, hasRouteReport, readRouteReport, routeData, runVitest } from './run-vitest.js';

const work = createWorkDirectory();
const USERS_TEST = 'test/users.test.ts';
const ERRORS_TEST = 'test/errors.test.ts';
const PUBLIC = { posture: 'public' };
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

// Route data that a full run of the nest-app fixture records, without run metadata. Nest
// 12's not-found routes for /health and under /v2 are not listed.
const NEST_APP_ROUTE_DATA = {
  schemaVersion: 1,
  totals: { discovered: 8, exercised: 7, notExercised: 1, exempt: 0, requests: 11 },
  applications: [
    { app: 'api', adapters: ['nestjs'], routes: { discovered: 8, exercised: 7, notExercised: 1, exempt: 0 }, labels: [] },
  ],
  routes: [
    expectedRoute('GET', '/health', PUBLIC, { statuses: [[200, 'success']], testFiles: [ERRORS_TEST] }),
    expectedRoute('GET', '/legacy/status', { posture: 'unknown' }, { statuses: [[200, 'success']], testFiles: [ERRORS_TEST] }),
    expectedRoute('GET', '/v2/admin/reports', ADMIN_ONLY),
    expectedRoute('GET', '/v2/crash', PUBLIC, { statuses: [[500, 'server-error']], testFiles: [ERRORS_TEST] }),
    expectedRoute('POST', '/v2/users', PROTECTED, {
      statuses: [
        [201, 'success'],
        [400, 'validation'],
        [409, 'other'],
      ],
      testFiles: [USERS_TEST],
    }),
    expectedRoute('DELETE', '/v2/users/:id', ADMIN_ONLY, { statuses: [[403, 'forbidden']], testFiles: [USERS_TEST] }),
    expectedRoute('GET', '/v2/users/:id', PROTECTED, {
      statuses: [
        [200, 'success'],
        [403, 'forbidden'],
        [404, 'not-found'],
      ],
      cases: [{ name: 'other-tenant', status: 404, count: 1 }],
      testFiles: [USERS_TEST],
    }),
    expectedRoute('GET', '/v2/users/me', PROTECTED, { statuses: [[200, 'success']], testFiles: [USERS_TEST] }),
  ],
  unmatched: {
    total: 1,
    examples: [{ app: 'api', method: 'GET', path: '/v2/missing', status: 404, count: 1, testFiles: [ERRORS_TEST] }],
  },
  policies: defaultPolicies([
    { method: 'GET', template: '/health', posture: 'public' },
    { method: 'GET', template: '/legacy/status', posture: 'unknown' },
    { method: 'GET', template: '/v2/crash', posture: 'public' },
  ]),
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
