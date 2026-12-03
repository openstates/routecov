import { readFileSync } from 'node:fs';

const USAGE = `Usage: routecov [--help | --version]
`;

export interface CliOutput {
  stdout: (text: string) => void;
  stderr: (text: string) => void;
}

function readPackageVersion(): string {
  // Resolves to the package root from both src/cli/ and dist/cli/.
  const packageJsonUrl = new URL('../../package.json', import.meta.url);
  const packageJson = JSON.parse(readFileSync(packageJsonUrl, 'utf8')) as { version: string };
  return packageJson.version;
}

/** Runs the routecov CLI and returns the process exit code. */
export function runCli(args: readonly string[], output: CliOutput): number {
  const [command] = args;
  if (command === '--help' || command === '-h') {
    output.stdout(USAGE);
    return 0;
  }
  if (command === '--version' || command === '-v') {
    output.stdout(`${readPackageVersion()}\n`);
    return 0;
  }
  if (command === undefined) {
    output.stderr(USAGE);
    return 1;
  }
  output.stderr(`Unknown command: ${command}\n\n${USAGE}`);
  return 1;
}
