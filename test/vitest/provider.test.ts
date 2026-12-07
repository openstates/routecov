import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoverageProvider, ResolvedCoverageOptions, TestSpecification, Vitest } from 'vitest/node';
import { installRecorder, RECORDER_KEY } from '../../src/core/recorder.js';
import type { DiscoveredRoute } from '../../src/core/route.js';
import type { DrainedRouteData } from '../../src/core/route-data.js';
import { wrapCoverageProvider } from '../../src/vitest/provider.js';

const USERS: DiscoveredRoute = { app: 'api', method: 'GET', template: '/users/{id}', auth: { posture: 'protected' } };

let projectRoot: string;
let reportsDirectory: string;

function fakeBase() {
  return {
    name: 'v8',
    version: '5.1.2',
    initialize: vi.fn(),
    resolveOptions: vi.fn(() => ({ provider: 'v8', reportsDirectory, enabled: true }) as ResolvedCoverageOptions),
    clean: vi.fn(),
    onAfterSuiteRun: vi.fn(),
    onTestRunStart: vi.fn(),
    onTestFailure: vi.fn(),
    generateCoverage: vi.fn<(reportContext: unknown) => unknown>(() => ({ files: 1 })),
    reportCoverage: vi.fn(),
    mergeReports: vi.fn(),
    onFileTransform: vi.fn(() => 'transformed'),
    requiresTransform: vi.fn(() => true),
    getModuleCacheData: vi.fn(() => ({ cached: true })),
    restoreModuleCacheData: vi.fn(),
    onEnabled: vi.fn(),
  } satisfies CoverageProvider;
}

function specification(file: string, projectName = ''): TestSpecification {
  return {
    project: { name: projectName, config: { root: projectRoot } },
    moduleId: path.join(projectRoot, file),
  } as unknown as TestSpecification;
}

function fakeVitest(selected: string[] = ['test/a.test.ts']) {
  return {
    config: { root: projectRoot, experimental: {} },
    projects: [{ name: '', config: { root: projectRoot, browser: { enabled: false }, experimental: {} } }],
    logger: { error: vi.fn() },
    globTestSpecifications: vi.fn(async () => selected.map((file) => specification(file))),
  };
}

function drainedUsers(status = 200): DrainedRouteData {
  const recorder = installRecorder();
  recorder.addDiscovery({ adapter: 'fake', app: 'api', discover: () => [USERS] });
  recorder.recordResponse({ route: USERS, status });
  return JSON.parse(JSON.stringify(recorder.drain())) as DrainedRouteData;
}

function suiteMeta(coverage: unknown, testFile = 'test/a.test.ts') {
  return { coverage, testFiles: [testFile], environment: 'node', projectName: '' };
}

async function startedProvider(base = fakeBase(), vitest = fakeVitest()) {
  const provider = wrapCoverageProvider(base, { baseName: 'v8', routecovVersion: '0.1.0' });
  await provider.initialize(vitest as unknown as Vitest);
  return { provider, base, vitest };
}

function readRouteReport(): Record<string, unknown> {
  return JSON.parse(readFileSync(path.join(reportsDirectory, 'routecov.json'), 'utf8')) as Record<string, unknown>;
}

beforeEach(() => {
  projectRoot = mkdtempSync(path.join(tmpdir(), 'routecov-provider-'));
  reportsDirectory = path.join(projectRoot, 'coverage');
});

afterEach(() => {
  Reflect.deleteProperty(globalThis, RECORDER_KEY);
  rmSync(projectRoot, { recursive: true, force: true });
  process.exitCode = 0;
});

describe('wrapped provider delegation', () => {
  it('composes its name and version from the base provider and routecov', () => {
    const provider = wrapCoverageProvider(fakeBase(), { baseName: 'v8', routecovVersion: '0.1.0' });

    expect(provider.name).toBe('routecov+v8');
    expect(provider.version).toBe('5.1.2+routecov.0.1.0');
  });

  it('passes initialize, clean, onTestRunStart and generateCoverage arguments to the base unchanged', async () => {
    const { provider, base, vitest } = await startedProvider();
    const specifications = [specification('test/a.test.ts')];
    const reportContext = { allTestsRun: true };

    await provider.clean(false);
    await provider.onTestRunStart?.(specifications);
    const result = await provider.generateCoverage(reportContext);

    expect(base.initialize.mock.calls[0]?.[0]).toBe(vitest);
    expect(base.clean).toHaveBeenCalledWith(false);
    expect(base.onTestRunStart.mock.calls[0]?.[0]).toBe(specifications);
    expect(base.generateCoverage.mock.calls[0]?.[0]).toBe(reportContext);
    expect(result).toMatchObject({ routecov: 1, base: { files: 1 } });
  });

  it('passes every optional method present on the base through with unchanged arguments', async () => {
    const { provider, base } = await startedProvider();
    const pluginContext = {};
    const environment = {} as Parameters<NonNullable<CoverageProvider['getModuleCacheData']>>[0];

    expect(await provider.onFileTransform?.('code', '/src/a.ts', pluginContext)).toBe('transformed');
    expect(provider.requiresTransform?.('/src/a.ts')).toBe(true);
    expect(provider.getModuleCacheData?.(environment, '/src/a.ts')).toEqual({ cached: true });
    provider.restoreModuleCacheData?.(environment, '/src/a.ts', { cached: true });
    await provider.onTestFailure?.();
    await provider.onEnabled?.();

    expect(base.onFileTransform).toHaveBeenCalledWith('code', '/src/a.ts', pluginContext);
    expect(base.onFileTransform.mock.contexts[0]).toBe(base);
    expect(base.requiresTransform).toHaveBeenCalledWith('/src/a.ts');
    expect(base.getModuleCacheData).toHaveBeenCalledWith(environment, '/src/a.ts');
    expect(base.restoreModuleCacheData).toHaveBeenCalledWith(environment, '/src/a.ts', { cached: true });
    expect(base.onTestFailure).toHaveBeenCalledOnce();
    expect(base.onEnabled).toHaveBeenCalledOnce();
  });

  it('leaves out optional methods the base does not have', () => {
    const { onFileTransform, requiresTransform, getModuleCacheData, restoreModuleCacheData, onEnabled, ...required } =
      fakeBase();
    const provider = wrapCoverageProvider(required, { baseName: 'v8', routecovVersion: '0.1.0' });

    expect([onFileTransform, requiresTransform, getModuleCacheData, restoreModuleCacheData, onEnabled]).toHaveLength(5);
    expect(Object.keys(provider)).not.toContain('onFileTransform');
    expect(Object.keys(provider)).not.toContain('requiresTransform');
    expect(Object.keys(provider)).not.toContain('getModuleCacheData');
    expect(Object.keys(provider)).not.toContain('restoreModuleCacheData');
    expect(Object.keys(provider)).not.toContain('onEnabled');
  });

  it('resolves the base options with the custom provider kept, so workers load routecov', async () => {
    const { provider } = await startedProvider();

    expect(provider.resolveOptions()).toEqual({ provider: 'custom', reportsDirectory, enabled: true });
  });

  it('unwraps worker payloads for the base, and skips the base when its payload is undefined', async () => {
    const { provider, base } = await startedProvider();

    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: '/tmp/coverage-1.json', routes: drainedUsers() }));
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedUsers() }, 'test/b.test.ts'));

    expect(base.onAfterSuiteRun).toHaveBeenCalledOnce();
    expect(base.onAfterSuiteRun).toHaveBeenCalledWith(suiteMeta('/tmp/coverage-1.json'));
  });

  it('passes base results to reportCoverage and mergeReports unchanged', async () => {
    const { provider, base } = await startedProvider();
    const reportContext = { allTestsRun: true };
    const shardResult = { files: 2 };
    base.generateCoverage.mockReturnValueOnce(shardResult);
    const first = await provider.generateCoverage(reportContext);
    const second = await provider.generateCoverage(reportContext);

    await provider.reportCoverage(first, reportContext);
    await provider.mergeReports?.([first, second]);

    expect(base.reportCoverage.mock.calls[0]?.[0]).toBe(shardResult);
    expect(base.reportCoverage.mock.calls[0]?.[1]).toBe(reportContext);
    expect(base.mergeReports.mock.calls[0]?.[0]).toEqual([shardResult, { files: 1 }]);
  });
});

describe('configuration', () => {
  it('loads routecov.config.* from the project root and records the file in the run metadata', async () => {
    writeFileSync(path.join(projectRoot, 'routecov.config.js'), 'export default { summaryLimit: 5 };\n');
    const { provider } = await startedProvider();

    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: true }), { allTestsRun: true });

    expect(readRouteReport()).toMatchObject({ run: { configFile: 'routecov.config.js' } });
  });

  it('fails initialize with the configuration error before the base provider starts', async () => {
    writeFileSync(path.join(projectRoot, 'routecov.config.js'), "export default { exempt: [{ route: 'GET /health' }] };\n");
    const base = fakeBase();
    const provider = wrapCoverageProvider(base, { baseName: 'v8', routecovVersion: '0.1.0' });

    await expect(provider.initialize(fakeVitest() as unknown as Vitest)).rejects.toThrow(
      'routecov: routecov.config.js is not a valid configuration:\n' +
        '- exempt[0] (route "GET /health"): reason must be a non-empty string',
    );
    expect(base.initialize).not.toHaveBeenCalled();
  });
});

describe('route report', () => {
  it('is written after the base reports, with the combined route data of every worker', async () => {
    const { provider, base } = await startedProvider(fakeBase(), fakeVitest(['test/a.test.ts', 'test/b.test.ts']));
    base.reportCoverage.mockImplementation(() => expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(false));
    await provider.onTestRunStart?.([specification('test/a.test.ts'), specification('test/b.test.ts')]);
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedUsers() }));
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedUsers() }, 'test/b.test.ts'));

    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: true }), { allTestsRun: true });

    expect(base.reportCoverage).toHaveBeenCalledOnce();
    expect(readRouteReport()).toMatchObject({
      provisional: true,
      run: { full: true, configFile: null },
      inventory: [USERS],
      requests: [{ template: '/users/{id}', status: 200, count: 2, testFiles: ['test/a.test.ts', 'test/b.test.ts'] }],
    });
  });

  it('replaces earlier data when the same test file reports again, as in a watch-mode rerun', async () => {
    const { provider } = await startedProvider();
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedUsers(500) }));
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedUsers(200) }));

    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: false }), { allTestsRun: false });

    expect(readRouteReport()).toMatchObject({ run: { full: false }, requests: [{ status: 200, count: 1 }] });
  });

  it('is not written when route discovery failed, and the error names the test files', async () => {
    const { provider, base, vitest } = await startedProvider();
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: '/tmp/coverage-1.json', error: 'discovery failed' }));

    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: true }), { allTestsRun: true });

    expect(base.onAfterSuiteRun).toHaveBeenCalledWith(suiteMeta('/tmp/coverage-1.json'));
    expect(base.reportCoverage).toHaveBeenCalledOnce();
    expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(false);
    expect(process.exitCode).toBe(1);
    expect(vitest.logger.error).toHaveBeenCalledWith(
      'routecov: route data has errors, so routecov.json was not written.\n' +
        '- discovery failed\n  Test files: test/a.test.ts',
    );
  });

  it('is not written when a request declared an invalid case name', async () => {
    const { provider, vitest } = await startedProvider();
    const recorder = installRecorder();
    recorder.recordResponse({ route: USERS, status: 404, caseHeader: 'Other Tenant' });
    const routes: unknown = JSON.parse(JSON.stringify(recorder.drain()));
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes }));

    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: true }), { allTestsRun: true });

    expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(false);
    expect(process.exitCode).toBe(1);
    const [message] = vitest.logger.error.mock.calls[0] as [string];
    expect(message).toContain('Invalid case name "Other Tenant"');
    expect(message).toContain('Test files: test/a.test.ts');
  });

  it('is not written when a worker sent malformed data or coverage without route data', async () => {
    const { provider, base, vitest } = await startedProvider();
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: { requests: 'none' } }));
    await provider.onAfterSuiteRun(suiteMeta('/tmp/coverage-2.json', 'test/b.test.ts'));

    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: true }), { allTestsRun: true });

    expect(base.onAfterSuiteRun).toHaveBeenCalledWith(suiteMeta('/tmp/coverage-2.json', 'test/b.test.ts'));
    expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(false);
    const [message] = vitest.logger.error.mock.calls[0] as [string];
    expect(message).toContain('route data from test/a.test.ts cannot be read: routes.unmatched is not an object');
    expect(message).toContain('a test worker sent coverage without route data');
    expect(message).toContain('Test files: test/b.test.ts');
  });

  it('removes a report left by an earlier run when the new run has errors', async () => {
    const { provider } = await startedProvider();
    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: true }), { allTestsRun: true });
    expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(true);

    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, error: 'discovery failed' }));
    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: true }), { allTestsRun: true });

    expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(false);
  });

  it('does not run when the base provider fails to report', async () => {
    const { provider, base } = await startedProvider();
    base.reportCoverage.mockRejectedValueOnce(new Error('reporter failed'));

    await expect(
      provider.reportCoverage(await provider.generateCoverage({ allTestsRun: true }), { allTestsRun: true }),
    ).rejects.toThrow('reporter failed');
    expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(false);
  });

  it('forgets route data when Vitest cleans coverage results', async () => {
    const { provider } = await startedProvider();
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedUsers() }));

    await provider.clean(true);
    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: true }), { allTestsRun: true });

    expect(readRouteReport()).toMatchObject({ requests: [] });
  });

  it('rejects results that routecov did not produce when merging reports', async () => {
    const { provider, base } = await startedProvider();

    await expect(provider.mergeReports?.([{ files: 1 }])).rejects.toThrow(
      'routecov: coverage results were not produced by routecov.',
    );
    expect(base.mergeReports).not.toHaveBeenCalled();
  });
});
