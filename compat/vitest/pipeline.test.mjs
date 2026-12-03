// Verifies the Vitest behavior that routecov's design relies on (design.md Context, D1 to
// D3, D7 and D8). Each test runs the fixture project with fixture/spike-provider.js, a
// throwaway provider that wraps @vitest/coverage-v8 and logs what Vitest passes it.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { after, before, describe, it } from 'node:test';
import { fileURLToPath } from 'node:url';

const fixtureDirectory = fileURLToPath(new URL('./fixture/', import.meta.url));
const vitestBin = fileURLToPath(new URL('./node_modules/vitest/vitest.mjs', import.meta.url));
const workDirectory = mkdtempSync(path.join(tmpdir(), 'routecov-compat-vitest-'));
after(() => rmSync(workDirectory, { recursive: true, force: true }));

const ALL_TEST_FILES = ['test/integration/health.test.js', 'test/integration/users.test.js', 'test/unit/outcome.test.js'];
const INTEGRATION_TEST_FILES = ['test/integration/health.test.js', 'test/integration/users.test.js'];
const HITS_BY_TEST_FILE = {
  'test/integration/health.test.js': ['GET /health'],
  'test/integration/users.test.js': ['GET /users/{id}', 'POST /users'],
  'test/unit/outcome.test.js': ['GET /unit'],
};
const ALL_HITS = Object.values(HITS_BY_TEST_FILE).flat().sort();

let runCount = 0;

function childEnvironment(overrides) {
  const environment = { ...process.env, ...overrides };
  // node --test marks its child processes; Vitest's workers must not inherit that marker.
  delete environment.NODE_TEST_CONTEXT;
  return environment;
}

function readEvents(logFile) {
  if (!existsSync(logFile)) {
    return [];
  }
  return readFileSync(logFile, 'utf8').trim().split('\n').map((line) => JSON.parse(line));
}

// Runs `vitest run` in the fixture with its own event log and reports directory.
function runVitest(args, environment = {}) {
  runCount += 1;
  const runDirectory = path.join(workDirectory, `run-${runCount}`);
  mkdirSync(runDirectory);
  const logFile = path.join(runDirectory, 'events.ndjson');
  const reportsDirectory = path.join(runDirectory, 'coverage');
  const result = spawnSync(process.execPath, [vitestBin, 'run', ...args], {
    cwd: fixtureDirectory,
    encoding: 'utf8',
    env: childEnvironment({ SPIKE_LOG: logFile, SPIKE_REPORTS_DIR: reportsDirectory, ...environment }),
  });
  assert.equal(result.status, 0, `vitest run ${args.join(' ')} failed:\n${result.stdout}\n${result.stderr}`);
  return { runDirectory, reportsDirectory, events: readEvents(logFile) };
}

function eventsNamed(run, name) {
  return run.events.filter((event) => event.event === name);
}

function onlyEvent(run, name) {
  const matching = eventsNamed(run, name);
  assert.equal(matching.length, 1, `expected one ${name} event, got ${matching.length}`);
  return matching[0];
}

function routeNames(hits) {
  return hits.map((hit) => hit.route).sort();
}

function readRoutesReport(run) {
  return routeNames(JSON.parse(readFileSync(path.join(run.reportsDirectory, 'routes.json'), 'utf8')));
}

function readV8Report(run) {
  return readFileSync(path.join(run.reportsDirectory, 'coverage-final.json'), 'utf8');
}

// The run shape the spike provider stores in its generateCoverage result, without the
// fields the event log adds.
function runShapeOf(runStart) {
  const { running, all, testNamePattern, shard } = runStart;
  return { running, all, testNamePattern, shard };
}

function hitsByTestFile(run) {
  const result = {};
  for (const suiteRun of eventsNamed(run, 'onAfterSuiteRun')) {
    assert.equal(suiteRun.testFiles.length, 1, `a suite run covered several files: ${suiteRun.testFiles}`);
    result[suiteRun.testFiles[0]] = routeNames(suiteRun.routes);
  }
  return result;
}

describe('route hits recorded in workers reach the main-process provider (task 2.1)', () => {
  const scenarios = [
    { name: 'forks, isolated', args: [], environment: { SPIKE_POOL: 'forks' } },
    { name: 'threads, isolated', args: [], environment: { SPIKE_POOL: 'threads' } },
    { name: 'forks, isolate off', args: [], environment: { SPIKE_POOL: 'forks', SPIKE_ISOLATE: 'false' } },
    { name: 'threads, isolate off', args: [], environment: { SPIKE_POOL: 'threads', SPIKE_ISOLATE: 'false' } },
    {
      name: 'forks, isolate off, one worker',
      args: ['--maxWorkers=1'],
      environment: { SPIKE_POOL: 'forks', SPIKE_ISOLATE: 'false' },
    },
  ];

  for (const scenario of scenarios) {
    it(`${scenario.name}: attributes each file's hits once, beside the V8 payload`, () => {
      const run = runVitest(['--coverage', ...scenario.args], scenario.environment);

      for (const suiteRun of eventsNamed(run, 'onAfterSuiteRun')) {
        assert.equal(suiteRun.baseType, 'string', 'the wrapped V8 payload is a file path');
        for (const hit of suiteRun.routes) {
          const recordedInWorker = hit.pid !== suiteRun.pid || hit.threadId !== 0;
          assert.ok(recordedInWorker, `${hit.route} was recorded in the main process`);
        }
      }
      assert.deepEqual(hitsByTestFile(run), HITS_BY_TEST_FILE);
      assert.deepEqual(readRoutesReport(run), ALL_HITS);
    });
  }

  for (const pool of ['forks', 'threads']) {
    it(`${pool}: wrapping leaves the V8 source report byte-identical`, () => {
      const plain = runVitest(['--coverage'], { SPIKE_PROVIDER: 'v8', SPIKE_POOL: pool });
      const wrapped = runVitest(['--coverage'], { SPIKE_PROVIDER: 'custom', SPIKE_POOL: pool });

      assert.match(readV8Report(plain), /src\/app\.js/);
      assert.equal(readV8Report(wrapped), readV8Report(plain));
    });
  }
});

describe('run shapes seen by the provider (task 2.2)', () => {
  let fullRun;
  before(() => {
    fullRun = runVitest(['--coverage']);
  });

  it('full run: running files equal globTestSpecifications() and allTestsRun is true', () => {
    const runStart = onlyEvent(fullRun, 'onTestRunStart');

    assert.deepEqual(runStart.running, ALL_TEST_FILES);
    assert.deepEqual(runStart.all, ALL_TEST_FILES);
    assert.equal(runStart.testNamePattern, null);
    assert.equal(runStart.shard, null);
    assert.equal(onlyEvent(fullRun, 'generateCoverage').allTestsRun, true);
  });

  it('file filter: fewer running files, yet allTestsRun is still true', () => {
    const run = runVitest(['--coverage', 'test/unit']);
    const runStart = onlyEvent(run, 'onTestRunStart');

    assert.deepEqual(runStart.running, ['test/unit/outcome.test.js']);
    assert.deepEqual(runStart.all, ALL_TEST_FILES);
    assert.equal(onlyEvent(run, 'generateCoverage').allTestsRun, true);
  });

  it('-t: every file runs, only the test name pattern shows the run is partial', () => {
    const run = runVitest(['--coverage', '-t', 'first']);
    const runStart = onlyEvent(run, 'onTestRunStart');

    assert.deepEqual(runStart.running, ALL_TEST_FILES);
    assert.deepEqual(runStart.all, ALL_TEST_FILES);
    assert.equal(runStart.testNamePattern, '/first/');
    assert.equal(onlyEvent(run, 'generateCoverage').allTestsRun, true);
    assert.deepEqual(readRoutesReport(run), ['GET /users/{id}']);
  });

  it('--project: globTestSpecifications() lists only the selected project', () => {
    const run = runVitest(['--coverage', '--project', 'integration']);
    const runStart = onlyEvent(run, 'onTestRunStart');

    assert.deepEqual(runStart.running, INTEGRATION_TEST_FILES);
    assert.deepEqual(runStart.all, INTEGRATION_TEST_FILES);
    assert.equal(onlyEvent(run, 'generateCoverage').allTestsRun, true);
  });

  it('--shard and --merge-reports: shards cover every file, and the merge keeps wrapped results', () => {
    const blobsDirectory = path.join(workDirectory, 'blobs');
    const shardRuns = [1, 2].map((index) =>
      runVitest([
        '--coverage',
        `--shard=${index}/2`,
        '--reporter=blob',
        `--outputFile.blob=${path.join(blobsDirectory, `blob-${index}.json`)}`,
      ]),
    );
    const shardStarts = shardRuns.map((run) => onlyEvent(run, 'onTestRunStart'));
    for (const [position, runStart] of shardStarts.entries()) {
      assert.deepEqual(runStart.shard, { index: position + 1, count: 2 });
      assert.deepEqual(runStart.all, ALL_TEST_FILES);
      assert.equal(onlyEvent(shardRuns[position], 'generateCoverage').allTestsRun, true);
    }
    assert.deepEqual(shardStarts.flatMap((runStart) => runStart.running).sort(), ALL_TEST_FILES);

    const merged = runVitest([`--merge-reports=${blobsDirectory}`, '--coverage']);
    const mergeEvent = onlyEvent(merged, 'mergeReports');

    assert.equal(mergeEvent.count, 2);
    assert.equal(mergeEvent.allWrapped, true);
    assert.deepEqual(routeNames(mergeEvent.routes), ALL_HITS);
    assert.deepEqual(eventsNamed(merged, 'onTestRunStart'), [], 'the provider gets no onTestRunStart on merge');
    assert.deepEqual(eventsNamed(merged, 'reportCoverage'), [], 'the provider gets no reportCoverage on merge');
    assert.deepEqual(mergeEvent.runShapes, shardStarts.map(runShapeOf));
    assert.deepEqual(readRoutesReport(merged), ALL_HITS);
    assert.equal(readV8Report(merged), readV8Report(fullRun));
  });
});

describe('loading routecov.config.* in the main process (task 2.5)', () => {
  const TS_CONFIG_LABELS = { labels: ['tier-0', 'tier-1'] };

  function loadConfig(configFile, environment = {}) {
    const run = runVitest(['--coverage', '--project', 'unit'], { SPIKE_CONFIG_FILE: configFile, ...environment });
    return onlyEvent(run, 'configLoad');
  }

  function resultFor(configLoad, label) {
    return configLoad.results.find((result) => result.label === label);
  }

  it('TypeScript config importing TypeScript: Vitest and Vite load it, native import does not', () => {
    const configLoad = loadConfig('routecov.config.ts');

    assert.deepEqual(resultFor(configLoad, 'vitest.import'), { label: 'vitest.import', ok: true, value: TS_CONFIG_LABELS });
    assert.deepEqual(resultFor(configLoad, 'vite.runnerImport'), {
      label: 'vite.runnerImport',
      ok: true,
      value: TS_CONFIG_LABELS,
    });
    assert.equal(resultFor(configLoad, 'native import').ok, false);
  });

  it("TypeScript config with the project's TypeScript transform off: only runnerImport loads it", () => {
    const configLoad = loadConfig('routecov.config.ts', { SPIKE_NO_OXC: 'true' });

    assert.equal(resultFor(configLoad, 'vitest.import').ok, false);
    assert.deepEqual(resultFor(configLoad, 'vite.runnerImport').value, TS_CONFIG_LABELS);
    assert.equal(resultFor(configLoad, 'native import').ok, false);
  });

  it('JavaScript config: every strategy loads it', () => {
    const configLoad = loadConfig('routecov.config.js');

    for (const result of configLoad.results) {
      assert.deepEqual(result.value, { labels: ['js-config'] }, result.label);
    }
  });

  it('no config file: reported as not found', () => {
    assert.equal(loadConfig('routecov.config.mjs').found, false);
  });
});
