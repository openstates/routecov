// The parts of a Hapi server the adapter uses, and the supported-version check. These
// APIs behave the same on Hapi 20.2 and 21 (verified in compat/hapi). The public type is
// structural, so routecov's declarations never import Hapi's own types.

/** The parts of a Hapi server that routecov uses. Hapi 20 and 21 servers match it. */
export interface HapiServer {
  readonly version: string;
  table(): readonly object[];
  // Hapi 20 and 21 provide `server.auth.lookup()` at runtime, but neither Hapi 21's
  // bundled declarations nor @types/hapi__hapi 20 declare it, so it is checked when
  // attaching instead of required here.
  readonly auth: object;
  readonly events: { on(criteria: 'response', listener: (request: object) => void): unknown };
}

/** A Hapi server whose `auth.lookup()` was checked at attach time. */
export interface SupportedHapiServer extends HapiServer {
  readonly auth: { lookup(route: object): unknown };
}

/** A route table entry, and the matched route on a request. */
export interface HapiRoute {
  readonly method: string;
  readonly path: string;
}

/** The request passed to the server's `'response'` event. */
export interface HapiResponseEvent {
  readonly method: string;
  readonly path: string;
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  readonly route: HapiRoute;
  /**
   * The response sent. When the client disconnected first, Hapi 20 and 21 pass a Boom
   * "Request aborted" error here, which has no `statusCode`.
   */
  readonly response: { readonly statusCode?: number } | null;
}

const SUPPORTED_VERSIONS = '^20.2.0 and ^21.0.0';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasMethod(value: unknown, name: string): boolean {
  return isObject(value) && typeof value[name] === 'function';
}

function isHapiServer(value: unknown): value is SupportedHapiServer {
  return (
    isObject(value) &&
    typeof value.version === 'string' &&
    hasMethod(value, 'table') &&
    hasMethod(value.auth, 'lookup') &&
    hasMethod(value.events, 'on')
  );
}

function isSupportedVersion(version: string): boolean {
  const match = /^(\d+)\.(\d+)\./.exec(version);
  const major = Number(match?.[1]);
  const minor = Number(match?.[2]);
  return (major === 20 && minor >= 2) || major === 21;
}

/** Throws unless the value is a server from a supported Hapi version. */
export function assertSupportedServer(value: unknown): asserts value is SupportedHapiServer {
  if (!isHapiServer(value)) {
    throw new TypeError(
      'routecov: attachHapi() needs a Hapi server, such as the one returned by Hapi.server(). ' +
        'The value passed has no version, table(), auth.lookup() or events.on().',
    );
  }
  if (!isSupportedVersion(value.version)) {
    throw new Error(
      `routecov: the Hapi adapter supports @hapi/hapi ${SUPPORTED_VERSIONS}, ` +
        `but the attached server is Hapi ${value.version}.`,
    );
  }
}

/** Reads a route table entry, failing discovery when Hapi's table has an unexpected shape. */
export function readRoute(entry: object): HapiRoute {
  const { method, path } = entry as Partial<Record<keyof HapiRoute, unknown>>;
  if (typeof method !== 'string' || typeof path !== 'string') {
    throw new TypeError('server.table() returned a route without a string method and path');
  }
  return { method, path };
}
