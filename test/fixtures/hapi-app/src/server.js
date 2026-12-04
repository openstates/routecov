// A small Hapi application with token auth as the server default, a public route, an
// admin-scoped route, payload validation, a handler that throws, and a route registered by
// a plugin with a prefix that no test requests.
import Boom from '@hapi/boom';
import { Hapi } from './hapi.js';

const USERS = new Map([['42', { id: '42', name: 'Ada' }]]);

// Accepts any bearer token; the token "admin" carries the admin scope.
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

async function validateUser(payload) {
  if (typeof payload?.name !== 'string') {
    throw new Error('name is required');
  }
  return payload;
}

const reportsPlugin = {
  name: 'reports',
  register(server) {
    server.route({ method: 'GET', path: '/reports', handler: () => [] });
  },
};

export async function createServer() {
  const server = Hapi.server();
  server.auth.scheme('token', tokenScheme);
  server.auth.strategy('token', 'token');
  server.auth.default('token');
  server.route([
    { method: 'GET', path: '/health', options: { auth: false }, handler: () => 'ok' },
    { method: 'GET', path: '/users/me', handler: (request) => ({ token: request.auth.credentials.token }) },
    { method: 'GET', path: '/users/{id}', handler: (request) => USERS.get(request.params.id) ?? Boom.notFound() },
    {
      method: 'POST',
      path: '/users',
      options: { validate: { payload: validateUser } },
      handler: (request, h) => h.response(request.payload).code(201),
    },
    {
      method: 'DELETE',
      path: '/users/{id}',
      options: { auth: { access: { scope: ['admin'] } } },
      handler: (request, h) => h.response().code(204),
    },
    {
      method: 'GET',
      path: '/crash',
      options: { auth: false },
      handler: () => {
        throw new Error('handler failure');
      },
    },
  ]);
  await server.register(reportsPlugin, { routes: { prefix: '/v1' } });
  return server;
}
