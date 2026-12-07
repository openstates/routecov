// Builders for the routecov.json content that fixture runs with the default configuration
// produce. Each expectation lists a route's statuses with their outcome classes and its
// counts explicitly; the builders only fill in the fields the default configuration
// leaves empty.
const NOTHING_EXPECTED = { outcomes: [], cases: [] };

export type ExpectedStatus = readonly [status: number, outcome: string, count?: number];

export interface ExpectedRouteRequests {
  readonly statuses: readonly ExpectedStatus[];
  readonly cases?: ReadonlyArray<{ readonly name: string; readonly status: number; readonly count: number }>;
  readonly testFiles: readonly string[];
}

/** A route in application `api`; without requests, the route was not exercised. */
export function expectedRoute(method: string, template: string, auth: object, observed?: ExpectedRouteRequests) {
  const statuses = (observed?.statuses ?? []).map(([status, outcome, count = 1]) => ({ status, outcome, count }));
  return {
    app: 'api',
    method,
    template,
    auth,
    labels: [],
    exercised: statuses.length > 0,
    requests: statuses.reduce((total, { count }) => total + count, 0),
    statuses,
    cases: observed?.cases ?? [],
    testFiles: observed?.testFiles ?? [],
    expected: NOTHING_EXPECTED,
    unmet: NOTHING_EXPECTED,
    exemptReason: null,
    publicReason: null,
  };
}

/** The policies section of a full run: nothing enforced, so only public routes are listed. */
export function defaultPolicies(
  notAllowlisted: ReadonlyArray<{ readonly method: string; readonly template: string; readonly posture: string }>,
) {
  return {
    failures: [],
    skipped: [],
    publicRoutes: {
      enforced: false,
      notAllowlisted: notAllowlisted.map((route) => ({ app: 'api', ...route })),
    },
    unmetExpectations: { enforced: false, routes: [] },
    staleConfig: { enforced: false, entries: [] },
    baseline: null,
  };
}
