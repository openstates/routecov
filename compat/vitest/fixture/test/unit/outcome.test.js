import { expect, it } from 'vitest';
import { outcomeClass } from '../../src/app.js';
import { recordHit } from '../support/recorder-client.js';

it('classifies a success status', () => {
  recordHit('GET /unit');
  expect(outcomeClass(200)).toBe('success');
});
