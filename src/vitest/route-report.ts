// Writes a run's route data to `routecov.json` in the coverage reports directory. The
// format is provisional until the report schema is defined.
import { mkdir, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import type { RequestErrorSummary, RunRouteData, SuiteFailure } from '../core/aggregator.js';

export const ROUTE_REPORT_FILE = 'routecov.json';

export interface RouteReport extends RunRouteData {
  readonly provisional: true;
  readonly run: { readonly full: boolean; readonly configFile: string | null };
}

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

export function formatProblems(problems: readonly string[]): string {
  const list = problems.map((problem) => `- ${problem}`).join('\n');
  return `routecov: route data has errors, so ${ROUTE_REPORT_FILE} was not written.\n${list}`;
}

/** Removes an earlier report so a failed run never leaves one that appears current. */
export async function removeRouteReport(reportsDirectory: string): Promise<void> {
  await rm(path.join(reportsDirectory, ROUTE_REPORT_FILE), { force: true });
}

export async function writeRouteReport(reportsDirectory: string, report: RouteReport): Promise<void> {
  await mkdir(reportsDirectory, { recursive: true });
  await writeFile(path.join(reportsDirectory, ROUTE_REPORT_FILE), `${JSON.stringify(report, null, 2)}\n`);
}
