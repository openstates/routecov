// Combines the route evaluation into the run's policy result (spec: route-coverage-policy).
// Every failing policy is opt-in. The coverage-gap policies (baseline, unmet expectations,
// stale configuration) apply only to full runs, because a partial run may skip the tests
// and applications that cover a route. The public-route policy depends only on discovery,
// so it applies to every run.
import type { ResolvedConfig } from '../config/validate.js';
import { describeRoute, type DiscoveredRoute } from '../core/route.js';
import type { RequestCount } from '../core/route-data.js';
import { compareBaseline, type BaselineComparison, type BaselineState } from './baseline.js';
import {
  evaluateRoutes,
  findStaleEntries,
  lacksAllowlistEntry,
  type OutcomesAndCases,
  type RouteEvaluation,
} from './evaluate.js';

export type PolicyName = 'public-routes' | 'unmet-expectations' | 'stale-config' | 'baseline';

export interface PolicyFailure {
  readonly policy: PolicyName;
  readonly message: string;
}

export interface PolicyInput {
  readonly config: ResolvedConfig;
  readonly inventory: readonly DiscoveredRoute[];
  readonly requests: readonly RequestCount[];
  /** Whether every test file of the selected projects ran with no test name filter. */
  readonly full: boolean;
  /** The baseline file's state; `null` when the configuration has no baseline. */
  readonly baseline: BaselineState | null;
}

export interface PolicyResult {
  readonly full: boolean;
  readonly routes: readonly RouteEvaluation[];
  /** Non-exempt routes with posture public, optional or unknown that match no allowlist entry. */
  readonly publicRoutesNotAllowlisted: readonly RouteEvaluation[];
  /** Entries whose selectors match no discovered route; `null` on a partial run. */
  readonly staleEntries: readonly string[] | null;
  /** `null` when no baseline is configured, and on a partial run. */
  readonly baseline: BaselineComparison | null;
  /** Enabled coverage-gap policies that a partial run skipped. */
  readonly skipped: readonly PolicyName[];
  /** Failures of enabled policies; the run fails when there is at least one. */
  readonly failures: readonly PolicyFailure[];
}

function publicRouteFailure(route: RouteEvaluation): PolicyFailure {
  const message =
    route.auth.posture === 'unknown'
      ? `${describeRoute(route)} matches no public route allowlist entry, and its auth posture could not be determined`
      : `${describeRoute(route)} has auth posture ${route.auth.posture} and matches no public route allowlist entry`;
  return { policy: 'public-routes', message };
}

function hasUnmet(route: RouteEvaluation): boolean {
  return route.unmet.outcomes.length > 0 || route.unmet.cases.length > 0;
}

function describeUnmet(unmet: OutcomesAndCases): string {
  const outcomes = unmet.outcomes.length > 0 ? [`outcomes ${unmet.outcomes.join(', ')}`] : [];
  const cases = unmet.cases.length > 0 ? [`cases ${unmet.cases.join(', ')}`] : [];
  return [...outcomes, ...cases].join('; ');
}

function unmetFailures(routes: readonly RouteEvaluation[]): PolicyFailure[] {
  return routes.filter(hasUnmet).map((route) => ({
    policy: 'unmet-expectations',
    message: `${describeRoute(route)} has unmet expectations: ${describeUnmet(route.unmet)}`,
  }));
}

function staleFailures(entries: readonly string[]): PolicyFailure[] {
  return entries.map((entry) => ({ policy: 'stale-config', message: `${entry} matches no discovered route` }));
}

function baselineFailures(comparison: BaselineComparison): PolicyFailure[] {
  if (comparison.missing) {
    const message =
      `the baseline file ${comparison.file} does not exist. ` +
      'Create it with "routecov baseline update" after a full coverage run.';
    return [{ policy: 'baseline', message }];
  }
  return comparison.newUntested.map((route) => ({
    policy: 'baseline',
    message: `${describeRoute(route)} is not exercised, not exempt and not listed in the baseline file ${comparison.file}`,
  }));
}

function enabledGapPolicies(config: ResolvedConfig): PolicyName[] {
  const enabled: PolicyName[] = [];
  if (config.baseline?.failOnNewUntested === true) enabled.push('baseline');
  if (config.failOnUnmetExpectations) enabled.push('unmet-expectations');
  if (config.failOnStaleConfig) enabled.push('stale-config');
  return enabled;
}

function gapFailures(
  enabled: readonly PolicyName[],
  routes: readonly RouteEvaluation[],
  staleEntries: readonly string[],
  baseline: BaselineComparison | null,
): PolicyFailure[] {
  return [
    ...(enabled.includes('baseline') && baseline !== null ? baselineFailures(baseline) : []),
    ...(enabled.includes('unmet-expectations') ? unmetFailures(routes) : []),
    ...(enabled.includes('stale-config') ? staleFailures(staleEntries) : []),
  ];
}

/** Evaluates the routes and every policy. Throws when a route predicate fails. */
export function evaluatePolicies(input: PolicyInput): PolicyResult {
  const { config, full } = input;
  const routes = evaluateRoutes(config, input.inventory, input.requests);
  const publicRoutesNotAllowlisted = routes.filter(lacksAllowlistEntry);
  const staleEntries = full ? findStaleEntries(config, input.inventory) : null;
  const baseline = full && input.baseline !== null ? compareBaseline(routes, input.baseline) : null;
  const gapPolicies = enabledGapPolicies(config);
  const failures = [
    ...(config.publicRoutes.enforce ? publicRoutesNotAllowlisted.map(publicRouteFailure) : []),
    ...(full ? gapFailures(gapPolicies, routes, staleEntries ?? [], baseline) : []),
  ];
  return {
    full,
    routes,
    publicRoutesNotAllowlisted,
    staleEntries,
    baseline,
    skipped: full ? [] : gapPolicies,
    failures,
  };
}
