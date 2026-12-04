// Builds routecov's custom coverage provider module for one base provider package
// (design D1). The base package is imported on first use, not at module load, so the
// entry points load without Vitest installed and a missing base fails with a clear error.
// It is imported by name from routecov's own module; as an optional peer dependency it
// resolves to the project's installed copy.
import { createRequire } from 'node:module';
import type { CoverageProvider, CoverageProviderModule } from 'vitest/node';
import type { BaseName } from './config-guards.js';
import { wrapCoverageProvider } from './provider.js';
import { createWorkerHooks, type WorkerHooks } from './worker-hooks.js';

export interface BaseProviderPackage {
  readonly baseName: BaseName;
  readonly packageName: string;
  readonly importPackage: () => Promise<unknown>;
}

export interface CoverageModule extends WorkerHooks {
  getProvider(): Promise<CoverageProvider>;
}

const require = createRequire(import.meta.url);
const ROUTECOV_VERSION = (require('../../package.json') as { version: string }).version;

function installedVitestVersion(): string | undefined {
  try {
    return (require('vitest/package.json') as { version: string }).version;
  } catch {
    return undefined;
  }
}

// Matches Node's error for the package itself, not for a missing dependency of it, whose
// message names the base package only inside the importing file's path.
function isMissingPackage(error: unknown, packageName: string): boolean {
  const { code, message } = (error ?? {}) as { code?: unknown; message?: unknown };
  return code === 'ERR_MODULE_NOT_FOUND' && typeof message === 'string' && message.includes(`'${packageName}'`);
}

function missingPackageError({ baseName, packageName }: BaseProviderPackage, cause: unknown): Error {
  const vitestVersion = installedVitestVersion();
  const install =
    vitestVersion === undefined
      ? `Install the ${packageName} version that matches your Vitest version.`
      : `Install ${packageName}@${vitestVersion} to match the installed Vitest version.`;
  return new Error(`routecov: routecov/vitest/${baseName} needs ${packageName}, which is not installed. ${install}`, {
    cause,
  });
}

function isProviderModule(value: unknown): value is CoverageProviderModule {
  return typeof value === 'object' && value !== null && typeof (value as CoverageProviderModule).getProvider === 'function';
}

async function loadBaseModule(basePackage: BaseProviderPackage): Promise<CoverageProviderModule> {
  let imported: unknown;
  try {
    imported = await basePackage.importPackage();
  } catch (error) {
    throw isMissingPackage(error, basePackage.packageName) ? missingPackageError(basePackage, error) : error;
  }
  const baseModule = (imported as { default?: unknown } | null)?.default;
  if (!isProviderModule(baseModule)) {
    throw new Error(`routecov: ${basePackage.packageName} has no default export with getProvider().`);
  }
  return baseModule;
}

export function createCoverageModule(basePackage: BaseProviderPackage): CoverageModule {
  let loading: Promise<CoverageProviderModule> | undefined;
  const loadBase = (): Promise<CoverageProviderModule> => (loading ??= loadBaseModule(basePackage));
  return {
    ...createWorkerHooks(loadBase),
    async getProvider() {
      const base = await loadBase();
      return wrapCoverageProvider(await base.getProvider(), {
        baseName: basePackage.baseName,
        routecovVersion: ROUTECOV_VERSION,
      });
    },
  };
}
