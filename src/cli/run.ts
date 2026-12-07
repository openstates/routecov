import { readFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { ConfigError } from '../config/validate.js';
import { CliError, DEFAULT_REPORT_FILE, updateBaseline } from './baseline.js';

const USAGE = `Usage: routecov <command>

Commands:
  baseline update [--report <file>]  Write the baseline file from a full run's route report
                                     (default report: ${DEFAULT_REPORT_FILE})

Options:
  -h, --help                         Print this help
  -v, --version                      Print the routecov version
`;

export interface CliOutput {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

export interface CliOptions {
  /** The project root; defaults to the current working directory. */
  readonly cwd?: string;
}

function readPackageVersion(): string {
  // Resolves to the package root from both src/cli/ and dist/cli/.
  const packageJsonUrl = new URL('../../package.json', import.meta.url);
  const packageJson = JSON.parse(readFileSync(packageJsonUrl, 'utf8')) as { version: string };
  return packageJson.version;
}

async function runBaselineUpdate(args: readonly string[], output: CliOutput, cwd: string): Promise<number> {
  let report: string | undefined;
  try {
    ({ values: { report } } = parseArgs({ args: [...args], options: { report: { type: 'string' } } }));
  } catch (error) {
    output.stderr(`${(error as Error).message}\n\n${USAGE}`);
    return 1;
  }
  try {
    output.stdout(`${await updateBaseline({ cwd, report })}\n`);
    return 0;
  } catch (error) {
    if (error instanceof CliError || error instanceof ConfigError) {
      output.stderr(`${error.message}\n`);
      return 1;
    }
    throw error;
  }
}

/** Runs the routecov CLI and returns the process exit code. */
export async function runCli(args: readonly string[], output: CliOutput, options: CliOptions = {}): Promise<number> {
  const [command, subcommand, ...rest] = args;
  if (command === '--help' || command === '-h') {
    output.stdout(USAGE);
    return 0;
  }
  if (command === '--version' || command === '-v') {
    output.stdout(`${readPackageVersion()}\n`);
    return 0;
  }
  if (command === 'baseline' && subcommand === 'update') {
    return runBaselineUpdate(rest, output, options.cwd ?? process.cwd());
  }
  if (command === undefined) {
    output.stderr(USAGE);
    return 1;
  }
  const unknown = command === 'baseline' ? args.slice(0, 2).join(' ') : command;
  output.stderr(`Unknown command: ${unknown}\n\n${USAGE}`);
  return 1;
}
