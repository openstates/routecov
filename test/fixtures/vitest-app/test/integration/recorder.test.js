import { expect, it } from 'vitest';

const expected = process.env.FIXTURE_EXPECT_RECORDER;

it.runIf(expected !== undefined)('has a route recorder only when routecov coverage runs', () => {
  expect(Symbol.for('routecov.recorder') in globalThis).toBe(expected === 'true');
});
