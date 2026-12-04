export enum Posture {
  Public = 'public',
  Protected = 'protected',
}

export interface Route {
  readonly method: string;
  readonly template: string;
  readonly auth: { readonly posture: Posture };
}

export const routes: readonly Route[] = [
  { method: 'GET', template: '/status', auth: { posture: Posture.Public } },
  { method: 'GET', template: '/accounts/:id', auth: { posture: Posture.Protected } },
];

export function handle(method: string, path: string): { route: Route | undefined; status: number } {
  const template = path.startsWith('/accounts/') ? '/accounts/:id' : path;
  const route = routes.find((candidate) => candidate.method === method && candidate.template === template);
  return { route, status: route === undefined ? 404 : 200 };
}
