import { beforeAll, expect, it } from 'vitest';
import { attachApp, request } from '../support/fake-adapter.js';

beforeAll(attachApp);

it('reports health', () => {
  expect(request('GET', '/health')).toBe(200);
});

it('reads a user', () => {
  expect(request('GET', '/users/7', { authorization: 'token' })).toBe(200);
});

it('answers an unknown path with not found', () => {
  expect(request('GET', '/missing')).toBe(404);
});
