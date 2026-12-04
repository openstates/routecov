// The route data a worker's recorder drains after each batch of test files, its
// deterministic ordering, and a parser that checks data received from another process.
import { compareRoutes, compareStrings, type AuthDetails, type AuthPosture, type DiscoveredRoute, type RouteIdentity } from './route.js';

/** Distinct unmatched requests kept as examples; the total count is always kept. */
export const UNMATCHED_EXAMPLE_LIMIT = 20;

export interface AttachedApplication {
  readonly adapter: string;
  readonly app: string;
}

export interface RequestCount extends RouteIdentity {
  readonly status: number;
  /** The declared cases of the counted requests, sorted; empty when none were declared. */
  readonly cases: readonly string[];
  readonly count: number;
}

export interface UnmatchedRequest {
  readonly app: string;
  readonly method: string;
  readonly path: string;
  readonly status: number;
}

export interface UnmatchedExample extends UnmatchedRequest {
  readonly count: number;
}

export interface RequestError {
  readonly app: string;
  readonly message: string;
}

export interface DrainedInventory {
  /** Identifies the inventory's routes and auth details. */
  readonly fingerprint: string;
  /** `null` when the same worker already sent the routes for this fingerprint. */
  readonly routes: readonly DiscoveredRoute[] | null;
}

export interface DrainedRouteData {
  readonly applications: readonly AttachedApplication[];
  readonly inventory: DrainedInventory;
  readonly requests: readonly RequestCount[];
  readonly unmatched: { readonly total: number; readonly examples: readonly UnmatchedExample[] };
  readonly errors: readonly RequestError[];
}

export function compareApplications(a: AttachedApplication, b: AttachedApplication): number {
  return compareStrings(a.app, b.app) || compareStrings(a.adapter, b.adapter);
}

export function compareRequestCounts(a: RequestCount, b: RequestCount): number {
  return compareRoutes(a, b) || a.status - b.status || compareStrings(a.cases.join(','), b.cases.join(','));
}

export function compareUnmatched(a: UnmatchedRequest, b: UnmatchedRequest): number {
  return (
    compareStrings(a.app, b.app) ||
    compareStrings(a.path, b.path) ||
    compareStrings(a.method, b.method) ||
    a.status - b.status
  );
}

export function compareErrors(a: RequestError, b: RequestError): number {
  return compareStrings(a.app, b.app) || compareStrings(a.message, b.message);
}

export class MalformedRouteDataError extends Error {
  constructor(path: string, expected: string) {
    super(`${path} is not ${expected}`);
    this.name = 'MalformedRouteDataError';
  }
}

const AUTH_POSTURES: readonly AuthPosture[] = ['public', 'optional', 'protected', 'unknown'];

export function readRecord(value: unknown, path: string): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new MalformedRouteDataError(path, 'an object');
  }
  return value as Record<string, unknown>;
}

export function readString(value: unknown, path: string): string {
  if (typeof value !== 'string') {
    throw new MalformedRouteDataError(path, 'a string');
  }
  return value;
}

function readCount(value: unknown, path: string): number {
  if (!Number.isSafeInteger(value) || (value as number) < 0) {
    throw new MalformedRouteDataError(path, 'a non-negative integer');
  }
  return value as number;
}

function readStatus(value: unknown, path: string): number {
  if (!Number.isInteger(value) || (value as number) < 100 || (value as number) > 599) {
    throw new MalformedRouteDataError(path, 'an HTTP status code');
  }
  return value as number;
}

export function readArray<T>(value: unknown, path: string, readItem: (item: unknown, itemPath: string) => T): T[] {
  if (!Array.isArray(value)) {
    throw new MalformedRouteDataError(path, 'an array');
  }
  return value.map((item, index) => readItem(item, `${path}[${index}]`));
}

function readOptionalStrings(value: unknown, path: string): string[] | undefined {
  return value === undefined ? undefined : readArray(value, path, readString);
}

function readRouteIdentity(record: Record<string, unknown>, path: string): RouteIdentity {
  return {
    app: readString(record.app, `${path}.app`),
    method: readString(record.method, `${path}.method`),
    template: readString(record.template, `${path}.template`),
  };
}

function readAuth(value: unknown, path: string): AuthDetails {
  const record = readRecord(value, path);
  const posture = record.posture;
  if (!AUTH_POSTURES.includes(posture as AuthPosture)) {
    throw new MalformedRouteDataError(`${path}.posture`, `one of ${AUTH_POSTURES.join(', ')}`);
  }
  const strategies = readOptionalStrings(record.strategies, `${path}.strategies`);
  const scopes = readOptionalStrings(record.scopes, `${path}.scopes`);
  const roles = readOptionalStrings(record.roles, `${path}.roles`);
  return {
    posture: posture as AuthPosture,
    ...(strategies ? { strategies } : {}),
    ...(scopes ? { scopes } : {}),
    ...(roles ? { roles } : {}),
  };
}

function readDiscoveredRoute(value: unknown, path: string): DiscoveredRoute {
  const record = readRecord(value, path);
  return { ...readRouteIdentity(record, path), auth: readAuth(record.auth, `${path}.auth`) };
}

function readInventory(value: unknown, path: string): DrainedInventory {
  const record = readRecord(value, path);
  const routes = record.routes === null ? null : readArray(record.routes, `${path}.routes`, readDiscoveredRoute);
  return { fingerprint: readString(record.fingerprint, `${path}.fingerprint`), routes };
}

function readApplication(value: unknown, path: string): AttachedApplication {
  const record = readRecord(value, path);
  return { adapter: readString(record.adapter, `${path}.adapter`), app: readString(record.app, `${path}.app`) };
}

function readRequestCount(value: unknown, path: string): RequestCount {
  const record = readRecord(value, path);
  return {
    ...readRouteIdentity(record, path),
    status: readStatus(record.status, `${path}.status`),
    cases: readArray(record.cases, `${path}.cases`, readString),
    count: readCount(record.count, `${path}.count`),
  };
}

function readUnmatchedExample(value: unknown, path: string): UnmatchedExample {
  const record = readRecord(value, path);
  return {
    app: readString(record.app, `${path}.app`),
    method: readString(record.method, `${path}.method`),
    path: readString(record.path, `${path}.path`),
    status: readStatus(record.status, `${path}.status`),
    count: readCount(record.count, `${path}.count`),
  };
}

function readRequestError(value: unknown, path: string): RequestError {
  const record = readRecord(value, path);
  return { app: readString(record.app, `${path}.app`), message: readString(record.message, `${path}.message`) };
}

/** Checks route data received from a worker and returns it typed, or throws `MalformedRouteDataError`. */
export function parseDrainedRouteData(value: unknown): DrainedRouteData {
  const record = readRecord(value, 'routes');
  const unmatched = readRecord(record.unmatched, 'routes.unmatched');
  return {
    applications: readArray(record.applications, 'routes.applications', readApplication),
    inventory: readInventory(record.inventory, 'routes.inventory'),
    requests: readArray(record.requests, 'routes.requests', readRequestCount),
    unmatched: {
      total: readCount(unmatched.total, 'routes.unmatched.total'),
      examples: readArray(unmatched.examples, 'routes.unmatched.examples', readUnmatchedExample),
    },
    errors: readArray(record.errors, 'routes.errors', readRequestError),
  };
}
