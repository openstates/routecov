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

async function coverageRun(args: readonly string[]): Promise<Record<string, unknown>> {
  const reports = nextReportsDirectory();
  const run = await runVitest('vitest-app', ['run', '--coverage', ...args], { FIXTURE_REPORTS_DIR: reports });
  expect(run.exitCode, run.output).toBe(0);
  return readRouteReport(reports);
}

afterAll(() => work.remove());

describe('full-run detection', () => {
  it('marks a run of every test file as full', async () => {
    expect(await coverageRun([])).toMatchObject({ run: { full: true } });
  });

  it('marks a file filter, a test name pattern and one shard as partial', async () => {
    expect(await coverageRun(['users'])).toMatchObject({ run: { full: false } });
    expect(await coverageRun(['-t', 'reads a user'])).toMatchObject({ run: { full: false } });
    expect(await coverageRun(['--shard=1/2'])).toMatchObject({ run: { full: false } });
  });

  it('marks a run of one whole project as full', async () => {
    expect(await coverageRun(['--project', 'integration'])).toMatchObject({ run: { full: true } });
  });
});

describe('--merge-reports', () => {
  it('combines two shards into the route data of an unsharded run, and marks the merge as full', async () => {
    const blobs = path.join(work.directory, 'blobs');
    for (const index of [1, 2]) {
      await coverageRun([`--shard=${index}/2`, '--reporter=blob', `--outputFile.blob=${path.join(blobs, `blob-${index}.json`)}`]);
    }
    const reports = nextReportsDirectory();

    const merge = await runVitest('vitest-app', [`--merge-reports=${blobs}`, '--coverage'], { FIXTURE_REPORTS_DIR: reports });

    expect(merge.exitCode, merge.output).toBe(0);
    const merged = readRouteReport(reports);
    expect(merged).toMatchObject({ run: { full: true } });
    expect(routeData(merged)).toEqual(FULL_RUN_ROUTE_DATA);
  });
});
