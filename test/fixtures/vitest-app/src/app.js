// A small request handler whose source coverage the integration tests compare between
// routecov and the plain coverage providers. The DELETE route is never exercised.
export const routes = [
  { method: 'GET', template: '/health', auth: { posture: 'public' } },
  { method: 'GET', template: '/users/{id}', auth: { posture: 'protected' } },
  { method: 'POST', template: '/users', auth: { posture: 'protected' } },
  { method: 'DELETE', template: '/users/{id}', auth: { posture: 'protected' } },
];

function templateOf(path) {
  return path.startsWith('/users/') ? '/users/{id}' : path;
}

export function handle(method, path, headers = {}) {
  const route = routes.find((candidate) => candidate.method === method && candidate.template === templateOf(path));
  if (route === undefined) {
    return { route, status: 404 };
  }
  if (route.auth.posture === 'protected' && headers.authorization === undefined) {
    return { route, status: 401 };
  }
  if (method === 'DELETE') {
    return { route, status: 204 };
  }
  return { route, status: method === 'POST' ? 201 : 200 };
}

export function outcomeClass(status) {
  if (status < 300) {
    return 'success';
  }
  if (status === 401) {
    return 'unauthenticated';
  }
  return 'other';
}
