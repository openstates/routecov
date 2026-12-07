// The configuration users write in `routecov.config.{ts,mts,js,mjs}` (design D7). These
// types are part of the public API, so they stay expressible in TypeScript 4.7.
import type { AuthPosture, DiscoveredRoute } from '../core/route.js';

/** Decides whether an entry applies to a route, from its identity and auth details. */
export type RoutePredicate = (route: DiscoveredRoute) => boolean;

/** Selects the routes a configuration entry applies to. */
export interface RouteSelector {
  /**
   * `METHOD template`, such as `GET /users/{id}`. The method `*` matches every method, and
   * a template ending in `/**` matches every route under that prefix. A predicate receives
   * each discovered route instead.
   */
  readonly route: string | RoutePredicate;
  /** Limits the entry to one application. */
  readonly app?: string;
  /** Limits the entry to routes with this auth posture. */
  readonly auth?: AuthPosture;
}

export interface LabelConfig extends RouteSelector {
  readonly name: string;
}

export interface ExemptionConfig extends RouteSelector {
  readonly reason: string;
}

export interface ExpectationConfig extends RouteSelector {
  /** Outcome classes each selected route must return at least once. */
  readonly outcomes?: readonly string[];
  /** Case names each selected route must receive at least once. */
  readonly cases?: readonly string[];
}

export interface PublicRouteConfig extends RouteSelector {
  readonly reason: string;
}

export interface PublicRoutesConfig {
  /** Fails the run when a public, optional or unknown route matches no `allow` entry. */
  readonly enforce?: boolean;
  readonly allow?: readonly PublicRouteConfig[];
}

export interface BaselineConfig {
  /** Path of the baseline file, relative to the project root. */
  readonly file?: string;
  /** Fails a full run when a route is not exercised, not exempt and not in the baseline. */
  readonly failOnNewUntested?: boolean;
}

export interface RoutecovConfig {
  /** Outcome classes mapped to statuses, added to or overriding the default mapping. */
  readonly outcomes?: Readonly<Record<string, readonly number[]>>;
  readonly labels?: readonly LabelConfig[];
  readonly exempt?: readonly ExemptionConfig[];
  readonly expect?: readonly ExpectationConfig[];
  readonly publicRoutes?: PublicRoutesConfig;
  readonly baseline?: BaselineConfig;
  /** Fails a full run when a route has expected outcomes or cases that were not observed. */
  readonly failOnUnmetExpectations?: boolean;
  /** Fails a full run when an entry's selector matches no discovered route. */
  readonly failOnStaleConfig?: boolean;
  /** The most routes the terminal summary lists in each section. */
  readonly summaryLimit?: number;
}

/** Returns the configuration unchanged; it exists to type-check `routecov.config.*`. */
export function defineConfig(config: RoutecovConfig): RoutecovConfig {
  return config;
}
