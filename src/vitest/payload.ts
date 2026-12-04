// Envelopes routecov puts around the base provider's data (design D2). Workers return a
// `WorkerPayload` from `takeCoverage`, and `generateCoverage` returns a `CoverageResult`,
// which the blob reporter also stores for `--merge-reports`. The base provider's data is
// opaque to routecov and passed through unchanged.
import type { RouteDataSnapshot } from '../core/aggregator.js';
import type { DrainedRouteData } from '../core/route-data.js';
import type { RunShape } from './run-shape.js';

export const ENVELOPE_VERSION = 1;

interface Envelope {
  readonly routecov: typeof ENVELOPE_VERSION;
  readonly base: unknown;
}

/** Route data drained in a worker, or the reason it could not be drained. */
export type WorkerPayload = Envelope & ({ readonly routes: DrainedRouteData } | { readonly error: string });

export interface CoverageResult extends Envelope {
  readonly routes: RouteDataSnapshot;
  /** `null` when Vitest generated coverage without starting a test run. */
  readonly run: RunShape | null;
}

export function isEnvelope(value: unknown): value is Envelope & Record<string, unknown> {
  return (
    typeof value === 'object' && value !== null && (value as Record<string, unknown>).routecov === ENVELOPE_VERSION
  );
}

/** Returns a coverage result produced by routecov's `generateCoverage`, or throws. */
export function readCoverageResult(value: unknown): CoverageResult {
  if (!isEnvelope(value)) {
    throw new Error(
      'routecov: coverage results were not produced by routecov. Merge only blob reports from runs ' +
        'that used the same routecov coverage provider module.',
    );
  }
  return value as unknown as CoverageResult;
}
