// Combines the route data drained by workers into one run result in the main process.
// Data is stored under the same project, environment and test-file key that Vitest uses
// for source coverage, so a watch-mode rerun replaces the earlier data for that key.
import { compareStrings, routeKey, unionRoutes, type DiscoveredRoute } from './route.js';
import {
  compareApplications,
  compareErrors,
  compareRequestCounts,
  compareUnmatched,
  MalformedRouteDataError,
  parseDrainedRouteData,
  UNMATCHED_EXAMPLE_LIMIT,
  type AttachedApplication,
  type DrainedRouteData,
  type RequestCount,
  type RequestError,
  type UnmatchedExample,
} from './route-data.js';

export interface SuiteKey {
  readonly projectName: string;
  readonly environment: string;
  readonly testFiles: readonly string[];
}

export interface RequestSummary extends RequestCount {
  readonly testFiles: readonly string[];
}

export interface UnmatchedSummary extends UnmatchedExample {
  readonly testFiles: readonly string[];
}

export interface RequestErrorSummary extends RequestError {
  readonly testFiles: readonly string[];
}

export interface RunRouteData {
  readonly applications: readonly AttachedApplication[];
  readonly inventory: readonly DiscoveredRoute[];
  readonly requests: readonly RequestSummary[];
  readonly unmatched: { readonly total: number; readonly examples: readonly UnmatchedSummary[] };
  readonly errors: readonly RequestErrorSummary[];
}

export class RouteDataError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'RouteDataError';
  }
}

interface StoredSuite {
  readonly testFiles: readonly string[];
  readonly data: DrainedRouteData;
  readonly routes: readonly DiscoveredRoute[];
}

// Accumulates counts and test files for entries that share a key.
class CountedGroup<T extends { readonly count: number }> {
  readonly #entries = new Map<string, { value: T; count: number; testFiles: Set<string> }>();

  add(key: string, value: T, testFiles: readonly string[]): void {
    const entry = this.#entries.get(key) ?? { value, count: 0, testFiles: new Set<string>() };
    entry.count += value.count;
    testFiles.forEach((file) => entry.testFiles.add(file));
    this.#entries.set(key, entry);
  }

  summaries(): Array<T & { readonly testFiles: readonly string[] }> {
    return [...this.#entries.values()].map(({ value, count, testFiles }) => ({
      ...value,
      count,
      testFiles: [...testFiles].sort(compareStrings),
    }));
  }
}

function describeFiles(testFiles: readonly string[]): string {
  return testFiles.length > 0 ? testFiles.join(', ') : '(no test files)';
}

function suiteKey(suite: SuiteKey, testFiles: readonly string[]): string {
  return JSON.stringify([suite.projectName, suite.environment, testFiles]);
}

function combineRequests(suites: readonly StoredSuite[]): RequestSummary[] {
  const group = new CountedGroup<RequestCount>();
  for (const { data, testFiles } of suites) {
    for (const request of data.requests) {
      group.add(JSON.stringify([routeKey(request), request.status, request.cases]), request, testFiles);
    }
  }
  return group.summaries().sort(compareRequestCounts);
}

function combineUnmatched(suites: readonly StoredSuite[]): RunRouteData['unmatched'] {
  const group = new CountedGroup<UnmatchedExample>();
  let total = 0;
  for (const { data, testFiles } of suites) {
    total += data.unmatched.total;
    for (const example of data.unmatched.examples) {
      group.add(JSON.stringify([example.app, example.method, example.path, example.status]), example, testFiles);
    }
  }
  const examples = group.summaries().sort(compareUnmatched).slice(0, UNMATCHED_EXAMPLE_LIMIT);
  return { total, examples };
}

function combineErrors(suites: readonly StoredSuite[]): RequestErrorSummary[] {
  const testFilesByError = new Map<string, { error: RequestError; testFiles: Set<string> }>();
  for (const { data, testFiles } of suites) {
    for (const error of data.errors) {
      const key = JSON.stringify([error.app, error.message]);
      const entry = testFilesByError.get(key) ?? { error, testFiles: new Set<string>() };
      testFiles.forEach((file) => entry.testFiles.add(file));
      testFilesByError.set(key, entry);
    }
  }
  return [...testFilesByError.values()]
    .map(({ error, testFiles }) => ({ ...error, testFiles: [...testFiles].sort(compareStrings) }))
    .sort(compareErrors);
}

function combineApplications(suites: readonly StoredSuite[]): AttachedApplication[] {
  const byKey = new Map<string, AttachedApplication>();
  for (const { data } of suites) {
    data.applications.forEach((application) =>
      byKey.set(JSON.stringify([application.adapter, application.app]), application),
    );
  }
  return [...byKey.values()].sort(compareApplications);
}

export class RunAggregator {
  readonly #suites = new Map<string, StoredSuite>();
  // Kept when suites are cleared: workers send each inventory once and then refer to it
  // by fingerprint, and the entries are content-addressed, so keeping them is harmless.
  readonly #inventories = new Map<string, readonly DiscoveredRoute[]>();

  /**
   * Stores the route data one worker drained for a batch of test files, replacing earlier
   * data for the same suite. Throws `RouteDataError` naming the test files when the data
   * cannot be read.
   */
  add(suite: SuiteKey, payload: unknown): void {
    const testFiles = [...suite.testFiles].sort(compareStrings);
    const data = this.#parse(payload, testFiles);
    const routes = this.#resolveInventory(data, testFiles);
    this.#suites.set(suiteKey(suite, testFiles), { testFiles, data, routes });
  }

  /** Forgets all suites, as at the start of a new run. */
  clear(): void {
    this.#suites.clear();
  }

  summarize(): RunRouteData {
    const suites = [...this.#suites.values()];
    return {
      applications: combineApplications(suites),
      inventory: unionRoutes(suites.flatMap((suite) => suite.routes)),
      requests: combineRequests(suites),
      unmatched: combineUnmatched(suites),
      errors: combineErrors(suites),
    };
  }

  #parse(payload: unknown, testFiles: readonly string[]): DrainedRouteData {
    try {
      return parseDrainedRouteData(payload);
    } catch (error) {
      if (error instanceof MalformedRouteDataError) {
        throw new RouteDataError(
          `routecov: route data from ${describeFiles(testFiles)} cannot be read: ${error.message}.`,
          { cause: error },
        );
      }
      throw error;
    }
  }

  #resolveInventory(data: DrainedRouteData, testFiles: readonly string[]): readonly DiscoveredRoute[] {
    const { fingerprint, routes } = data.inventory;
    if (routes !== null) {
      this.#inventories.set(fingerprint, routes);
      return routes;
    }
    const known = this.#inventories.get(fingerprint);
    if (known === undefined) {
      throw new RouteDataError(
        `routecov: route data from ${describeFiles(testFiles)} refers to route inventory ${fingerprint}, ` +
          'which was never received.',
      );
    }
    return known;
  }
}
