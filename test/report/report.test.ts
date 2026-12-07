import { describe, expect, it } from 'vitest';
import { assertValidReport } from '../support/report-schema.js';
import { report, request, route, unmatched } from './support.js';

const USERS_TEST = 'test/users.test.ts';
const ADMIN_TEST = 'test/admin.test.ts';

const getUser = route('GET', '/users/{id}');
const createUser = route('POST', '/users');
const health = route('GET', '/health', 'public');

describe('buildRouteReport', () => {
  it('lists each route with its statuses, classes, cases and test files', () => {
    const built = report({
      inventory: [getUser],
      requests: [
        request(getUser, 200, [USERS_TEST], { count: 2 }),
        request(getUser, 404, [ADMIN_TEST], { cases: ['other-tenant'] }),
        request(getUser, 404, [USERS_TEST]),
        request(getUser, 403, [ADMIN_TEST], { cases: ['expired-token', 'other-tenant'] }),
      ],
    });

    expect(built.routes).toEqual([
      {
        app: 'api',
        method: 'GET',
        template: '/users/{id}',
        auth: { posture: 'protected' },
        labels: [],
        exercised: true,
        requests: 5,
        statuses: [
          { status: 200, outcome: 'success', count: 2 },
          { status: 403, outcome: 'forbidden', count: 1 },
          { status: 404, outcome: 'not-found', count: 2 },
        ],
        cases: [
          { name: 'expired-token', status: 403, count: 1 },
          { name: 'other-tenant', status: 403, count: 1 },
          { name: 'other-tenant', status: 404, count: 1 },
        ],
        testFiles: [ADMIN_TEST, USERS_TEST],
        expected: { outcomes: [], cases: [] },
        unmet: { outcomes: [], cases: [] },
        exemptReason: null,
        publicReason: null,
      },
    ]);
    assertValidReport(built);
  });

  it('classifies statuses with the configured outcome classes and keeps the raw status', () => {
    const built = report({ inventory: [createUser], requests: [request(createUser, 409, [USERS_TEST])], config: { outcomes: { conflict: [409] } } });

    expect(built.routes[0]?.statuses).toEqual([{ status: 409, outcome: 'conflict', count: 1 }]);
  });

  it('records the run metadata', () => {
    expect(report({ inventory: [], full: false }).run).toEqual({ full: false, configFile: null });
    expect(report({ inventory: [], config: {} }).run).toEqual({ full: true, configFile: 'routecov.config.ts' });
  });

  it('counts exempt routes only as exempt, and other routes as exercised or not exercised', () => {
    const built = report({
      inventory: [getUser, createUser, health],
      requests: [request(getUser, 200, [USERS_TEST]), request(health, 200, [USERS_TEST])],
      config: { exempt: [{ route: 'GET /health', reason: 'probed by the load balancer' }] },
    });

    expect(built.totals).toEqual({ discovered: 3, exercised: 1, notExercised: 1, exempt: 1, requests: 2 });
    expect(built.routes.find(({ template }) => template === '/health')).toMatchObject({
      exercised: true,
      exemptReason: 'probed by the load balancer',
    });
  });

  it('counts routes per application and per label when labels are configured', () => {
    const adminReports = route('GET', '/admin/reports', 'protected', 'admin');
    const built = report({
      inventory: [getUser, createUser, adminReports],
      requests: [request(getUser, 200, [USERS_TEST])],
      config: { labels: [{ name: 'tier-0', route: '* /users/**' }] },
    });

    expect(built.applications).toEqual([
      {
        app: 'admin',
        adapters: ['fake'],
        routes: { discovered: 1, exercised: 0, notExercised: 1, exempt: 0 },
        labels: [{ name: 'unlabeled', routes: { discovered: 1, exercised: 0, notExercised: 1, exempt: 0 } }],
      },
      {
        app: 'api',
        adapters: ['fake'],
        routes: { discovered: 2, exercised: 1, notExercised: 1, exempt: 0 },
        labels: [
          { name: 'tier-0', routes: { discovered: 1, exercised: 1, notExercised: 0, exempt: 0 } },
          { name: 'unlabeled', routes: { discovered: 1, exercised: 0, notExercised: 1, exempt: 0 } },
        ],
      },
    ]);
  });

  it('reports expectations, reasons and every policy result', () => {
    const built = report({
      inventory: [getUser, createUser, health],
      requests: [request(createUser, 201, [USERS_TEST])],
      config: {
        expect: [{ route: 'POST /users', outcomes: ['success', 'validation'] }],
        publicRoutes: { enforce: true, allow: [{ route: 'POST /login', reason: 'sign-in' }] },
        baseline: { failOnNewUntested: true },
        failOnStaleConfig: true,
      },
      baseline: { status: 'loaded', file: 'routecov.baseline.json', routes: [{ app: 'api', method: 'POST', template: '/users' }] },
    });

    expect(built.routes.find(({ template }) => template === '/users')).toMatchObject({
      expected: { outcomes: ['success', 'validation'], cases: [] },
      unmet: { outcomes: ['validation'], cases: [] },
    });
    expect(built.policies).toEqual({
      failures: [
        {
          policy: 'public-routes',
          message: 'GET /health in application "api" has auth posture public and matches no public route allowlist entry',
        },
        {
          policy: 'baseline',
          message:
            'GET /health in application "api" is not exercised, not exempt and not listed in the baseline file routecov.baseline.json',
        },
        {
          policy: 'baseline',
          message:
            'GET /users/{id} in application "api" is not exercised, not exempt and not listed in the baseline file routecov.baseline.json',
        },
        { policy: 'stale-config', message: 'publicRoutes.allow[0] (route "POST /login") matches no discovered route' },
      ],
      skipped: [],
      publicRoutes: { enforced: true, notAllowlisted: [{ app: 'api', method: 'GET', template: '/health', posture: 'public' }] },
      unmetExpectations: { enforced: false, routes: [{ app: 'api', method: 'POST', template: '/users' }] },
      staleConfig: { enforced: true, entries: ['publicRoutes.allow[0] (route "POST /login")'] },
      baseline: {
        file: 'routecov.baseline.json',
        enforced: true,
        missing: false,
        newUntested: [
          { app: 'api', method: 'GET', template: '/health' },
          { app: 'api', method: 'GET', template: '/users/{id}' },
        ],
        removable: [{ app: 'api', method: 'POST', template: '/users', reason: 'exercised' }],
      },
    });
    assertValidReport(built);
  });

  it('marks coverage-gap checks as skipped on a partial run', () => {
    const built = report({
      inventory: [getUser],
      config: { baseline: { failOnNewUntested: true }, failOnStaleConfig: true, exempt: [{ route: 'GET /gone', reason: 'removed' }] },
      full: false,
    });

    expect(built.policies).toMatchObject({
      failures: [],
      skipped: ['baseline', 'stale-config'],
      staleConfig: { enforced: true, entries: null },
      baseline: null,
    });
    assertValidReport(built);
  });

  it('keeps unmatched requests', () => {
    const built = report({ inventory: [getUser], unmatched: [unmatched('/missing', 404, 2)] });

    expect(built.unmatched).toEqual({ total: 2, examples: [unmatched('/missing', 404, 2)] });
  });

  it('produces the same report whatever order the data arrives in', () => {
    const requests = [
      request(getUser, 404, [USERS_TEST], { cases: ['other-tenant'] }),
      request(getUser, 200, [ADMIN_TEST, USERS_TEST]),
      request(createUser, 201, [USERS_TEST]),
    ];
    const config = { labels: [{ name: 'users', route: '* /users/**' }] };

    const first = report({ inventory: [getUser, createUser, health], requests, config });
    const second = report({ inventory: [health, createUser, getUser], requests: [...requests].reverse(), config });

    expect(JSON.stringify(second)).toBe(JSON.stringify(first));
  });

  it('is valid against the schema when nothing was discovered', () => {
    assertValidReport(report({ inventory: [] }));
  });
});
