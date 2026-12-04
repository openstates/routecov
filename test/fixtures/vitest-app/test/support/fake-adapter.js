// Stands in for a routecov framework adapter: it registers route discovery and records
// responses through the process-global recorder, as routecov's adapters do, and does
// nothing when no recorder exists. It lives outside src/ so it is not part of the source
// coverage being compared.
import { handle, routes } from '../../src/app.js';

const RECORDER = Symbol.for('routecov.recorder');
const APP = 'api';

function discoverRoutes() {
  if (process.env.FIXTURE_DISCOVERY_FAILS === 'true') {
    throw new Error('route table unavailable');
  }
  return routes.map((route) => ({ app: APP, ...route }));
}

export function attachApp() {
  globalThis[RECORDER]?.addDiscovery({ adapter: 'fake', app: APP, discover: discoverRoutes });
}

/** Sends a request to the fixture application, records the response and returns its status. */
export function request(method, path, headers = {}) {
  const { route, status } = handle(method, path, headers);
  const recorder = globalThis[RECORDER];
  if (route === undefined) {
    recorder?.recordUnmatched({ app: APP, method, path, status });
  } else {
    const identity = { app: APP, method: route.method, template: route.template };
    recorder?.recordResponse({ route: identity, status, caseHeader: headers['x-routecov-case'] });
  }
  return status;
}
