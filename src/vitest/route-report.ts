// Writes `routecov.json` to the coverage reports directory, and formats the problems that
// keep it from being written. A failed run never leaves an earlier report in place.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RequestErrorSummary, RunRouteData, SuiteFailure } from '../core/aggregator.js';
import { compareStrings, describeRoute, routeKey, type RouteIdentity } from '../core/route.js';
import type { RouteReport } from '../report/report.js';

export const ROUTE_REPORT_FILE = 'routecov.json';

function describeFiles(testFiles: readonly string[]): string {
  return testFiles.length > 0 ? testFiles.join(', ') : '(no test files)';
}

/** Lists collection failures and request errors, each with the test files involved. */
export function routeDataProblems(
  failures: readonly SuiteFailure[],
  errors: readonly RequestErrorSummary[],
): string[] {
  return [...failures, ...errors].map(
    ({ message, testFiles }) => `${message}\n  Test files: ${describeFiles(testFiles)}`,
  );
}

/**
 * Lists routes that have recorded requests but are missing from the inventory. Adapters
 * record only routes they discover, so this means an adapter is out of step with its
 * framework, and the requests would otherwise be dropped from the report.
 */
export function undiscoveredRouteProblems(data: RunRouteData): string[] {
  const discovered = new Set(data.inventory.map(routeKey));
  const undiscovered = new Map<string, { route: RouteIdentity; testFiles: Set<string> }>();
  for (const request of data.requests.filter((candidate) => !discovered.has(routeKey(candidate)))) {
    const key = routeKey(request);
    const entry = undiscovered.get(key) ?? { route: request, testFiles: new Set<string>() };
    request.testFiles.forEach((file) => entry.testFiles.add(file));
    undiscovered.set(key, entry);
  }
  return [...undiscovered.values()].map(
    ({ route, testFiles }) =>
      `routecov: requests were recorded for ${describeRoute(route)}, which no adapter discovered.\n` +
      `  Test files: ${describeFiles([...testFiles].sort(compareStrings))}`,
  );
}

export function formatProblems(problems: readonly string[]): string {
  const list = problems.map((problem) => `- ${problem}`).join('\n');
  return `routecov: route data has errors, so ${ROUTE_REPORT_FILE} was not written.\n${list}`;
}

export function formatEvaluationError(message: string): string {
  return `routecov: route policies could not be evaluated, so ${ROUTE_REPORT_FILE} was not written.\n- ${message}`;
}

/** Removes an earlier report so a failed run never leaves one that appears current. */
export async function removeRouteReport(reportsDirectory: string): Promise<void> {
  await rm(path.join(reportsDirectory, ROUTE_REPORT_FILE), { force: true });
}

export async function writeRouteReport(reportsDirectory: string, report: RouteReport): Promise<void> {
  await mkdir(reportsDirectory, { recursive: true });
  await writeFile(path.join(reportsDirectory, ROUTE_REPORT_FILE), `${JSON.stringify(report, null, 2)}\n`);
}
