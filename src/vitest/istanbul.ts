// Vitest custom coverage provider module that adds route coverage to
// @vitest/coverage-istanbul. Used with `coverage.provider: 'custom'` and
// `coverage.customProviderModule: 'routecov/vitest/istanbul'`.
import { createCoverageModule } from './coverage-module.js';
import type { RoutecovCoverageModule } from './module-types.js';

const routecovIstanbul: RoutecovCoverageModule = createCoverageModule({
  baseName: 'istanbul',
  packageName: '@vitest/coverage-istanbul',
  importPackage: () => import('@vitest/coverage-istanbul'),
});

export default routecovIstanbul;
