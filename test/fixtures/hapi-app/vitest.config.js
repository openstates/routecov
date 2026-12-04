// Fixture for the Hapi adapter: a Hapi application tested with server.inject and run
// through routecov's V8 coverage provider, once per supported Hapi version.
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      provider: 'custom',
      customProviderModule: 'routecov/vitest/v8',
      include: ['src/**'],
      reporter: ['json'],
      reportsDirectory: process.env.FIXTURE_REPORTS_DIR ?? './coverage',
    },
  },
});
