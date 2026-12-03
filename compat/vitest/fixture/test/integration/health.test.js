import { expect, it } from 'vitest';
import { routeKey } from '../../src/app.js';
import { recordHit } from '../support/recorder-client.js';

it('reports health', () => {
  recordHit('GET /health');
  expect(routeKey('GET', '/health')).toBe('GET /health');
});
