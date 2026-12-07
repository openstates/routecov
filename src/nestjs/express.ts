// The Express structures the NestJS adapter reads: the application's own router, where
// Nest registers every handler with its full path, and the matched route on a request
// (design D4). Express 4 and 5 store routes the same way but keep the router under
// different names.
import { METHODS } from 'node:http';

/** An Express route: one path with the methods it answers. */
export interface ExpressRoute {
  readonly path: unknown;
  readonly methods: Readonly<Record<string, unknown>>;
}

interface ExpressLayer {
  readonly route?: ExpressRoute;
}

interface ExpressRouter {
  readonly stack: readonly ExpressLayer[];
}

/** A route on the application's router under one method key. */
export interface ExpressRouteEntry {
  readonly route: ExpressRoute;
  readonly method: string;
  readonly template: string;
}

/** The parts of an Express request the adapter reads when a response finishes. */
export interface ExpressRequest {
  readonly method: string;
  readonly originalUrl: string;
  readonly headers: Readonly<Record<string, string | readonly string[] | undefined>>;
  /** The route that matched, set by Express when a route handles the request. */
  readonly route?: ExpressRoute;
}

export interface ExpressResponse {
  readonly statusCode: number;
  once(event: 'finish', listener: () => void): unknown;
}

export const ALL_METHODS = '*';

const HTTP_METHODS = METHODS.map((method) => method.toLowerCase());

function isRouter(value: unknown): value is ExpressRouter {
  return (typeof value === 'function' || typeof value === 'object') && value !== null && Array.isArray((value as ExpressRouter).stack);
}

// Express 4 creates `app._router` on first use, and its `app.router` getter throws.
// Express 5 has only `app.router`. The router is read after Nest's init, so Express 4's
// exists by then.
function readRouter(expressApp: unknown): ExpressRouter {
  const app = expressApp as { readonly _router?: unknown; readonly router?: unknown };
  const router = app._router ?? app.router;
  if (!isRouter(router)) {
    throw new Error('the Express application has no router at app._router (Express 4) or app.router (Express 5)');
  }
  return router;
}

/**
 * Lists the methods a route answers. A route for every method, from `all()`, is listed once
 * as `*`: Express 5's `route.all()` flags `_all`, while `app.all()` on Express 4 and 5 flags
 * each method in `http.METHODS`.
 */
export function routeMethods(route: ExpressRoute): string[] {
  const flagged = Object.keys(route.methods).filter((method) => route.methods[method] === true);
  if (flagged.includes('_all') || HTTP_METHODS.every((method) => flagged.includes(method))) {
    return [ALL_METHODS];
  }
  return flagged.map((method) => method.toUpperCase());
}

/** The method key a request is recorded under. Express serves HEAD from a GET route that has no HEAD. */
export function matchedMethod(route: ExpressRoute, requestMethod: string): string {
  const methods = routeMethods(route);
  if (methods.includes(ALL_METHODS)) {
    return ALL_METHODS;
  }
  if (requestMethod === 'HEAD' && !methods.includes('HEAD')) {
    return 'GET';
  }
  return requestMethod;
}

/**
 * Lists the routes on the Express application's own router, in the order Express matches
 * them. Mounted routers are skipped, because Express keeps their mount path only as a
 * matcher, and so are routes whose path is not a string, such as a regular expression.
 */
export function listExpressRoutes(expressApp: unknown): ExpressRouteEntry[] {
  return readRouter(expressApp).stack.flatMap(({ route }) => {
    if (route === undefined || typeof route.path !== 'string') {
      return [];
    }
    const template = route.path;
    return routeMethods(route).map((method) => ({ route, method, template }));
  });
}
