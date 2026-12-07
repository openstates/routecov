// `routecov baseline update` (spec: route-coverage-policy) writes the baseline from the
// latest route report: every discovered route that is neither exempt nor exercised. It
// refuses a report from a partial run, because routes covered by tests that did not run
// would be listed as gaps, and then leaves the baseline file unchanged.
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { loadConfig } from '../config/load.js';
import { DEFAULT_BASELINE_FILE } from '../config/validate.js';
import type { RouteIdentity } from '../core/route.js';
import { MalformedRouteDataError, readArray, readRecord, readString } from '../core/route-data.js';
import { formatBaseline } from '../policy/baseline.js';
import { REPORT_SCHEMA_VERSION } from '../report/report.js';

export const DEFAULT_REPORT_FILE = 'coverage/routecov.json';

/** An error the CLI reports as a message, without a stack trace. */
export class CliError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'CliError';
  }
}

export interface BaselineUpdateOptions {
  /** The project root, where `routecov.config.*` is found and relative paths start. */
  readonly cwd: string;
  /** The route report to read; defaults to `coverage/routecov.json`. */
  readonly report?: string;
}

interface ReportedRoute {
  readonly route: RouteIdentity;
  readonly gap: boolean;
}

function readBoolean(value: unknown, itemPath: string): boolean {
  if (typeof value !== 'boolean') {
    throw new MalformedRouteDataError(itemPath, 'a boolean');
  }
  return value;
}

function readExempt(value: unknown, itemPath: string): boolean {
  if (value !== null && typeof value !== 'string') {
    throw new MalformedRouteDataError(itemPath, 'a string or null');
  }
  return value !== null;
}

function readReportedRoute(value: unknown, itemPath: string): ReportedRoute {
  const record = readRecord(value, itemPath);
  const route = {
    app: readString(record.app, `${itemPath}.app`),
    method: readString(record.method, `${itemPath}.method`),
    template: readString(record.template, `${itemPath}.template`),
  };
  const exercised = readBoolean(record.exercised, `${itemPath}.exercised`);
  const exempt = readExempt(record.exemptReason, `${itemPath}.exemptReason`);
  return { route, gap: !exempt && !exercised };
}

function parseReport(text: string): { full: boolean; routes: ReportedRoute[] } {
  const record = readRecord(JSON.parse(text), 'the report');
  if (record.schemaVersion !== REPORT_SCHEMA_VERSION) {
    throw new MalformedRouteDataError('schemaVersion', String(REPORT_SCHEMA_VERSION));
  }
  const run = readRecord(record.run, 'run');
  return { full: readBoolean(run.full, 'run.full'), routes: readArray(record.routes, 'routes', readReportedRoute) };
}

async function readReport(cwd: string, reportFile: string): Promise<{ full: boolean; routes: ReportedRoute[] }> {
  let text: string;
  try {
    text = await readFile(path.resolve(cwd, reportFile), 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') {
      throw error;
    }
    throw new CliError(
      `routecov: there is no route report at ${reportFile}. Run vitest run --coverage first, or pass the report's path with --report.`,
      { cause: error },
    );
  }
  try {
    return parseReport(text);
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof MalformedRouteDataError) {
      throw new CliError(`routecov: ${reportFile} is not a routecov report: ${error.message}.`, { cause: error });
    }
    throw error;
  }
}

/** Writes the baseline file and returns a message describing what was written. */
export async function updateBaseline(options: BaselineUpdateOptions): Promise<string> {
  const reportFile = options.report ?? DEFAULT_REPORT_FILE;
  const { config } = await loadConfig(options.cwd);
  const baselineFile = config.baseline?.file ?? DEFAULT_BASELINE_FILE;
  const report = await readReport(options.cwd, reportFile);
  if (!report.full) {
    throw new CliError(
      `routecov: ${reportFile} comes from a partial run, so ${baselineFile} was not changed. Routes covered by ` +
        'tests that did not run would be listed as gaps. Run every test file with coverage, then run ' +
        'routecov baseline update again.',
    );
  }
  const gaps = report.routes.filter(({ gap }) => gap).map(({ route }) => route);
  await writeFile(path.resolve(options.cwd, baselineFile), formatBaseline(gaps));
  return `routecov: wrote ${gaps.length === 1 ? '1 route' : `${gaps.length} routes`} to ${baselineFile}.`;
}
