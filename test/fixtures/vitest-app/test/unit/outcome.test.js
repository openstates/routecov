import { expect, it } from 'vitest';
import { outcomeClass } from '../../src/app.js';

it('classifies a success', () => {
  expect(outcomeClass(200)).toBe('success');
});

it('classifies a missing credential', () => {
  expect(outcomeClass(401)).toBe('unauthenticated');
});
