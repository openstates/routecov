// One test per scenario of the route-coverage-policy spec, plus the policy result's shape.
import { describe, expect, it } from 'vitest';
import type { BaselineState } from '../../src/policy/baseline.js';
import { evaluatePolicies, type PolicyInput } from '../../src/policy/policies.js';
import type { RoutecovConfig } from '../../src/index.js';
import { config, request, route } from './support.js';

const users = route('GET', '/users');
const reports = route('GET', '/reports');
const login = route('POST', '/login', 'public');
const health = route('GET', '/health', 'public');
const createAdmin = route('POST', '/admin/users');

function run(settings: RoutecovConfig, overrides: Partial<PolicyInput> = {}) {
  return evaluatePolicies({
    config: config(settings),
    inventory: [users, reports, login, health, createAdmin],
    requests: [request(users, 200), request(login, 200), request(createAdmin, 201), request(createAdmin, 400)],
    full: true,
    baseline: null,
    ...overrides,
  });
}

function baselineWith(...templates: string[]): BaselineState {
  return {
    status: 'loaded',
    file: 'routecov.baseline.json',
    routes: templates.map((template) => ({ app: 'api', method: 'GET', template })),
  };
}

describe('report without failing by default', () => {
  it('does not fail when routes are not exercised and no policy is enabled', () => {
    const result = run({
      expect: [{ route: 'POST /admin/users', outcomes: ['forbidden'] }],
      exempt: [{ route: 'GET /removed', reason: 'gone' }],
      baseline: {},
    });

    expect(result.failures).toEqual([]);
    expect(result.skipped).toEqual([]);
    expect(result.routes.filter((evaluation) => !evaluation.exercised).map(({ template }) => template)).toEqual([
      '/health',
      '/reports',
    ]);
  });
});

describe('exempt routes with a reason', () => {
  it('lists an exempt route with its reason and leaves it out of every policy check', () => {
    const result = run(
      {
        exempt: [{ route: 'GET /health', reason: 'probed by the load balancer' }],
        expect: [{ route: '* /**', outcomes: ['success'] }],
        publicRoutes: { enforce: true, allow: [{ route: 'POST /login', reason: 'sign-in' }] },
        baseline: { failOnNewUntested: true },
        failOnUnmetExpectations: true,
      },
      { baseline: baselineWith('/reports') },
    );

    expect(result.routes.find(({ template }) => template === '/health')).toMatchObject({
      exemptReason: 'probed by the load balancer',
      unmet: { outcomes: [], cases: [] },
    });
    expect(result.failures.map(({ message }) => message)).toEqual([
      'GET /reports in application "api" has unmet expectations: outcomes success',
    ]);
  });
});

describe('unmet-expectation policy', () => {
  const expectations: RoutecovConfig['expect'] = [
    { route: 'POST /admin/users', outcomes: ['success', 'validation', 'unauthenticated', 'forbidden'] },
    { route: 'POST /admin/users', cases: ['other-tenant'] },
  ];

  it('fails a full run and lists each route with its unmet classes and cases', () => {
    const result = run({ expect: expectations, failOnUnmetExpectations: true });

    expect(result.failures).toEqual([
      {
        policy: 'unmet-expectations',
        message:
          'POST /admin/users in application "api" has unmet expectations: outcomes unauthenticated, forbidden; cases other-tenant',
      },
    ]);
  });

  it('reports unmet expectations without failing when the policy is off', () => {
    const result = run({ expect: expectations });

    expect(result.failures).toEqual([]);
    expect(result.routes.find(({ template }) => template === '/admin/users')?.unmet).toEqual({
      outcomes: ['unauthenticated', 'forbidden'],
      cases: ['other-tenant'],
    });
  });
});

describe('public-route policy', () => {
  it('fails and names a public route that matches no allowlist entry', () => {
    const result = run({ publicRoutes: { enforce: true, allow: [{ route: 'POST /login', reason: 'sign-in' }] } });

    expect(result.failures).toEqual([
      {
        policy: 'public-routes',
        message: 'GET /health in application "api" has auth posture public and matches no public route allowlist entry',
      },
    ]);
  });

  it('does not fail because of an allowlisted public route, and keeps its reason', () => {
    const result = run({
      publicRoutes: {
        enforce: true,
        allow: [
          { route: 'POST /login', reason: 'sign-in' },
          { route: 'GET /health', reason: 'probed by the load balancer' },
        ],
      },
    });

    expect(result.failures).toEqual([]);
    expect(result.routes.find(({ template }) => template === '/login')?.publicReason).toBe('sign-in');
  });

  it('fails and says the auth posture could not be determined for an unknown route', () => {
    const legacy = route('GET', '/legacy/status', 'unknown');
    const result = run({ publicRoutes: { enforce: true } }, { inventory: [legacy], requests: [] });

    expect(result.failures).toEqual([
      {
        policy: 'public-routes',
        message:
          'GET /legacy/status in application "api" matches no public route allowlist entry, and its auth posture could not be determined',
      },
    ]);
  });

  it('lists routes that need an allowlist entry without failing when the policy is off', () => {
    const result = run({});

    expect(result.failures).toEqual([]);
    expect(result.publicRoutesNotAllowlisted.map(({ template }) => template)).toEqual(['/health', '/login']);
  });

  it('still checks every discovered route on a partial run', () => {
    const result = run({ publicRoutes: { enforce: true, allow: [{ route: 'POST /login', reason: 'sign-in' }] } }, { full: false });

    expect(result.failures.map(({ policy }) => policy)).toEqual(['public-routes']);
  });
});

describe('stale configuration', () => {
  const settings: RoutecovConfig = {
    exempt: [{ route: 'GET /removed', reason: 'deleted endpoint' }],
    labels: [{ name: 'tier-0', route: '* /admin/**' }],
  };

  it('lists an exemption whose route is no longer discovered as stale in a full run', () => {
    const result = run(settings);

    expect(result.staleEntries).toEqual(['exempt[0] (route "GET /removed")']);
    expect(result.failures).toEqual([]);
  });

  it('fails and names the entry when the stale-configuration policy is enabled', () => {
    const result = run({ ...settings, failOnStaleConfig: true });

    expect(result.failures).toEqual([{ policy: 'stale-config', message: 'exempt[0] (route "GET /removed") matches no discovered route' }]);
  });
});

describe('baseline', () => {
  const enabled: RoutecovConfig = { baseline: { failOnNewUntested: true } };

  it('fails and names a new route that is neither exercised, exempt nor in the baseline', () => {
    const result = run(enabled, { baseline: baselineWith() });

    expect(result.failures).toEqual([
      {
        policy: 'baseline',
        message:
          'GET /health in application "api" is not exercised, not exempt and not listed in the baseline file routecov.baseline.json',
      },
      {
        policy: 'baseline',
        message:
          'GET /reports in application "api" is not exercised, not exempt and not listed in the baseline file routecov.baseline.json',
      },
    ]);
  });

  it('does not fail for a known gap listed in the baseline', () => {
    const result = run(enabled, { baseline: baselineWith('/health', '/reports') });

    expect(result.failures).toEqual([]);
    expect(result.baseline).toEqual({ file: 'routecov.baseline.json', missing: false, newUntested: [], removable: [] });
  });

  it('says a baseline entry can be removed once its route is exercised, without failing', () => {
    const result = run(enabled, { baseline: baselineWith('/health', '/reports', '/users') });

    expect(result.failures).toEqual([]);
    expect(result.baseline?.removable).toEqual([{ app: 'api', method: 'GET', template: '/users', reason: 'exercised' }]);
  });

  it('fails with instructions to create the file when the baseline file does not exist', () => {
    const result = run(enabled, { baseline: { status: 'missing', file: 'routecov.baseline.json' } });

    expect(result.failures).toEqual([
      {
        policy: 'baseline',
        message:
          'the baseline file routecov.baseline.json does not exist. Create it with "routecov baseline update" after a full coverage run.',
      },
    ]);
  });

  it('compares with the baseline without failing when baseline checking is off', () => {
    const result = run({ baseline: {} }, { baseline: { status: 'missing', file: 'routecov.baseline.json' } });

    expect(result.failures).toEqual([]);
    expect(result.baseline).toMatchObject({ missing: true });
  });
});

describe('partial runs', () => {
  const everyGapPolicy: RoutecovConfig = {
    exempt: [{ route: 'GET /removed', reason: 'deleted endpoint' }],
    expect: [{ route: 'POST /admin/users', outcomes: ['forbidden'] }],
    baseline: { failOnNewUntested: true },
    failOnUnmetExpectations: true,
    failOnStaleConfig: true,
  };

  it('does not fail for routes not exercised, unmet expectations or stale entries, and lists the skipped policies', () => {
    const result = run(everyGapPolicy, { full: false, baseline: baselineWith() });

    expect(result.failures).toEqual([]);
    expect(result.skipped).toEqual(['baseline', 'unmet-expectations', 'stale-config']);
    expect(result.staleEntries).toBeNull();
    expect(result.baseline).toBeNull();
  });

  it('fails the same configuration on a full run', () => {
    const result = run(everyGapPolicy, { baseline: baselineWith() });

    expect(result.failures.map(({ policy }) => policy)).toEqual(['baseline', 'baseline', 'unmet-expectations', 'stale-config']);
    expect(result.skipped).toEqual([]);
  });

  it('lists no skipped policies when none is enabled', () => {
    expect(run({}, { full: false }).skipped).toEqual([]);
  });
});
