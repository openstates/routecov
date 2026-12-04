import { describe, expect, it } from 'vitest';
import type { DiscoveredRoute } from '../../src/core/route.js';
import { attachHapi } from '../../src/hapi.js';
import { authDetailsFrom } from '../../src/hapi/auth.js';
import { addTokenAuth, HAPI_VERSIONS, useRecorder } from './support.js';

function authByTemplate(routes: readonly DiscoveredRoute[] | null): Record<string, DiscoveredRoute['auth']> {
  return Object.fromEntries((routes ?? []).map((route) => [route.template, route.auth]));
}

describe.each(HAPI_VERSIONS)('Hapi $version auth posture', ({ Hapi }) => {
  const recorder = useRecorder();

  it('reads effective auth, including a default strategy set after a route was added', () => {
    const server = Hapi.server();
    addTokenAuth(server, { asDefault: false });
    server.route({ method: 'GET', path: '/before-default', handler: () => 'ok' });
    server.auth.default('token');
    server.route([
      { method: 'GET', path: '/default', handler: () => 'ok' },
      { method: 'GET', path: '/public', options: { auth: false }, handler: () => 'ok' },
      { method: 'GET', path: '/optional', options: { auth: { mode: 'optional' } }, handler: () => 'ok' },
      { method: 'GET', path: '/try', options: { auth: { mode: 'try' } }, handler: () => 'ok' },
      { method: 'GET', path: '/admin', options: { auth: { access: { scope: ['admin'] } } }, handler: () => 'ok' },
    ]);

    attachHapi(server, { name: 'api' });

    expect(authByTemplate(recorder().drain().inventory.routes)).toEqual({
      '/before-default': { posture: 'protected', strategies: ['token'] },
      '/default': { posture: 'protected', strategies: ['token'] },
      '/public': { posture: 'public' },
      '/optional': { posture: 'optional', strategies: ['token'] },
      '/try': { posture: 'optional', strategies: ['token'] },
      '/admin': { posture: 'protected', strategies: ['token'], scopes: ['admin'] },
    });
  });

  it('keeps required and forbidden scope prefixes, and scopes from every access rule', () => {
    const server = Hapi.server();
    addTokenAuth(server, { asDefault: false });
    server.route({
      method: 'GET',
      path: '/reports',
      options: { auth: { strategy: 'token', access: [{ scope: ['reader', '+staff', '!guest'] }, { scope: ['auditor'] }] } },
      handler: () => 'ok',
    });

    attachHapi(server, { name: 'api' });

    expect(authByTemplate(recorder().drain().inventory.routes)).toEqual({
      '/reports': { posture: 'protected', strategies: ['token'], scopes: ['!guest', '+staff', 'auditor', 'reader'] },
    });
  });

  it('reports a route as public when it has no auth and the server has no default', () => {
    const server = Hapi.server();
    server.route({ method: 'GET', path: '/open', handler: () => 'ok' });

    attachHapi(server, { name: 'api' });

    expect(authByTemplate(recorder().drain().inventory.routes)).toEqual({ '/open': { posture: 'public' } });
  });

  it('reports a route as unknown when Hapi cannot look up its auth settings', () => {
    const server = Hapi.server();
    addTokenAuth(server, { asDefault: true });
    server.route({ method: 'GET', path: '/account', handler: () => 'ok' });
    // Hapi's type declarations omit auth.lookup(), so it is replaced without them.
    Object.assign(server.auth, {
      lookup: () => {
        throw new Error('auth settings unavailable');
      },
    });

    attachHapi(server, { name: 'api' });

    expect(authByTemplate(recorder().drain().inventory.routes)).toEqual({ '/account': { posture: 'unknown' } });
  });
});

describe('auth settings conversion', () => {
  it.each([
    { settings: undefined, label: 'undefined' },
    { settings: 'required', label: 'a string' },
    { settings: { strategies: ['token'] }, label: 'settings without a mode' },
    { settings: { mode: 'sometimes', strategies: ['token'] }, label: 'an unrecognized mode' },
  ])('reports $label as unknown, never public', ({ settings }) => {
    expect(authDetailsFrom(settings)).toEqual({ posture: 'unknown' });
  });
});
