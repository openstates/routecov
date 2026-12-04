import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Compatibility projects under compat/ run their own suites against pinned framework
    // versions, so the package's own run is limited to test/.
    projects: [
      {
        test: {
          name: 'unit',
          include: ['test/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'test/integration/**', 'test/fixtures/**'],
        },
      },
      {
        // Each test runs Vitest in a fixture project in a child process. Files run one at
        // a time because the fixtures share Vitest's cache directory.
        test: {
          name: 'integration',
          include: ['test/integration/**/*.test.ts'],
          globalSetup: ['test/integration/global-setup.ts'],
          fileParallelism: false,
          testTimeout: 120_000,
        },
      },
    ],
  },
});
