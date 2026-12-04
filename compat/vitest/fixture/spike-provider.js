// Minimal coverage provider for verifying design D1-D3 and D8 against real Vitest runs.
// It wraps @vitest/coverage-v8 the way routecov's provider in src/vitest does, and logs
// what Vitest passes it to the file named by SPIKE_LOG, so the Vitest behavior the design
// relies on stays checked independently of routecov's implementation.
import { appendFileSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import v8Module from '@vitest/coverage-v8';

const RECORDER = Symbol.for('routecov.recorder');
const nativeImport = createRequire(import.meta.url)('./native-import.cjs');

function log(event, data) {
  if (process.env.SPIKE_LOG) {
    appendFileSync(process.env.SPIKE_LOG, `${JSON.stringify({ event, pid: process.pid, ...data })}\n`);
  }
}

async function tryLoad(label, load) {
  try {
    const loaded = await load();
    return { label, ok: true, value: loaded?.default ?? null };
  } catch (error) {
    return { label, ok: false, error: String(error?.message ?? error).split('\n')[0] };
  }
}

async function loadConfigWithEachStrategy(ctx) {
  const configFile = process.env.SPIKE_CONFIG_FILE;
  if (!configFile) {
    return;
  }
  const configPath = path.resolve(ctx.config.root, configFile);
  if (!existsSync(configPath)) {
    log('configLoad', { configFile, found: false });
    return;
  }
  const results = [
    await tryLoad('vitest.import', () => ctx.import(configPath)),
    await tryLoad('vite.runnerImport', async () => {
      const { runnerImport } = await import('vite');
      return (await runnerImport(configPath, { configFile: false })).module;
    }),
    await tryLoad('native import', () => nativeImport(pathToFileURL(configPath).href)),
  ];
  log('configLoad', { configFile, found: true, results });
}

function writeRoutes(reportsDirectory, routes) {
  mkdirSync(reportsDirectory, { recursive: true });
  writeFileSync(path.join(reportsDirectory, 'routes.json'), JSON.stringify(routes, null, 2));
}

function relativeFiles(ctx, files) {
  return files.map((file) => path.relative(ctx.config.root, file)).sort();
}

function createProvider(base) {
  const routesBySuite = new Map();
  let ctx;
  // What onTestRunStart saw. It travels inside the generateCoverage result because a
  // --merge-reports run does not call onTestRunStart on the provider.
  let runShape = null;

  const provider = {
    name: 'routecov-spike+v8',
    async initialize(vitest) {
      ctx = vitest;
      await base.initialize(vitest);
      await loadConfigWithEachStrategy(vitest);
    },
    resolveOptions: () => base.resolveOptions(),
    async clean(clean) {
      routesBySuite.clear();
      await base.clean(clean);
    },
    onAfterSuiteRun(meta) {
      const { coverage, ...rest } = meta;
      const key = JSON.stringify([rest.projectName ?? '', rest.environment, rest.testFiles]);
      routesBySuite.set(key, coverage.routes);
      log('onAfterSuiteRun', {
        projectName: rest.projectName,
        testFiles: relativeFiles(ctx, rest.testFiles),
        baseType: typeof coverage.base,
        routes: coverage.routes,
      });
      if (coverage.base !== undefined) {
        return base.onAfterSuiteRun({ ...rest, coverage: coverage.base });
      }
    },
    async onTestRunStart(specifications) {
      const allSpecifications = await ctx.globTestSpecifications();
      runShape = {
        running: relativeFiles(ctx, specifications.map((spec) => spec.moduleId)),
        all: relativeFiles(ctx, allSpecifications.map((spec) => spec.moduleId)),
        testNamePattern: ctx.config.testNamePattern ? String(ctx.config.testNamePattern) : null,
        shard: ctx.config.shard ?? null,
      };
      log('onTestRunStart', runShape);
      return base.onTestRunStart?.(specifications);
    },
    onTestFailure: () => base.onTestFailure?.(),
    async generateCoverage(reportContext) {
      const baseResult = await base.generateCoverage(reportContext);
      log('generateCoverage', { allTestsRun: reportContext.allTestsRun ?? null });
      return { routecov: 1, base: baseResult, routes: [...routesBySuite.values()].flat(), runShape };
    },
    async reportCoverage(coverage, reportContext) {
      log('reportCoverage', { hasRoutecovKey: coverage?.routecov === 1 });
      await base.reportCoverage(coverage?.base, reportContext);
      writeRoutes(ctx.config.coverage.reportsDirectory, coverage?.routes ?? []);
    },
    async mergeReports(coverages) {
      log('mergeReports', {
        count: coverages.length,
        allWrapped: coverages.every((coverage) => coverage?.routecov === 1),
        routes: coverages.flatMap((coverage) => coverage.routes),
        runShapes: coverages.map((coverage) => coverage.runShape),
      });
      await base.mergeReports(coverages.map((coverage) => coverage.base));
      writeRoutes(ctx.config.coverage.reportsDirectory, coverages.flatMap((coverage) => coverage.routes));
    },
  };

  for (const optional of ['onFileTransform', 'requiresTransform', 'getModuleCacheData', 'restoreModuleCacheData', 'onEnabled']) {
    if (typeof base[optional] === 'function') {
      provider[optional] = (...args) => base[optional](...args);
    }
  }
  return provider;
}

// The V8 module keeps its inspector session on `this`, so its hooks are called as methods.
export default {
  async startCoverage(options) {
    globalThis[RECORDER] ??= { hits: [] };
    return v8Module.startCoverage(options);
  },
  async takeCoverage(options) {
    const base = await v8Module.takeCoverage(options);
    const routes = globalThis[RECORDER]?.hits.splice(0) ?? [];
    return { routecov: 1, base, routes };
  },
  stopCoverage(options) {
    return v8Module.stopCoverage(options);
  },
  async getProvider() {
    return createProvider(await v8Module.getProvider());
  },
};
