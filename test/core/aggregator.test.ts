import { afterEach, describe, expect, it } from 'vitest';
import { RouteDataError, RunAggregator, type SuiteKey } from '../../src/core/aggregator.js';
import { installRecorder, RECORDER_KEY } from '../../src/core/recorder.js';
import type { DiscoveredRoute } from '../../src/core/route.js';
import type { DrainedRouteData, RequestCount } from '../../src/core/route-data.js';

const USERS: DiscoveredRoute = { app: 'hapi', method: 'GET', template: '/users/{id}', auth: { posture: 'protected' } };
const HEALTH: DiscoveredRoute = { app: 'hapi', method: 'GET', template: '/health', auth: { posture: 'public' } };
const BETA: DiscoveredRoute = { app: 'hapi', method: 'GET', template: '/beta', auth: { posture: 'protected' } };

function suite(testFile: string, projectName = 'integration'): SuiteKey {
  return { projectName, environment: 'node', testFiles: [testFile] };
}

function usersRequest(count: number, status = 200): RequestCount {
  return { app: 'hapi', method: 'GET', template: '/users/{id}', status, cases: [], count };
}

function drained(overrides: Partial<DrainedRouteData> = {}): DrainedRouteData {
  return {
    applications: [{ adapter: 'hapi', app: 'hapi' }],
    inventory: { fingerprint: 'users-health', routes: [USERS, HEALTH] },
    requests: [],
    unmatched: { total: 0, examples: [] },
    errors: [],
    ...overrides,
  };
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, RECORDER_KEY);
});

describe('run aggregator', () => {
  it('adds up requests to one route from two workers and lists both test files', () => {
    const aggregator = new RunAggregator();

    aggregator.add(suite('test/b.test.ts'), drained({ requests: [usersRequest(1)] }));
    aggregator.add(suite('test/a.test.ts'), drained({ requests: [usersRequest(1)] }));

    expect(aggregator.summarize().requests).toEqual([
      { ...usersRequest(2), testFiles: ['test/a.test.ts', 'test/b.test.ts'] },
    ]);
  });

  it('keeps data from two Vitest projects that run the same test file', () => {
    const aggregator = new RunAggregator();

    aggregator.add(suite('test/users.test.ts', 'unit'), drained({ requests: [usersRequest(1)] }));
    aggregator.add(suite('test/users.test.ts', 'integration'), drained({ requests: [usersRequest(1)] }));

    expect(aggregator.summarize().requests).toEqual([{ ...usersRequest(2), testFiles: ['test/users.test.ts'] }]);
  });

  it('replaces earlier data when the same suite is rerun', () => {
    const aggregator = new RunAggregator();

    aggregator.add(suite('test/users.test.ts'), drained({ requests: [usersRequest(1, 500)] }));
    aggregator.add(suite('test/users.test.ts'), drained({ requests: [usersRequest(1, 200)] }));

    expect(aggregator.summarize().requests).toEqual([{ ...usersRequest(1, 200), testFiles: ['test/users.test.ts'] }]);
  });

  it('lists a route registered behind a feature flag once', () => {
    const aggregator = new RunAggregator();

    aggregator.add(suite('test/flag-on.test.ts'), drained({ inventory: { fingerprint: 'on', routes: [BETA, HEALTH] } }));
    aggregator.add(suite('test/flag-off.test.ts'), drained({ inventory: { fingerprint: 'off', routes: [HEALTH] } }));

    expect(aggregator.summarize().inventory).toEqual([BETA, HEALTH]);
  });

  it('resolves an inventory sent earlier by fingerprint', () => {
    const aggregator = new RunAggregator();

    aggregator.add(suite('test/a.test.ts'), drained());
    aggregator.add(suite('test/b.test.ts'), drained({ inventory: { fingerprint: 'users-health', routes: null } }));
    aggregator.clear();
    aggregator.add(suite('test/c.test.ts'), drained({ inventory: { fingerprint: 'users-health', routes: null } }));

    expect(aggregator.summarize().inventory).toEqual([HEALTH, USERS]);
  });

  it('fails, naming the test files, when an inventory fingerprint was never received', () => {
    const aggregator = new RunAggregator();

    expect(() =>
      aggregator.add(suite('test/a.test.ts'), drained({ inventory: { fingerprint: 'missing', routes: null } })),
    ).toThrow(
      'routecov: route data from test/a.test.ts refers to route inventory missing, which was never received.',
    );
  });

  it('reports an invalid case recorded by a worker with the test file that sent it', () => {
    const recorder = installRecorder();
    recorder.recordResponse({ route: USERS, status: 404, caseHeader: 'Other Tenant' });
    const payload: unknown = JSON.parse(JSON.stringify(recorder.drain()));
    const aggregator = new RunAggregator();

    aggregator.add(suite('test/users.test.ts'), payload);
    const [error, ...others] = aggregator.summarize().errors;

    expect(others).toEqual([]);
    expect(error?.testFiles).toEqual(['test/users.test.ts']);
    expect(error?.message).toContain('Invalid case name "Other Tenant"');
  });

  it('combines unmatched requests with their test files', () => {
    const aggregator = new RunAggregator();
    const example = { app: 'hapi', method: 'GET', path: '/missing', status: 404 };

    aggregator.add(suite('test/a.test.ts'), drained({ unmatched: { total: 3, examples: [{ ...example, count: 3 }] } }));
    aggregator.add(suite('test/b.test.ts'), drained({ unmatched: { total: 1, examples: [{ ...example, count: 1 }] } }));

    expect(aggregator.summarize().unmatched).toEqual({
      total: 4,
      examples: [{ ...example, count: 4, testFiles: ['test/a.test.ts', 'test/b.test.ts'] }],
    });
  });

  it('rejects malformed route data with an error naming the test files and the field', () => {
    const aggregator = new RunAggregator();
    const malformed = drained({ requests: [{ ...usersRequest(1), status: 'ok' as unknown as number }] });

    expect(() => aggregator.add(suite('test/a.test.ts'), { unexpected: true })).toThrow(RouteDataError);
    expect(() => aggregator.add(suite('test/a.test.ts'), malformed)).toThrow(
      'routecov: route data from test/a.test.ts cannot be read: routes.requests[0].status is not an HTTP status code.',
    );
    expect(aggregator.summarize().requests).toEqual([]);
  });

  it('forgets every suite when cleared', () => {
    const aggregator = new RunAggregator();
    aggregator.add(suite('test/a.test.ts'), drained({ requests: [usersRequest(1)] }));

    aggregator.clear();

    expect(aggregator.summarize()).toEqual({
      applications: [],
      inventory: [],
      requests: [],
      unmatched: { total: 0, examples: [] },
      errors: [],
    });
  });

  it('records a failed suite in place of its data, and forgets the failure when the suite is rerun', () => {
    const aggregator = new RunAggregator();
    aggregator.add(suite('test/users.test.ts'), drained({ requests: [usersRequest(1)] }));

    aggregator.addFailure(suite('test/users.test.ts'), 'route discovery failed');

    expect(aggregator.summarize().requests).toEqual([]);
    expect(aggregator.failures()).toEqual([{ testFiles: ['test/users.test.ts'], message: 'route discovery failed' }]);

    aggregator.add(suite('test/users.test.ts'), drained({ requests: [usersRequest(1)] }));

    expect(aggregator.failures()).toEqual([]);
    expect(aggregator.summarize().requests).toHaveLength(1);
  });
});

describe('run aggregator snapshots', () => {
  it('summarize the same in a new aggregator, with each inventory stored once', () => {
    const aggregator = new RunAggregator();
    aggregator.add(suite('test/a.test.ts'), drained({ requests: [usersRequest(1)] }));
    aggregator.add(suite('test/b.test.ts'), drained({ inventory: { fingerprint: 'users-health', routes: null } }));
    aggregator.addFailure(suite('test/c.test.ts'), 'route discovery failed');
    const snapshot: unknown = JSON.parse(JSON.stringify(aggregator.snapshot()));
    const restored = new RunAggregator();

    restored.addSnapshot(snapshot);

    expect(aggregator.snapshot().inventories).toEqual([{ fingerprint: 'users-health', routes: [USERS, HEALTH] }]);
    expect(restored.summarize()).toEqual(aggregator.summarize());
    expect(restored.failures()).toEqual(aggregator.failures());
  });

  it('combine two shards into the result of one unsharded run', () => {
    const unsharded = new RunAggregator();
    const firstShard = new RunAggregator();
    const secondShard = new RunAggregator();
    unsharded.add(suite('test/a.test.ts'), drained({ requests: [usersRequest(1)] }));
    unsharded.add(suite('test/b.test.ts'), drained({ requests: [usersRequest(2, 404)] }));
    firstShard.add(suite('test/a.test.ts'), drained({ requests: [usersRequest(1)] }));
    secondShard.add(suite('test/b.test.ts'), drained({ requests: [usersRequest(2, 404)] }));
    const merged = new RunAggregator();

    merged.addSnapshot(firstShard.snapshot());
    merged.addSnapshot(secondShard.snapshot());

    expect(merged.summarize()).toEqual(unsharded.summarize());
  });

  it('reject a malformed snapshot with the field that cannot be read', () => {
    const aggregator = new RunAggregator();

    expect(() => aggregator.addSnapshot({ inventories: [], suites: [{ projectName: 'unit' }], failures: [] })).toThrow(
      'routecov: stored route data cannot be read: snapshot.suites[0].environment is not a string.',
    );
  });
});
