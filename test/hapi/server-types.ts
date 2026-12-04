// Compile-time check, run by `npm run typecheck`: servers typed with Hapi 21's bundled
// declarations and with @types/hapi__hapi 20 are accepted by attachHapi().
import type { Server as Hapi20Server } from 'hapi20-types';
import type { Server as Hapi21Server } from 'hapi21';
import type { HapiServer } from '../../src/hapi.js';

export function acceptHapi20Server(server: Hapi20Server): HapiServer {
  return server;
}

export function acceptHapi21Server(server: Hapi21Server): HapiServer {
  return server;
}
