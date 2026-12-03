import { describe, expect, it } from 'vitest';
import {
  createRouteIdentity,
  routeKey,
  sortRoutes,
  unionRoutes,
  type DiscoveredRoute,
  type RouteIdentity,
} from '../../src/core/route.js';

function route(app: string, method: string, template: string): RouteIdentity {
  return { app, method, template };
}

function discovered(identity: RouteIdentity, auth: DiscoveredRoute['auth'] = { posture: 'public' }): DiscoveredRoute {
  return { ...identity, auth };
}

describe('route identity', () => {
  it('uses the application name "default" when none is given', () => {
    expect(createRouteIdentity({ method: 'get', template: '/health' })).toEqual({
      app: 'default',
      method: 'GET',
      template: '/health',
    });
  });

  it('uppercases the method, keeps `*`, and keeps the template exactly as given', () => {
    expect(createRouteIdentity({ app: 'hapi', method: 'post', template: '/users/{id}' })).toEqual(
      route('hapi', 'POST', '/users/{id}'),
    );
    expect(createRouteIdentity({ app: 'nest', method: '*', template: '/v2/users/:id' }).method).toBe('*');
  });

  it('gives the same template in two applications different keys', () => {
    expect(routeKey(route('hapi', 'GET', '/health'))).not.toBe(routeKey(route('nest', 'GET', '/health')));
  });

  it('leaves auth details out of the key', () => {
    const publicRoute = discovered(route('hapi', 'GET', '/health'), { posture: 'public' });
    const protectedRoute = discovered(route('hapi', 'GET', '/health'), { posture: 'protected', scopes: ['admin'] });

    expect(routeKey(publicRoute)).toBe(routeKey(protectedRoute));
  });

  it('keeps keys distinct when values contain separators', () => {
    expect(routeKey(route('a b', 'GET', '/x'))).not.toBe(routeKey(route('a', 'b GET', '/x')));
  });
});

describe('route ordering', () => {
  const ordered = [
    route('hapi', 'GET', '/users'),
    route('hapi', 'POST', '/users'),
    route('hapi', 'GET', '/users/{id}'),
    route('nest', '*', '/v2/any'),
    route('nest', 'GET', '/v2/any'),
  ];

  it('orders by application, then template, then method, whatever the input order', () => {
    const shuffled = [ordered[3], ordered[0], ordered[4], ordered[2], ordered[1]] as RouteIdentity[];

    expect(sortRoutes(shuffled)).toEqual(ordered);
    expect(sortRoutes([...ordered].reverse())).toEqual(ordered);
  });

  it('does not depend on locale-specific collation', () => {
    expect(sortRoutes([route('app', 'GET', '/b'), route('app', 'GET', '/B'), route('app', 'GET', '/a')])).toEqual([
      route('app', 'GET', '/B'),
      route('app', 'GET', '/a'),
      route('app', 'GET', '/b'),
    ]);
  });
});

describe('route union', () => {
  it('lists each identity once, sorted, with normalized auth details', () => {
    const health = route('hapi', 'GET', '/health');
    const users = route('hapi', 'GET', '/users');

    expect(
      unionRoutes([
        discovered(users, { posture: 'protected', scopes: ['write', 'read', 'read'], roles: [] }),
        discovered(health),
        discovered(users, { posture: 'protected', scopes: ['read', 'write'] }),
      ]),
    ).toEqual([discovered(health), discovered(users, { posture: 'protected', scopes: ['read', 'write'] })]);
  });

  it('treats a lowercase method as the same route', () => {
    expect(unionRoutes([discovered(route('hapi', 'get', '/a')), discovered(route('hapi', 'GET', '/a'))])).toEqual([
      discovered(route('hapi', 'GET', '/a')),
    ]);
  });

  it('reports posture `unknown` when instances disagree about auth details', () => {
    const admin = route('hapi', 'GET', '/admin');

    expect(
      unionRoutes([
        discovered(admin, { posture: 'protected', scopes: ['admin'] }),
        discovered(admin, { posture: 'public' }),
        discovered(admin, { posture: 'protected', scopes: ['admin'] }),
      ]),
    ).toEqual([discovered(admin, { posture: 'unknown' })]);
  });
});
