// Runs Vitest in a fixture project in a child process, as a user's run would, using the
// package build that the integration project's global setup creates.
import { execFile } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { assertValidReport } from '../support/report-schema.js';

const repoRoot = fileURLToPath(new URL('../..', import.meta.url));
const vitestBin = path.join(repoRoot, 'node_modules/vitest/vitest.mjs');

export type Fixture = 'vitest-app' | 'vitest-typescript' | 'vitest-js-config' | 'hapi-app' | 'nest-app';

export interface ChildRun {
  readonly exitCode: number;
  readonly output: string;
}

// Vitest marks its own processes with VITEST* variables, and colors would split the
// output the tests search, so a nested run starts without them.
function childEnvironment(overrides: Record<string, string>): NodeJS.ProcessEnv {
  const environment: NodeJS.ProcessEnv = { ...process.env };
  for (const key of Object.keys(environment)) {
    if (key.startsWith('VITEST') || key === 'FORCE_COLOR' || key === 'NODE_V8_COVERAGE') {
      delete environment[key];
    }
  }
  return { ...environment, NO_COLOR: '1', ...overrides };
}

export function fixtureDirectory(fixture: Fixture): string {
  return path.join(repoRoot, 'test/fixtures', fixture);
}

export function runNode(fixture: Fixture, args: readonly string[], env: Record<string, string> = {}): Promise<ChildRun> {
  return new Promise((resolve) => {
    execFile(
      process.execPath,
      args,
      { cwd: fixtureDirectory(fixture), env: childEnvironment(env), maxBuffer: 16 * 1024 * 1024 },
      (error, stdout, stderr) => {
        const exitCode = error === null ? 0 : typeof error.code === 'number' ? error.code : 1;
        resolve({ exitCode, output: `${stdout}${stderr}` });
      },
    );
  });
}

export function runVitest(fixture: Fixture, args: readonly string[], env: Record<string, string> = {}): Promise<ChildRun> {
  return runNode(fixture, [vitestBin, ...args], env);
}

/** Creates a temporary directory and returns it with a function that removes it. */
export function createWorkDirectory(): { directory: string; remove: () => void } {
  const directory = mkdtempSync(path.join(tmpdir(), 'routecov-integration-'));
  return { directory, remove: () => rmSync(directory, { recursive: true, force: true }) };
}

export function routeReportPath(reportsDirectory: string): string {
  return path.join(reportsDirectory, 'routecov.json');
}

export function hasRouteReport(reportsDirectory: string): boolean {
  return existsSync(routeReportPath(reportsDirectory));
}

/** Reads routecov.json and checks it against the report schema. */
export function readRouteReport(reportsDirectory: string): Record<string, unknown> {
  const report = JSON.parse(readFileSync(routeReportPath(reportsDirectory), 'utf8')) as Record<string, unknown>;
  assertValidReport(report);
  return report;
}

export function readSourceReport(reportsDirectory: string): string {
  return readFileSync(path.join(reportsDirectory, 'coverage-final.json'), 'utf8');
}

/** The route data in a report, without the run metadata. */
export function routeData(report: Record<string, unknown>): Record<string, unknown> {
  const { run, ...data } = report;
  return run === undefined ? report : data;
}
