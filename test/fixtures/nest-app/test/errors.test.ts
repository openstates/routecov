import type { INestApplication } from '@nestjs/common';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startTestApp } from './support/app.js';

let app: INestApplication;
let url: string;

beforeAll(async () => {
  ({ app, url } = await startTestApp());
});

afterAll(() => app.close());

async function status(path: string, init: RequestInit = {}): Promise<number> {
  const response = await fetch(`${url}${path}`, init);
  await response.arrayBuffer();
  return response.status;
}

it('answers 404 for a path with no route', async () => {
  expect(await status('/v2/missing')).toBe(404);
});

it('answers 500 when a handler throws', async () => {
  expect(await status('/v2/crash')).toBe(500);
});

it('reports health without a token', async () => {
  expect(await status('/health')).toBe(200);
});

it('serves the legacy status route', async () => {
  expect(await status('/legacy/status')).toBe(200);
});

it.runIf(process.env.FIXTURE_INVALID_CASE === 'true')('declares an invalid case name', async () => {
  const headers = { authorization: 'user', 'x-routecov-case': 'Other Tenant' };

  expect(await status('/v2/users/42', { headers })).toBe(200);
});
