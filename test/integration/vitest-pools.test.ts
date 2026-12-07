import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { createWorkDirectory, readRouteReport, routeData, runVitest } from './run-vitest.js';
import { FULL_RUN_ROUTE_DATA } from './vitest-app-routes.js';

const work = createWorkDirectory();
let runCount = 0;

function nextReportsDirectory(): string {
  runCount += 1;
  return path.join(work.directory, `run-${runCount}`, 'coverage');
}

afterAll(() => work.remove());

describe('pools and isolation', () => {
  it.each([
    { pool: 'forks', isolate: 'true', projects: 'true' },
    { pool: 'threads', isolate: 'true', projects: 'true' },
    { pool: 'forks', isolate: 'false', projects: 'true' },
    { pool: 'threads', isolate: 'false', projects: 'true' },
    { pool: 'forks', isolate: 'true', projects: 'false' },
  ])('counts each request once with pool $pool, isolate $isolate and projects $projects', async (options) => {
    const reports = nextReportsDirectory();

    const run = await runVitest('vitest-app', ['run', '--coverage'], {
      FIXTURE_POOL: options.pool,
      FIXTURE_ISOLATE: options.isolate,
      FIXTURE_PROJECTS: options.projects,
      FIXTURE_REPORTS_DIR: reports,
    });

    expect(run.exitCode, run.output).toBe(0);
    expect(routeData(readRouteReport(reports))).toEqual(FULL_RUN_ROUTE_DATA);
  });
});

describe('TypeScript project configuration', () => {
  it('combines both projects in one report with forks, isolation, no file parallelism and a TypeScript plugin', async () => {
    const reports = nextReportsDirectory();

    const run = await runVitest('vitest-typescript', ['run', '--coverage'], { FIXTURE_REPORTS_DIR: reports });

    expect(run.exitCode, run.output).toBe(0);
    expect(readRouteReport(reports)).toMatchObject({
      run: { full: true },
      applications: [{ app: 'accounts', adapters: ['fake'] }],
      routes: [
        {
          template: '/accounts/:id',
          statuses: [{ status: 200, count: 1 }],
          testFiles: ['test/integration/accounts.test.ts'],
        },
        {
          template: '/status',
          statuses: [{ status: 200, count: 2 }],
          testFiles: ['test/integration/accounts.test.ts', 'test/unit/status.test.ts'],
        },
      ],
    });
  });
});
