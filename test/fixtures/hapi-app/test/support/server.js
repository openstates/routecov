import { attachHapi } from 'routecov/hapi';
import { createServer } from '../../src/server.js';

// Builds the application's server for one test file and attaches it to routecov.
// Without a routecov coverage run, attachHapi() does nothing.
export async function createTestServer() {
  const server = await createServer();
  attachHapi(server, { name: 'api' });
  await server.initialize();
  return server;
}
