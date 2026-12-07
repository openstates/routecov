// Shared setup for the NestJS adapter tests. Every test file runs once per stack (see
// vitest.config.ts): nest-12 uses the root dependencies, and nest-10 the oldest supported
// stack in test/stacks/nest-10, through aliases that also apply to routecov's sources.
import 'reflect-metadata';
import type { AddressInfo } from 'node:net';
import type { INestApplication, ModuleMetadata } from '@nestjs/common';
import nestCoreManifest from '@nestjs/core/package.json' with { type: 'json' };
import { Test } from '@nestjs/testing';
import expressManifest from 'express/package.json' with { type: 'json' };
import { afterEach } from 'vitest';

export { useRecorder } from '../support/recorder.js';

const STACK_VERSIONS: Readonly<Record<string, { readonly nest: string; readonly express: string }>> = {
  'nest-10': { nest: '10.2.10', express: '4.18.2' },
  'nest-12': { nest: '12.6.3', express: '5.3.0' },
};

/** The Vitest project's stack, checked against the packages that actually loaded. */
export const NEST_STACK = readStack();

/** The major version of the @nestjs/core under test. */
export const NEST_MAJOR = Number(nestCoreManifest.version.split('.')[0]);

function readStack(): string {
  const stack = process.env.ROUTECOV_TEST_NEST_STACK ?? '';
  const expected = STACK_VERSIONS[stack];
  const loaded = { nest: nestCoreManifest.version, express: expressManifest.version };
  if (expected === undefined || expected.nest !== loaded.nest || expected.express !== loaded.express) {
    throw new Error(`Project ${stack} expects ${JSON.stringify(expected)} but loaded ${JSON.stringify(loaded)}.`);
  }
  return stack;
}

/**
 * Creates applications from testing modules, as NestJS tests commonly do, and closes
 * them after each test.
 */
export function useApps(): (metadata: ModuleMetadata) => Promise<INestApplication> {
  const apps: INestApplication[] = [];
  afterEach(async () => {
    await Promise.all(apps.splice(0).map((app) => app.close()));
  });
  return async (metadata) => {
    const moduleRef = await Test.createTestingModule(metadata).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    apps.push(app);
    return app;
  };
}

/** Starts the application on a free local port and returns its base URL. */
export async function listen(app: INestApplication): Promise<string> {
  await app.listen(0, '127.0.0.1');
  const { port } = app.getHttpServer().address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

/** Sends a request, reads the whole response, and returns its status. */
export async function send(url: string, init?: RequestInit): Promise<number> {
  const response = await fetch(url, init);
  await response.arrayBuffer();
  return response.status;
}
