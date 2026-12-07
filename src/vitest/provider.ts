// Main-process coverage provider (design D1, D2). It wraps the base V8 or Istanbul
// provider, passes every source coverage call through unchanged, and collects the route
// data that worker hooks send inside each coverage payload.
import type { CoverageProvider, ReportContext, TestSpecification, Vitest } from 'vitest/node';
import { loadConfig, type LoadedConfig } from '../config/load.js';
import { RunAggregator, type RunRouteData, type SuiteKey } from '../core/aggregator.js';
import { readBaseline } from '../policy/baseline.js';
import { buildRouteReport, type RouteReport } from '../report/report.js';
import { formatPolicyFailures, formatSummary } from '../report/summary.js';
import { assertSupportedConfig, type BaseName } from './config-guards.js';
import { ENVELOPE_VERSION, isEnvelope, readCoverageResult, type CoverageResult } from './payload.js';
import {
  formatEvaluationError,
  formatProblems,
  removeRouteReport,
  routeDataProblems,
  undiscoveredRouteProblems,
  writeRouteReport,
} from './route-report.js';
import { describeRunStart, isFullRun, type RunStart } from './run-shape.js';

type AfterSuiteRunMeta = Parameters<CoverageProvider['onAfterSuiteRun']>[0];

export interface WrapperOptions {
  readonly baseName: BaseName;
  readonly routecovVersion: string;
}

const MISSING_ROUTE_DATA =
  'routecov: a test worker sent coverage without route data. Set coverage.customProviderModule ' +
  'to a routecov entry point so every worker records routes.';

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Combines results through a new aggregator, so a merged report is built from the same
// per-suite data as an unsharded one.
function combineResults(results: readonly CoverageResult[]): { data: RunRouteData; problems: string[] } {
  const aggregator = new RunAggregator();
  const unreadable: string[] = [];
  for (const result of results) {
    try {
      aggregator.addSnapshot(result.routes);
    } catch (error) {
      unreadable.push(messageOf(error));
    }
  }
  const data = aggregator.summarize();
  const problems = [
    ...unreadable,
    ...routeDataProblems(aggregator.failures(), data.errors),
    ...undiscoveredRouteProblems(data),
  ];
  return { data, problems };
}

function suiteOf(meta: AfterSuiteRunMeta): SuiteKey {
  return { projectName: meta.projectName ?? '', environment: meta.environment, testFiles: meta.testFiles };
}

// Vitest uses `version` in transform cache keys, so it changes with either package.
function composeVersion(baseVersion: string | undefined, routecovVersion: string): string {
  return baseVersion === undefined ? `routecov.${routecovVersion}` : `${baseVersion}+routecov.${routecovVersion}`;
}

// Optional members are added only when the base has them, because Vitest changes
// behavior based on their presence, such as clearing its transform cache when
// `onFileTransform` exists.
function optionalDelegates(base: CoverageProvider): Partial<CoverageProvider> {
  const delegates: Partial<CoverageProvider> = {};
  if (base.onTestFailure) delegates.onTestFailure = base.onTestFailure.bind(base);
  if (base.onFileTransform) delegates.onFileTransform = base.onFileTransform.bind(base);
  if (base.requiresTransform) delegates.requiresTransform = base.requiresTransform.bind(base);
  if (base.getModuleCacheData) delegates.getModuleCacheData = base.getModuleCacheData.bind(base);
  if (base.restoreModuleCacheData) delegates.restoreModuleCacheData = base.restoreModuleCacheData.bind(base);
  if (base.onEnabled) delegates.onEnabled = base.onEnabled.bind(base);
  return delegates;
}

class RouteCoverage {
  readonly #base: CoverageProvider;
  readonly #baseName: BaseName;
  readonly #aggregator = new RunAggregator();
  #vitest: Vitest | undefined;
  #config: LoadedConfig | undefined;
  #runStart: RunStart | null = null;

  constructor(base: CoverageProvider, baseName: BaseName) {
    this.#base = base;
    this.#baseName = baseName;
  }

  async initialize(vitest: Vitest): Promise<void> {
    assertSupportedConfig(vitest, this.#baseName);
    this.#vitest = vitest;
    // Loaded before any test runs, so an invalid configuration fails the run at startup.
    this.#config = await loadConfig(vitest.config.root);
    await this.#base.initialize(vitest);
  }

  async clean(clean?: boolean): Promise<void> {
    this.#aggregator.clear();
    await this.#base.clean(clean);
  }

  onAfterSuiteRun(meta: AfterSuiteRunMeta): void | Promise<void> {
    const { coverage, ...suiteMeta } = meta;
    const basePayload = this.#receive(suiteOf(meta), coverage);
    if (basePayload === undefined) {
      return;
    }
    return this.#base.onAfterSuiteRun({ ...suiteMeta, coverage: basePayload });
  }

  async onTestRunStart(specifications: ReadonlyArray<TestSpecification>): Promise<void> {
    this.#runStart = await describeRunStart(this.#requireVitest(), specifications);
    await this.#base.onTestRunStart?.(specifications);
  }

  async generateCoverage(reportContext: ReportContext): Promise<CoverageResult> {
    const base: unknown = await this.#base.generateCoverage(reportContext);
    const run = this.#runStart && { ...this.#runStart, allTestsRun: reportContext.allTestsRun !== false };
    return { routecov: ENVELOPE_VERSION, base, routes: this.#aggregator.snapshot(), run };
  }

  async reportCoverage(coverage: unknown, reportContext: ReportContext): Promise<void> {
    const result = readCoverageResult(coverage);
    await this.#base.reportCoverage(result.base, reportContext);
    await this.#reportRoutes([result], false);
  }

  async mergeReports(coverages: unknown[]): Promise<void> {
    const results = coverages.map(readCoverageResult);
    await this.#base.mergeReports?.(results.map((result) => result.base));
    await this.#reportRoutes(results, true);
  }

  // Returns the base provider's part of a worker payload. Route data problems are stored
  // as suite failures instead of thrown, because Vitest does not await this call.
  #receive(suite: SuiteKey, coverage: unknown): unknown {
    if (!isEnvelope(coverage)) {
      this.#aggregator.addFailure(suite, MISSING_ROUTE_DATA);
      return coverage;
    }
    if (typeof coverage.error === 'string') {
      this.#aggregator.addFailure(suite, coverage.error);
      return coverage.base;
    }
    try {
      this.#aggregator.add(suite, coverage.routes);
    } catch (error) {
      this.#aggregator.addFailure(suite, messageOf(error));
    }
    return coverage.base;
  }

  // Runs after the base provider has reported. Writes routecov.json, prints the summary,
  // then fails the run for problems and policy failures the way Vitest's coverage
  // thresholds do: the error is printed and the exit code set. Source results are never
  // touched.
  async #reportRoutes(results: readonly CoverageResult[], merged: boolean): Promise<void> {
    const { data, problems } = combineResults(results);
    const { reportsDirectory } = this.#base.resolveOptions();
    await removeRouteReport(reportsDirectory);
    if (problems.length > 0) {
      this.#fail(formatProblems(problems));
      return;
    }
    const full = isFullRun(results.map((result) => result.run), merged);
    let report: RouteReport;
    try {
      report = await this.#buildReport(data, full);
    } catch (error) {
      this.#fail(formatEvaluationError(messageOf(error)));
      return;
    }
    await writeRouteReport(reportsDirectory, report);
    this.#requireVitest().logger.log(formatSummary(report, this.#requireConfig().config.summaryLimit));
    if (report.policies.failures.length > 0) {
      this.#fail(formatPolicyFailures(report.policies.failures));
    }
  }

  // The baseline is read only for a full run, the only kind the baseline policy checks.
  async #buildReport(data: RunRouteData, full: boolean): Promise<RouteReport> {
    const { file, config } = this.#requireConfig();
    const baseline =
      full && config.baseline !== null ? await readBaseline(this.#requireVitest().config.root, config.baseline.file) : null;
    return buildRouteReport({ data, config, full, configFile: file, baseline });
  }

  #fail(message: string): void {
    this.#requireVitest().logger.error(message);
    process.exitCode = 1;
  }

  #requireConfig(): LoadedConfig {
    if (this.#config === undefined) {
      throw new Error('routecov: the coverage provider was used before Vitest initialized it.');
    }
    return this.#config;
  }

  #requireVitest(): Vitest {
    if (this.#vitest === undefined) {
      throw new Error('routecov: the coverage provider was used before Vitest initialized it.');
    }
    return this.#vitest;
  }
}

export function wrapCoverageProvider(base: CoverageProvider, options: WrapperOptions): CoverageProvider {
  const routeCoverage = new RouteCoverage(base, options.baseName);
  return {
    name: `routecov+${options.baseName}`,
    version: composeVersion(base.version, options.routecovVersion),
    initialize: (vitest) => routeCoverage.initialize(vitest),
    // The base reports its own name as the provider. Vitest serializes these options for
    // the root project's workers, which would then load the base module directly and
    // skip routecov's worker hooks.
    resolveOptions: () => ({ ...base.resolveOptions(), provider: 'custom' }),
    clean: (clean) => routeCoverage.clean(clean),
    onAfterSuiteRun: (meta) => routeCoverage.onAfterSuiteRun(meta),
    onTestRunStart: (specifications) => routeCoverage.onTestRunStart(specifications),
    generateCoverage: (reportContext) => routeCoverage.generateCoverage(reportContext),
    reportCoverage: (coverage, reportContext) => routeCoverage.reportCoverage(coverage, reportContext),
    mergeReports: (coverages) => routeCoverage.mergeReports(coverages),
    ...optionalDelegates(base),
  };
}
