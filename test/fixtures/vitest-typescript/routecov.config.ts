// Builds part of the configuration from the application's own route list, imported
// without a file extension. FIXTURE_ALLOW_REASON lets the integration tests make an entry
// invalid.
import { defineConfig } from 'routecov';
import { Posture, routes } from './src/routes';

const reason = process.env.FIXTURE_ALLOW_REASON ?? 'health check for the load balancer';

export default defineConfig({
  labels: [{ name: 'accounts', route: '* /accounts/**' }],
  publicRoutes: {
    allow: routes
      .filter((route) => route.auth.posture === Posture.Public)
      .map((route) => ({ route: `${route.method} ${route.template}`, reason })),
  },
});
