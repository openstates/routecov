import { describe, expect, it } from 'vitest';
import { isFullRun, type RunShape } from '../../src/vitest/run-shape.js';

const A = JSON.stringify(['', 'test/a.test.ts']);
const B = JSON.stringify(['', 'test/b.test.ts']);

function shape(overrides: Partial<RunShape> = {}): RunShape {
  return { files: [A, B], selectedFiles: [A, B], testNamePattern: null, shard: null, allTestsRun: true, ...overrides };
}

describe('full-run detection', () => {
  it('treats a run of every selected file as full', () => {
    expect(isFullRun([shape()], false)).toBe(true);
  });

  it('treats a file filter, a test name pattern, a shard or a subset rerun as partial', () => {
    expect(isFullRun([shape({ files: [A] })], false)).toBe(false);
    expect(isFullRun([shape({ testNamePattern: '/users/' })], false)).toBe(false);
    expect(isFullRun([shape({ shard: { index: 1, count: 1 } })], false)).toBe(false);
    expect(isFullRun([shape({ allTestsRun: false })], false)).toBe(false);
  });

  it('treats a run with no recorded start as partial', () => {
    expect(isFullRun([null], false)).toBe(false);
    expect(isFullRun([], true)).toBe(false);
  });

  it('treats merged shards as full when together they ran every selected file', () => {
    const first = shape({ files: [A], shard: { index: 1, count: 2 } });
    const second = shape({ files: [B], shard: { index: 2, count: 2 } });

    expect(isFullRun([first, second], true)).toBe(true);
    expect(isFullRun([first], true)).toBe(false);
    expect(isFullRun([first, { ...second, testNamePattern: '/users/' }], true)).toBe(false);
  });
});
