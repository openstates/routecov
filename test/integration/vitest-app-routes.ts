// Route data that a run of the vitest-app fixture records, without run metadata.
import { defaultPolicies, expectedRoute } from './expected-report.js';

const HEALTH_TEST = 'test/integration/health.test.js';
const USERS_TEST = 'test/integration/users.test.js';
const PUBLIC = { posture: 'public' };
const PROTECTED = { posture: 'protected' };

export const FULL_RUN_ROUTE_DATA = {
  schemaVersion: 1,
  totals: { discovered: 4, exercised: 3, notExercised: 1, exempt: 0, requests: 5 },
  applications: [
    { app: 'api', adapters: ['fake'], routes: { discovered: 4, exercised: 3, notExercised: 1, exempt: 0 }, labels: [] },
  ],
  routes: [
    expectedRoute('GET', '/health', PUBLIC, { statuses: [[200, 'success']], testFiles: [HEALTH_TEST] }),
    expectedRoute('POST', '/users', PROTECTED, { statuses: [[201, 'success']], testFiles: [USERS_TEST] }),
    expectedRoute('DELETE', '/users/{id}', PROTECTED),
    expectedRoute('GET', '/users/{id}', PROTECTED, {
      statuses: [
        [200, 'success', 2],
        [401, 'unauthenticated'],
      ],
      cases: [{ name: 'no-credentials', status: 401, count: 1 }],
      testFiles: [HEALTH_TEST, USERS_TEST],
    }),
  ],
  unmatched: {
    total: 1,
    examples: [{ app: 'api', method: 'GET', path: '/missing', status: 404, count: 1, testFiles: [HEALTH_TEST] }],
  },
  policies: defaultPolicies([{ method: 'GET', template: '/health', posture: 'public' }]),
};

// A partial run whose results still hold every test file's requests, as in a watch-mode
// rerun that keeps earlier results. A partial run does not check for stale configuration
// entries.
export const PARTIAL_RUN_ROUTE_DATA = {
  ...FULL_RUN_ROUTE_DATA,
  policies: { ...FULL_RUN_ROUTE_DATA.policies, staleConfig: { enforced: false, entries: null } },
};
