import { resolveConfig, type ResolvedConfig } from '../../src/config/validate.js';
import type { RoutecovConfig } from '../../src/index.js';
import type { AuthDetails, AuthPosture, DiscoveredRoute } from '../../src/core/route.js';
import type { RequestCount } from '../../src/core/route-data.js';

export function config(value: RoutecovConfig = {}): ResolvedConfig {
  return resolveConfig(value, 'routecov.config.ts');
}

export function route(
  method: string,
  template: string,
  posture: AuthPosture = 'protected',
  app = 'api',
  auth: Omit<AuthDetails, 'posture'> = {},
): DiscoveredRoute {
  return { app, method, template, auth: { posture, ...auth } };
}

export function request(target: DiscoveredRoute, status: number, cases: string[] = [], count = 1): RequestCount {
  return { app: target.app, method: target.method, template: target.template, status, cases, count };
}
