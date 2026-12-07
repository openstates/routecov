import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { loadConfig } from '../../src/config/load.js';
import { ConfigError } from '../../src/config/validate.js';

const ROUTECOV_SOURCE = fileURLToPath(new URL('../../src/index.ts', import.meta.url));

let root: string;

function write(file: string, content: string): void {
  writeFileSync(path.join(root, file), content);
}

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'routecov-config-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('loadConfig', () => {
  it('returns the default configuration when the project has no configuration file', async () => {
    const loaded = await loadConfig(root);

    expect(loaded.file).toBeNull();
    expect(loaded.config.exempt).toEqual([]);
  });

  it('loads a TypeScript configuration that imports another TypeScript module without an extension', async () => {
    write('policy.ts', "export enum Reason { Probe = 'probed by the load balancer' }\nexport const HEALTH: string = 'GET /health';\n");
    write(
      'routecov.config.ts',
      `import { defineConfig } from ${JSON.stringify(ROUTECOV_SOURCE)};\n` +
        "import { HEALTH, Reason } from './policy';\n\n" +
        'export default defineConfig({ exempt: [{ route: HEALTH, reason: Reason.Probe }] });\n',
    );

    const loaded = await loadConfig(root);

    expect(loaded.file).toBe('routecov.config.ts');
    expect(loaded.config.exempt).toMatchObject([
      { entry: 'exempt[0] (route "GET /health")', reason: 'probed by the load balancer' },
    ]);
  });

  it('loads a JavaScript configuration', async () => {
    write('routecov.config.js', "export default { labels: [{ name: 'admin', route: '* /admin/**' }] };\n");

    const loaded = await loadConfig(root);

    expect(loaded.file).toBe('routecov.config.js');
    expect(loaded.config.labels).toMatchObject([{ name: 'admin' }]);
  });

  it('loads a .mts configuration', async () => {
    write('routecov.config.mts', 'export default { summaryLimit: 3 satisfies number };\n');

    expect((await loadConfig(root)).config.summaryLimit).toBe(3);
  });

  it('fails when the configuration is invalid, naming the file and the entry', async () => {
    write('routecov.config.mjs', "export default { exempt: [{ route: 'GET /health', reason: '' }] };\n");

    await expect(loadConfig(root)).rejects.toThrow(
      'routecov: routecov.config.mjs is not a valid configuration:\n' +
        '- exempt[0] (route "GET /health"): reason must be a non-empty string',
    );
  });

  it('fails when the project root has more than one configuration file', async () => {
    write('routecov.config.ts', 'export default {};\n');
    write('routecov.config.js', 'export default {};\n');

    await expect(loadConfig(root)).rejects.toThrow(
      'routecov: the project root has routecov.config.ts and routecov.config.js. Keep only one configuration file.',
    );
  });

  it('fails when the configuration has no default export', async () => {
    write('routecov.config.js', 'export const config = {};\n');

    await expect(loadConfig(root)).rejects.toThrow(
      'routecov: routecov.config.js has no default export. Export the configuration with export default defineConfig({ ... }).',
    );
  });

  it('fails with the cause when the file cannot be loaded', async () => {
    write('routecov.config.ts', "import { missing } from './does-not-exist';\nexport default { missing };\n");

    const error: unknown = await loadConfig(root).catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ConfigError);
    expect((error as Error).message).toMatch(/^routecov: routecov\.config\.ts could not be loaded: .*does-not-exist/);
    expect((error as Error).cause).toBeInstanceOf(Error);
  });
});
