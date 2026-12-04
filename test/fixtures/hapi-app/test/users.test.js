import { caseHeader } from 'routecov';
import { beforeAll, expect, it } from 'vitest';
import { createTestServer } from './support/server.js';

const USER = { authorization: 'user' };
let server;

beforeAll(async () => {
  server = await createTestServer();
});

it('reads a user by id', async () => {
  expect((await server.inject({ url: '/users/42', headers: USER })).statusCode).toBe(200);
});

it('reads the signed-in user rather than a user with id "me"', async () => {
  expect((await server.inject({ url: '/users/me', headers: USER })).statusCode).toBe(200);
});

it('rejects a request without a token', async () => {
  expect((await server.inject('/users/42')).statusCode).toBe(401);
});

it('does not reveal users of another tenant', async () => {
  const headers = { ...USER, ...caseHeader('other-tenant') };

  expect((await server.inject({ url: '/users/7', headers })).statusCode).toBe(404);
});

it('validates a new user', async () => {
  expect((await server.inject({ method: 'POST', url: '/users', headers: USER, payload: {} })).statusCode).toBe(400);
});

it('creates a user', async () => {
  const response = await server.inject({ method: 'POST', url: '/users', headers: USER, payload: { name: 'Grace' } });

  expect(response.statusCode).toBe(201);
});

it('requires the admin scope to delete a user', async () => {
  expect((await server.inject({ method: 'DELETE', url: '/users/42', headers: USER })).statusCode).toBe(403);
});
