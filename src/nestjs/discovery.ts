// The routes of a NestJS application on Express (design D4, D5). The inventory is the
// Express application's router, so routes added to Express directly are included, and each
// Nest handler is joined to the route Nest registered for it to read its auth posture.
import type { DiscoveredRoute } from '../core/route.js';
import type { SupportedNestApplication } from './application.js';
import { handlerAuthDetails, type NestAuthOptions } from './auth.js';
import { ALL_METHODS, listExpressRoutes, type ExpressRoute, type ExpressRouteEntry } from './express.js';
import { listHandlerRoutes, type HandlerRoute } from './handlers.js';

export interface InventoryRoute {
  readonly entry: ExpressRouteEntry;
  /** The Nest handler registered at this route; absent for a route added to Express directly. */
  readonly handler?: HandlerRoute;
}

function routeKey(method: string, template: string): string {
  return `${method} ${template}`;
}

function groupByKey(entries: readonly ExpressRouteEntry[]): Map<string, ExpressRouteEntry[]> {
  const groups = new Map<string, ExpressRouteEntry[]>();
  for (const entry of entries) {
    const key = routeKey(entry.method, entry.template);
    groups.set(key, [...(groups.get(key) ?? []), entry]);
  }
  return groups;
}

function takeEntry(remaining: Map<string, ExpressRouteEntry[]>, handler: HandlerRoute): ExpressRouteEntry {
  const entry = remaining.get(routeKey(handler.method, handler.template))?.shift();
  if (entry === undefined) {
    throw new Error(
      `${handler.name} is registered by NestJS at ${handler.method} ${handler.template}, ` +
        'but the Express router has no route with that method and path',
    );
  }
  return entry;
}

/**
 * Lists the routes that requests are recorded against, or none before the application is
 * initialized. Each handler path takes the first remaining Express route with its method
 * and path, in the order Express matches them, and discovery fails when none is left, so a
 * wrong path calculation never mislabels a route. The routes left over were added to
 * Express directly, apart from Nest 12's not-found routes, which are left out.
 */
export function listInventoryRoutes(app: SupportedNestApplication): InventoryRoute[] {
  if (!app.isInitialized) {
    return [];
  }
  const remaining = groupByKey(listExpressRoutes(app.getHttpAdapter().getInstance()));
  const { routes: handlers, notFoundPaths } = listHandlerRoutes(app);
  const joined = handlers.map((handler) => ({ entry: takeEntry(remaining, handler), handler }));
  const unjoined = [...remaining.values()]
    .flat()
    .filter((entry) => !(entry.method === ALL_METHODS && notFoundPaths.has(entry.template)));
  return [...joined, ...unjoined.map((entry) => ({ entry }))];
}

/** Lists the application's routes with their auth details. Routes added to Express directly are `unknown`. */
export function discoverRoutes(app: SupportedNestApplication, appName: string, auth: NestAuthOptions): DiscoveredRoute[] {
  return listInventoryRoutes(app).map(({ entry, handler }) => ({
    app: appName,
    method: entry.method,
    template: entry.template,
    auth: handler === undefined ? { posture: 'unknown' } : handlerAuthDetails(handler, auth),
  }));
}

/** Maps each Express route in the inventory to its template, for attributing responses. */
export function inventoryTemplates(app: SupportedNestApplication): ReadonlyMap<ExpressRoute, string> {
  return new Map(listInventoryRoutes(app).map(({ entry }) => [entry.route, entry.template]));
}
