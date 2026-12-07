// Checks the packed tarball the way consumers receive it: every export and bin target is
// packed, each entry point loads with require() and import() on the running Node
// version, the report schema loads, the bin runs, and the type declarations resolve on
// TypeScript 4.7 with moduleResolution "node" and on current TypeScript with "node16" and
// "bundler".
import { execFileSync } from 'node:child_process';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repoRoot = fileURLToPath(new URL('..', import.meta.url));
const consumerFixture = path.join(repoRoot, 'test/fixtures/consumer');
const packageJson = JSON.parse(readFileSync(path.join(repoRoot, 'package.json'), 'utf8'));
const require = createRequire(import.meta.url);

const TYPE_CHECKS = [
  { label: 'TypeScript 4.7, moduleResolution node', tsc: 'typescript-4.7/bin/tsc', project: 'tsconfig.ts47-node.json' },
  { label: 'current TypeScript, moduleResolution node16', tsc: 'typescript/bin/tsc', project: 'tsconfig.node16.json' },
  { label: 'current TypeScript, moduleResolution bundler', tsc: 'typescript/bin/tsc', project: 'tsconfig.bundler.json' },
];

function run(command, args, cwd) {
  return execFileSync(command, args, { cwd, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
}

// Code entry points; data exports such as the report schema are plain file paths.
function entrySpecifiers() {
  return Object.entries(packageJson.exports)
    .filter(([subpath, target]) => subpath !== './package.json' && typeof target !== 'string')
    .map(([subpath]) => (subpath === '.' ? 'routecov' : `routecov/${subpath.slice(2)}`));
}

function expectedPackedFiles() {
  const exportTargets = Object.entries(packageJson.exports)
    .filter(([subpath]) => subpath !== './package.json')
    .flatMap(([, target]) => (typeof target === 'string' ? [target] : [target.types, target.default]));
  return [...exportTargets, ...Object.values(packageJson.bin)].map((file) => file.replace(/^\.\//, ''));
}

function packTarball(destination) {
  run('npm', ['run', 'build'], repoRoot);
  const [result] = JSON.parse(run('npm', ['pack', '--json', '--ignore-scripts', '--pack-destination', destination], repoRoot));
  return { tarball: path.join(destination, result.filename), packedFiles: result.files.map((file) => file.path) };
}

function checkPackedFiles(packedFiles) {
  const missing = expectedPackedFiles().filter((file) => !packedFiles.includes(file));
  if (missing.length > 0) {
    throw new Error(`Tarball is missing export or bin targets: ${missing.join(', ')}`);
  }
  console.log(`ok - tarball contains all ${expectedPackedFiles().length} export and bin targets`);
}

// Peer dependencies that an entry point imports when it loads, as routecov/nestjs imports
// NestJS. A consumer installs them beside routecov, so the repository's copies are linked
// in; their own dependencies resolve from the repository.
const LOAD_TIME_PEERS = ['@nestjs/common', '@nestjs/core'];

function linkLoadTimePeers(modulesDirectory) {
  for (const name of LOAD_TIME_PEERS) {
    const link = path.join(modulesDirectory, name);
    mkdirSync(path.dirname(link), { recursive: true });
    symlinkSync(path.join(repoRoot, 'node_modules', name), link, 'dir');
  }
}

function installConsumer(tarball, workDirectory) {
  const consumerDirectory = path.join(workDirectory, 'consumer');
  const modulesDirectory = path.join(consumerDirectory, 'node_modules');
  cpSync(consumerFixture, consumerDirectory, { recursive: true });
  mkdirSync(modulesDirectory);
  run('tar', ['-xzf', tarball, '-C', modulesDirectory]);
  renameSync(path.join(modulesDirectory, 'package'), path.join(modulesDirectory, 'routecov'));
  linkLoadTimePeers(modulesDirectory);
  return consumerDirectory;
}

function checkRuntimeLoading(consumerDirectory) {
  const specifiers = JSON.stringify(entrySpecifiers());
  writeFileSync(path.join(consumerDirectory, 'load.cjs'), `for (const id of ${specifiers}) require(id);\n`);
  writeFileSync(path.join(consumerDirectory, 'load.mjs'), `for (const id of ${specifiers}) await import(id);\n`);
  run(process.execPath, ['load.cjs'], consumerDirectory);
  console.log(`ok - require() loads every entry point on Node ${process.version}`);
  run(process.execPath, ['load.mjs'], consumerDirectory);
  console.log(`ok - import() loads every entry point on Node ${process.version}`);
}

function checkSchemaExport(consumerDirectory) {
  const script = "const schema = require('routecov/report.schema.json'); process.exit(schema.properties.schemaVersion.const === 1 ? 0 : 1);";
  run(process.execPath, ['-e', script], consumerDirectory);
  console.log('ok - require() loads the report schema from routecov/report.schema.json');
}

function checkBin(consumerDirectory) {
  const binPath = path.join(consumerDirectory, 'node_modules/routecov', packageJson.bin.routecov);
  const version = run(process.execPath, [binPath, '--version'], consumerDirectory).trim();
  if (version !== packageJson.version) {
    throw new Error(`routecov --version printed "${version}", expected "${packageJson.version}"`);
  }
  console.log('ok - routecov bin runs');
}

function checkTypes(consumerDirectory) {
  for (const { label, tsc, project } of TYPE_CHECKS) {
    run(process.execPath, [require.resolve(tsc), '-p', project], consumerDirectory);
    console.log(`ok - declarations type-check: ${label}`);
  }
}

const workDirectory = mkdtempSync(path.join(tmpdir(), 'routecov-package-'));
try {
  const { tarball, packedFiles } = packTarball(workDirectory);
  checkPackedFiles(packedFiles);
  const consumerDirectory = installConsumer(tarball, workDirectory);
  checkRuntimeLoading(consumerDirectory);
  checkSchemaExport(consumerDirectory);
  checkBin(consumerDirectory);
  checkTypes(consumerDirectory);
} catch (error) {
  console.error(error.stdout ?? '', error.stderr ?? '');
  throw error;
} finally {
  rmSync(workDirectory, { recursive: true, force: true });
}
