import { describe, expect, it } from 'vitest';
import { evaluateRoutes, findStaleEntries, lacksAllowlistEntry, type RouteEvaluation } from '../../src/policy/evaluate.js';
import { config, request, route } from './support.js';

function evaluationOf(evaluations: readonly RouteEvaluation[], method: string, template: string, app = 'api') {
  const found = evaluations.find((evaluation) => evaluation.app === app && evaluation.method === method && evaluation.template === template);
  if (found === undefined) {
    throw new Error(`no evaluation for ${app} ${method} ${template}`);
  }
  return found;
}

describe('evaluateRoutes', () => {
  it('marks a route exercised when at least one request was recorded', () => {
    const users = route('GET', '/users');
    const health = route('GET', '/health');
    const ready = route('GET', '/ready');

    const evaluations = evaluateRoutes(config(), [users, health, ready], [request(users, 200), request(ready, 200, [], 0)]);

    expect(evaluations.map(({ template, exercised }) => [template, exercised])).toEqual([
      ['/health', false],
      ['/ready', false],
      ['/users', true],
    ]);
  });

  it('returns routes with no labels, exemption, allowlist entry or expectations when nothing is configured', () => {
    const users = route('GET', '/users');

    expect(evaluateRoutes(config(), [users], [request(users, 200)])).toEqual([
      {
        ...users,
        exercised: true,
        labels: [],
        exemptReason: null,
        publicReason: null,
        expected: { outcomes: [], cases: [] },
        unmet: { outcomes: [], cases: [] },
      },
    ]);
  });

  describe('exemptions', () => {
    it('records the reason of the first matching exemption and applies no expectation', () => {
      const health = route('GET', '/health', 'public');
      const evaluations = evaluateRoutes(
        config({
          exempt: [
            { route: 'GET /health', reason: 'probed by the load balancer' },
            { route: '* /**', reason: 'everything' },
          ],
          expect: [{ route: '* /**', outcomes: ['success'] }],
          publicRoutes: { allow: [{ route: 'GET /health', reason: 'public probe' }] },
        }),
        [health],
        [],
      );

      expect(evaluations[0]).toMatchObject({
        exercised: false,
        exemptReason: 'probed by the load balancer',
        publicReason: null,
        expected: { outcomes: [], cases: [] },
        unmet: { outcomes: [], cases: [] },
      });
    });
  });

  describe('expected outcomes and cases', () => {
    it('lists unmet authorization outcomes when tests observe only success and validation', () => {
      const createUser = route('POST', '/admin/users');
      const evaluations = evaluateRoutes(
        config({
          expect: [{ route: 'POST /admin/users', outcomes: ['success', 'validation', 'unauthenticated', 'forbidden'] }],
        }),
        [createUser],
        [request(createUser, 201), request(createUser, 400)],
      );

      expect(evaluations[0]).toMatchObject({
        expected: { outcomes: ['success', 'validation', 'unauthenticated', 'forbidden'], cases: [] },
        unmet: { outcomes: ['unauthenticated', 'forbidden'], cases: [] },
      });
    });

    it('lists a missing other-tenant case on protected routes under a prefix', () => {
      const members = route('GET', '/organizations/{id}/members');
      const invoices = route('GET', '/organizations/{id}/invoices');
      const directory = route('GET', '/organizations/directory', 'public');
      const evaluations = evaluateRoutes(
        config({ expect: [{ auth: 'protected', route: '* /organizations/**', cases: ['other-tenant'] }] }),
        [members, invoices, directory],
        [request(members, 200), request(invoices, 200), request(invoices, 404, ['other-tenant'])],
      );

      expect(evaluationOf(evaluations, 'GET', '/organizations/{id}/members').unmet).toEqual({ outcomes: [], cases: ['other-tenant'] });
      expect(evaluationOf(evaluations, 'GET', '/organizations/{id}/invoices').unmet).toEqual({ outcomes: [], cases: [] });
      expect(evaluationOf(evaluations, 'GET', '/organizations/directory').expected).toEqual({ outcomes: [], cases: [] });
    });

    it('checks auth rejections per application, where frameworks answer missing credentials differently', () => {
      const nestRoute = route('GET', '/v2/users/:id', 'protected', 'nest');
      const hapiRoute = route('GET', '/v1/users/{id}', 'protected', 'hapi');
      const evaluations = evaluateRoutes(
        config({
          expect: [
            { app: 'hapi', auth: 'protected', route: '* /**', outcomes: ['unauthenticated'] },
            { app: 'nest', auth: 'protected', route: '* /**', outcomes: ['forbidden'] },
          ],
        }),
        [nestRoute, hapiRoute],
        [request(nestRoute, 403), request(hapiRoute, 403)],
      );

      expect(evaluationOf(evaluations, 'GET', '/v2/users/:id', 'nest')).toMatchObject({
        expected: { outcomes: ['forbidden'] },
        unmet: { outcomes: [], cases: [] },
      });
      expect(evaluationOf(evaluations, 'GET', '/v1/users/{id}', 'hapi').unmet).toEqual({ outcomes: ['unauthenticated'], cases: [] });
    });

    it('combines every matching expectation without duplicates', () => {
      const deleteUser = route('DELETE', '/admin/users/{id}');
      const evaluations = evaluateRoutes(
        config({
          expect: [
            { route: '* /admin/**', outcomes: ['forbidden'], cases: ['other-tenant'] },
            { route: 'DELETE /admin/users/{id}', outcomes: ['success', 'forbidden'] },
          ],
        }),
        [deleteUser],
        [],
      );

      expect(evaluations[0]?.expected).toEqual({ outcomes: ['forbidden', 'success'], cases: ['other-tenant'] });
      expect(evaluations[0]?.unmet).toEqual({ outcomes: ['forbidden', 'success'], cases: ['other-tenant'] });
    });

    it('classifies statuses with the configured outcome classes', () => {
      const createUser = route('POST', '/users');
      const evaluations = evaluateRoutes(
        config({ outcomes: { conflict: [409] }, expect: [{ route: 'POST /users', outcomes: ['conflict', 'success'] }] }),
        [createUser],
        [request(createUser, 409)],
      );

      expect(evaluations[0]?.unmet.outcomes).toEqual(['success']);
    });

    it('counts a case declared with any status', () => {
      const invoice = route('GET', '/invoices/{id}');
      const evaluations = evaluateRoutes(
        config({ expect: [{ route: 'GET /invoices/{id}', cases: ['other-tenant', 'expired-token'] }] }),
        [invoice],
        [request(invoice, 404, ['expired-token', 'other-tenant'])],
      );

      expect(evaluations[0]?.unmet.cases).toEqual([]);
    });
  });

  describe('labels', () => {
    it('assigns several labels to one route in configuration order, without duplicates', () => {
      const reports = route('GET', '/admin/reports');
      const evaluations = evaluateRoutes(
        config({
          labels: [
            { name: 'tier-0', route: '* /admin/**' },
            { name: 'reporting', route: 'GET /admin/reports' },
            { name: 'tier-0', route: (candidate) => candidate.method === 'GET' },
          ],
        }),
        [reports],
        [],
      );

      expect(evaluations[0]?.labels).toEqual(['tier-0', 'reporting']);
    });

    it('labels a route that matches no label as unlabeled when labels are configured', () => {
      const health = route('GET', '/health');

      expect(evaluateRoutes(config({ labels: [{ name: 'tier-0', route: '* /admin/**' }] }), [health], [])[0]?.labels).toEqual([
        'unlabeled',
      ]);
    });

    it('still labels an exempt route, so label counts include exempt routes', () => {
      const health = route('GET', '/admin/health');
      const evaluations = evaluateRoutes(
        config({ labels: [{ name: 'tier-0', route: '* /admin/**' }], exempt: [{ route: 'GET /admin/health', reason: 'probe' }] }),
        [health],
        [],
      );

      expect(evaluations[0]).toMatchObject({ labels: ['tier-0'], exemptReason: 'probe' });
    });
  });

  describe('public route allowlist', () => {
    const settings = config({
      publicRoutes: { allow: [{ route: 'POST /login', reason: 'sign-in' }, { route: '* /**', app: 'docs', reason: 'documentation site' }] },
      exempt: [{ route: 'GET /health', reason: 'probed by the load balancer' }],
    });

    it('records the reason for an allowlisted public route', () => {
      const login = route('POST', '/login', 'public');
      const [evaluation] = evaluateRoutes(settings, [login], []);

      expect(evaluation?.publicReason).toBe('sign-in');
      expect(lacksAllowlistEntry(evaluation!)).toBe(false);
    });

    it('flags public, optional and unknown routes that match no allowlist entry', () => {
      const evaluations = evaluateRoutes(
        settings,
        [route('POST', '/signup', 'public'), route('GET', '/feed', 'optional'), route('GET', '/legacy', 'unknown'), route('GET', '/users')],
        [],
      );

      expect(evaluations.filter(lacksAllowlistEntry).map(({ template, auth }) => [template, auth.posture])).toEqual([
        ['/feed', 'optional'],
        ['/legacy', 'unknown'],
        ['/signup', 'public'],
      ]);
    });

    it('needs no allowlist entry for a protected route or an exempt public route', () => {
      const evaluations = evaluateRoutes(settings, [route('GET', '/users'), route('GET', '/health', 'public')], []);

      expect(evaluations.filter(lacksAllowlistEntry)).toEqual([]);
      expect(evaluations.map(({ publicReason }) => publicReason)).toEqual([null, null]);
    });

    it('applies an allowlist entry narrowed to one application', () => {
      const evaluations = evaluateRoutes(settings, [route('GET', '/guide', 'public', 'docs'), route('GET', '/guide', 'public', 'api')], []);

      expect(evaluations.map(({ app, publicReason }) => [app, publicReason])).toEqual([
        ['api', null],
        ['docs', 'documentation site'],
      ]);
    });
  });
});

describe('findStaleEntries', () => {
  it('lists each kind of entry whose selector matches no discovered route, in configuration order', () => {
    const settings = config({
      labels: [
        { name: 'tier-0', route: '* /admin/**' },
        { name: 'billing', route: '* /billing/**' },
      ],
      exempt: [
        { route: 'GET /health', reason: 'probe' },
        { route: 'GET /metrics', reason: 'scraped' },
      ],
      expect: [
        { route: '* /admin/**', outcomes: ['forbidden'] },
        { app: 'other', route: '* /**', outcomes: ['forbidden'] },
      ],
      publicRoutes: {
        allow: [
          { route: 'POST /login', reason: 'sign-in' },
          { route: (candidate) => candidate.template.startsWith('/oauth'), reason: 'OAuth callbacks' },
        ],
      },
    });
    const inventory = [route('GET', '/admin/users'), route('GET', '/health', 'public'), route('POST', '/login', 'public')];

    expect(findStaleEntries(settings, inventory)).toEqual([
      'labels[1] (route "* /billing/**")',
      'exempt[1] (route "GET /metrics")',
      'expect[1] (route "* /**", app "other")',
      'publicRoutes.allow[1] (route predicate)',
    ]);
  });

  it('does not count an entry that matches only exempt routes as stale', () => {
    const settings = config({
      exempt: [{ route: 'GET /health', reason: 'probe' }],
      expect: [{ route: 'GET /health', outcomes: ['success'] }],
    });

    expect(findStaleEntries(settings, [route('GET', '/health')])).toEqual([]);
  });
});
