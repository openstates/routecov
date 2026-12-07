// Attaches a NestJS application on Express to the route recorder (design D4). Discovery
// joins Nest's handlers to the Express router when the recorder drains, so it sees every
// route registered during init. Attribution uses middleware added before init, which reads
// the matched Express route when the response finishes, after guards, pipes and exception
// filters have produced the final status.
import { CASE_HEADER } from '../core/cases.js';
import { getRecorder, type Recorder } from '../core/recorder.js';
import { DEFAULT_APP_NAME } from '../core/route.js';
import {
  assertNotInitialized,
  assertSupportedApplication,
  type NestApplication,
  type SupportedNestApplication,
} from './application.js';
import type { NestAuthOptions } from './auth.js';
import { discoverRoutes, inventoryTemplates } from './discovery.js';
import { matchedMethod, type ExpressRequest, type ExpressResponse, type ExpressRoute } from './express.js';

const ADAPTER = 'nestjs';

// Registered, so two copies of this module in one process (design D3) see the same
// marker and never add a second middleware.
const ATTACHMENT_KEY = Symbol.for('routecov.nestjs.attachment');

export interface AttachNestOptions {
  /** Application name used in route identities. Defaults to `default`. */
  readonly name?: string;
  /**
   * Metadata keys, such as `roles`, that mark a handler or controller as protected. Their
   * string values are reported as roles.
   */
  readonly authKeys?: readonly string[];
  /** Metadata keys, such as `isPublic`, that mark a handler or controller as public when their value is truthy. */
  readonly publicKeys?: readonly string[];
  /** Set when a global guard, such as one provided as `APP_GUARD`, protects every route not marked public. */
  readonly globalAuth?: boolean;
}

interface Settings {
  readonly name: string;
  readonly auth: NestAuthOptions;
}

type TemplateLookup = (route: ExpressRoute) => string | undefined;

function readName(options: AttachNestOptions): string {
  const name = options.name ?? DEFAULT_APP_NAME;
  if (typeof name !== 'string' || name.length === 0) {
    throw new TypeError('routecov: attachNest() option "name" must be a non-empty string.');
  }
  return name;
}

function readKeys(options: AttachNestOptions, option: 'authKeys' | 'publicKeys'): readonly string[] {
  const keys: unknown = options[option] ?? [];
  if (!Array.isArray(keys) || !keys.every((key) => typeof key === 'string' && key.length > 0)) {
    throw new TypeError(`routecov: attachNest() option "${option}" must be an array of non-empty metadata keys.`);
  }
  return keys as readonly string[];
}

function readGlobalAuth(options: AttachNestOptions): boolean {
  const globalAuth: unknown = options.globalAuth ?? false;
  if (typeof globalAuth !== 'boolean') {
    throw new TypeError('routecov: attachNest() option "globalAuth" must be a boolean.');
  }
  return globalAuth;
}

function readSettings(options: AttachNestOptions): Settings {
  return {
    name: readName(options),
    auth: { authKeys: readKeys(options, 'authKeys'), publicKeys: readKeys(options, 'publicKeys'), globalAuth: readGlobalAuth(options) },
  };
}

/** Returns true when the application is already attached under `name`, and throws when it is attached under another name. */
function isAttached(app: NestApplication, name: string): boolean {
  const attachedAs: unknown = (app as unknown as Record<symbol, unknown>)[ATTACHMENT_KEY];
  if (attachedAs !== undefined && attachedAs !== name) {
    throw new Error(
      `routecov: this NestJS application is already attached as application "${String(attachedAs)}", ` +
        `so it cannot also be attached as "${name}".`,
    );
  }
  return attachedAs !== undefined;
}

// The inventory's routes are read once the application is initialized, when Nest has
// registered every route. Requests answered before then match no Nest route.
function createTemplateLookup(app: SupportedNestApplication): TemplateLookup {
  let templates: ReadonlyMap<ExpressRoute, string> | undefined;
  return (route) => {
    if (templates === undefined && app.isInitialized) {
      templates = inventoryTemplates(app);
    }
    return templates?.get(route);
  };
}

function pathWithoutQuery(url: string): string {
  return url.split(/[?#]/, 1)[0] ?? url;
}

// A request counts against a route only when Express matched one of the inventory's
// routes. Routes in mounted routers, such as Nest 12's not-found router under the global
// prefix, and Nest 12's not-found routes at excluded paths are not in the inventory.
function recordResponse(
  recorder: Recorder,
  app: string,
  templateOf: TemplateLookup,
  request: ExpressRequest,
  response: ExpressResponse,
): void {
  const { route } = request;
  const template = route === undefined ? undefined : templateOf(route);
  if (route === undefined || template === undefined) {
    recorder.recordUnmatched({ app, method: request.method, path: pathWithoutQuery(request.originalUrl), status: response.statusCode });
    return;
  }
  recorder.recordResponse({
    route: { app, method: matchedMethod(route, request.method), template },
    status: response.statusCode,
    caseHeader: request.headers[CASE_HEADER],
  });
}

// An error thrown from a response listener would surface in the application, not in the
// run, so it is recorded and fails the run with the test files named instead. A response
// whose client disconnected first never emits 'finish', so it is not recorded.
function observeResponses(app: SupportedNestApplication, appName: string, recorder: Recorder): void {
  const templateOf = createTemplateLookup(app);
  app.use((request: ExpressRequest, response: ExpressResponse, next: () => void) => {
    response.once('finish', () => {
      try {
        recordResponse(recorder, appName, templateOf, request, response);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        recorder.recordError({ app: appName, message: `routecov: the NestJS adapter could not record a response: ${reason}` });
      }
    });
    next();
  });
}

/**
 * Records the routes of a NestJS 10, 11 or 12 application on Express and the responses it
 * sends during a routecov coverage run. Without one, it does nothing. The first attach
 * must happen before the application is initialized; attaching it again with the same
 * name is allowed at any time and only refreshes discovery.
 */
export function attachNest(app: NestApplication, options: AttachNestOptions = {}): void {
  const recorder = getRecorder();
  if (recorder === undefined) {
    return;
  }
  assertSupportedApplication(app);
  const { name, auth } = readSettings(options);
  if (!isAttached(app, name)) {
    assertNotInitialized(app);
    observeResponses(app, name, recorder);
    Object.defineProperty(app, ATTACHMENT_KEY, { value: name });
  }
  recorder.addDiscovery({ adapter: ADAPTER, app: name, discover: () => discoverRoutes(app, name, auth) });
}
