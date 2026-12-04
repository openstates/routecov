// Attaches a Hapi server to the route recorder (design D4). Discovery reads
// `server.table()` when the recorder drains, so routes added after attaching are
// included. Attribution reads the matched route in the server's `'response'` event, after
// authentication, validation and error handling have produced the final status.
import { CASE_HEADER } from '../core/cases.js';
import { getRecorder, type Recorder } from '../core/recorder.js';
import { DEFAULT_APP_NAME, type DiscoveredRoute } from '../core/route.js';
import { readAuthDetails } from './auth.js';
import {
  assertSupportedServer,
  readRoute,
  type HapiResponseEvent,
  type HapiServer,
  type SupportedHapiServer,
} from './server.js';

const ADAPTER = 'hapi';

// Hapi answers requests that match no route, and requests taken over before routing,
// from built-in routes with this method.
const SPECIAL_ROUTE_METHOD = '_special';

// Registered, so two copies of this module in one process (design D3) see the same
// marker and never add a second response listener.
const ATTACHMENT_KEY = Symbol.for('routecov.hapi.attachment');

export interface AttachHapiOptions {
  /** Application name used in route identities. Defaults to `default`. */
  readonly name?: string;
}

function readAppName(options: AttachHapiOptions): string {
  const name = options.name ?? DEFAULT_APP_NAME;
  if (typeof name !== 'string' || name.length === 0) {
    throw new TypeError('routecov: attachHapi() option "name" must be a non-empty string.');
  }
  return name;
}

/** Marks the server as attached under `app`, and returns false when it already was. */
function markAttached(server: HapiServer, app: string): boolean {
  const attachedAs: unknown = (server as unknown as Record<symbol, unknown>)[ATTACHMENT_KEY];
  if (attachedAs === undefined) {
    Object.defineProperty(server, ATTACHMENT_KEY, { value: app });
    return true;
  }
  if (attachedAs !== app) {
    throw new Error(
      `routecov: this Hapi server is already attached as application "${String(attachedAs)}", ` +
        `so it cannot also be attached as "${app}".`,
    );
  }
  return false;
}

function discoverRoutes(server: SupportedHapiServer, app: string): DiscoveredRoute[] {
  return server.table().map((entry) => {
    const route = readRoute(entry);
    return { app, method: route.method, template: route.path, auth: readAuthDetails(server, entry) };
  });
}

function recordResponse(recorder: Recorder, app: string, request: HapiResponseEvent): void {
  const status = request.response?.statusCode;
  // A client that disconnected before the response leaves a Boom error without a status
  // code, and no response reached it, so nothing is recorded.
  if (typeof status !== 'number') {
    return;
  }
  if (request.route.method === SPECIAL_ROUTE_METHOD) {
    recorder.recordUnmatched({ app, method: request.method.toUpperCase(), path: request.path, status });
    return;
  }
  recorder.recordResponse({
    route: { app, method: request.route.method, template: request.route.path },
    status,
    caseHeader: request.headers[CASE_HEADER],
  });
}

// An error thrown from a Hapi event listener would surface in the application, not in
// the run, so it is recorded and fails the run with the test files named instead.
function listenForResponses(server: HapiServer, app: string, recorder: Recorder): void {
  server.events.on('response', (request) => {
    try {
      recordResponse(recorder, app, request as HapiResponseEvent);
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      recorder.recordError({ app, message: `routecov: the Hapi adapter could not record a response: ${reason}` });
    }
  });
}

/**
 * Records the routes of a Hapi 20 or 21 server and the responses it sends during a
 * routecov coverage run. Without one, it does nothing. Attaching the same server again
 * with the same name is allowed and changes nothing.
 */
export function attachHapi(server: HapiServer, options: AttachHapiOptions = {}): void {
  const recorder = getRecorder();
  if (recorder === undefined) {
    return;
  }
  assertSupportedServer(server);
  const app = readAppName(options);
  if (markAttached(server, app)) {
    listenForResponses(server, app, recorder);
  }
  recorder.addDiscovery({ adapter: ADAPTER, app, discover: () => discoverRoutes(server, app) });
}
