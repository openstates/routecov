import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';
import { assertValidReport } from '../support/report-schema.js';
import { createWorkDirectory, runNode } from './run-vitest.js';
import { FULL_RUN_ROUTE_DATA, PARTIAL_RUN_ROUTE_DATA } from './vitest-app-routes.js';

const work = createWorkDirectory();
const watchScript = fileURLToPath(new URL('./watch-rerun.mjs', import.meta.url));
const USERS_TEST = 'test/integration/users.test.js';

async function watchAndRerun(env: Record<string, string>): Promise<{ first: unknown; second: unknown }> {
  const run = await runNode('vitest-app', [watchScript], {
    ...env,
    FIXTURE_REPORTS_DIR: path.join(work.directory, env.FIXTURE_CLEAN_ON_RERUN ?? 'default', 'coverage'),
  });
  expect(run.exitCode, run.output).toBe(0);
  const line = run.output.split('\n').find((candidate) => candidate.startsWith('ROUTECOV_RESULT '));
  const result = JSON.parse(line?.slice('ROUTECOV_RESULT '.length) ?? 'null') as { first: unknown; second: unknown };
  assertValidReport(result.first);
  assertValidReport(result.second);
  return result;
}

afterAll(() => work.remove());

describe('watch-mode rerun', () => {
  it('replaces the rerun file’s earlier data when earlier results are kept', async () => {
    const { first, second } = await watchAndRerun({ FIXTURE_CLEAN_ON_RERUN: 'false' });

    expect(first).toEqual({ ...FULL_RUN_ROUTE_DATA, run: { full: true, configFile: null } });
    expect(second).toEqual({ ...PARTIAL_RUN_ROUTE_DATA, run: { full: false, configFile: null } });
  });

  it('reports only the rerun file when earlier results are cleaned', async () => {
    const { second } = await watchAndRerun({});

    expect(second).toMatchObject({
      run: { full: false },
      totals: { exercised: 2, requests: 3 },
      routes: [
        { method: 'GET', template: '/health', exercised: false },
        { method: 'POST', template: '/users', requests: 1, testFiles: [USERS_TEST] },
        { method: 'DELETE', template: '/users/{id}', exercised: false },
        {
          method: 'GET',
          template: '/users/{id}',
          statuses: [
            { status: 200, count: 1 },
            { status: 401, count: 1 },
          ],
          testFiles: [USERS_TEST],
        },
      ],
      unmatched: { total: 0 },
    });
  });
});
