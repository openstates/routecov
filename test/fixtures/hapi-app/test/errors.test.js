import { beforeAll, expect, it } from 'vitest';
import { createTestServer } from './support/server.js';

let server;

beforeAll(async () => {
  server = await createTestServer();
});

it('answers 404 for a path with no route', async () => {
  expect((await server.inject('/missing')).statusCode).toBe(404);
});

it('answers 500 when a handler throws', async () => {
  expect((await server.inject('/crash')).statusCode).toBe(500);
});

it('reports health without a token', async () => {
  expect((await server.inject('/health')).statusCode).toBe(200);
});

it.runIf(process.env.FIXTURE_INVALID_CASE === 'true')('declares an invalid case name', async () => {
  const headers = { authorization: 'user', 'x-routecov-case': 'Other Tenant' };

  expect((await server.inject({ url: '/users/42', headers })).statusCode).toBe(200);
});
