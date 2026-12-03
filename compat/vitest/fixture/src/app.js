export function routeKey(method, path) {
  if (path.startsWith('/users/')) {
    return `${method} /users/{id}`;
  }
  return `${method} ${path}`;
}

export function outcomeClass(status) {
  if (status < 300) {
    return 'success';
  }
  if (status === 403) {
    return 'forbidden';
  }
  return 'other';
}
