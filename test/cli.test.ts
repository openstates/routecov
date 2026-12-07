import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { runCli, type CliOutput } from '../src/cli/run.js';
import { readBaseline } from '../src/policy/baseline.js';
import { assertValidReport } from './support/report-schema.js';

const FULL_RUN_REPORT = fileURLToPath(new URL('fixtures/reports/full-run.json', import.meta.url));
const PARTIAL_RUN_REPORT = fileURLToPath(new URL('fixtures/reports/partial-run.json', import.meta.url));

// The routes in the full-run fixture report that are neither exercised nor exempt.
const FIXTURE_GAPS = [
  { app: 'admin', method: 'GET', template: '/admin/reports' },
  { app: 'api', method: 'POST', template: '/users' },
  { app: 'api', method: 'DELETE', template: '/users/{id}' },
];

function captureOutput(): { output: CliOutput; captured: { stdout: string; stderr: string } } {
  const captured = { stdout: '', stderr: '' };
  const output: CliOutput = {
    stdout: (text) => {
      captured.stdout += text;
    },
    stderr: (text) => {
      captured.stderr += text;
    },
  };
  return { output, captured };
}

describe('runCli', () => {
  it('prints the package version', async () => {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const { output, captured } = captureOutput();

    expect(await runCli(['--version'], output)).toBe(0);
    expect(captured.stdout).toBe(`${version}\n`);
  });

  it('prints usage for --help', async () => {
    const { output, captured } = captureOutput();

    expect(await runCli(['--help'], output)).toBe(0);
    expect(captured.stdout).toContain('Usage: routecov');
    expect(captured.stdout).toContain('baseline update');
    expect(captured.stderr).toBe('');
  });

  it('prints usage to stderr and fails without a command', async () => {
    const { output, captured } = captureOutput();

    expect(await runCli([], output)).toBe(1);
    expect(captured.stderr).toContain('Usage: routecov');
  });

  it('names an unknown command and fails', async () => {
    const { output, captured } = captureOutput();

    expect(await runCli(['frobnicate'], output)).toBe(1);
    expect(captured.stderr).toContain('Unknown command: frobnicate');
  });

  it('names an unknown baseline subcommand and fails', async () => {
    const { output, captured } = captureOutput();

    expect(await runCli(['baseline', 'remove'], output)).toBe(1);
    expect(captured.stderr).toContain('Unknown command: baseline remove');
  });
});

describe('routecov baseline update', () => {
  let root: string;

  function write(file: string, content: string): void {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    writeFileSync(path.join(root, file), content);
  }

  function placeReport(source: string, file = 'coverage/routecov.json'): void {
    mkdirSync(path.dirname(path.join(root, file)), { recursive: true });
    copyFileSync(source, path.join(root, file));
  }

  function read(file: string): string {
    return readFileSync(path.join(root, file), 'utf8');
  }

  async function run(...args: string[]): Promise<{ exitCode: number; stdout: string; stderr: string }> {
    const { output, captured } = captureOutput();
    const exitCode = await runCli(['baseline', 'update', ...args], output, { cwd: root });
    return { exitCode, ...captured };
  }

  beforeEach(() => {
    root = mkdtempSync(path.join(tmpdir(), 'routecov-cli-'));
  });

  afterEach(() => {
    rmSync(root, { recursive: true, force: true });
  });

  it('uses fixture reports that match the report schema', () => {
    assertValidReport(JSON.parse(readFileSync(FULL_RUN_REPORT, 'utf8')));
    assertValidReport(JSON.parse(readFileSync(PARTIAL_RUN_REPORT, 'utf8')));
  });

  it('writes every route that is neither exercised nor exempt from a full run report', async () => {
    placeReport(FULL_RUN_REPORT);

    const result = await run();

    expect(result).toEqual({ exitCode: 0, stdout: 'routecov: wrote 3 routes to routecov.baseline.json.\n', stderr: '' });
    expect(JSON.parse(read('routecov.baseline.json'))).toEqual({ schemaVersion: 1, routes: FIXTURE_GAPS });
    expect(await readBaseline(root, 'routecov.baseline.json')).toEqual({
      status: 'loaded',
      file: 'routecov.baseline.json',
      routes: FIXTURE_GAPS,
    });
  });

  it('replaces an existing baseline file', async () => {
    placeReport(FULL_RUN_REPORT);
    write('routecov.baseline.json', '{ "schemaVersion": 1, "routes": [{ "app": "api", "method": "GET", "template": "/old" }] }\n');

    expect((await run()).exitCode).toBe(0);
    expect(JSON.parse(read('routecov.baseline.json')).routes).toEqual(FIXTURE_GAPS);
  });

  it('refuses a partial run report and leaves the baseline file unchanged', async () => {
    placeReport(PARTIAL_RUN_REPORT);
    const existing = '{ "schemaVersion": 1, "routes": [] }\n';
    write('routecov.baseline.json', existing);

    const result = await run();

    expect(result.exitCode).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe(
      'routecov: coverage/routecov.json comes from a partial run, so routecov.baseline.json was not changed. ' +
        'Routes covered by tests that did not run would be listed as gaps. Run every test file with coverage, ' +
        'then run routecov baseline update again.\n',
    );
    expect(read('routecov.baseline.json')).toBe(existing);
  });

  it('writes the baseline file named in the configuration', async () => {
    placeReport(FULL_RUN_REPORT);
    write('routecov.config.mjs', "export default { baseline: { file: 'route-gaps.json' } };\n");

    const result = await run();

    expect(result.stdout).toBe('routecov: wrote 3 routes to route-gaps.json.\n');
    expect(JSON.parse(read('route-gaps.json')).routes).toEqual(FIXTURE_GAPS);
  });

  it('reads the report given with --report', async () => {
    placeReport(FULL_RUN_REPORT, 'reports/routes.json');

    expect((await run('--report', 'reports/routes.json')).exitCode).toBe(0);
    expect(JSON.parse(read('routecov.baseline.json')).routes).toEqual(FIXTURE_GAPS);
  });

  it('explains how to produce a report when there is none', async () => {
    const result = await run();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toBe(
      'routecov: there is no route report at coverage/routecov.json. Run vitest run --coverage first, ' +
        "or pass the report's path with --report.\n",
    );
  });

  it('rejects a file that is not a route report', async () => {
    write('coverage/routecov.json', '{ "schemaVersion": 1, "run": { "full": true }, "routes": [{ "app": "api" }] }\n');

    const result = await run();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toMatch(/^routecov: coverage\/routecov\.json is not a routecov report: routes\[0\]\.method /);
  });

  it('reports an invalid configuration without writing the baseline', async () => {
    placeReport(FULL_RUN_REPORT);
    write('routecov.config.mjs', 'export default { summaryLimit: -1 };\n');

    const result = await run();

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain('is not a valid configuration');
  });

  it('rejects unknown options', async () => {
    const result = await run('--out', 'baseline.json');

    expect(result.exitCode).toBe(1);
    expect(result.stderr).toContain("Unknown option '--out'");
  });
});
