// The baseline lists routes known not to be exercised, so the baseline check fails only
// for new gaps (spec: route-coverage-policy). Test runs only read the file; it is written
// by `routecov baseline update`.
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { compareRoutes, routeKey, type RouteIdentity } from '../core/route.js';
import { MalformedRouteDataError, readArray, readRecord, readString } from '../core/route-data.js';
import type { RouteEvaluation } from './evaluate.js';

export const BASELINE_SCHEMA_VERSION = 1;

export type BaselineState =
  | { readonly status: 'missing'; readonly file: string }
  | { readonly status: 'loaded'; readonly file: string; readonly routes: readonly RouteIdentity[] };

export type RemovableReason = 'exercised' | 'exempt' | 'not-discovered';

export interface RemovableBaselineEntry extends RouteIdentity {
  readonly reason: RemovableReason;
}

export interface BaselineComparison {
  readonly file: string;
  readonly missing: boolean;
  /** Routes that are not exercised, not exempt and not in the baseline. */
  readonly newUntested: readonly RouteIdentity[];
  /** Baseline entries that `routecov baseline update` would drop, with the reason. */
  readonly removable: readonly RemovableBaselineEntry[];
}

export class BaselineError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'BaselineError';
  }
}

function identityOf(route: RouteIdentity): RouteIdentity {
  return { app: route.app, method: route.method, template: route.template };
}

function readBaselineRoute(value: unknown, itemPath: string): RouteIdentity {
  const record = readRecord(value, itemPath);
  return {
    app: readString(record.app, `${itemPath}.app`),
    method: readString(record.method, `${itemPath}.method`),
    template: readString(record.template, `${itemPath}.template`),
  };
}

function parseBaseline(text: string): RouteIdentity[] {
  const record = readRecord(JSON.parse(text), 'the file');
  if (record.schemaVersion !== BASELINE_SCHEMA_VERSION) {
    throw new MalformedRouteDataError('schemaVersion', String(BASELINE_SCHEMA_VERSION));
  }
  return readArray(record.routes, 'routes', readBaselineRoute);
}

async function readText(filePath: string): Promise<string | undefined> {
  try {
    return await readFile(filePath, 'utf8');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') {
      return undefined;
    }
    throw error;
  }
}

/**
 * Reads the baseline file, resolved against the project root. Throws `BaselineError` when
 * the file exists but is not a baseline.
 */
export async function readBaseline(root: string, file: string): Promise<BaselineState> {
  const text = await readText(path.resolve(root, file));
  if (text === undefined) {
    return { status: 'missing', file };
  }
  try {
    return { status: 'loaded', file, routes: parseBaseline(text) };
  } catch (error) {
    if (error instanceof SyntaxError || error instanceof MalformedRouteDataError) {
      throw new BaselineError(
        `routecov: the baseline file ${file} cannot be read: ${error.message}. ` +
          'Recreate it with "routecov baseline update" after a full coverage run.',
        { cause: error },
      );
    }
    throw error;
  }
}

/** Formats a baseline file listing the given routes, sorted, with a trailing newline. */
export function formatBaseline(routes: readonly RouteIdentity[]): string {
  const sorted = routes.map(identityOf).sort(compareRoutes);
  return `${JSON.stringify({ schemaVersion: BASELINE_SCHEMA_VERSION, routes: sorted }, null, 2)}\n`;
}

/** A route the baseline covers: discovered, not exempt and not exercised. */
export function isCoverageGap(route: RouteEvaluation): boolean {
  return route.exemptReason === null && !route.exercised;
}

function removableReason(route: RouteEvaluation | undefined): RemovableReason | undefined {
  if (route === undefined) {
    return 'not-discovered';
  }
  if (route.exemptReason !== null) {
    return 'exempt';
  }
  return route.exercised ? 'exercised' : undefined;
}

/** Compares a full run's routes with the baseline. */
export function compareBaseline(routes: readonly RouteEvaluation[], baseline: BaselineState): BaselineComparison {
  if (baseline.status === 'missing') {
    return { file: baseline.file, missing: true, newUntested: [], removable: [] };
  }
  const listed = new Map(baseline.routes.map((route) => [routeKey(route), identityOf(route)]));
  const discovered = new Map(routes.map((route) => [routeKey(route), route]));
  const newUntested = routes
    .filter((route) => isCoverageGap(route) && !listed.has(routeKey(route)))
    .map(identityOf);
  const removable = [...listed.values()].sort(compareRoutes).flatMap((entry) => {
    const reason = removableReason(discovered.get(routeKey(entry)));
    return reason === undefined ? [] : [{ ...entry, reason }];
  });
  return { file: baseline.file, missing: false, newUntested, removable };
}
