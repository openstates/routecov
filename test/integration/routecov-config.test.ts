import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createWorkDirectory, readRouteReport, runVitest, type Fixture } from './run-vitest.js';

const work = createWorkDirectory();
let runCount = 0;

function nextReportsDirectory(): string {
  runCount += 1;
  return path.join(work.directory, `run-${runCount}`, 'coverage');
}

afterAll(() => work.remove());

async function coverageRun(fixture: Fixture, env: Record<string, string> = {}) {
  const reports = nextReportsDirectory();
  const run = await runVitest(fixture, ['run', '--coverage'], { ...env, FIXTURE_REPORTS_DIR: reports });
  return { run, reports };
}

describe('routecov.config.* loading in a real Vitest run', () => {
  it('loads a TypeScript config that imports a TypeScript module, in a project with its own TypeScript plugin', async () => {
    const { run, reports } = await coverageRun('vitest-typescript');

    expect(run.exitCode, run.output).toBe(0);
    expect(readRouteReport(reports)).toMatchObject({ run: { full: true, configFile: 'routecov.config.ts' } });
  });

  it('loads a JavaScript config', async () => {
    const { run, reports } = await coverageRun('vitest-js-config');

    expect(run.exitCode, run.output).toBe(0);
    expect(readRouteReport(reports)).toMatchObject({ run: { configFile: 'routecov.config.js' } });
  });

  it('runs with the default configuration when the project has none', async () => {
    const { run, reports } = await coverageRun('vitest-app');

    expect(run.exitCode, run.output).toBe(0);
    expect(readRouteReport(reports)).toMatchObject({ run: { configFile: null } });
  });

  const invalidConfigs: ReadonlyArray<{ fixture: Fixture; env: Record<string, string>; error: string }> = [
    {
      fixture: 'vitest-typescript',
      env: { FIXTURE_ALLOW_REASON: '' },
      // The route comes from the module the config imports, so the import was evaluated.
      error:
        'routecov: routecov.config.ts is not a valid configuration:\n' +
        '- publicRoutes.allow[0] (route "GET /status"): reason must be a non-empty string',
    },
    {
      fixture: 'vitest-js-config',
      env: { FIXTURE_EXEMPT_REASON: ' ' },
      error:
        'routecov: routecov.config.js is not a valid configuration:\n' +
        '- exempt[0] (route "GET /health"): reason must be a non-empty string',
    },
  ];

  it.each(invalidConfigs)('fails before tests start when the $fixture config is invalid', async ({ fixture, env, error }) => {
    const { run, reports } = await coverageRun(fixture, env);

    expect(run.exitCode).toBe(1);
    expect(run.output).toContain(error);
    expect(run.output).not.toContain('Test Files');
    expect(existsSync(reports)).toBe(false);
  });
});
