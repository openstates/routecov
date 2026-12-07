// Applies the configuration to each discovered route (spec: route-coverage-policy): its
// exemption, labels, expected and unmet outcome classes and cases, and the public route
// allowlist entry that covers it. Selectors match the discovered inventory, never the
// URLs that tests requested.
import { entryMatches, type ConfigEntry } from '../config/selector.js';
import { UNLABELED, type Expectation, type Label, type ResolvedConfig } from '../config/validate.js';
import { createOutcomeClassifier, type OutcomeOverrides } from '../core/outcomes.js';
import { routeKey, sortRoutes, type AuthPosture, type DiscoveredRoute } from '../core/route.js';
import type { RequestCount } from '../core/route-data.js';

export interface OutcomesAndCases {
  readonly outcomes: readonly string[];
  readonly cases: readonly string[];
}

export interface RouteEvaluation extends DiscoveredRoute {
  readonly exercised: boolean;
  /** Matching label names in configuration order; `unlabeled` when labels are configured and none match. */
  readonly labels: readonly string[];
  /** The reason of the first matching exemption, or `null` when the route is not exempt. */
  readonly exemptReason: string | null;
  /** The reason of the first matching public route allowlist entry, for a non-exempt route that needs one. */
  readonly publicReason: string | null;
  /** Outcome classes and cases that matching expectations require; empty for an exempt route. */
  readonly expected: OutcomesAndCases;
  /** Expected outcome classes and cases that no recorded request produced. */
  readonly unmet: OutcomesAndCases;
}

/** Postures that need a public route allowlist entry: credentials may not be required, or nobody knows. */
export const ALLOWLIST_POSTURES: readonly AuthPosture[] = ['public', 'optional', 'unknown'];

const NOTHING: OutcomesAndCases = { outcomes: [], cases: [] };

interface Observed {
  readonly outcomes: Set<string>;
  readonly cases: Set<string>;
}

function observeRequests(requests: readonly RequestCount[], overrides: OutcomeOverrides): Map<string, Observed> {
  const classify = createOutcomeClassifier(overrides);
  const observed = new Map<string, Observed>();
  for (const request of requests.filter(({ count }) => count > 0)) {
    const key = routeKey(request);
    const route = observed.get(key) ?? { outcomes: new Set<string>(), cases: new Set<string>() };
    route.outcomes.add(classify(request.status).outcome);
    request.cases.forEach((name) => route.cases.add(name));
    observed.set(key, route);
  }
  return observed;
}

function firstMatch<T extends ConfigEntry>(entries: readonly T[], route: DiscoveredRoute): T | undefined {
  return entries.find((entry) => entryMatches(entry, route));
}

function unique(values: readonly string[]): string[] {
  return [...new Set(values)];
}

function assignLabels(labels: readonly Label[], route: DiscoveredRoute): string[] {
  if (labels.length === 0) {
    return [];
  }
  const names = unique(labels.filter((label) => entryMatches(label, route)).map((label) => label.name));
  return names.length > 0 ? names : [UNLABELED];
}

function combineExpectations(expectations: readonly Expectation[], route: DiscoveredRoute): OutcomesAndCases {
  const matching = expectations.filter((expectation) => entryMatches(expectation, route));
  return {
    outcomes: unique(matching.flatMap((expectation) => expectation.outcomes)),
    cases: unique(matching.flatMap((expectation) => expectation.cases)),
  };
}

function unmetExpectations(expected: OutcomesAndCases, observed: Observed | undefined): OutcomesAndCases {
  return {
    outcomes: expected.outcomes.filter((outcome) => observed?.outcomes.has(outcome) !== true),
    cases: expected.cases.filter((name) => observed?.cases.has(name) !== true),
  };
}

function allowlistReason(config: ResolvedConfig, route: DiscoveredRoute): string | null {
  if (!ALLOWLIST_POSTURES.includes(route.auth.posture)) {
    return null;
  }
  return firstMatch(config.publicRoutes.allow, route)?.reason ?? null;
}

function evaluateRoute(route: DiscoveredRoute, config: ResolvedConfig, observed: Map<string, Observed>): RouteEvaluation {
  const seen = observed.get(routeKey(route));
  const exemption = firstMatch(config.exempt, route);
  const evaluation = { ...route, exercised: seen !== undefined, labels: assignLabels(config.labels, route) };
  // Exempt routes are excluded from every policy check, so no expectation applies to them.
  if (exemption !== undefined) {
    return { ...evaluation, exemptReason: exemption.reason, publicReason: null, expected: NOTHING, unmet: NOTHING };
  }
  const expected = combineExpectations(config.expect, route);
  return {
    ...evaluation,
    exemptReason: null,
    publicReason: allowlistReason(config, route),
    expected,
    unmet: unmetExpectations(expected, seen),
  };
}

/** Evaluates every discovered route against the configuration, in report order. */
export function evaluateRoutes(
  config: ResolvedConfig,
  inventory: readonly DiscoveredRoute[],
  requests: readonly RequestCount[],
): RouteEvaluation[] {
  const observed = observeRequests(requests, config.outcomes);
  return sortRoutes(inventory).map((route) => evaluateRoute(route, config, observed));
}

/** Locations of entries whose selectors match no discovered route, in configuration order. */
export function findStaleEntries(config: ResolvedConfig, inventory: readonly DiscoveredRoute[]): string[] {
  const entries: ConfigEntry[] = [...config.labels, ...config.exempt, ...config.expect, ...config.publicRoutes.allow];
  return entries.filter((entry) => !inventory.some((route) => entryMatches(entry, route))).map(({ entry }) => entry);
}

/** Whether a route needs a public route allowlist entry and matches none. */
export function lacksAllowlistEntry(route: RouteEvaluation): boolean {
  return route.exemptReason === null && route.publicReason === null && ALLOWLIST_POSTURES.includes(route.auth.posture);
}
