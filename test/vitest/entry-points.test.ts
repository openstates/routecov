import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import type { CoverageProvider, Vitest } from 'vitest/node';
import { assertSupportedConfig } from '../../src/vitest/config-guards.js';
import { createCoverageModule } from '../../src/vitest/coverage-module.js';
import routecovIstanbul from '../../src/vitest/istanbul.js';
import routecovV8 from '../../src/vitest/v8.js';

const packageVersion = (JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string })
  .version;
const vitestVersion = (
  JSON.parse(readFileSync(new URL('../../node_modules/vitest/package.json', import.meta.url), 'utf8')) as {
    version: string;
  }
).version;

interface ProjectOptions {
  readonly name?: string;
  readonly browser?: boolean;
  readonly viteModuleRunner?: boolean;
}

function vitestWithProjects(...projects: ProjectOptions[]): Vitest {
  const configs = projects.map(({ name = '', browser = false, viteModuleRunner }) => ({
    name,
    config: { browser: { enabled: browser }, experimental: { viteModuleRunner } },
  }));
  return { config: { experimental: {} }, projects: configs } as unknown as Vitest;
}

describe('routecov/vitest/v8 and routecov/vitest/istanbul', () => {
  it('wrap the installed V8 provider', async () => {
    const provider = (await routecovV8.getProvider()) as CoverageProvider;

    expect(provider.name).toBe('routecov+v8');
    expect(provider.version).toBe(`${vitestVersion}+routecov.${packageVersion}`);
    expect(provider.onFileTransform).toBeUndefined();
  });

  it('wrap the installed Istanbul provider, including its transform hooks', async () => {
    const provider = (await routecovIstanbul.getProvider()) as CoverageProvider;

    expect(provider.name).toBe('routecov+istanbul');
    expect(provider.version).toBe(`${vitestVersion}+routecov.${packageVersion}`);
    expect(provider.onFileTransform).toBeTypeOf('function');
    expect(provider.requiresTransform).toBeTypeOf('function');
  });

  it('fail with the package and Vitest version to install when the base provider is missing', async () => {
    const packageName = '@routecov-test/missing-provider';
    const coverageModule = createCoverageModule({
      baseName: 'v8',
      packageName,
      importPackage: () => import(packageName),
    });

    await expect(coverageModule.getProvider()).rejects.toThrow(
      `routecov: routecov/vitest/v8 needs ${packageName}, which is not installed. ` +
        `Install ${packageName}@${vitestVersion} to match the installed Vitest version.`,
    );
    await expect(coverageModule.startCoverage({ isolate: true, autoAttachSubprocess: false, reportsDirectory: '' }))
      .rejects.toThrow(`needs ${packageName}`);
  });

  it('pass through an error for a missing dependency of the base provider', async () => {
    const dependencyMissing = Object.assign(
      new Error("Cannot find package 'magicast' imported from /project/node_modules/@vitest/coverage-v8/dist/provider.js"),
      { code: 'ERR_MODULE_NOT_FOUND' },
    );
    const coverageModule = createCoverageModule({
      baseName: 'v8',
      packageName: '@vitest/coverage-v8',
      importPackage: () => Promise.reject(dependencyMissing),
    });

    await expect(coverageModule.getProvider()).rejects.toBe(dependencyMissing);
  });

  it('reject V8 coverage when a project uses browser mode', async () => {
    const provider = (await routecovV8.getProvider()) as CoverageProvider;

    await expect(provider.initialize(vitestWithProjects({ name: 'unit' }, { name: 'ui', browser: true }))).rejects.toThrow(
      'routecov: project "ui" uses Vitest browser mode, which routecov does not support because it records ' +
        'requests in Node.js test workers. Run browser-mode projects in a separate Vitest run.',
    );
  });

  it('reject Istanbul coverage when the Vite module runner is turned off', async () => {
    const provider = (await routecovIstanbul.getProvider()) as CoverageProvider;

    await expect(provider.initialize(vitestWithProjects({ viteModuleRunner: false }))).rejects.toThrow(
      'routecov: the Istanbul coverage provider is not compatible with "experimental.viteModuleRunner: false". ' +
        'Enable "viteModuleRunner" or use routecov/vitest/v8.',
    );
  });

  it('accept V8 coverage when the Vite module runner is turned off, and Istanbul when it is on', () => {
    expect(() => assertSupportedConfig(vitestWithProjects({ viteModuleRunner: false }), 'v8')).not.toThrow();
    expect(() => assertSupportedConfig(vitestWithProjects({ viteModuleRunner: true }), 'istanbul')).not.toThrow();
  });
});
