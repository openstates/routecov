// Fixture for the NestJS adapter: a NestJS application on Express tested with listen(0)
// and fetch, run through routecov's V8 coverage provider once per supported stack.
// FIXTURE_NEST_MODULES points at the node_modules of another stack, such as NestJS 10 in
// test/stacks/nest-10; without it, the root dependencies are used.
import path from 'node:path';
import { defineConfig } from 'vitest/config';

const STACK_PACKAGES = [
  '@nestjs/common',
  '@nestjs/core',
  '@nestjs/platform-express',
  '@nestjs/testing',
  'class-transformer',
  'class-validator',
  'reflect-metadata',
];

const stackModules = process.env.FIXTURE_NEST_MODULES;

export default defineConfig({
  resolve: {
    alias:
      stackModules === undefined ? [] : STACK_PACKAGES.map((name) => ({ find: name, replacement: path.join(stackModules, name) })),
  },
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
