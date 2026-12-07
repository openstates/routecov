// Checks that every example configuration in the configuration docs loads and passes
// validation through the same loader a coverage run uses.
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/load.js';
import { resolveConfig } from '../../src/config/validate.js';

const DOCS = ['docs/configuration.md', 'docs/baseline.md', 'docs/auth-and-cases.md'];
const ROUTECOV_IMPORT = "from 'routecov';";
const ROUTECOV_SOURCE = fileURLToPath(new URL('../../src/index.ts', import.meta.url));

function readDoc(doc: string): string {
  return readFileSync(new URL(`../../${doc}`, import.meta.url), 'utf8');
}

function exampleConfigs(markdown: string): string[] {
  return [...markdown.matchAll(/```ts\n([\s\S]*?)```/g)]
    .map(([, code = '']) => code)
    .filter((code) => code.includes('export default defineConfig('));
}

const roots: string[] = [];

afterEach(() => {
  roots.splice(0).forEach((root) => rmSync(root, { recursive: true, force: true }));
});

// Loads an example as a project's routecov.config.ts, with `routecov` resolved to this
// repository's sources.
async function loadExample(code: string) {
  const root = mkdtempSync(path.join(tmpdir(), 'routecov-docs-'));
  roots.push(root);
  expect(code).toContain(ROUTECOV_IMPORT);
  writeFileSync(path.join(root, 'routecov.config.ts'), code.replace(ROUTECOV_IMPORT, `from ${JSON.stringify(ROUTECOV_SOURCE)};`));
  return loadConfig(root);
}

describe.each(DOCS)('%s', (doc) => {
  const examples = exampleConfigs(readDoc(doc));

  it('has example configurations', () => {
    expect(examples.length).toBeGreaterThan(0);
  });

  it.each(examples.map((code, index) => [index, code] as const))('example %i passes validation', async (_, code) => {
    const loaded = await loadExample(code);

    expect(loaded.file).toBe('routecov.config.ts');
  });
});

it('shows the validation error a run prints for an exemption without a reason', () => {
  let message = '';
  try {
    resolveConfig({ exempt: [{ route: 'GET /health', reason: '' }] }, 'routecov.config.ts');
  } catch (error) {
    message = (error as Error).message;
  }

  expect(readDoc('docs/configuration.md')).toContain(`\`\`\`text\n${message}\n\`\`\``);
});
