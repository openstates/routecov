import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    // Compatibility projects under compat/ run their own suites against pinned framework
    // versions, so the package's own run is limited to test/.
    include: ['test/**/*.test.ts'],
  },
});
