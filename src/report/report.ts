// Builds `routecov.json` (spec: route-coverage-report), schema version 1. Every list is
// ordered deterministically, so two runs with the same observations produce the same
// report apart from run metadata. schema/report.schema.json describes the format; a
// breaking change to it increments REPORT_SCHEMA_VERSION.
import type { ResolvedConfig } from '../config/validate.js';
import type { RequestSummary, RunRouteData, UnmatchedSummary } from '../core/aggregator.js';
import { createOutcomeClassifier } from '../core/outcomes.js';
import { compareStrings, routeKey, type AuthDetails, type AuthPosture, type RouteIdentity } from '../core/route.js';
import type { BaselineState, RemovableBaselineEntry } from '../policy/baseline.js';
import type { OutcomesAndCases, RouteEvaluation } from '../policy/evaluate.js';
import { evaluatePolicies, type PolicyFailure, type PolicyName, type PolicyResult } from '../policy/policies.js';

export const REPORT_SCHEMA_VERSION = 1;

export interface RouteCounts {
  readonly discovered: number;
  /** Non-exempt routes with at least one recorded request. */
  readonly exercised: number;
  /** Non-exempt routes without a recorded request. */
  readonly notExercised: number;
  readonly exempt: number;
}

export interface ReportApplication {
  readonly app: string;
  readonly adapters: readonly string[];
  readonly routes: RouteCounts;
  /** Counts per label; empty when no labels are configured. */
  readonly labels: ReadonlyArray<{ readonly name: string; readonly routes: RouteCounts }>;
}

export interface ReportStatus {
  readonly status: number;
  readonly outcome: string;
  readonly count: number;
}

export interface ReportCase {
  readonly name: string;
  readonly status: number;
  readonly count: number;
}

export interface ReportRoute extends RouteIdentity {
  readonly auth: AuthDetails;
  readonly labels: readonly string[];
  readonly exercised: boolean;
  readonly requests: number;
  readonly statuses: readonly ReportStatus[];
  readonly cases: readonly ReportCase[];
  readonly testFiles: readonly string[];
  readonly expected: OutcomesAndCases;
  readonly unmet: OutcomesAndCases;
  readonly exemptReason: string | null;
  readonly publicReason: string | null;
}

export interface ReportPolicies {
  readonly failures: readonly PolicyFailure[];
  /** Enabled coverage-gap policies that a partial run skipped. */
  readonly skipped: readonly PolicyName[];
  readonly publicRoutes: {
    readonly enforced: boolean;
    readonly notAllowlisted: ReadonlyArray<RouteIdentity & { readonly posture: AuthPosture }>;
  };
  readonly unmetExpectations: { readonly enforced: boolean; readonly routes: readonly RouteIdentity[] };
  /** `entries` is `null` when a partial run did not check for stale entries. */
  readonly staleConfig: { readonly enforced: boolean; readonly entries: readonly string[] | null };
  /** `null` when no baseline is configured, and on a partial run. */
  readonly baseline: {
    readonly file: string;
    readonly enforced: boolean;
    readonly missing: boolean;
    readonly newUntested: readonly RouteIdentity[];
    readonly removable: readonly RemovableBaselineEntry[];
  } | null;
}

export interface RouteReport {
  readonly schemaVersion: typeof REPORT_SCHEMA_VERSION;
  readonly run: { readonly full: boolean; readonly configFile: string | null };
  readonly totals: RouteCounts & { readonly requests: number };
  readonly applications: readonly ReportApplication[];
  readonly routes: readonly ReportRoute[];
  readonly unmatched: { readonly total: number; readonly examples: readonly UnmatchedSummary[] };
  readonly policies: ReportPolicies;
}

export interface ReportInput {
  readonly data: RunRouteData;
  readonly config: ResolvedConfig;
  readonly full: boolean;
  readonly configFile: string | null;
  /** The baseline file's state; `null` when no baseline is configured or the run is partial. */
  readonly baseline: BaselineState | null;
}

function identityOf(route: RouteIdentity): RouteIdentity {
  return { app: route.app, method: route.method, template: route.template };
}

function sortedUnique(values: Iterable<string>): string[] {
  return [...new Set(values)].sort(compareStrings);
}

function groupByRoute(requests: readonly RequestSummary[]): Map<string, RequestSummary[]> {
  const byRoute = new Map<string, RequestSummary[]>();
  for (const request of requests) {
    const key = routeKey(request);
    const group = byRoute.get(key);
    if (group === undefined) {
      byRoute.set(key, [request]);
    } else {
      group.push(request);
    }
  }
  return byRoute;
}

function sumCounts<T>(entries: Iterable<T>, keyOf: (entry: T) => string, countOf: (entry: T) => number): Map<string, number> {
  const totals = new Map<string, number>();
  for (const entry of entries) {
    const key = keyOf(entry);
    totals.set(key, (totals.get(key) ?? 0) + countOf(entry));
  }
  return totals;
}

function reportStatuses(requests: readonly RequestSummary[], classify: (status: number) => { outcome: string }): ReportStatus[] {
  const byStatus = sumCounts(requests, (request) => String(request.status), (request) => request.count);
  return [...byStatus.entries()]
    .map(([status, count]) => ({ status: Number(status), outcome: classify(Number(status)).outcome, count }))
    .sort((a, b) => a.status - b.status);
}

function reportCases(requests: readonly RequestSummary[]): ReportCase[] {
  const declared = requests.flatMap((request) => request.cases.map((name) => ({ name, status: request.status, count: request.count })));
  const byCase = sumCounts(declared, (entry) => JSON.stringify([entry.name, entry.status]), (entry) => entry.count);
  return [...byCase.entries()]
    .map(([key, count]) => {
      const [name, status] = JSON.parse(key) as [string, number];
      return { name, status, count };
    })
    .sort((a, b) => compareStrings(a.name, b.name) || a.status - b.status);
}

function reportRoute(
  evaluation: RouteEvaluation,
  requests: readonly RequestSummary[],
  classify: (status: number) => { outcome: string },
): ReportRoute {
  return {
    ...identityOf(evaluation),
    auth: evaluation.auth,
    labels: evaluation.labels,
    exercised: evaluation.exercised,
    requests: requests.reduce((total, request) => total + request.count, 0),
    statuses: reportStatuses(requests, classify),
    cases: reportCases(requests),
    testFiles: sortedUnique(requests.flatMap((request) => request.testFiles)),
    expected: evaluation.expected,
    unmet: evaluation.unmet,
    exemptReason: evaluation.exemptReason,
    publicReason: evaluation.publicReason,
  };
}

function countRoutes(routes: readonly ReportRoute[]): RouteCounts {
  const exempt = routes.filter((route) => route.exemptReason !== null).length;
  const exercised = routes.filter((route) => route.exemptReason === null && route.exercised).length;
  return { discovered: routes.length, exercised, notExercised: routes.length - exempt - exercised, exempt };
}

function reportApplications(data: RunRouteData, routes: readonly ReportRoute[], config: ResolvedConfig): ReportApplication[] {
  const apps = sortedUnique([...data.applications.map(({ app }) => app), ...routes.map(({ app }) => app)]);
  return apps.map((app) => {
    const appRoutes = routes.filter((route) => route.app === app);
    const labelNames = config.labels.length === 0 ? [] : sortedUnique(appRoutes.flatMap((route) => route.labels));
    return {
      app,
      adapters: sortedUnique(data.applications.filter((application) => application.app === app).map(({ adapter }) => adapter)),
      routes: countRoutes(appRoutes),
      labels: labelNames.map((name) => ({ name, routes: countRoutes(appRoutes.filter((route) => route.labels.includes(name))) })),
    };
  });
}

function hasUnmet(route: ReportRoute): boolean {
  return route.unmet.outcomes.length > 0 || route.unmet.cases.length > 0;
}

function reportPolicies(result: PolicyResult, routes: readonly ReportRoute[], config: ResolvedConfig): ReportPolicies {
  return {
    failures: result.failures,
    skipped: result.skipped,
    publicRoutes: {
      enforced: config.publicRoutes.enforce,
      notAllowlisted: result.publicRoutesNotAllowlisted.map((route) => ({ ...identityOf(route), posture: route.auth.posture })),
    },
    unmetExpectations: { enforced: config.failOnUnmetExpectations, routes: routes.filter(hasUnmet).map(identityOf) },
    staleConfig: { enforced: config.failOnStaleConfig, entries: result.staleEntries },
    baseline:
      result.baseline === null
        ? null
        : { ...result.baseline, enforced: config.baseline?.failOnNewUntested === true },
  };
}

/** Evaluates the policies and builds the report. Throws when a route predicate fails. */
export function buildRouteReport(input: ReportInput): RouteReport {
  const { data, config } = input;
  const result = evaluatePolicies({
    config,
    inventory: data.inventory,
    requests: data.requests,
    full: input.full,
    baseline: input.baseline,
  });
  const requestsByRoute = groupByRoute(data.requests);
  const classify = createOutcomeClassifier(config.outcomes);
  const routes = result.routes.map((evaluation) => reportRoute(evaluation, requestsByRoute.get(routeKey(evaluation)) ?? [], classify));
  return {
    schemaVersion: REPORT_SCHEMA_VERSION,
    run: { full: input.full, configFile: input.configFile },
    totals: { ...countRoutes(routes), requests: routes.reduce((total, route) => total + route.requests, 0) },
    applications: reportApplications(data, routes, config),
    routes,
    unmatched: data.unmatched,
    policies: reportPolicies(result, routes, config),
  };
}
