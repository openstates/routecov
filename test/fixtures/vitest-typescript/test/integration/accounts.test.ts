import { beforeAll, expect, it } from 'vitest';
import { attachApp, request } from '../support/fake-adapter';

beforeAll(attachApp);

it('reports status', () => {
  expect(request('GET', '/status')).toBe(200);
});

it('reads an account', () => {
  expect(request('GET', '/accounts/1')).toBe(200);
});
