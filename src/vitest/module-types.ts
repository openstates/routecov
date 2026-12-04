// Public type of routecov's Vitest coverage provider modules. It is declared without
// Vitest's types so the published declarations type-check in projects that resolve
// `routecov` without Vitest installed, and on TypeScript 4.7.

/**
 * A Vitest custom coverage provider module, used through `coverage.customProviderModule`.
 * Its members are Vitest's `CoverageProviderModule` hooks.
 */
export interface RoutecovCoverageModule {
  /** Creates the coverage provider in Vitest's main process. */
  getProvider(): Promise<unknown>;
  /** Starts source coverage and route recording in a test worker. */
  startCoverage(options: unknown): Promise<unknown>;
  /** Returns the source coverage and route data recorded since the last call. */
  takeCoverage(options?: unknown): Promise<unknown>;
  /** Stops source coverage in a test worker. */
  stopCoverage(options: unknown): Promise<unknown>;
}
