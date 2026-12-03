import { describe, expect, it } from 'vitest';
import { createOutcomeClassifier, DEFAULT_OUTCOME_CLASSES } from '../../src/core/outcomes.js';

describe('outcome classifier', () => {
  const classify = createOutcomeClassifier();

  it.each([
    [200, 'success'],
    [204, 'success'],
    [301, 'redirect'],
    [304, 'redirect'],
    [400, 'validation'],
    [422, 'validation'],
    [401, 'unauthenticated'],
    [403, 'forbidden'],
    [404, 'not-found'],
    [500, 'server-error'],
    [503, 'server-error'],
    [100, 'other'],
    [409, 'other'],
    [418, 'other'],
  ])('classifies %i as %s by default', (status, outcome) => {
    expect(classify(status)).toEqual({ status, outcome });
  });

  it('covers every default class in the default mapping', () => {
    const statuses = [200, 301, 400, 401, 403, 404, 500, 409];

    expect(new Set(statuses.map((status) => classify(status).outcome))).toEqual(new Set(DEFAULT_OUTCOME_CLASSES));
  });

  it('applies a custom class and keeps the raw status', () => {
    const classifyWithConflict = createOutcomeClassifier({ conflict: [409] });

    expect(classifyWithConflict(409)).toEqual({ status: 409, outcome: 'conflict' });
    expect(classifyWithConflict(404)).toEqual({ status: 404, outcome: 'not-found' });
  });

  it('lets an override move a status that has a default class', () => {
    expect(createOutcomeClassifier({ 'not-found': [410] })(410)).toEqual({ status: 410, outcome: 'not-found' });
    expect(createOutcomeClassifier({ gone: [404] })(404)).toEqual({ status: 404, outcome: 'gone' });
  });

  it('rejects a status mapped to two classes, naming the status', () => {
    expect(() => createOutcomeClassifier({ conflict: [409], duplicate: [409] })).toThrow(
      'Status 409 is mapped to two outcome classes: "conflict" and "duplicate".',
    );
  });
});
