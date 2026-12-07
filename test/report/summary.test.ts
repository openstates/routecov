import { describe, expect, it } from 'vitest';
import { formatPolicyFailures, formatSummary } from '../../src/report/summary.js';
import { report, request, route, unmatched, type ReportOptions } from './support.js';

const TEST = 'test/a.test.ts';

const getUser = route('GET', '/users/{id}');
const createUser = route('POST', '/users');
const deleteUser = route('DELETE', '/users/{id}');
const health = route('GET', '/health', 'public');

function summaryOf(options: ReportOptions, limit = 20): string {
  return formatSummary(report(options), limit);
}

describe('counts sections', () => {
  it('prints totals and per-application counts', () => {
    const adminReports = route('GET', '/admin/reports', 'protected', 'admin');

    expect(
      summaryOf({
        inventory: [getUser, createUser, health, adminReports],
        requests: [request(getUser, 200, [TEST]), request(adminReports, 200, [TEST])],
        config: { exempt: [{ route: 'GET /health', reason: 'probed by the load balancer' }] },
      }),
    ).toMatchInlineSnapshot(`
      "Route coverage: 4 discovered, 2 exercised, 1 not exercised, 1 exempt
        admin: 1 discovered, 1 exercised, 0 not exercised, 0 exempt
        api: 3 discovered, 1 exercised, 1 not exercised, 1 exempt

      Routes not exercised (1):
        api POST /users"
    `);
  });

  it('prints counts per application and label when labels are configured', () => {
    expect(
      summaryOf({
        inventory: [getUser, createUser, health],
        requests: [request(getUser, 200, [TEST]), request(health, 200, [TEST])],
        config: {
          labels: [
            { name: 'tier-0', route: '* /users/**' },
            { name: 'tier-0', route: 'POST /users' },
            { name: 'reads', route: 'GET /**' },
          ],
        },
      }),
    ).toMatchInlineSnapshot(`
      "Route coverage: 3 discovered, 2 exercised, 1 not exercised, 0 exempt
        api: 3 discovered, 2 exercised, 1 not exercised, 0 exempt
          reads: 2 discovered, 2 exercised, 0 not exercised, 0 exempt
          tier-0: 2 discovered, 1 exercised, 1 not exercised, 0 exempt

      Routes not exercised (1):
        api POST /users

      Public routes not allowlisted (1):
        api GET /health: posture public"
    `);
  });

  it('lists routes not exercised up to the summary limit and says how many more are in the report', () => {
    expect(summaryOf({ inventory: [getUser, createUser, deleteUser, health] }, 2)).toMatchInlineSnapshot(`
      "Route coverage: 4 discovered, 0 exercised, 4 not exercised, 0 exempt
        api: 4 discovered, 0 exercised, 4 not exercised, 0 exempt

      No requests were recorded. routecov sees requests only in Vitest test workers, so a server started in another process records nothing; see Limitations in the routecov Vitest documentation.

      Routes not exercised (4):
        api GET /health
        api POST /users
        and 2 more in routecov.json

      Public routes not allowlisted (1):
        api GET /health: posture public"
    `);
  });

  it('states that a partial run may not show every exercised route, and which policies it skipped', () => {
    expect(
      summaryOf({
        inventory: [getUser, createUser],
        requests: [request(getUser, 200, [TEST])],
        config: { baseline: { failOnNewUntested: true }, failOnUnmetExpectations: true },
        full: false,
      }),
    ).toMatchInlineSnapshot(`
      "Route coverage: 2 discovered, 1 exercised, 1 not exercised, 0 exempt
        api: 2 discovered, 1 exercised, 1 not exercised, 0 exempt

      Partial run: not every test file ran, so routes listed as not exercised may be covered by tests that did not run.
      Route policies skipped for a partial run: baseline, unmet-expectations.

      Routes not exercised (1):
        api POST /users"
    `);
  });

  it('says how to attach an application when no routes were discovered', () => {
    expect(summaryOf({ inventory: [] })).toMatchInlineSnapshot(`"Route coverage: no routes were discovered, because no test attached an application. Attach each application in the tests that start it, with attachHapi() from routecov/hapi or attachNest() from routecov/nestjs."`);
  });

  it('hints at servers in other processes when a full run recorded no requests', () => {
    expect(summaryOf({ inventory: [getUser] })).toMatchInlineSnapshot(`
      "Route coverage: 1 discovered, 0 exercised, 1 not exercised, 0 exempt
        api: 1 discovered, 0 exercised, 1 not exercised, 0 exempt

      No requests were recorded. routecov sees requests only in Vitest test workers, so a server started in another process records nothing; see Limitations in the routecov Vitest documentation.

      Routes not exercised (1):
        api GET /users/{id}"
    `);
  });

  it('gives no zero-requests hint for a partial run, or when only unmatched requests were recorded', () => {
    expect(summaryOf({ inventory: [getUser], full: false })).not.toContain('No requests were recorded');
    expect(summaryOf({ inventory: [getUser], unmatched: [unmatched('/missing', 404)] })).not.toContain(
      'No requests were recorded',
    );
  });
});

describe('findings sections', () => {
  it('lists unmet expected outcomes and cases', () => {
    expect(
      summaryOf({
        inventory: [createUser, getUser],
        requests: [request(createUser, 201, [TEST]), request(getUser, 200, [TEST])],
        config: {
          expect: [
            { route: 'POST /users', outcomes: ['success', 'validation', 'unauthenticated'] },
            { route: '* /users/**', cases: ['other-tenant'] },
          ],
        },
      }),
    ).toMatchInlineSnapshot(`
      "Route coverage: 2 discovered, 2 exercised, 0 not exercised, 0 exempt
        api: 2 discovered, 2 exercised, 0 not exercised, 0 exempt

      Routes with unmet expectations (2):
        api POST /users: outcomes validation, unauthenticated
        api GET /users/{id}: cases other-tenant"
    `);
  });

  it('lists public routes that match no allowlist entry', () => {
    const legacy = route('GET', '/legacy/status', 'unknown');

    expect(
      summaryOf({ inventory: [health, legacy], requests: [request(health, 200, [TEST]), request(legacy, 200, [TEST])] }),
    ).toMatchInlineSnapshot(`
      "Route coverage: 2 discovered, 2 exercised, 0 not exercised, 0 exempt
        api: 2 discovered, 2 exercised, 0 not exercised, 0 exempt

      Public routes not allowlisted (2):
        api GET /health: posture public
        api GET /legacy/status: posture unknown"
    `);
  });

  it('lists stale configuration entries in a full run', () => {
    expect(
      summaryOf({
        inventory: [getUser],
        requests: [request(getUser, 200, [TEST])],
        config: { exempt: [{ route: 'GET /removed', reason: 'deleted' }], labels: [{ name: 'billing', route: '* /billing/**' }] },
      }),
    ).toMatchInlineSnapshot(`
      "Route coverage: 1 discovered, 1 exercised, 0 not exercised, 0 exempt
        api: 1 discovered, 1 exercised, 0 not exercised, 0 exempt
          unlabeled: 1 discovered, 1 exercised, 0 not exercised, 0 exempt

      Stale configuration entries (2):
        labels[0] (route "* /billing/**")
        exempt[0] (route "GET /removed")"
    `);
  });

  it('lists baseline entries that can be removed', () => {
    expect(
      summaryOf({
        inventory: [getUser, health],
        requests: [request(getUser, 200, [TEST])],
        config: { exempt: [{ route: 'GET /health', reason: 'probed by the load balancer' }], baseline: {} },
        baseline: {
          status: 'loaded',
          file: 'routecov.baseline.json',
          routes: [
            { app: 'api', method: 'GET', template: '/users/{id}' },
            { app: 'api', method: 'GET', template: '/health' },
            { app: 'api', method: 'GET', template: '/removed' },
          ],
        },
      }),
    ).toMatchInlineSnapshot(`
      "Route coverage: 2 discovered, 1 exercised, 0 not exercised, 1 exempt
        api: 2 discovered, 1 exercised, 0 not exercised, 1 exempt

      Baseline entries that can be removed (3):
        api GET /health: now exempt
        api GET /removed: no longer discovered
        api GET /users/{id}: now exercised"
    `);
  });

  it('lists unmatched requests', () => {
    expect(
      summaryOf({
        inventory: [getUser],
        requests: [request(getUser, 200, [TEST])],
        unmatched: [unmatched('/missing', 404, 2), unmatched('/v1/old', 410)],
      }),
    ).toMatchInlineSnapshot(`
      "Route coverage: 1 discovered, 1 exercised, 0 not exercised, 0 exempt
        api: 1 discovered, 1 exercised, 0 not exercised, 0 exempt

      Unmatched requests (3 requests):
        api GET /missing: 404 (2 requests)
        api GET /v1/old: 410 (1 request)"
    `);
  });

  it('lists routes that returned a 5xx status', () => {
    expect(
      summaryOf({
        inventory: [getUser, createUser],
        requests: [
          request(getUser, 200, [TEST]),
          request(getUser, 500, [TEST], { count: 2 }),
          request(getUser, 503, [TEST]),
          request(createUser, 201, [TEST]),
        ],
      }),
    ).toMatchInlineSnapshot(`
      "Route coverage: 2 discovered, 2 exercised, 0 not exercised, 0 exempt
        api: 2 discovered, 2 exercised, 0 not exercised, 0 exempt

      Routes that returned a 5xx status (1):
        api GET /users/{id}: 500 (2 requests), 503 (1 request)"
    `);
  });
});

describe('policy failures', () => {
  it('lists each failure with its policy', () => {
    const built = report({ inventory: [health], config: { publicRoutes: { enforce: true }, failOnUnmetExpectations: true } });

    expect(formatPolicyFailures(built.policies.failures)).toMatchInlineSnapshot(`
      "routecov: route policies failed:
      - public-routes: GET /health in application "api" has auth posture public and matches no public route allowlist entry"
    `);
  });
});

describe('wording', () => {
  it('never says routes were tested, secure or authorized', () => {
    const legacy = route('GET', '/legacy/status', 'unknown');
    const everySection = [
      summaryOf({ inventory: [] }),
      summaryOf({ inventory: [getUser] }),
      summaryOf(
        {
          inventory: [getUser, createUser, deleteUser, health, legacy],
          requests: [request(getUser, 500, [TEST]), request(createUser, 201, [TEST])],
          unmatched: [unmatched('/missing', 404)],
          config: {
            labels: [{ name: 'tier-0', route: '* /users/**' }],
            exempt: [{ route: 'GET /gone', reason: 'removed' }],
            expect: [{ auth: 'protected', route: '* /**', outcomes: ['unauthenticated', 'forbidden'], cases: ['other-tenant'] }],
            publicRoutes: { enforce: true },
            baseline: { failOnNewUntested: true },
            failOnUnmetExpectations: true,
            failOnStaleConfig: true,
          },
          baseline: { status: 'loaded', file: 'routecov.baseline.json', routes: [{ app: 'api', method: 'GET', template: '/users/{id}' }] },
        },
        1,
      ),
      summaryOf({ inventory: [getUser], config: { baseline: { failOnNewUntested: true } }, full: false }),
      formatPolicyFailures(
        report({
          inventory: [getUser, health],
          config: {
            publicRoutes: { enforce: true },
            expect: [{ route: '* /**', outcomes: ['success'] }],
            failOnUnmetExpectations: true,
            failOnStaleConfig: true,
            exempt: [{ route: 'GET /gone', reason: 'removed' }],
            baseline: { failOnNewUntested: true },
          },
          baseline: { status: 'missing', file: 'routecov.baseline.json' },
        }).policies.failures,
      ),
    ].join('\n');

    expect(everySection).toContain('Routes with unmet expectations');
    expect(everySection.toLowerCase()).not.toMatch(/tested|secure|authorized/);
  });
});
