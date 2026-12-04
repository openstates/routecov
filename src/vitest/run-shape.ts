// Full-run detection (design D8). Vitest passes `allTestsRun: true` even when file
// filters, `-t` or `--shard` narrow a run, so the provider records which files ran and
// which filters were set. `--merge-reports` never calls `onTestRunStart`, so each run's
// shape travels in its coverage result and a merged run is judged from every shard.
import path from 'node:path';
import type { TestSpecification, Vitest } from 'vitest/node';
import { compareStrings } from '../core/route.js';

export interface RunStart {
  /** Test files passed to `onTestRunStart`, as JSON `[project name, file]` keys. */
  readonly files: readonly string[];
  /** Every test file of the selected projects, as the same keys. */
  readonly selectedFiles: readonly string[];
  readonly testNamePattern: string | null;
  readonly shard: { readonly index: number; readonly count: number } | null;
}

export interface RunShape extends RunStart {
  /** `false` when Vitest reran only some test files, as in watch mode. */
  readonly allTestsRun: boolean;
}

// Paths are relative to the project root, as in Vitest's test file names, so shards run
// in different checkouts produce the same keys.
function fileKey(specification: TestSpecification): string {
  const file = path.relative(specification.project.config.root, specification.moduleId).split(path.sep).join('/');
  return JSON.stringify([specification.project.name, file]);
}

function fileKeys(specifications: readonly TestSpecification[]): string[] {
  return [...new Set(specifications.map(fileKey))].sort(compareStrings);
}

export async function describeRunStart(
  vitest: Vitest,
  specifications: readonly TestSpecification[],
): Promise<RunStart> {
  const selected = await vitest.globTestSpecifications();
  const { testNamePattern, shard } = vitest.config;
  return {
    files: fileKeys(specifications),
    selectedFiles: fileKeys(selected),
    testNamePattern: testNamePattern === undefined ? null : String(testNamePattern),
    shard: shard === undefined ? null : { index: shard.index, count: shard.count },
  };
}

function isUnfiltered(shape: RunShape, merged: boolean): boolean {
  return shape.testNamePattern === null && shape.allTestsRun && (merged || shape.shard === null);
}

/**
 * A run is full when every selected test file ran with no test name pattern. A single run
 * with a shard is partial; merged shard results are full when the shards together ran
 * every selected file.
 */
export function isFullRun(shapes: ReadonlyArray<RunShape | null>, merged: boolean): boolean {
  if (shapes.length === 0 || shapes.includes(null)) {
    return false;
  }
  const known = shapes as readonly RunShape[];
  if (!known.every((shape) => isUnfiltered(shape, merged))) {
    return false;
  }
  const ran = new Set(known.flatMap((shape) => shape.files));
  return known.every((shape) => shape.selectedFiles.every((file) => ran.has(file)));
}
