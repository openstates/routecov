// Fixture project for routecov's Vitest integration tests. Environment variables select
// the coverage provider and pool settings for each scenario. The routecov providers use
// the configuration documented in docs/vitest.md.
import { defineConfig } from 'vitest/config';

const PROVIDERS = {
  'routecov-v8': { provider: 'custom', customProviderModule: 'routecov/vitest/v8' },
  'routecov-istanbul': { provider: 'custom', customProviderModule: 'routecov/vitest/istanbul' },
  'failing-base': { provider: 'custom', customProviderModule: './failing-base-provider.js' },
  v8: { provider: 'v8' },
  istanbul: { provider: 'istanbul' },
};

const lineThreshold = process.env.FIXTURE_LINE_THRESHOLD;

// Without projects every test file runs in the root project, whose workers receive the
// options the coverage provider resolves.
const testFiles =
  process.env.FIXTURE_PROJECTS === 'false'
    ? { include: ['test/**/*.test.js'] }
    : {
        projects: [
          { extends: true, test: { name: 'unit', include: ['test/unit/**/*.test.js'] } },
          { extends: true, test: { name: 'integration', include: ['test/integration/**/*.test.js'] } },
        ],
      };

export default defineConfig({
  test: {
    pool: process.env.FIXTURE_POOL ?? 'forks',
    isolate: process.env.FIXTURE_ISOLATE !== 'false',
    coverage: {
      ...PROVIDERS[process.env.FIXTURE_PROVIDER ?? 'routecov-v8'],
      include: ['src/**'],
      reporter: ['json'],
      reportsDirectory: process.env.FIXTURE_REPORTS_DIR ?? './coverage',
      cleanOnRerun: process.env.FIXTURE_CLEAN_ON_RERUN !== 'false',
      ...(lineThreshold === undefined ? {} : { thresholds: { lines: Number(lineThreshold) } }),
    },
    ...testFiles,
  },
});
