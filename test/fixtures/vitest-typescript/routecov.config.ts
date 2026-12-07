// Builds part of the configuration from the application's own route list, imported
// without a file extension. FIXTURE_ALLOW_REASON lets the integration tests make an entry
// invalid, and FIXTURE_ALLOW_PUBLIC=false empties the allowlist so the public route
// policy fails.
import { defineConfig } from 'routecov';
import { Posture, routes } from './src/routes';

const reason = process.env.FIXTURE_ALLOW_REASON ?? 'health check for the load balancer';
const allowed = process.env.FIXTURE_ALLOW_PUBLIC === 'false' ? [] : routes;

export default defineConfig({
  labels: [{ name: 'accounts', route: '* /accounts/**' }],
  publicRoutes: {
    enforce: true,
    allow: allowed
      .filter((route) => route.auth.posture === Posture.Public)
      .map((route) => ({ route: `${route.method} ${route.template}`, reason })),
  },
});
