// Coverage provider module whose base provider fails while generating coverage. It builds
// routecov's module from the build output around @vitest/coverage-v8, with the base
// provider's generateCoverage replaced by one that throws.
import v8Module from '@vitest/coverage-v8';
import { createCoverageModule } from '../../../dist/vitest/coverage-module.js';

const failingV8Module = {
  startCoverage: (options) => v8Module.startCoverage(options),
  takeCoverage: (options) => v8Module.takeCoverage(options),
  stopCoverage: (options) => v8Module.stopCoverage(options),
  async getProvider() {
    const provider = await v8Module.getProvider();
    provider.generateCoverage = async () => {
      throw new Error('base provider failed to generate coverage');
    };
    return provider;
  },
};

export default createCoverageModule({
  baseName: 'v8',
  packageName: '@vitest/coverage-v8',
  importPackage: async () => ({ default: failingV8Module }),
});
