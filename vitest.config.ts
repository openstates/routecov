import { fileURLToPath } from 'node:url';
import { configDefaults, defineConfig } from 'vitest/config';

// Packages that the NestJS adapter tests, and routecov's NestJS sources, import by name.
const NEST_STACK_PACKAGES = [
  '@nestjs/common',
  '@nestjs/core',
  '@nestjs/platform-express',
  '@nestjs/platform-fastify',
  '@nestjs/testing',
  'class-transformer',
  'class-validator',
  'express',
  'reflect-metadata',
];

// The NestJS adapter tests run once per supported stack: the latest from the root
// dependencies, and the oldest supported from test/stacks/nest-10. Nest packages import
// one another by name, so the older stack cannot sit beside the root one under npm
// aliases, as the Hapi versions do. Aliases point the tests and routecov's sources at the
// stack's own install instead; Node then loads each package from there, so the stack's
// packages resolve one another.
function stackAliases(modulesDirectory: string) {
  return NEST_STACK_PACKAGES.map((name) => ({
    find: name,
    replacement: fileURLToPath(new URL(`${modulesDirectory}/${name}`, import.meta.url)),
  }));
}

function nestProject(stack: string, modulesDirectory?: string) {
  return {
    resolve: { alias: modulesDirectory === undefined ? [] : stackAliases(modulesDirectory) },
    test: {
      name: stack,
      include: ['test/nestjs/**/*.test.ts'],
      env: { ROUTECOV_TEST_NEST_STACK: stack },
    },
  };
}

export default defineConfig({
  test: {
    // Compatibility projects under compat/ run their own suites against pinned framework
    // versions, so the package's own run is limited to test/.
    projects: [
      {
        test: {
          name: 'unit',
          include: ['test/**/*.test.ts'],
          exclude: [...configDefaults.exclude, 'test/integration/**', 'test/fixtures/**', 'test/nestjs/**'],
        },
      },
      nestProject('nest-12'),
      nestProject('nest-10', './test/stacks/nest-10/node_modules'),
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
