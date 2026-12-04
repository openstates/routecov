import { beforeAll, expect, it } from 'vitest';
import { attachApp, request } from '../support/fake-adapter';

beforeAll(attachApp);

it('reports status', () => {
  expect(request('GET', '/status')).toBe(200);
});
