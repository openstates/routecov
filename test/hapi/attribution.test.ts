import Boom from '@hapi/boom';
import { describe, expect, it, vi } from 'vitest';
import { caseHeader } from '../../src/index.js';
import { attachHapi } from '../../src/hapi.js';
import { addTokenAuth, HAPI_VERSIONS, useRecorder, type Hapi } from './support.js';

function createUsersServer(Hapi: Hapi, options: { readonly host?: string } = {}) {
  const server = Hapi.server(options);
  addTokenAuth(server, { asDefault: true });
  server.route([
    { method: 'GET', path: '/users/me', handler: () => 'me' },
    {
      method: 'GET',
      path: '/users/{id}',
      // Users other than 42 belong to another tenant, so they are reported as not found.
      handler: (request) => (request.params.id === '42' ? 'user' : Boom.notFound()),
    },
    {
      method: 'POST',
      path: '/users',
      options: {
        validate: {
          payload: async (value) => {
            if (typeof value !== 'object' || !('name' in value)) {
              throw new Error('name is required');
            }
            return value;
          },
        },
      },
      handler: (request, h) => h.response('created').code(201),
    },
    { method: 'DELETE', path: '/users/{id}', options: { auth: { access: { scope: ['admin'] } } }, handler: () => 'deleted' },
    {
      method: 'GET',
      path: '/crash',
      options: { auth: false },
      handler: () => {
        throw new Error('handler failure');
      },
    },
  ]);
  return server;
}

const USER = { authorization: 'user' };

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

describe.each(HAPI_VERSIONS)('Hapi $version attribution', ({ Hapi }) => {
  const recorder = useRecorder();

  it('records requests sent over a socket to a server attached after it started', async () => {
    const server = createUsersServer(Hapi, { host: '127.0.0.1' });
    await server.start();
    attachHapi(server, { name: 'api' });

    try {
      const response = await fetch(`${server.info.uri}/users/7`, { headers: { ...USER, ...caseHeader('other-tenant') } });
      expect(response.status).toBe(404);
    } finally {
      await server.stop();
    }

    expect(recorder().drain().requests).toEqual([
      { app: 'api', method: 'GET', template: '/users/{id}', status: 404, cases: ['other-tenant'], count: 1 },
    ]);
  });

  it('records nothing for a request whose client disconnected before the response', async () => {
    const server = Hapi.server({ host: '127.0.0.1' });
    const handlerStarted = deferred<void>();
    const disconnected = deferred<void>();
    const releaseHandler = deferred<string>();
    const responseEvent = deferred<void>();
    server.route({
      method: 'GET',
      path: '/slow',
      handler: (request) => {
        request.events.once('disconnect', () => disconnected.resolve());
        handlerStarted.resolve();
        return releaseHandler.promise;
      },
    });
    server.events.on('response', () => responseEvent.resolve());
    attachHapi(server, { name: 'api' });
    await server.start();

    try {
      const client = new AbortController();
      const request = fetch(`${server.info.uri}/slow`, { signal: client.signal }).catch(() => 'aborted');
      await handlerStarted.promise;
      client.abort();
      await expect(request).resolves.toBe('aborted');
      // Until Hapi sees the disconnect, it still sends the handler's response normally.
      await disconnected.promise;
      releaseHandler.resolve('late');
      await responseEvent.promise;
    } finally {
      await server.stop();
    }

    expect(recorder().drain()).toMatchObject({ requests: [], unmatched: { total: 0 }, errors: [] });
  });

  it('records requests against the route Hapi matched, including overlapping templates', async () => {
    const server = createUsersServer(Hapi);
    attachHapi(server, { name: 'api' });

    await server.inject({ url: '/users/42', headers: USER });
    await server.inject({ url: '/users/me', headers: USER });
    await server.inject({ method: 'HEAD', url: '/users/42', headers: USER });

    expect(recorder().drain().requests).toEqual([
      { app: 'api', method: 'GET', template: '/users/me', status: 200, cases: [], count: 1 },
      { app: 'api', method: 'GET', template: '/users/{id}', status: 200, cases: [], count: 2 },
    ]);
  });

  it('records the final status of rejections by auth, scope, validation and a throwing handler', async () => {
    const server = createUsersServer(Hapi);
    attachHapi(server, { name: 'api' });

    await server.inject('/users/42');
    await server.inject({ method: 'DELETE', url: '/users/42', headers: USER });
    await server.inject({ method: 'POST', url: '/users', headers: USER, payload: {} });
    await server.inject('/crash');

    expect(recorder().drain().requests).toEqual([
      { app: 'api', method: 'GET', template: '/crash', status: 500, cases: [], count: 1 },
      { app: 'api', method: 'POST', template: '/users', status: 400, cases: [], count: 1 },
      { app: 'api', method: 'DELETE', template: '/users/{id}', status: 403, cases: [], count: 1 },
      { app: 'api', method: 'GET', template: '/users/{id}', status: 401, cases: [], count: 1 },
    ]);
  });

  it('reports requests that match no route, or are answered before routing, as unmatched', async () => {
    const server = createUsersServer(Hapi);
    server.ext('onRequest', (request, h) =>
      request.path === '/limited' ? h.response('slow down').code(429).takeover() : h.continue,
    );
    attachHapi(server, { name: 'api' });

    await server.inject('/missing?token=secret');
    await server.inject('/missing');
    await server.inject({ method: 'POST', url: '/limited' });

    expect(recorder().drain()).toMatchObject({
      requests: [],
      unmatched: {
        total: 3,
        examples: [
          { app: 'api', method: 'POST', path: '/limited', status: 429, count: 1 },
          { app: 'api', method: 'GET', path: '/missing', status: 404, count: 2 },
        ],
      },
    });
  });

  it('records declared cases with the status the request received', async () => {
    const server = createUsersServer(Hapi);
    attachHapi(server, { name: 'api' });

    await server.inject({ url: '/users/7', headers: { ...USER, ...caseHeader('other-tenant') } });
    await server.inject({ url: '/users/7', headers: { ...USER, 'x-routecov-case': ['other-tenant', 'deleted-user'] } });

    expect(recorder().drain().requests).toEqual([
      { app: 'api', method: 'GET', template: '/users/{id}', status: 404, cases: ['deleted-user', 'other-tenant'], count: 1 },
      { app: 'api', method: 'GET', template: '/users/{id}', status: 404, cases: ['other-tenant'], count: 1 },
    ]);
  });

  it('records an error for an invalid case name', async () => {
    const server = createUsersServer(Hapi);
    attachHapi(server, { name: 'api' });

    await server.inject({ url: '/users/42', headers: { ...USER, 'x-routecov-case': 'Other Tenant' } });

    expect(recorder().drain().errors).toEqual([
      {
        app: 'api',
        message:
          'Invalid case name "Other Tenant" in the x-routecov-case header of a request to GET /users/{id} in ' +
          'application "api". Case names use lowercase letters, digits and hyphens.',
      },
    ]);
  });

  it('records an error instead of throwing in Hapi when a response cannot be recorded', async () => {
    const server = createUsersServer(Hapi);
    attachHapi(server, { name: 'api' });
    vi.spyOn(recorder(), 'recordResponse').mockImplementationOnce(() => {
      throw new Error('recorder unavailable');
    });

    const response = await server.inject({ url: '/users/42', headers: USER });

    expect(response.statusCode).toBe(200);
    expect(recorder().drain().errors).toEqual([
      { app: 'api', message: 'routecov: the Hapi adapter could not record a response: recorder unavailable' },
    ]);
  });
});
