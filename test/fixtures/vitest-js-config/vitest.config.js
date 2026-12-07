// Fixture project with a JavaScript routecov.config.js, for routecov's configuration
// loading tests.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    include: ['test/**/*.test.js'],
    coverage: {
      provider: 'custom',
      customProviderModule: 'routecov/vitest/v8',
      reporter: ['json'],
      reportsDirectory: process.env.FIXTURE_REPORTS_DIR ?? './coverage',
    },
  },
});
