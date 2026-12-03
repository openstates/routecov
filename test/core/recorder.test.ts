import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  getRecorder,
  installRecorder,
  RECORDER_KEY,
  RouteDiscoveryError,
  type DiscoverySource,
} from '../../src/core/recorder.js';
import type { DiscoveredRoute } from '../../src/core/route.js';
import { UNMATCHED_EXAMPLE_LIMIT } from '../../src/core/route-data.js';

const USERS: DiscoveredRoute = { app: 'hapi', method: 'GET', template: '/users/{id}', auth: { posture: 'protected' } };
const HEALTH: DiscoveredRoute = { app: 'hapi', method: 'GET', template: '/health', auth: { posture: 'public' } };

function source(routes: () => DiscoveredRoute[], app = 'hapi'): DiscoverySource {
  return { adapter: 'hapi', app, discover: routes };
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, RECORDER_KEY);
});

describe('process-global recorder', () => {
  it('is shared by two separately loaded copies of the module', async () => {
    vi.resetModules();
    const firstCopy = await import('../../src/core/recorder.js');
    vi.resetModules();
    const secondCopy = await import('../../src/core/recorder.js');

    expect(secondCopy.installRecorder).not.toBe(firstCopy.installRecorder);
    const recorder = firstCopy.installRecorder();
    expect(secondCopy.getRecorder()).toBe(recorder);
    expect(secondCopy.installRecorder()).toBe(recorder);

    secondCopy.getRecorder()?.recordResponse({ route: USERS, status: 200 });
    expect(recorder.drain().requests).toHaveLength(1);
  });

  it('does not exist, and is not created, when coverage has not installed it', () => {
    expect(getRecorder()).toBeUndefined();
    expect(Object.getOwnPropertySymbols(globalThis)).not.toContain(RECORDER_KEY);
  });

  it('rejects a recorder created by an incompatible routecov version', () => {
    Reflect.set(globalThis, RECORDER_KEY, { protocol: 99 });

    expect(() => getRecorder()).toThrow('uses protocol 99, but this copy of routecov expects 1');
  });
});

describe('recording', () => {
  it('counts requests by route, status and declared cases', () => {
    const recorder = installRecorder();

    recorder.recordResponse({ route: USERS, status: 200 });
    recorder.recordResponse({ route: { ...USERS, method: 'get' }, status: 200 });
    recorder.recordResponse({ route: USERS, status: 404 });
    recorder.recordResponse({ route: USERS, status: 404, caseHeader: 'other-tenant' });
    recorder.recordResponse({ route: USERS, status: 404, caseHeader: 'other-tenant,expired-token' });

    expect(recorder.drain().requests).toEqual([
      { app: 'hapi', method: 'GET', template: '/users/{id}', status: 200, cases: [], count: 2 },
      { app: 'hapi', method: 'GET', template: '/users/{id}', status: 404, cases: [], count: 1 },
      { app: 'hapi', method: 'GET', template: '/users/{id}', status: 404, cases: ['expired-token', 'other-tenant'], count: 1 },
      { app: 'hapi', method: 'GET', template: '/users/{id}', status: 404, cases: ['other-tenant'], count: 1 },
    ]);
  });

  it(`keeps at most ${UNMATCHED_EXAMPLE_LIMIT} distinct unmatched examples and counts every request`, () => {
    const recorder = installRecorder();

    for (let index = 0; index < UNMATCHED_EXAMPLE_LIMIT + 5; index += 1) {
      recorder.recordUnmatched({ app: 'hapi', method: 'GET', path: `/missing/${index}`, status: 404 });
    }
    recorder.recordUnmatched({ app: 'hapi', method: 'GET', path: '/missing/0', status: 404 });
    const { unmatched } = recorder.drain();

    expect(unmatched.total).toBe(UNMATCHED_EXAMPLE_LIMIT + 6);
    expect(unmatched.examples).toHaveLength(UNMATCHED_EXAMPLE_LIMIT);
    expect(unmatched.examples.find((example) => example.path === '/missing/0')?.count).toBe(2);
  });

  it('records each distinct request error once', () => {
    const recorder = installRecorder();

    recorder.recordError({ app: 'hapi', message: 'first' });
    recorder.recordError({ app: 'hapi', message: 'first' });

    expect(recorder.drain().errors).toEqual([{ app: 'hapi', message: 'first' }]);
  });
});

describe('drain', () => {
  it('returns discovered routes, attached applications and recorded data, then empties its state', () => {
    const recorder = installRecorder();
    recorder.addDiscovery(source(() => [USERS, HEALTH]));
    recorder.recordResponse({ route: USERS, status: 200 });
    recorder.recordUnmatched({ app: 'hapi', method: 'GET', path: '/missing', status: 404 });
    recorder.recordError({ app: 'hapi', message: 'invalid case' });

    const first = recorder.drain();
    expect(first.applications).toEqual([{ adapter: 'hapi', app: 'hapi' }]);
    expect(first.inventory.routes).toEqual([HEALTH, USERS]);
    expect(first.requests).toHaveLength(1);
    expect(first.unmatched.total).toBe(1);
    expect(first.errors).toHaveLength(1);

    expect(recorder.drain()).toMatchObject({
      applications: [],
      inventory: { routes: [] },
      requests: [],
      unmatched: { total: 0, examples: [] },
      errors: [],
    });
  });

  it('includes routes registered after the application was attached', () => {
    const recorder = installRecorder();
    const registered = [USERS];
    recorder.addDiscovery(source(() => registered));

    registered.push(HEALTH);

    expect(recorder.drain().inventory.routes).toEqual([HEALTH, USERS]);
  });

  it('sends an inventory once, then only its fingerprint', () => {
    const recorder = installRecorder();
    recorder.addDiscovery(source(() => [USERS]));
    const first = recorder.drain();
    recorder.addDiscovery(source(() => [USERS]));
    const second = recorder.drain();
    recorder.addDiscovery(source(() => [USERS, HEALTH]));
    const third = recorder.drain();

    expect(first.inventory.routes).toEqual([USERS]);
    expect(second.inventory).toEqual({ fingerprint: first.inventory.fingerprint, routes: null });
    expect(third.inventory.fingerprint).not.toBe(first.inventory.fingerprint);
    expect(third.inventory.routes).toEqual([HEALTH, USERS]);
  });

  it('fails with the adapter, application and cause when discovery throws, and still empties its state', () => {
    const recorder = installRecorder();
    recorder.addDiscovery(
      source(() => {
        throw new Error('route table unavailable');
      }, 'api'),
    );
    recorder.recordResponse({ route: USERS, status: 200 });

    expect(() => recorder.drain()).toThrow(RouteDiscoveryError);
    recorder.addDiscovery(
      source(() => {
        throw new Error('route table unavailable');
      }, 'api'),
    );
    expect(() => recorder.drain()).toThrow(
      'routecov: route discovery failed in the hapi adapter for application "api": route table unavailable',
    );
    expect(recorder.drain().requests).toEqual([]);
  });
});
