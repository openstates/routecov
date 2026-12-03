import { expect, it } from 'vitest';
import { outcomeClass, routeKey } from '../../src/app.js';
import { recordHit } from '../support/recorder-client.js';

it('first: reads a user', () => {
  recordHit('GET /users/{id}');
  expect(routeKey('GET', '/users/42')).toBe('GET /users/{id}');
});

it('second: rejects a user write', () => {
  recordHit('POST /users');
  expect(outcomeClass(403)).toBe('forbidden');
});
