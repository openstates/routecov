// Verifies the Hapi behavior that routecov's Hapi adapter relies on (design.md Context, D4
// and D5) on Hapi 20, the oldest supported major, and on the latest Hapi 21.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { describe, it } from 'node:test';
import Boom from '@hapi/boom';

const require = createRequire(import.meta.url);

const HAPI_VERSIONS = [
  { packageName: 'hapi20', version: '20.2.2' },
  { packageName: 'hapi21', version: '21.4.14' },
];

// Authenticates any `authorization` header value; the value "admin" carries the admin scope.
// A missing header is reported the way Hapi expects for optional and try modes.
function tokenScheme() {
  return {
    authenticate(request, h) {
      const token = request.headers.authorization;
      if (token === undefined) {
        throw Boom.unauthorized(null, 'token');
      }
      return h.authenticated({ credentials: { token, scope: token === 'admin' ? ['admin'] : [] } });
    },
  };
}

const thingsPlugin = {
  name: 'things',
  register(server) {
    server.route({ method: 'GET', path: '/things', handler: () => 'things' });
  },
};

async function createRoutingServer(Hapi) {
  const server = Hapi.server();
  server.route([
    { method: 'GET', path: '/users/{id}', handler: () => 'user' },
    { method: ['GET', 'POST'], path: '/items', handler: (request, h) => h.response('item').code(201) },
    { method: '*', path: '/proxy/{any*}', handler: () => 'proxied' },
    {
      method: 'PUT',
      path: '/conflict',
      handler: () => {
        throw Boom.conflict();
      },
    },
    {
      method: 'GET',
      path: '/crash',
      handler: () => {
        throw new Error('handler failure');
      },
    },
  ]);
  await server.register(thingsPlugin, { routes: { prefix: '/v2' } });
  return server;
}

function captureResponses(server) {
  const responses = [];
  server.events.on('response', (request) => {
    responses.push({
      request: `${request.method} ${request.path}`,
      route: `${request.route.method} ${request.route.path}`,
      status: request.response.statusCode,
    });
  });
  return responses;
}

function tableKeys(server) {
  return server
    .table()
    .map((route) => `${route.method} ${route.path}`)
    .sort();
}

async function createAuthServer(Hapi) {
  const server = Hapi.server();
  server.auth.scheme('token', tokenScheme);
  server.auth.strategy('token', 'token');
  // Added before the default strategy exists, so its own settings carry no auth config.
  server.route({ method: 'GET', path: '/before-default', handler: () => 'ok' });
  server.auth.default('token');
  server.route([
    { method: 'GET', path: '/default', handler: () => 'ok' },
    { method: 'GET', path: '/public', options: { auth: false }, handler: () => 'ok' },
    { method: 'GET', path: '/optional', options: { auth: { mode: 'optional' } }, handler: () => 'ok' },
    { method: 'GET', path: '/try', options: { auth: { mode: 'try' } }, handler: () => 'ok' },
    {
      method: 'GET',
      path: '/admin',
      options: { auth: { strategy: 'token', access: { scope: ['admin'] } } },
      handler: () => 'ok',
    },
  ]);
  return server;
}

function effectiveAuthByPath(server) {
  return Object.fromEntries(server.table().map((route) => [route.path, server.auth.lookup(route)]));
}

for (const { packageName, version } of HAPI_VERSIONS) {
  const Hapi = require(packageName);

  describe(`Hapi ${version}`, () => {
    it('reports its version on the server', () => {
      assert.equal(Hapi.server().version, version);
    });

    it('server.table() lists one entry per method, with lowercase methods and plugin prefixes', async () => {
      const server = await createRoutingServer(Hapi);

      assert.deepEqual(tableKeys(server), [
        '* /proxy/{any*}',
        'get /crash',
        'get /items',
        'get /users/{id}',
        'get /v2/things',
        'post /items',
        'put /conflict',
      ]);
    });

    it("the 'response' event carries the matched route template and the final status", async () => {
      const server = await createRoutingServer(Hapi);
      const responses = captureResponses(server);

      await server.inject('/users/42');
      await server.inject({ method: 'POST', url: '/items' });
      await server.inject({ method: 'DELETE', url: '/proxy/a/b' });
      await server.inject('/v2/things');
      await server.inject({ method: 'PUT', url: '/conflict' });
      await server.inject('/crash');
      await server.inject({ method: 'HEAD', url: '/users/42' });

      assert.deepEqual(responses, [
        { request: 'get /users/42', route: 'get /users/{id}', status: 200 },
        { request: 'post /items', route: 'post /items', status: 201 },
        { request: 'delete /proxy/a/b', route: '* /proxy/{any*}', status: 200 },
        { request: 'get /v2/things', route: 'get /v2/things', status: 200 },
        { request: 'put /conflict', route: 'put /conflict', status: 409 },
        { request: 'get /crash', route: 'get /crash', status: 500 },
        { request: 'head /users/42', route: 'get /users/{id}', status: 200 },
      ]);
    });

    it('built-in not-found responses use a special route whose method is "_special"', async () => {
      const server = await createRoutingServer(Hapi);
      const responses = captureResponses(server);

      await server.inject('/missing');
      await server.inject('/%E0%A4%A');

      assert.deepEqual(responses, [
        { request: 'get /missing', route: '_special /{p*}', status: 404 },
        { request: 'get /%E0%A4%A', route: '_special /{p*}', status: 404 },
      ]);
      assert.ok(!tableKeys(server).some((key) => key.startsWith('_special')), 'special routes are not in the table');
    });

    it('an application catch-all route keeps its own method, unlike the built-in not-found', async () => {
      const server = Hapi.server();
      server.route({ method: 'GET', path: '/{p*}', handler: (request, h) => h.response().code(404) });
      const responses = captureResponses(server);

      await server.inject('/missing');

      assert.deepEqual(responses, [{ request: 'get /missing', route: 'get /{p*}', status: 404 }]);
    });

    it('server.auth.lookup(route) returns effective auth, including a default set after the route', async () => {
      const server = await createAuthServer(Hapi);
      const authByPath = effectiveAuthByPath(server);
      const beforeDefault = server.table().find((route) => route.path === '/before-default');

      assert.equal(beforeDefault.settings.auth, undefined, 'route settings alone omit the later default');
      assert.deepEqual(
        { strategies: authByPath['/before-default'].strategies, mode: authByPath['/before-default'].mode },
        { strategies: ['token'], mode: 'required' },
      );
      assert.deepEqual(
        { strategies: authByPath['/default'].strategies, mode: authByPath['/default'].mode },
        { strategies: ['token'], mode: 'required' },
      );
      assert.equal(authByPath['/public'], false);
      assert.equal(authByPath['/optional'].mode, 'optional');
      assert.equal(authByPath['/try'].mode, 'try');
      assert.equal(authByPath['/admin'].mode, 'required');
      assert.deepEqual(authByPath['/admin'].access[0].scope.selection, ['admin']);
    });

    it('server.auth.lookup(route) returns null for a route without auth when no default is set', () => {
      const server = Hapi.server();
      server.route({ method: 'GET', path: '/open', handler: () => 'ok' });

      assert.equal(server.auth.lookup(server.table()[0]), null);
    });

    it('a missing credential is rejected with 401, and a missing scope with 403', async () => {
      const server = await createAuthServer(Hapi);

      assert.equal((await server.inject('/default')).statusCode, 401);
      assert.equal((await server.inject('/optional')).statusCode, 200);
      assert.equal((await server.inject('/try')).statusCode, 200);
      assert.equal((await server.inject('/public')).statusCode, 200);
      assert.equal((await server.inject({ url: '/admin', headers: { authorization: 'user' } })).statusCode, 403);
      assert.equal((await server.inject({ url: '/admin', headers: { authorization: 'admin' } })).statusCode, 200);
    });
  });
}
