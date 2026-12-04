import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CoverageProviderModule } from 'vitest/node';
import { getRecorder, RECORDER_KEY } from '../../src/core/recorder.js';
import type { DiscoveredRoute } from '../../src/core/route.js';
import { createWorkerHooks } from '../../src/vitest/worker-hooks.js';

const USERS: DiscoveredRoute = { app: 'api', method: 'GET', template: '/users/{id}', auth: { posture: 'protected' } };
const START_OPTIONS = { isolate: true, autoAttachSubprocess: false, reportsDirectory: '/project/coverage' };
const TAKE_OPTIONS = { coverageFilesDirectory: '/project/coverage/.tmp' };

function fakeBaseModule() {
  return {
    getProvider: vi.fn(),
    startCoverage: vi.fn<(options: unknown) => unknown>(() => 'started'),
    takeCoverage: vi.fn<(options?: unknown) => unknown>(() => '/project/coverage/.tmp/coverage-1.json'),
    stopCoverage: vi.fn<(options: unknown) => unknown>(() => 'stopped'),
  } satisfies CoverageProviderModule;
}

afterEach(() => {
  Reflect.deleteProperty(globalThis, RECORDER_KEY);
});

describe('worker hooks', () => {
  it('create the recorder in startCoverage and pass the same options to the base module', async () => {
    const base = fakeBaseModule();
    const hooks = createWorkerHooks(async () => base);

    expect(getRecorder()).toBeUndefined();
    await expect(hooks.startCoverage(START_OPTIONS)).resolves.toBe('started');

    expect(getRecorder()).toBeDefined();
    expect(base.startCoverage).toHaveBeenCalledOnce();
    expect(base.startCoverage.mock.calls[0]?.[0]).toBe(START_OPTIONS);
    expect(base.startCoverage.mock.contexts[0]).toBe(base);
  });

  it('return the base payload and the drained route data from takeCoverage', async () => {
    const base = fakeBaseModule();
    const hooks = createWorkerHooks(async () => base);
    await hooks.startCoverage(START_OPTIONS);
    getRecorder()?.addDiscovery({ adapter: 'fake', app: 'api', discover: () => [USERS] });
    getRecorder()?.recordResponse({ route: USERS, status: 200 });

    const payload = await hooks.takeCoverage(TAKE_OPTIONS);

    expect(base.takeCoverage.mock.calls[0]?.[0]).toBe(TAKE_OPTIONS);
    expect(base.takeCoverage.mock.contexts[0]).toBe(base);
    expect(payload).toMatchObject({
      routecov: 1,
      base: '/project/coverage/.tmp/coverage-1.json',
      routes: {
        applications: [{ adapter: 'fake', app: 'api' }],
        inventory: { routes: [USERS] },
        requests: [{ app: 'api', method: 'GET', template: '/users/{id}', status: 200, cases: [], count: 1 }],
      },
    });
  });

  it('take source coverage before running discovery callbacks', async () => {
    const calls: string[] = [];
    const base = fakeBaseModule();
    base.takeCoverage.mockImplementation(() => calls.push('base'));
    const hooks = createWorkerHooks(async () => base);
    await hooks.startCoverage(START_OPTIONS);
    getRecorder()?.addDiscovery({ adapter: 'fake', app: 'api', discover: () => (calls.push('discover'), [USERS]) });

    await hooks.takeCoverage(TAKE_OPTIONS);

    expect(calls).toEqual(['base', 'discover']);
  });

  it('send route data when the base module returns no payload or has no takeCoverage', async () => {
    const base = fakeBaseModule();
    base.takeCoverage.mockReturnValue(undefined);
    const returnsUndefined = createWorkerHooks(async () => base);
    const withoutTake = createWorkerHooks(async () => ({ getProvider: vi.fn() }));
    await returnsUndefined.startCoverage(START_OPTIONS);

    const first = await returnsUndefined.takeCoverage(TAKE_OPTIONS);
    const second = await withoutTake.takeCoverage(TAKE_OPTIONS);

    expect(first).toMatchObject({ routecov: 1, base: undefined, routes: { requests: [] } });
    expect(second).toMatchObject({ routecov: 1, base: undefined, routes: { requests: [] } });
  });

  it('send a discovery failure as an error alongside the base payload', async () => {
    const hooks = createWorkerHooks(async () => fakeBaseModule());
    await hooks.startCoverage(START_OPTIONS);
    getRecorder()?.addDiscovery({
      adapter: 'fake',
      app: 'api',
      discover: () => {
        throw new Error('route table unavailable');
      },
    });

    const payload = await hooks.takeCoverage(TAKE_OPTIONS);

    expect(payload).toEqual({
      routecov: 1,
      base: '/project/coverage/.tmp/coverage-1.json',
      error: 'routecov: route discovery failed in the fake adapter for application "api": route table unavailable',
    });
  });

  it('delegate stopCoverage, and do nothing when the base module has none', async () => {
    const base = fakeBaseModule();
    const stopOptions = { isolate: false };

    await expect(createWorkerHooks(async () => base).stopCoverage(stopOptions)).resolves.toBe('stopped');
    await expect(createWorkerHooks(async () => ({ getProvider: vi.fn() })).stopCoverage(stopOptions)).resolves.toBe(
      undefined,
    );
    expect(base.stopCoverage.mock.calls[0]?.[0]).toBe(stopOptions);
    expect(base.stopCoverage.mock.contexts[0]).toBe(base);
  });
});
