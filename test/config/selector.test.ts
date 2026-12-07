import { describe, expect, it } from 'vitest';
import type { RoutePredicate } from '../../src/config/define.js';
import { entryMatches, parseRoutePattern, type ConfigEntry, type Selector } from '../../src/config/selector.js';
import type { AuthPosture, DiscoveredRoute } from '../../src/core/route.js';

function route(method: string, template: string, app = 'api', posture: AuthPosture = 'protected'): DiscoveredRoute {
  return { app, method, template, auth: { posture } };
}

function entry(selector: string | RoutePredicate, narrowing: Partial<Pick<Selector, 'app' | 'auth'>> = {}): ConfigEntry {
  let parsedRoute: Selector['route'];
  if (typeof selector === 'function') {
    parsedRoute = selector;
  } else {
    const parsed = parseRoutePattern(selector);
    if ('problem' in parsed) {
      throw new Error(parsed.problem);
    }
    parsedRoute = parsed.pattern;
  }
  return { entry: 'expect[0]', selector: { route: parsedRoute, app: narrowing.app, auth: narrowing.auth } };
}

describe('parseRoutePattern', () => {
  it('parses an exact selector', () => {
    expect(parseRoutePattern('GET /users/{id}')).toEqual({ pattern: { method: 'GET', template: '/users/{id}', prefix: false } });
  });

  it('parses a prefix selector, keeping the trailing slash of the prefix', () => {
    expect(parseRoutePattern('* /admin/**')).toEqual({ pattern: { method: '*', template: '/admin/', prefix: true } });
    expect(parseRoutePattern('* /**')).toEqual({ pattern: { method: '*', template: '/', prefix: true } });
  });

  it.each([
    ['/users', 'must be "METHOD /template", such as "GET /users/{id}" or "* /admin/**"'],
    ['GET', 'must be "METHOD /template", such as "GET /users/{id}" or "* /admin/**"'],
    [' GET /users', 'must be "METHOD /template", such as "GET /users/{id}" or "* /admin/**"'],
    ['get /users', 'method "get" must be "*" or an uppercase HTTP method'],
    ['GET users', 'template "users" must start with "/"'],
    ['GET /admin**', 'template "/admin**" may use "**" only as its last segment, after "/"'],
    ['GET /a/**/b', 'template "/a/**/b" may use "**" only as its last segment, after "/"'],
  ])('rejects %j', (selector, problem) => {
    expect(parseRoutePattern(selector)).toEqual({ problem });
  });
});

describe('entryMatches', () => {
  it('matches an exact selector by method and template only', () => {
    const selected = entry('GET /users');

    expect(entryMatches(selected, route('GET', '/users'))).toBe(true);
    expect(entryMatches(selected, route('POST', '/users'))).toBe(false);
    expect(entryMatches(selected, route('GET', '/users/{id}'))).toBe(false);
    expect(entryMatches(selected, route('*', '/users'))).toBe(false);
  });

  it('treats braces in a template as literal text, not glob syntax', () => {
    const selected = entry('GET /users/{id}');

    expect(entryMatches(selected, route('GET', '/users/{id}'))).toBe(true);
    expect(entryMatches(selected, route('GET', '/users/42'))).toBe(false);
    expect(entryMatches(selected, route('GET', '/users/id'))).toBe(false);
    expect(entryMatches(selected, route('GET', '/users/{userId}'))).toBe(false);
    expect(entryMatches(entry('GET /files/{a,b}'), route('GET', '/files/a'))).toBe(false);
    expect(entryMatches(entry('GET /files/{a,b}'), route('GET', '/files/{a,b}'))).toBe(true);
  });

  it('treats other wildcard characters in a template as literal text', () => {
    expect(entryMatches(entry('GET /files/*'), route('GET', '/files/*'))).toBe(true);
    expect(entryMatches(entry('GET /files/*'), route('GET', '/files/report'))).toBe(false);
    expect(entryMatches(entry('GET /users/:id?'), route('GET', '/users/:id?'))).toBe(true);
  });

  it('matches every method, including the all-methods route, with "*"', () => {
    const selected = entry('* /hooks');

    expect(entryMatches(selected, route('GET', '/hooks'))).toBe(true);
    expect(entryMatches(selected, route('DELETE', '/hooks'))).toBe(true);
    expect(entryMatches(selected, route('*', '/hooks'))).toBe(true);
  });

  it('matches every route under a prefix, but not the prefix itself or a longer segment', () => {
    const selected = entry('* /admin/**');

    expect(entryMatches(selected, route('POST', '/admin/users'))).toBe(true);
    expect(entryMatches(selected, route('GET', '/admin/users/{id}/roles'))).toBe(true);
    expect(entryMatches(selected, route('GET', '/admin'))).toBe(false);
    expect(entryMatches(selected, route('GET', '/administrators'))).toBe(false);
  });

  it('matches every route with "* /**"', () => {
    expect(entryMatches(entry('* /**'), route('GET', '/'))).toBe(true);
    expect(entryMatches(entry('* /**'), route('PATCH', '/v2/users/:id'))).toBe(true);
  });

  it('narrows by application name and auth posture', () => {
    const selected = entry('* /**', { app: 'api', auth: 'protected' });

    expect(entryMatches(selected, route('GET', '/users', 'api', 'protected'))).toBe(true);
    expect(entryMatches(selected, route('GET', '/users', 'admin', 'protected'))).toBe(false);
    expect(entryMatches(selected, route('GET', '/users', 'api', 'public'))).toBe(false);
  });

  it('passes the route identity and auth details to a predicate', () => {
    const seen: DiscoveredRoute[] = [];
    const selected = entry((candidate) => {
      seen.push(candidate);
      return candidate.auth.roles?.includes('admin') === true;
    });
    const admin: DiscoveredRoute = { app: 'api', method: 'GET', template: '/reports', auth: { posture: 'protected', roles: ['admin'] } };

    expect(entryMatches(selected, admin)).toBe(true);
    expect(entryMatches(selected, route('GET', '/users'))).toBe(false);
    expect(seen).toEqual([admin, route('GET', '/users')]);
  });

  it('applies app and auth narrowing before calling a predicate', () => {
    const selected = entry(() => true, { app: 'api' });

    expect(entryMatches(selected, route('GET', '/users', 'admin'))).toBe(false);
  });

  it('names the entry and route when a predicate throws', () => {
    const selected = entry(() => {
      throw new Error('no tier for route');
    });

    expect(() => entryMatches(selected, route('GET', '/users'))).toThrow(
      'routecov: the route predicate of expect[0] threw for GET /users: no tier for route',
    );
  });

  it('names the entry when a predicate returns something other than a boolean', () => {
    const selected = entry((() => undefined) as unknown as RoutePredicate);

    expect(() => entryMatches(selected, route('GET', '/users'))).toThrow(
      'routecov: the route predicate of expect[0] must return a boolean, but returned undefined.',
    );
  });
});
