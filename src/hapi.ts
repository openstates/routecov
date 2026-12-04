// Hapi adapter: `attachHapi(server, { name })` records a Hapi 20 or 21 server's routes,
// auth posture and responses during a routecov coverage run.
export { attachHapi, type AttachHapiOptions } from './hapi/attach.js';
export type { HapiServer } from './hapi/server.js';
