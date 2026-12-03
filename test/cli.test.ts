import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { runCli, type CliOutput } from '../src/cli/run.js';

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
  it('prints the package version', () => {
    const { version } = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
    const { output, captured } = captureOutput();

    expect(runCli(['--version'], output)).toBe(0);
    expect(captured.stdout).toBe(`${version}\n`);
  });

  it('prints usage for --help', () => {
    const { output, captured } = captureOutput();

    expect(runCli(['--help'], output)).toBe(0);
    expect(captured.stdout).toContain('Usage: routecov');
    expect(captured.stderr).toBe('');
  });

  it('prints usage to stderr and fails without a command', () => {
    const { output, captured } = captureOutput();

    expect(runCli([], output)).toBe(1);
    expect(captured.stderr).toContain('Usage: routecov');
  });

  it('names an unknown command and fails', () => {
    const { output, captured } = captureOutput();

    expect(runCli(['frobnicate'], output)).toBe(1);
    expect(captured.stderr).toContain('Unknown command: frobnicate');
  });
});
