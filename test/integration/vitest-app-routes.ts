// Route data that a full run of the vitest-app fixture records, without run metadata.
const HEALTH_TEST = 'test/integration/health.test.js';
const USERS_TEST = 'test/integration/users.test.js';

export const FULL_RUN_ROUTE_DATA = {
  provisional: true,
  applications: [{ adapter: 'fake', app: 'api' }],
  inventory: [
    { app: 'api', method: 'GET', template: '/health', auth: { posture: 'public' } },
    { app: 'api', method: 'POST', template: '/users', auth: { posture: 'protected' } },
    { app: 'api', method: 'DELETE', template: '/users/{id}', auth: { posture: 'protected' } },
    { app: 'api', method: 'GET', template: '/users/{id}', auth: { posture: 'protected' } },
  ],
  requests: [
    { app: 'api', method: 'GET', template: '/health', status: 200, cases: [], count: 1, testFiles: [HEALTH_TEST] },
    { app: 'api', method: 'POST', template: '/users', status: 201, cases: [], count: 1, testFiles: [USERS_TEST] },
    {
      app: 'api',
      method: 'GET',
      template: '/users/{id}',
      status: 200,
      cases: [],
      count: 2,
      testFiles: [HEALTH_TEST, USERS_TEST],
    },
    {
      app: 'api',
      method: 'GET',
      template: '/users/{id}',
      status: 401,
      cases: ['no-credentials'],
      count: 1,
      testFiles: [USERS_TEST],
    },
  ],
  unmatched: {
    total: 1,
    examples: [{ app: 'api', method: 'GET', path: '/missing', status: 404, count: 1, testFiles: [HEALTH_TEST] }],
  },
  errors: [],
};
