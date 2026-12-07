import { describe, expect, it } from 'vitest';
import { defineConfig } from '../../src/index.js';
import { ConfigError, defaultConfig, resolveConfig } from '../../src/config/validate.js';

function problemsOf(value: unknown): string {
  try {
    resolveConfig(value, 'routecov.config.ts');
  } catch (error) {
    expect(error).toBeInstanceOf(ConfigError);
    return (error as Error).message;
  }
  throw new Error('expected the configuration to be invalid');
}

describe('defineConfig', () => {
  it('returns the configuration unchanged', () => {
    const config = { exempt: [{ route: 'GET /health', reason: 'probed by the load balancer' }] };

    expect(defineConfig(config)).toBe(config);
  });
});

describe('resolveConfig', () => {
  it('applies defaults: report only, no policies', () => {
    expect(defaultConfig()).toEqual({
      outcomes: {},
      labels: [],
      exempt: [],
      expect: [],
      publicRoutes: { enforce: false, allow: [] },
      baseline: null,
      failOnUnmetExpectations: false,
      failOnStaleConfig: false,
      summaryLimit: 20,
    });
  });

  it('resolves every option of a valid configuration', () => {
    const config = resolveConfig(
      defineConfig({
        outcomes: { conflict: [409] },
        labels: [{ name: 'tier-0', route: '* /v2/admin/**' }],
        exempt: [{ route: 'GET /health', reason: 'probed by the load balancer' }],
        expect: [
          { app: 'hapi', auth: 'protected', route: '* /**', outcomes: ['unauthenticated'] },
          { auth: 'protected', route: '* /v2/organizations/**', cases: ['other-tenant'] },
          { route: 'POST /v2/users', outcomes: ['conflict'] },
        ],
        publicRoutes: { enforce: true, allow: [{ route: 'POST /login', reason: 'sign-in' }] },
        baseline: { failOnNewUntested: true },
        failOnUnmetExpectations: true,
        failOnStaleConfig: true,
        summaryLimit: 5,
      }),
      'routecov.config.ts',
    );

    expect(config).toMatchObject({
      outcomes: { conflict: [409] },
      labels: [{ entry: 'labels[0] (route "* /v2/admin/**")', name: 'tier-0' }],
      exempt: [{ entry: 'exempt[0] (route "GET /health")', reason: 'probed by the load balancer' }],
      expect: [
        {
          entry: 'expect[0] (route "* /**", app "hapi", auth "protected")',
          selector: { route: { method: '*', template: '/', prefix: true }, app: 'hapi', auth: 'protected' },
          outcomes: ['unauthenticated'],
          cases: [],
        },
        { outcomes: [], cases: ['other-tenant'] },
        { outcomes: ['conflict'], cases: [] },
      ],
      publicRoutes: { enforce: true, allow: [{ entry: 'publicRoutes.allow[0] (route "POST /login")', reason: 'sign-in' }] },
      baseline: { file: 'routecov.baseline.json', failOnNewUntested: true },
      failOnUnmetExpectations: true,
      failOnStaleConfig: true,
      summaryLimit: 5,
    });
  });

  it('keeps a predicate selector and names it as a predicate', () => {
    const predicate = () => true;
    const config = resolveConfig({ exempt: [{ route: predicate, app: 'api', reason: 'internal' }] }, 'routecov.config.ts');

    expect(config.exempt[0]).toMatchObject({
      entry: 'exempt[0] (route predicate, app "api")',
      selector: { route: predicate, app: 'api', auth: undefined },
    });
  });

  it.each([
    ['a missing reason', { exempt: [{ route: 'GET /health' }] }, 'exempt[0] (route "GET /health"): reason must be a non-empty string'],
    ['an empty reason', { exempt: [{ route: 'GET /health', reason: '  ' }] }, 'exempt[0] (route "GET /health"): reason must be a non-empty string'],
    [
      'an allowlist entry without a reason',
      { publicRoutes: { allow: [{ route: 'POST /login', reason: '' }] } },
      'publicRoutes.allow[0] (route "POST /login"): reason must be a non-empty string',
    ],
    [
      'an unknown outcome class',
      { expect: [{ route: 'GET /users', outcomes: ['conflict'] }] },
      'expect[0] (route "GET /users"): outcome class "conflict" is neither a default class nor defined in "outcomes"',
    ],
    [
      'an invalid case name',
      { expect: [{ route: 'GET /users', cases: ['Other Tenant'] }] },
      'expect[0] (route "GET /users"): case name "Other Tenant" must use lowercase letters, digits and hyphens',
    ],
    [
      'an expectation with neither outcomes nor cases',
      { expect: [{ route: 'GET /users', outcomes: [] }] },
      'expect[0] (route "GET /users"): must list at least one outcome class in "outcomes" or case name in "cases"',
    ],
    [
      'a selector without a method',
      { labels: [{ name: 'tier-0', route: '/admin/**' }] },
      'labels[0] (route "/admin/**"): route must be "METHOD /template", such as "GET /users/{id}" or "* /admin/**"',
    ],
    [
      'a selector that is neither a string nor a function',
      { exempt: [{ route: 42, reason: 'x' }] },
      'exempt[0]: route must be a "METHOD /template" string or a predicate function',
    ],
    [
      'an unknown auth posture',
      { exempt: [{ route: 'GET /x', auth: 'anonymous', reason: 'x' }] },
      'exempt[0] (route "GET /x", auth "anonymous"): auth must be one of "public", "optional", "protected", "unknown"',
    ],
    ['an empty app name', { exempt: [{ route: 'GET /x', app: '', reason: 'x' }] }, 'exempt[0] (route "GET /x", app ""): app must be a non-empty string'],
    ['a label without a name', { labels: [{ route: 'GET /x' }] }, 'labels[0] (route "GET /x"): name must be a non-empty string'],
    [
      'the reserved label name',
      { labels: [{ name: 'unlabeled', route: 'GET /x' }] },
      'labels[0] (route "GET /x"): the label name "unlabeled" is reserved for routes that match no label',
    ],
    [
      'an unknown entry option',
      { exempt: [{ route: 'GET /x', reason: 'x', reasn: 'y' }] },
      'exempt[0] (route "GET /x"): unknown option "reasn"',
    ],
    ['an entry that is not an object', { exempt: ['GET /x'] }, 'exempt[0]: must be an object'],
    ['a list that is not an array', { exempt: { route: 'GET /x' } }, 'exempt: must be an array'],
    ['an unknown top-level option', { exemptions: [] }, 'unknown option "exemptions"'],
    [
      'a status mapped to two outcome classes',
      { outcomes: { conflict: [409], duplicate: [409] } },
      'outcomes: Status 409 is mapped to two outcome classes: "conflict" and "duplicate".',
    ],
    [
      'an invalid status',
      { outcomes: { conflict: [409, 700] } },
      'outcomes["conflict"]: must be a non-empty array of HTTP status codes from 100 to 599',
    ],
    [
      'an invalid outcome class name',
      { outcomes: { Conflict: [409] } },
      'outcomes["Conflict"]: outcome class names use lowercase letters, digits and hyphens',
    ],
    ['a non-boolean policy switch', { failOnStaleConfig: 'yes' }, 'failOnStaleConfig: must be a boolean'],
    ['a non-boolean enforce option', { publicRoutes: { enforce: 1 } }, 'publicRoutes.enforce: must be a boolean'],
    ['an empty baseline file', { baseline: { file: '' } }, 'baseline.file: must be a non-empty string'],
    ['an unknown baseline option', { baseline: { path: 'x.json' } }, 'baseline: unknown option "path"'],
    ['a negative summary limit', { summaryLimit: -1 }, 'summaryLimit: must be a non-negative integer'],
  ])('fails on %s, naming the entry', (_, value, problem) => {
    expect(problemsOf(value)).toBe(`routecov: routecov.config.ts is not a valid configuration:\n- ${problem}`);
  });

  it('lists every problem in one error', () => {
    const message = problemsOf({
      exempt: [{ route: 'GET /health' }, { route: 'GET /ready', reason: 'probed' }, { route: 'ready', reason: 'probed' }],
      expect: [{ route: 'GET /users', cases: ['Other'] }],
    });

    expect(message).toBe(
      'routecov: routecov.config.ts is not a valid configuration:\n' +
        '- exempt[0] (route "GET /health"): reason must be a non-empty string\n' +
        '- exempt[2] (route "ready"): route must be "METHOD /template", such as "GET /users/{id}" or "* /admin/**"\n' +
        '- expect[0] (route "GET /users"): case name "Other" must use lowercase letters, digits and hyphens',
    );
  });

  it('accepts a default outcome class moved to another status and a class added by "outcomes"', () => {
    const config = resolveConfig(
      { outcomes: { validation: [409], conflict: [412] }, expect: [{ route: 'PUT /x', outcomes: ['validation', 'conflict'] }] },
      'routecov.config.ts',
    );

    expect(config.expect[0]?.outcomes).toEqual(['validation', 'conflict']);
  });

  it('fails when the configuration is not an object', () => {
    expect(() => resolveConfig([], 'routecov.config.js')).toThrow(
      'routecov: routecov.config.js must export an object, such as export default defineConfig({ ... }).',
    );
  });
});
