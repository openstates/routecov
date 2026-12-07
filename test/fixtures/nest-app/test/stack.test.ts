import nestCoreManifest from '@nestjs/core/package.json' with { type: 'json' };
import { expect, it } from 'vitest';

// The integration tests pass the @nestjs/core version they expect for the chosen stack.
it.runIf(process.env.FIXTURE_NEST_VERSION !== undefined)('runs on the requested NestJS version', () => {
  expect(nestCoreManifest.version).toBe(process.env.FIXTURE_NEST_VERSION);
});
