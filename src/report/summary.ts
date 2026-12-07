// Formats the terminal summary from the report (spec: route-coverage-report), so the
// summary never shows anything the JSON report does not contain. A route with recorded
// requests is "exercised": the summary never claims that responses were correct.
import type { RouteIdentity } from '../core/route.js';
import type { RemovableReason } from '../policy/baseline.js';
import type { PolicyFailure } from '../policy/policies.js';
import type { RouteCounts, RouteReport, ReportRoute } from './report.js';

const REPORT_FILE = 'routecov.json';

const REMOVABLE_REASONS: Readonly<Record<RemovableReason, string>> = {
  exercised: 'now exercised',
  exempt: 'now exempt',
  'not-discovered': 'no longer discovered',
};

const NO_ROUTES =
  'Route coverage: no routes were discovered, because no test attached an application. ' +
  'Attach each application in the tests that start it, with attachHapi() from routecov/hapi ' +
  'or attachNest() from routecov/nestjs.';

const ZERO_REQUESTS =
  'No requests were recorded. routecov sees requests only in Vitest test workers, so a ' +
  'server started in another process records nothing; see Limitations in the routecov ' +
  'Vitest documentation.';

function describeCounts(counts: RouteCounts): string {
  return `${counts.discovered} discovered, ${counts.exercised} exercised, ${counts.notExercised} not exercised, ${counts.exempt} exempt`;
}

function describeRoute(route: RouteIdentity): string {
  return `${route.app} ${route.method} ${route.template}`;
}

function requestCount(count: number): string {
  return count === 1 ? '1 request' : `${count} requests`;
}

function countsSection(report: RouteReport): string {
  const lines = [`Route coverage: ${describeCounts(report.totals)}`];
  for (const application of report.applications) {
    lines.push(`  ${application.app}: ${describeCounts(application.routes)}`);
    application.labels.forEach((label) => lines.push(`    ${label.name}: ${describeCounts(label.routes)}`));
  }
  return lines.join('\n');
}

function partialRunNotice(report: RouteReport): string | undefined {
  if (report.run.full) {
    return undefined;
  }
  const notice =
    'Partial run: not every test file ran, so routes listed as not exercised may be covered by tests that did not run.';
  const { skipped } = report.policies;
  return skipped.length === 0 ? notice : `${notice}\nRoute policies skipped for a partial run: ${skipped.join(', ')}.`;
}

function zeroRequestsHint(report: RouteReport): string | undefined {
  const nothingRecorded = report.totals.requests === 0 && report.unmatched.total === 0;
  return report.run.full && nothingRecorded ? ZERO_REQUESTS : undefined;
}

function listSection(title: string, lines: readonly string[], limit: number): string | undefined {
  if (lines.length === 0) {
    return undefined;
  }
  const shown = lines.slice(0, limit).map((line) => `  ${line}`);
  const hidden = lines.length - shown.length;
  const more = hidden > 0 ? [`  and ${hidden} more in ${REPORT_FILE}`] : [];
  return [`${title}:`, ...shown, ...more].join('\n');
}

function routesSection(title: string, routes: readonly ReportRoute[], describe: (route: ReportRoute) => string, limit: number) {
  return listSection(`${title} (${routes.length})`, routes.map(describe), limit);
}

function describeUnmet(route: ReportRoute): string {
  const outcomes = route.unmet.outcomes.length > 0 ? [`outcomes ${route.unmet.outcomes.join(', ')}`] : [];
  const cases = route.unmet.cases.length > 0 ? [`cases ${route.unmet.cases.join(', ')}`] : [];
  return `${describeRoute(route)}: ${[...outcomes, ...cases].join('; ')}`;
}

function describeServerErrors(route: ReportRoute): string {
  const statuses = route.statuses
    .filter(({ status }) => status >= 500)
    .map(({ status, count }) => `${status} (${requestCount(count)})`);
  return `${describeRoute(route)}: ${statuses.join(', ')}`;
}

function routeSections(report: RouteReport, limit: number): Array<string | undefined> {
  const { routes } = report;
  return [
    routesSection(
      'Routes not exercised',
      routes.filter((route) => route.exemptReason === null && !route.exercised),
      describeRoute,
      limit,
    ),
    routesSection(
      'Routes with unmet expectations',
      routes.filter((route) => route.unmet.outcomes.length > 0 || route.unmet.cases.length > 0),
      describeUnmet,
      limit,
    ),
    routesSection(
      'Routes that returned a 5xx status',
      routes.filter((route) => route.statuses.some(({ status }) => status >= 500)),
      describeServerErrors,
      limit,
    ),
  ];
}

function policySections(report: RouteReport, limit: number): Array<string | undefined> {
  const { publicRoutes, staleConfig, baseline } = report.policies;
  const stale = staleConfig.entries ?? [];
  const removable = baseline?.removable ?? [];
  return [
    listSection(
      `Public routes not allowlisted (${publicRoutes.notAllowlisted.length})`,
      publicRoutes.notAllowlisted.map((route) => `${describeRoute(route)}: posture ${route.posture}`),
      limit,
    ),
    listSection(`Stale configuration entries (${stale.length})`, stale, limit),
    listSection(
      `Baseline entries that can be removed (${removable.length})`,
      removable.map((entry) => `${describeRoute(entry)}: ${REMOVABLE_REASONS[entry.reason]}`),
      limit,
    ),
  ];
}

function unmatchedSection(report: RouteReport, limit: number): string | undefined {
  const { total, examples } = report.unmatched;
  return listSection(
    `Unmatched requests (${requestCount(total)})`,
    examples.map((example) => `${example.app} ${example.method} ${example.path}: ${example.status} (${requestCount(example.count)})`),
    limit,
  );
}

/** Formats the route coverage summary, listing at most `limit` entries per section. */
export function formatSummary(report: RouteReport, limit: number): string {
  if (report.totals.discovered === 0) {
    return NO_ROUTES;
  }
  return [
    countsSection(report),
    partialRunNotice(report),
    zeroRequestsHint(report),
    ...routeSections(report, limit),
    ...policySections(report, limit),
    unmatchedSection(report, limit),
  ]
    .filter((section) => section !== undefined)
    .join('\n\n');
}

/** Formats the failures of enabled route policies, which fail the run. */
export function formatPolicyFailures(failures: readonly PolicyFailure[]): string {
  const list = failures.map(({ policy, message }) => `- ${policy}: ${message}`).join('\n');
  return `routecov: route policies failed:\n${list}`;
}
