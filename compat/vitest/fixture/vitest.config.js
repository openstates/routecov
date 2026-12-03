import { defineConfig } from 'vitest/config';

// pipeline.test.mjs sets these variables for each scenario.
const provider = process.env.SPIKE_PROVIDER ?? 'custom';
const pool = process.env.SPIKE_POOL ?? 'forks';
const isolate = process.env.SPIKE_ISOLATE !== 'false';

export default defineConfig({
  // Turning off Vite's built-in TypeScript transform shows which config loaders depend on
  // the project's own transform pipeline.
  ...(process.env.SPIKE_NO_OXC === 'true' ? { oxc: false } : {}),
  test: {
    pool,
    isolate,
    coverage: {
      provider,
      ...(provider === 'custom' ? { customProviderModule: './spike-provider.js' } : {}),
      include: ['src/**'],
      reporter: ['json'],
      reportsDirectory: process.env.SPIKE_REPORTS_DIR ?? './coverage',
    },
    projects: [
      { extends: true, test: { name: 'unit', include: ['test/unit/**/*.test.js'] } },
      { extends: true, test: { name: 'integration', include: ['test/integration/**/*.test.js'] } },
    ],
  },
});
