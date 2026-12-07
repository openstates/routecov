import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { BaselineError, compareBaseline, readBaseline } from '../../src/policy/baseline.js';
import { evaluateRoutes } from '../../src/policy/evaluate.js';
import { config, request, route } from './support.js';

let root: string;

beforeEach(() => {
  root = mkdtempSync(path.join(tmpdir(), 'routecov-baseline-'));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('readBaseline', () => {
  it('reports a missing file', async () => {
    expect(await readBaseline(root, 'routecov.baseline.json')).toEqual({ status: 'missing', file: 'routecov.baseline.json' });
  });

  it('reads the listed routes, resolving the file against the project root', async () => {
    const routes = [{ app: 'api', method: 'GET', template: '/reports' }];
    writeFileSync(path.join(root, 'baseline.json'), JSON.stringify({ schemaVersion: 1, routes }));

    expect(await readBaseline(root, 'baseline.json')).toEqual({ status: 'loaded', file: 'baseline.json', routes });
  });

  it.each([
    ['invalid JSON', '{', /^routecov: the baseline file baseline\.json cannot be read: .*JSON/],
    ['another schema version', '{"schemaVersion":2,"routes":[]}', 'cannot be read: schemaVersion is not 1.'],
    ['a malformed route', '{"schemaVersion":1,"routes":[{"app":"api","method":"GET"}]}', 'cannot be read: routes[0].template is not a string.'],
  ])('fails on %s and says how to recreate the file', async (_, content, message) => {
    writeFileSync(path.join(root, 'baseline.json'), content);

    const error: unknown = await readBaseline(root, 'baseline.json').catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(BaselineError);
    expect((error as Error).message).toMatch(message);
    expect((error as Error).message).toMatch(/Recreate it with "routecov baseline update" after a full coverage run\.$/);
  });
});

describe('compareBaseline', () => {
  const users = route('GET', '/users');
  const reports = route('GET', '/reports');
  const exports = route('GET', '/exports');
  const health = route('GET', '/health', 'public');
  const routes = evaluateRoutes(
    config({ exempt: [{ route: 'GET /health', reason: 'probe' }] }),
    [users, reports, exports, health],
    [request(users, 200)],
  );

  it('lists routes that are not exercised, not exempt and not in the baseline as new', () => {
    const comparison = compareBaseline(routes, {
      status: 'loaded',
      file: 'routecov.baseline.json',
      routes: [{ app: 'api', method: 'GET', template: '/reports' }],
    });

    expect(comparison).toEqual({
      file: 'routecov.baseline.json',
      missing: false,
      newUntested: [{ app: 'api', method: 'GET', template: '/exports' }],
      removable: [],
    });
  });

  it('lists entries that are now exercised, exempt or no longer discovered as removable', () => {
    const comparison = compareBaseline(routes, {
      status: 'loaded',
      file: 'routecov.baseline.json',
      routes: [
        { app: 'api', method: 'GET', template: '/users' },
        { app: 'api', method: 'GET', template: '/reports' },
        { app: 'api', method: 'GET', template: '/exports' },
        { app: 'api', method: 'GET', template: '/health' },
        { app: 'api', method: 'GET', template: '/removed' },
      ],
    });

    expect(comparison.newUntested).toEqual([]);
    expect(comparison.removable).toEqual([
      { app: 'api', method: 'GET', template: '/health', reason: 'exempt' },
      { app: 'api', method: 'GET', template: '/removed', reason: 'not-discovered' },
      { app: 'api', method: 'GET', template: '/users', reason: 'exercised' },
    ]);
  });

  it('reports a missing baseline without comparing routes', () => {
    expect(compareBaseline(routes, { status: 'missing', file: 'routecov.baseline.json' })).toEqual({
      file: 'routecov.baseline.json',
      missing: true,
      newUntested: [],
      removable: [],
    });
  });
});
