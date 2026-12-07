// Finds and loads `routecov.config.{ts,mts,js,mjs}` in the project root (design D7).
// Vite's `runnerImport` compiles TypeScript with Vite's built-in transform and ignores the
// project's Vite config, so a TypeScript configuration loads even when the project
// replaces that transform with its own plugin. Vite is imported only when a file exists.
import { existsSync } from 'node:fs';
import path from 'node:path';
import { isMissingPackage } from '../core/modules.js';
import { ConfigError, defaultConfig, resolveConfig, type ResolvedConfig } from './validate.js';

export const CONFIG_FILES = ['routecov.config.ts', 'routecov.config.mts', 'routecov.config.js', 'routecov.config.mjs'];

export interface LoadedConfig {
  /** The configuration file's name in the project root, or `null` when there is none. */
  readonly file: string | null;
  readonly config: ResolvedConfig;
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

async function importVite(file: string): Promise<typeof import('vite')> {
  try {
    return await import('vite');
  } catch (error) {
    if (isMissingPackage(error, 'vite')) {
      throw new ConfigError(
        `routecov: loading ${file} needs the vite package, which Vitest depends on. Add vite to the project's devDependencies.`,
        { cause: error },
      );
    }
    throw error;
  }
}

async function importConfigModule(root: string, file: string): Promise<Record<string, unknown>> {
  const { runnerImport } = await importVite(file);
  try {
    const { module } = await runnerImport<Record<string, unknown>>(path.join(root, file), { configFile: false });
    return module;
  } catch (error) {
    throw new ConfigError(`routecov: ${file} could not be loaded: ${messageOf(error)}`, { cause: error });
  }
}

/**
 * Loads and validates the project's configuration file, or returns the default
 * configuration when there is none. Throws `ConfigError` when the file cannot be loaded or
 * is invalid, or when the root has more than one configuration file.
 */
export async function loadConfig(root: string): Promise<LoadedConfig> {
  const found = CONFIG_FILES.filter((file) => existsSync(path.join(root, file)));
  if (found.length > 1) {
    throw new ConfigError(`routecov: the project root has ${found.join(' and ')}. Keep only one configuration file.`);
  }
  const [file] = found;
  if (file === undefined) {
    return { file: null, config: defaultConfig() };
  }
  const module = await importConfigModule(root, file);
  if (module.default === undefined) {
    throw new ConfigError(`routecov: ${file} has no default export. Export the configuration with export default defineConfig({ ... }).`);
  }
  return { file, config: resolveConfig(module.default, file) };
}
