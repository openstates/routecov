// Auth posture from a Hapi route's effective auth settings (design D5).
// `server.auth.lookup()` merges the route's settings with the server default strategy,
// including a default set after the route was added, which the route's own settings omit.
import type { AuthDetails, AuthPosture } from '../core/route.js';
import type { SupportedHapiServer } from './server.js';

const UNKNOWN: AuthDetails = { posture: 'unknown' };

const POSTURE_BY_MODE: Readonly<Record<string, AuthPosture>> = {
  required: 'protected',
  optional: 'optional',
  try: 'optional',
};

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function readStrings(value: unknown, prefix = ''): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter((item): item is string => typeof item === 'string').map((item) => `${prefix}${item}`);
}

// Hapi stores `scope: ['a', '+b', '!c']` as `{ selection: ['a'], required: ['b'],
// forbidden: ['c'] }`. The prefixes are restored so scopes read as they were configured.
function readScopes(access: unknown): string[] {
  if (!Array.isArray(access)) {
    return [];
  }
  return access.flatMap((rule: unknown) => {
    const scope = isRecord(rule) ? rule.scope : undefined;
    if (!isRecord(scope)) {
      return [];
    }
    return [...readStrings(scope.selection), ...readStrings(scope.required, '+'), ...readStrings(scope.forbidden, '!')];
  });
}

/** Converts the value `server.auth.lookup()` returned into routecov's auth details. */
export function authDetailsFrom(settings: unknown): AuthDetails {
  // `false` means `auth: false`; `null` means the route has no auth and there is no default.
  if (settings === false || settings === null) {
    return { posture: 'public' };
  }
  if (!isRecord(settings) || typeof settings.mode !== 'string') {
    return UNKNOWN;
  }
  const posture = POSTURE_BY_MODE[settings.mode];
  if (posture === undefined) {
    return UNKNOWN;
  }
  return { posture, strategies: readStrings(settings.strategies), scopes: readScopes(settings.access) };
}

/** Reads a route's auth details, reporting `unknown` when Hapi cannot provide them. */
export function readAuthDetails(server: SupportedHapiServer, route: object): AuthDetails {
  let settings: unknown;
  try {
    settings = server.auth.lookup(route);
  } catch {
    return UNKNOWN;
  }
  return authDetailsFrom(settings);
}
