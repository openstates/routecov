// FIXTURE_EXEMPT_REASON lets the integration tests make the exemption invalid.
import { defineConfig } from 'routecov';

export default defineConfig({
  exempt: [{ route: 'GET /health', reason: process.env.FIXTURE_EXEMPT_REASON ?? 'probed by the load balancer' }],
});
