import { resolveConfig } from '../../src/config/validate.js';
import type { RequestSummary, RunRouteData, UnmatchedSummary } from '../../src/core/aggregator.js';
import type { AuthPosture, DiscoveredRoute } from '../../src/core/route.js';
import type { RoutecovConfig } from '../../src/index.js';
import type { BaselineState } from '../../src/policy/baseline.js';
import { buildRouteReport, type RouteReport } from '../../src/report/report.js';

export function route(method: string, template: string, posture: AuthPosture = 'protected', app = 'api'): DiscoveredRoute {
  return { app, method, template, auth: { posture } };
}

export function request(
  target: DiscoveredRoute,
  status: number,
  testFiles: string[],
  options: { cases?: string[]; count?: number } = {},
): RequestSummary {
  return {
    app: target.app,
    method: target.method,
    template: target.template,
    status,
    cases: options.cases ?? [],
    count: options.count ?? 1,
    testFiles,
  };
}

export function unmatched(path: string, status: number, count = 1): UnmatchedSummary {
  return { app: 'api', method: 'GET', path, status, count, testFiles: ['test/a.test.ts'] };
}

export interface ReportOptions {
  readonly inventory: DiscoveredRoute[];
  readonly requests?: RequestSummary[];
  readonly unmatched?: UnmatchedSummary[];
  readonly config?: RoutecovConfig;
  readonly full?: boolean;
  readonly baseline?: BaselineState | null;
}

export function report(options: ReportOptions): RouteReport {
  const apps = [...new Set(options.inventory.map(({ app }) => app))];
  const examples = options.unmatched ?? [];
  const data: RunRouteData = {
    applications: apps.map((app) => ({ adapter: 'fake', app })),
    inventory: options.inventory,
    requests: options.requests ?? [],
    unmatched: { total: examples.reduce((total, example) => total + example.count, 0), examples },
    errors: [],
  };
  return buildRouteReport({
    data,
    config: resolveConfig(options.config ?? {}, 'routecov.config.ts'),
    full: options.full ?? true,
    configFile: options.config === undefined ? null : 'routecov.config.ts',
    baseline: options.baseline ?? null,
  });
}
