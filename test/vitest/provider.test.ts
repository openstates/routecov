import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { CoverageProvider, ResolvedCoverageOptions, TestSpecification, Vitest } from 'vitest/node';
import { installRecorder, RECORDER_KEY } from '../../src/core/recorder.js';
import type { DiscoveredRoute } from '../../src/core/route.js';
import type { DrainedRouteData } from '../../src/core/route-data.js';
import { wrapCoverageProvider } from '../../src/vitest/provider.js';
import { assertValidReport } from '../support/report-schema.js';

const USERS: DiscoveredRoute = { app: 'api', method: 'GET', template: '/users/{id}', auth: { posture: 'protected' } };
const HEALTH: DiscoveredRoute = { app: 'api', method: 'GET', template: '/health', auth: { posture: 'public' } };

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
    logger: { error: vi.fn(), log: vi.fn() },
    globTestSpecifications: vi.fn(async () => selected.map((file) => specification(file))),
  };
}

/** Drains a worker's route data: the routes discovered, and one request per given response. */
function drainedRoutes(routes: DiscoveredRoute[], responses: Array<{ route: DiscoveredRoute; status: number }>): DrainedRouteData {
  const recorder = installRecorder();
  recorder.addDiscovery({ adapter: 'fake', app: 'api', discover: () => routes });
  responses.forEach((response) => recorder.recordResponse(response));
  return JSON.parse(JSON.stringify(recorder.drain())) as DrainedRouteData;
}

function drainedUsers(status = 200): DrainedRouteData {
  return drainedRoutes([USERS], [{ route: USERS, status }]);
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
  const report = JSON.parse(readFileSync(path.join(reportsDirectory, 'routecov.json'), 'utf8')) as Record<string, unknown>;
  assertValidReport(report);
  return report;
}

function writeConfig(content: string): void {
  writeFileSync(path.join(projectRoot, 'routecov.config.js'), content);
}

async function report(provider: CoverageProvider, allTestsRun = true): Promise<void> {
  await provider.reportCoverage(await provider.generateCoverage({ allTestsRun }), { allTestsRun });
}

/** Starts a run of every test file fakeVitest selects by default, so the run counts as full. */
async function startFullRun(provider: CoverageProvider): Promise<void> {
  await provider.onTestRunStart?.([specification('test/a.test.ts')]);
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
      run: { full: true, configFile: null },
      totals: { discovered: 1, exercised: 1, notExercised: 0, exempt: 0, requests: 2 },
      routes: [
        {
          ...USERS,
          exercised: true,
          requests: 2,
          statuses: [{ status: 200, outcome: 'success', count: 2 }],
          testFiles: ['test/a.test.ts', 'test/b.test.ts'],
        },
      ],
    });
  });

  it('replaces earlier data when the same test file reports again, as in a watch-mode rerun', async () => {
    const { provider } = await startedProvider();
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedUsers(500) }));
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedUsers(200) }));

    await provider.reportCoverage(await provider.generateCoverage({ allTestsRun: false }), { allTestsRun: false });

    expect(readRouteReport()).toMatchObject({ run: { full: false }, routes: [{ statuses: [{ status: 200, count: 1 }] }] });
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

    expect(readRouteReport()).toMatchObject({ totals: { discovered: 0, requests: 0 }, routes: [] });
  });

  it('rejects results that routecov did not produce when merging reports', async () => {
    const { provider, base } = await startedProvider();

    await expect(provider.mergeReports?.([{ files: 1 }])).rejects.toThrow(
      'routecov: coverage results were not produced by routecov.',
    );
    expect(base.mergeReports).not.toHaveBeenCalled();
  });
});

describe('route summary and policies', () => {
  it('logs the summary after writing the report, listing at most summaryLimit routes', async () => {
    writeConfig('export default { summaryLimit: 1 };\n');
    const { provider, vitest } = await startedProvider();
    vitest.logger.log.mockImplementation(() => expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(true));
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedRoutes([USERS, HEALTH], []) }));

    await report(provider);

    expect(vitest.logger.log).toHaveBeenCalledOnce();
    const [summary] = vitest.logger.log.mock.calls[0] as [string];
    expect(summary).toMatch(/^Route coverage: 2 discovered, 0 exercised, 2 not exercised, 0 exempt\n/);
    expect(summary).toContain('Routes not exercised (2):\n  api GET /health\n  and 1 more in routecov.json');
    expect(vitest.logger.error).not.toHaveBeenCalled();
    expect(process.exitCode ?? 0).toBe(0);
  });

  it('fails the run after the summary when a route policy fails, and keeps the report', async () => {
    writeConfig('export default { publicRoutes: { enforce: true } };\n');
    const { provider, base, vitest } = await startedProvider();
    await provider.onAfterSuiteRun(
      suiteMeta({ routecov: 1, base: undefined, routes: drainedRoutes([HEALTH], [{ route: HEALTH, status: 200 }]) }),
    );

    await report(provider);

    expect(base.reportCoverage).toHaveBeenCalledOnce();
    expect(process.exitCode).toBe(1);
    expect(vitest.logger.error).toHaveBeenCalledWith(
      'routecov: route policies failed:\n' +
        '- public-routes: GET /health in application "api" has auth posture public and matches no public route allowlist entry',
    );
    expect(vitest.logger.log.mock.invocationCallOrder[0]).toBeLessThan(vitest.logger.error.mock.invocationCallOrder[0] ?? 0);
    expect(readRouteReport()).toMatchObject({
      policies: { failures: [{ policy: 'public-routes' }], publicRoutes: { enforced: true } },
    });
  });

  it('reads the baseline file from the project root in a full run', async () => {
    writeConfig("export default { baseline: { file: 'gaps.json', failOnNewUntested: true } };\n");
    writeFileSync(
      path.join(projectRoot, 'gaps.json'),
      JSON.stringify({ schemaVersion: 1, routes: [{ app: 'api', method: 'GET', template: '/health' }] }),
    );
    const { provider } = await startedProvider();
    await startFullRun(provider);
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedRoutes([HEALTH], []) }));

    await report(provider);

    expect(process.exitCode ?? 0).toBe(0);
    expect(readRouteReport()).toMatchObject({
      policies: { baseline: { enforced: true, file: 'gaps.json', missing: false, newUntested: [], removable: [] } },
    });
  });

  it('fails a full run when the baseline policy is enabled and the baseline file does not exist', async () => {
    writeConfig('export default { baseline: { failOnNewUntested: true } };\n');
    const { provider, vitest } = await startedProvider();
    await startFullRun(provider);

    await report(provider);

    expect(process.exitCode).toBe(1);
    expect(vitest.logger.error).toHaveBeenCalledWith(
      'routecov: route policies failed:\n- baseline: the baseline file routecov.baseline.json does not exist. ' +
        'Create it with "routecov baseline update" after a full coverage run.',
    );
  });

  it('does not read the baseline file in a partial run', async () => {
    writeConfig('export default { baseline: { failOnNewUntested: true } };\n');
    writeFileSync(path.join(projectRoot, 'routecov.baseline.json'), 'not json');
    const { provider, vitest } = await startedProvider();

    await report(provider, false);

    expect(vitest.logger.error).not.toHaveBeenCalled();
    expect(readRouteReport()).toMatchObject({ run: { full: false }, policies: { baseline: null, skipped: ['baseline'] } });
  });

  it('is not written when the baseline file cannot be read in a full run', async () => {
    writeConfig('export default { baseline: {} };\n');
    writeFileSync(path.join(projectRoot, 'routecov.baseline.json'), '{ "schemaVersion": 1 }');
    const { provider, vitest } = await startedProvider();
    await startFullRun(provider);

    await report(provider);

    expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(false);
    expect(process.exitCode).toBe(1);
    expect(vitest.logger.log).not.toHaveBeenCalled();
    expect(vitest.logger.error).toHaveBeenCalledWith(
      'routecov: route policies could not be evaluated, so routecov.json was not written.\n' +
        '- routecov: the baseline file routecov.baseline.json cannot be read: routes is not an array. ' +
        'Recreate it with "routecov baseline update" after a full coverage run.',
    );
  });

  it('is not written when a route predicate in the configuration throws', async () => {
    writeConfig("export default { labels: [{ name: 'users', route: () => { throw new Error('no app'); } }] };\n");
    const { provider, vitest } = await startedProvider();
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedUsers() }));

    await report(provider);

    expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(false);
    expect(process.exitCode).toBe(1);
    expect(vitest.logger.error).toHaveBeenCalledWith(
      'routecov: route policies could not be evaluated, so routecov.json was not written.\n' +
        '- routecov: the route predicate of labels[0] (route predicate) threw for GET /users/{id}: no app',
    );
  });

  it('is not written when requests were recorded for a route that no adapter discovered', async () => {
    const { provider, vitest } = await startedProvider();
    await provider.onAfterSuiteRun(suiteMeta({ routecov: 1, base: undefined, routes: drainedRoutes([], [{ route: USERS, status: 200 }]) }));

    await report(provider);

    expect(existsSync(path.join(reportsDirectory, 'routecov.json'))).toBe(false);
    expect(process.exitCode).toBe(1);
    expect(vitest.logger.error).toHaveBeenCalledWith(
      'routecov: route data has errors, so routecov.json was not written.\n' +
        '- routecov: requests were recorded for GET /users/{id} in application "api", which no adapter discovered.\n' +
        '  Test files: test/a.test.ts',
    );
  });
});
