// Route identity, auth details and ordering shared by every adapter, the recorder and the
// reports. A route is identified by application name, HTTP method and the path template
// exactly as its framework stores it; auth details describe the route but are never part
// of its key.

export const DEFAULT_APP_NAME = 'default';

export type AuthPosture = 'public' | 'optional' | 'protected' | 'unknown';

export const AUTH_POSTURES: readonly AuthPosture[] = ['public', 'optional', 'protected', 'unknown'];

export interface RouteIdentity {
  readonly app: string;
  readonly method: string;
  readonly template: string;
}

export interface AuthDetails {
  readonly posture: AuthPosture;
  readonly strategies?: readonly string[];
  readonly scopes?: readonly string[];
  readonly roles?: readonly string[];
}

export interface DiscoveredRoute extends RouteIdentity {
  readonly auth: AuthDetails;
}

export interface RouteIdentityInput {
  readonly app?: string;
  readonly method: string;
  readonly template: string;
}

/** Builds a route identity, applying the default application name and an uppercase method. */
export function createRouteIdentity(input: RouteIdentityInput): RouteIdentity {
  return {
    app: input.app ?? DEFAULT_APP_NAME,
    method: input.method.toUpperCase(),
    template: input.template,
  };
}

/** Names a route in messages, such as `GET /users/{id} in application "api"`. */
export function describeRoute(route: RouteIdentity): string {
  return `${route.method} ${route.template} in application "${route.app}"`;
}

/** Returns a string that is equal for two routes exactly when their identities are equal. */
export function routeKey(route: RouteIdentity): string {
  return JSON.stringify([route.app, route.method, route.template]);
}

// Code-unit comparison rather than localeCompare, so ordering never depends on the
// machine's locale.
export function compareStrings(a: string, b: string): number {
  if (a < b) {
    return -1;
  }
  return a > b ? 1 : 0;
}

/** Orders routes by application, then template, then method. */
export function compareRoutes(a: RouteIdentity, b: RouteIdentity): number {
  return compareStrings(a.app, b.app) || compareStrings(a.template, b.template) || compareStrings(a.method, b.method);
}

export function sortRoutes<T extends RouteIdentity>(routes: Iterable<T>): T[] {
  return [...routes].sort(compareRoutes);
}

function sortedUnique(values: readonly string[] | undefined): string[] | undefined {
  if (values === undefined || values.length === 0) {
    return undefined;
  }
  return [...new Set(values)].sort(compareStrings);
}

/** Sorts and deduplicates strategies, scopes and roles, and drops empty lists. */
export function normalizeAuthDetails(auth: AuthDetails): AuthDetails {
  const strategies = sortedUnique(auth.strategies);
  const scopes = sortedUnique(auth.scopes);
  const roles = sortedUnique(auth.roles);
  return {
    posture: auth.posture,
    ...(strategies ? { strategies } : {}),
    ...(scopes ? { scopes } : {}),
    ...(roles ? { roles } : {}),
  };
}

function sameAuthDetails(a: AuthDetails, b: AuthDetails): boolean {
  return JSON.stringify(normalizeAuthDetails(a)) === JSON.stringify(normalizeAuthDetails(b));
}

/**
 * Combines routes from several application instances into one sorted list with one entry
 * per identity. When instances disagree about a route's auth details, its posture becomes
 * `unknown`, so a route is never reported with a posture that one instance contradicts.
 */
export function unionRoutes(routes: Iterable<DiscoveredRoute>): DiscoveredRoute[] {
  const byKey = new Map<string, DiscoveredRoute>();
  for (const route of routes) {
    const identity = createRouteIdentity(route);
    const key = routeKey(identity);
    const existing = byKey.get(key);
    if (existing === undefined) {
      byKey.set(key, { ...identity, auth: normalizeAuthDetails(route.auth) });
    } else if (!sameAuthDetails(existing.auth, route.auth)) {
      byKey.set(key, { ...existing, auth: { posture: 'unknown' } });
    }
  }
  return sortRoutes(byKey.values());
}
