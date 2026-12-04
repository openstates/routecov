// Stands in for a routecov framework adapter, writing to the process-global recorder that
// routecov's coverage provider creates in each test worker.
import { handle, routes } from '../../src/routes';

interface Recorder {
  addDiscovery(source: { adapter: string; app: string; discover(): unknown[] }): void;
  recordResponse(response: { route: { app: string; method: string; template: string }; status: number }): void;
}

const APP = 'accounts';

function recorder(): Recorder | undefined {
  return (globalThis as Record<symbol, Recorder | undefined>)[Symbol.for('routecov.recorder')];
}

export function attachApp(): void {
  recorder()?.addDiscovery({ adapter: 'fake', app: APP, discover: () => routes.map((route) => ({ app: APP, ...route })) });
}

export function request(method: string, path: string): number {
  const { route, status } = handle(method, path);
  if (route !== undefined) {
    recorder()?.recordResponse({ route: { app: APP, method: route.method, template: route.template }, status });
  }
  return status;
}
