// The per-process route recorder (design D3). Vitest loads the coverage module through
// its module runner while adapters are imported by test code, so one process can hold two
// copies of this module. The recorder lives under a registered symbol on globalThis, so
// every copy uses the same instance.
import { createHash } from 'node:crypto';
import { CASE_HEADER, parseCaseHeader } from './cases.js';
import { createRouteIdentity, routeKey, unionRoutes, type DiscoveredRoute, type RouteIdentity } from './route.js';
import {
  compareApplications,
  compareErrors,
  compareRequestCounts,
  compareUnmatched,
  UNMATCHED_EXAMPLE_LIMIT,
  type AttachedApplication,
  type DrainedRouteData,
  type RequestCount,
  type RequestError,
  type UnmatchedExample,
  type UnmatchedRequest,
} from './route-data.js';

export const RECORDER_KEY = Symbol.for('routecov.recorder');

/** Changes whenever the recorder's methods or drained data change incompatibly. */
export const RECORDER_PROTOCOL = 1;

export interface DiscoverySource {
  /** Adapter name used in error messages, such as `hapi`. */
  readonly adapter: string;
  readonly app: string;
  /** Lists the application's routes; called when the recorder drains. */
  discover(): Iterable<DiscoveredRoute>;
}

export interface MatchedResponse {
  readonly route: RouteIdentity;
  readonly status: number;
  /** Raw value of the request's `x-routecov-case` header. */
  readonly caseHeader?: string | readonly string[];
}

export interface Recorder {
  readonly protocol: typeof RECORDER_PROTOCOL;
  addDiscovery(source: DiscoverySource): void;
  recordResponse(response: MatchedResponse): void;
  recordUnmatched(request: UnmatchedRequest): void;
  recordError(error: RequestError): void;
  /** Runs discovery, returns everything recorded since the last drain, and clears it. */
  drain(): DrainedRouteData;
}

export class RouteDiscoveryError extends Error {
  constructor(source: DiscoverySource, cause: unknown) {
    const reason = cause instanceof Error ? cause.message : String(cause);
    super(`routecov: route discovery failed in the ${source.adapter} adapter for application "${source.app}": ${reason}`, {
      cause,
    });
    this.name = 'RouteDiscoveryError';
  }
}

function discoverRoutes(source: DiscoverySource): DiscoveredRoute[] {
  try {
    return [...source.discover()];
  } catch (error) {
    throw new RouteDiscoveryError(source, error);
  }
}

function fingerprintRoutes(routes: readonly DiscoveredRoute[]): string {
  return createHash('sha256').update(JSON.stringify(routes)).digest('hex');
}

function attachedApplications(sources: readonly DiscoverySource[]): AttachedApplication[] {
  const byKey = new Map(sources.map(({ adapter, app }) => [JSON.stringify([adapter, app]), { adapter, app }]));
  return [...byKey.values()].sort(compareApplications);
}

function invalidCaseMessage(name: string, route: RouteIdentity): string {
  return (
    `Invalid case name "${name}" in the ${CASE_HEADER} header of a request to ` +
    `${route.method} ${route.template} in application "${route.app}". ` +
    'Case names use lowercase letters, digits and hyphens.'
  );
}

class ProcessRecorder implements Recorder {
  readonly protocol = RECORDER_PROTOCOL;
  #discoveries: DiscoverySource[] = [];
  #requests = new Map<string, RequestCount>();
  #unmatchedTotal = 0;
  #unmatchedExamples = new Map<string, UnmatchedExample>();
  #errors = new Map<string, RequestError>();
  // Kept across drains: the main process remembers every inventory a worker has sent.
  readonly #sentFingerprints = new Set<string>();

  addDiscovery(source: DiscoverySource): void {
    this.#discoveries.push(source);
  }

  recordResponse({ route, status, caseHeader }: MatchedResponse): void {
    const identity = createRouteIdentity(route);
    const { cases, invalid } = parseCaseHeader(caseHeader);
    for (const name of invalid) {
      this.recordError({ app: identity.app, message: invalidCaseMessage(name, identity) });
    }
    const key = JSON.stringify([routeKey(identity), status, cases]);
    const count = (this.#requests.get(key)?.count ?? 0) + 1;
    this.#requests.set(key, { ...identity, status, cases, count });
  }

  recordUnmatched(request: UnmatchedRequest): void {
    this.#unmatchedTotal += 1;
    const key = JSON.stringify([request.app, request.method, request.path, request.status]);
    const existing = this.#unmatchedExamples.get(key);
    if (existing !== undefined) {
      this.#unmatchedExamples.set(key, { ...existing, count: existing.count + 1 });
    } else if (this.#unmatchedExamples.size < UNMATCHED_EXAMPLE_LIMIT) {
      const { app, method, path, status } = request;
      this.#unmatchedExamples.set(key, { app, method, path, status, count: 1 });
    }
  }

  recordError({ app, message }: RequestError): void {
    this.#errors.set(JSON.stringify([app, message]), { app, message });
  }

  drain(): DrainedRouteData {
    try {
      return this.#collect();
    } finally {
      this.#reset();
    }
  }

  #collect(): DrainedRouteData {
    const routes = unionRoutes(this.#discoveries.flatMap(discoverRoutes));
    const fingerprint = fingerprintRoutes(routes);
    const alreadySent = this.#sentFingerprints.has(fingerprint);
    this.#sentFingerprints.add(fingerprint);
    return {
      applications: attachedApplications(this.#discoveries),
      inventory: { fingerprint, routes: alreadySent ? null : routes },
      requests: [...this.#requests.values()].sort(compareRequestCounts),
      unmatched: {
        total: this.#unmatchedTotal,
        examples: [...this.#unmatchedExamples.values()].sort(compareUnmatched),
      },
      errors: [...this.#errors.values()].sort(compareErrors),
    };
  }

  #reset(): void {
    this.#discoveries = [];
    this.#requests = new Map();
    this.#unmatchedTotal = 0;
    this.#unmatchedExamples = new Map();
    this.#errors = new Map();
  }
}

const globalSlots = globalThis as unknown as Record<symbol, unknown>;

function protocolOf(value: unknown): unknown {
  return typeof value === 'object' && value !== null ? (value as Partial<Recorder>).protocol : undefined;
}

/**
 * Returns the process's recorder, or `undefined` when none exists because the run has no
 * routecov coverage. Adapters do nothing in that case.
 */
export function getRecorder(): Recorder | undefined {
  const value = globalSlots[RECORDER_KEY];
  if (value === undefined) {
    return undefined;
  }
  const protocol = protocolOf(value);
  if (protocol !== RECORDER_PROTOCOL) {
    throw new Error(
      `routecov: the route recorder in this process uses protocol ${String(protocol)}, ` +
        `but this copy of routecov expects ${RECORDER_PROTOCOL}. Install a single routecov version.`,
    );
  }
  return value as Recorder;
}

/** Creates the process's recorder unless one exists, and returns it. */
export function installRecorder(): Recorder {
  const existing = getRecorder();
  if (existing !== undefined) {
    return existing;
  }
  const recorder = new ProcessRecorder();
  globalSlots[RECORDER_KEY] = recorder;
  return recorder;
}
