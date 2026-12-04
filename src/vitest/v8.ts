// Vitest custom coverage provider module that adds route coverage to @vitest/coverage-v8.
// Used with `coverage.provider: 'custom'` and `coverage.customProviderModule:
// 'routecov/vitest/v8'`.
import { createCoverageModule } from './coverage-module.js';
import type { RoutecovCoverageModule } from './module-types.js';

const routecovV8: RoutecovCoverageModule = createCoverageModule({
  baseName: 'v8',
  packageName: '@vitest/coverage-v8',
  importPackage: () => import('@vitest/coverage-v8'),
});

export default routecovV8;
