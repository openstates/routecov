import { beforeAll, expect, it } from 'vitest';
import { attachApp, request } from '../support/fake-adapter.js';

beforeAll(attachApp);

it('reads a user', () => {
  expect(request('GET', '/users/42', { authorization: 'token' })).toBe(200);
});

it('rejects reading a user without credentials', () => {
  expect(request('GET', '/users/42', { 'x-routecov-case': 'no-credentials' })).toBe(401);
});

it('creates a user', () => {
  expect(request('POST', '/users', { authorization: 'token' })).toBe(201);
});
