import type { INestApplication } from '@nestjs/common';
import { caseHeader } from 'routecov';
import { afterAll, beforeAll, expect, it } from 'vitest';
import { startTestApp } from './support/app.js';

const USER = { authorization: 'user' };
const JSON_BODY = { ...USER, 'content-type': 'application/json' };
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

it('reads a user by id', async () => {
  expect(await status('/v2/users/42', { headers: USER })).toBe(200);
});

it('reads the signed-in user rather than a user with id "me"', async () => {
  expect(await status('/v2/users/me', { headers: USER })).toBe(200);
});

it('rejects a request without a token', async () => {
  expect(await status('/v2/users/42')).toBe(403);
});

it('does not reveal users of another tenant', async () => {
  expect(await status('/v2/users/7', { headers: { ...USER, ...caseHeader('other-tenant') } })).toBe(404);
});

it('validates a new user', async () => {
  expect(await status('/v2/users', { method: 'POST', headers: JSON_BODY, body: '{}' })).toBe(400);
});

it('creates a user', async () => {
  expect(await status('/v2/users', { method: 'POST', headers: JSON_BODY, body: '{"name":"Grace"}' })).toBe(201);
});

it('refuses a second user with the same name', async () => {
  expect(await status('/v2/users', { method: 'POST', headers: JSON_BODY, body: '{"name":"Ada"}' })).toBe(409);
});

it('requires the admin role to delete a user', async () => {
  expect(await status('/v2/users/42', { method: 'DELETE', headers: USER })).toBe(403);
});
