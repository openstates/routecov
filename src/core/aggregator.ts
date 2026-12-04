// Combines the route data drained by workers into one run result in the main process.
// Data is stored under the same project, environment and test-file key that Vitest uses
// for source coverage, so a watch-mode rerun replaces the earlier data for that key.
// A snapshot of the stored data travels in Vitest's coverage results, so merging shard
// results re-adds the same per-suite data an unsharded run would have combined.
import { compareStrings, routeKey, unionRoutes, type DiscoveredRoute } from './route.js';
import {
  compareApplications,
  compareErrors,
  compareRequestCounts,
  compareUnmatched,
  MalformedRouteDataError,
  parseDrainedRouteData,
  readArray,
  readRecord,
  readString,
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

/** Route data that could not be collected for one suite, such as a failed route discovery. */
export interface SuiteFailure {
  readonly testFiles: readonly string[];
  readonly message: string;
}

export interface StoredInventory {
  readonly fingerprint: string;
  readonly routes: readonly DiscoveredRoute[];
}

/** Serializable aggregator state; suites refer to their inventory by fingerprint. */
export interface RouteDataSnapshot {
  readonly inventories: readonly StoredInventory[];
  readonly suites: ReadonlyArray<SuiteKey & { readonly data: DrainedRouteData }>;
  readonly failures: ReadonlyArray<SuiteKey & { readonly message: string }>;
}

export class RouteDataError extends Error {
  constructor(message: string, options?: { readonly cause?: unknown }) {
    super(message, options);
    this.name = 'RouteDataError';
  }
}

interface StoredSuite {
  readonly suite: SuiteKey;
  readonly testFiles: readonly string[];
  readonly data: DrainedRouteData;
  readonly routes: readonly DiscoveredRoute[];
}

interface ParsedSnapshot {
  readonly inventories: ReadonlyMap<string, unknown>;
  readonly suites: ReadonlyArray<{ readonly suite: SuiteKey; readonly data: unknown }>;
  readonly failures: ReadonlyArray<{ readonly suite: SuiteKey; readonly message: string }>;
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

function normalizeSuite(suite: SuiteKey): SuiteKey {
  return {
    projectName: suite.projectName,
    environment: suite.environment,
    testFiles: [...suite.testFiles].sort(compareStrings),
  };
}

function suiteKey(suite: SuiteKey): string {
  return JSON.stringify([suite.projectName, suite.environment, suite.testFiles]);
}

function readSuiteKey(record: Record<string, unknown>, path: string): SuiteKey {
  return {
    projectName: readString(record.projectName, `${path}.projectName`),
    environment: readString(record.environment, `${path}.environment`),
    testFiles: readArray(record.testFiles, `${path}.testFiles`, readString),
  };
}

function parseSnapshot(value: unknown): ParsedSnapshot {
  const record = readRecord(value, 'snapshot');
  const inventories = readArray(record.inventories, 'snapshot.inventories', (item, path) => {
    const inventory = readRecord(item, path);
    return [readString(inventory.fingerprint, `${path}.fingerprint`), inventory.routes] as const;
  });
  const suites = readArray(record.suites, 'snapshot.suites', (item, path) => {
    const suite = readRecord(item, path);
    return { suite: readSuiteKey(suite, path), data: suite.data };
  });
  const failures = readArray(record.failures, 'snapshot.failures', (item, path) => {
    const failure = readRecord(item, path);
    return { suite: readSuiteKey(failure, path), message: readString(failure.message, `${path}.message`) };
  });
  return { inventories: new Map(inventories), suites, failures };
}

// Puts the routes stored once per fingerprint back into a suite's data, so `add` checks
// and resolves them as if a worker had sent them.
function withStoredInventory(data: unknown, inventories: ReadonlyMap<string, unknown>): unknown {
  if (typeof data !== 'object' || data === null) {
    return data;
  }
  const inventory: unknown = (data as Record<string, unknown>).inventory;
  if (typeof inventory !== 'object' || inventory === null) {
    return data;
  }
  const fingerprint: unknown = (inventory as Record<string, unknown>).fingerprint;
  if (typeof fingerprint !== 'string' || !inventories.has(fingerprint)) {
    return data;
  }
  return { ...data, inventory: { ...inventory, routes: inventories.get(fingerprint) } };
}

function compareFailures(a: SuiteFailure, b: SuiteFailure): number {
  return compareStrings(a.testFiles.join(','), b.testFiles.join(',')) || compareStrings(a.message, b.message);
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
  readonly #failures = new Map<string, SuiteKey & { readonly message: string }>();
  // Kept when suites are cleared: workers send each inventory once and then refer to it
  // by fingerprint, and the entries are content-addressed, so keeping them is harmless.
  readonly #inventories = new Map<string, readonly DiscoveredRoute[]>();

  /**
   * Stores the route data one worker drained for a batch of test files, replacing earlier
   * data or a failure for the same suite. Throws `RouteDataError` naming the test files
   * when the data cannot be read.
   */
  add(suite: SuiteKey, payload: unknown): void {
    const normalized = normalizeSuite(suite);
    const data = this.#parse(payload, normalized.testFiles);
    const routes = this.#resolveInventory(data, normalized.testFiles);
    const key = suiteKey(normalized);
    this.#suites.set(key, { suite: normalized, testFiles: normalized.testFiles, data, routes });
    this.#failures.delete(key);
  }

  /** Records that a suite's route data could not be collected, replacing its earlier data. */
  addFailure(suite: SuiteKey, message: string): void {
    const normalized = normalizeSuite(suite);
    const key = suiteKey(normalized);
    this.#suites.delete(key);
    this.#failures.set(key, { ...normalized, message });
  }

  /** Forgets all suites and failures, as at the start of a new run. */
  clear(): void {
    this.#suites.clear();
    this.#failures.clear();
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

  failures(): SuiteFailure[] {
    return [...this.#failures.values()]
      .map(({ testFiles, message }) => ({ testFiles, message }))
      .sort(compareFailures);
  }

  snapshot(): RouteDataSnapshot {
    const suites = [...this.#suites.values()];
    const inventories = new Map(suites.map(({ data, routes }) => [data.inventory.fingerprint, routes]));
    return {
      inventories: [...inventories.keys()]
        .sort(compareStrings)
        .map((fingerprint) => ({ fingerprint, routes: inventories.get(fingerprint) ?? [] })),
      suites: suites.map(({ suite, data }) => ({
        ...suite,
        data: { ...data, inventory: { fingerprint: data.inventory.fingerprint, routes: null } },
      })),
      failures: [...this.#failures.values()],
    };
  }

  /**
   * Adds every suite and failure from a snapshot, such as one shard's coverage result.
   * Throws `RouteDataError` when the snapshot or a suite's data cannot be read.
   */
  addSnapshot(value: unknown): void {
    const snapshot = this.#parseSnapshot(value);
    for (const { suite, data } of snapshot.suites) {
      this.add(suite, withStoredInventory(data, snapshot.inventories));
    }
    for (const { suite, message } of snapshot.failures) {
      this.addFailure(suite, message);
    }
  }

  #parseSnapshot(value: unknown): ParsedSnapshot {
    try {
      return parseSnapshot(value);
    } catch (error) {
      if (error instanceof MalformedRouteDataError) {
        throw new RouteDataError(`routecov: stored route data cannot be read: ${error.message}.`, { cause: error });
      }
      throw error;
    }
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
