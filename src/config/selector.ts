// Route selectors pick the routes that labels, exemptions, expectations and public route
// allowlist entries apply to (spec: route-coverage-policy). A string selector is
// `METHOD template`: the method `*` matches every method, and a template ending in `/**`
// matches every route under that prefix. Every other character is literal, so a template
// such as `/users/{id}` matches exactly the route the framework stores with that template.
import type { AuthPosture, DiscoveredRoute } from '../core/route.js';
import type { RoutePredicate } from './define.js';

export const ANY_METHOD = '*';

const SELECTOR_SYNTAX = /^(\S+) +(\S+)$/;
const METHOD_SYNTAX = /^(?:\*|[A-Z][A-Z-]*)$/;
const PREFIX_SUFFIX = '/**';

export interface RoutePattern {
  /** An uppercase method, or `*` for every method. */
  readonly method: string;
  /** The whole template, or the prefix including its trailing `/` when `prefix` is set. */
  readonly template: string;
  readonly prefix: boolean;
}

export interface Selector {
  readonly route: RoutePattern | RoutePredicate;
  readonly app: string | undefined;
  readonly auth: AuthPosture | undefined;
}

/** A configuration entry whose selector picks the routes it applies to. */
export interface ConfigEntry {
  /** The entry's location and selector, such as `exempt[0] (route "GET /health")`. */
  readonly entry: string;
  readonly selector: Selector;
}

export type PatternResult = { readonly pattern: RoutePattern } | { readonly problem: string };

/** Parses a `METHOD template` selector, or says why it is invalid. */
export function parseRoutePattern(selector: string): PatternResult {
  const parts = SELECTOR_SYNTAX.exec(selector);
  if (parts === null) {
    return { problem: 'must be "METHOD /template", such as "GET /users/{id}" or "* /admin/**"' };
  }
  const [, method = '', template = ''] = parts;
  if (!METHOD_SYNTAX.test(method)) {
    return { problem: `method "${method}" must be "*" or an uppercase HTTP method` };
  }
  if (!template.startsWith('/')) {
    return { problem: `template "${template}" must start with "/"` };
  }
  const prefix = template.endsWith(PREFIX_SUFFIX);
  // Drops `**` and keeps the `/`, so `/admin/**` matches `/admin/users` but not `/administrators`.
  const path = prefix ? template.slice(0, -2) : template;
  if (path.includes('**')) {
    return { problem: `template "${template}" may use "**" only as its last segment, after "/"` };
  }
  return { pattern: { method, template: path, prefix } };
}

function patternMatches(pattern: RoutePattern, route: DiscoveredRoute): boolean {
  if (pattern.method !== ANY_METHOD && pattern.method !== route.method) {
    return false;
  }
  return pattern.prefix ? route.template.startsWith(pattern.template) : route.template === pattern.template;
}

function predicateMatches(entry: ConfigEntry, predicate: RoutePredicate, route: DiscoveredRoute): boolean {
  let result: unknown;
  try {
    result = predicate(route);
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    throw new Error(`routecov: the route predicate of ${entry.entry} threw for ${route.method} ${route.template}: ${reason}`, {
      cause: error,
    });
  }
  if (typeof result !== 'boolean') {
    throw new TypeError(`routecov: the route predicate of ${entry.entry} must return a boolean, but returned ${typeof result}.`);
  }
  return result;
}

/** Whether a configuration entry applies to a route. A failing predicate throws, naming the entry. */
export function entryMatches(entry: ConfigEntry, route: DiscoveredRoute): boolean {
  const { selector } = entry;
  if (selector.app !== undefined && selector.app !== route.app) {
    return false;
  }
  if (selector.auth !== undefined && selector.auth !== route.auth.posture) {
    return false;
  }
  return typeof selector.route === 'function'
    ? predicateMatches(entry, selector.route, route)
    : patternMatches(selector.route, route);
}
