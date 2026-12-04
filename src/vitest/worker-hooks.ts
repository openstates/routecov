// Worker side of routecov's coverage provider module. Vitest calls `startCoverage` before a
// worker runs test files, `takeCoverage` after each batch of test files, and
// `stopCoverage` when the worker finishes. Each hook delegates to the base module, and
// `takeCoverage` adds the route data the recorder drained.
import type { CoverageProviderModule } from 'vitest/node';
import { installRecorder } from '../core/recorder.js';
import type { DrainedRouteData } from '../core/route-data.js';
import { ENVELOPE_VERSION, type WorkerPayload } from './payload.js';

type StartOptions = Parameters<NonNullable<CoverageProviderModule['startCoverage']>>[0];
type TakeOptions = Parameters<NonNullable<CoverageProviderModule['takeCoverage']>>[0];
type StopOptions = Parameters<NonNullable<CoverageProviderModule['stopCoverage']>>[0];

export interface WorkerHooks {
  startCoverage(options: StartOptions): Promise<unknown>;
  takeCoverage(options?: TakeOptions): Promise<WorkerPayload>;
  stopCoverage(options: StopOptions): Promise<unknown>;
}

// A drain error is sent with the payload instead of thrown, so the base provider still
// receives the batch's source coverage and the main process can name the test files.
function drainRecorder(): { readonly routes: DrainedRouteData } | { readonly error: string } {
  try {
    return { routes: installRecorder().drain() };
  } catch (error) {
    return { error: error instanceof Error ? error.message : String(error) };
  }
}

// Base hooks are called as methods because the V8 module keeps its inspector session on
// `this`.
export function createWorkerHooks(loadBase: () => Promise<CoverageProviderModule>): WorkerHooks {
  return {
    async startCoverage(options) {
      installRecorder();
      const base = await loadBase();
      return base.startCoverage?.(options);
    },
    async takeCoverage(options) {
      const base = await loadBase();
      // Source coverage is taken before discovery callbacks run, so discovery never
      // counts as covered code.
      const basePayload = await base.takeCoverage?.(options);
      return { routecov: ENVELOPE_VERSION, base: basePayload, ...drainRecorder() };
    },
    async stopCoverage(options) {
      const base = await loadBase();
      return base.stopCoverage?.(options);
    },
  };
}
