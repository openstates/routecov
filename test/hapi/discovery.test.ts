import { describe, expect, it } from 'vitest';
import { RECORDER_KEY, installRecorder } from '../../src/core/recorder.js';
import { attachHapi, type HapiServer } from '../../src/hapi.js';
import { HAPI_VERSIONS, LATEST_HAPI, useRecorder } from './support.js';

const PUBLIC = { posture: 'public' } as const;

function fakeServer(version: string): HapiServer {
  return { version, table: () => [], auth: { lookup: () => null }, events: { on: () => undefined } };
}

describe.each(HAPI_VERSIONS)('Hapi $version discovery', ({ Hapi }) => {
  const recorder = useRecorder();

  it('lists one route per method, with plugin prefixes and wildcard methods', async () => {
    const server = Hapi.server();
    server.route([
      { method: ['GET', 'POST'], path: '/v2/{any*}', handler: () => 'ok' },
      { method: '*', path: '/proxy/{any*}', handler: () => 'ok' },
    ]);
    await server.register(
      { name: 'users', register: (plugin) => plugin.route({ method: 'GET', path: '/users/{id}', handler: () => 'ok' }) },
      { routes: { prefix: '/v1' } },
    );

    attachHapi(server, { name: 'api' });

    expect(recorder().drain()).toMatchObject({
      applications: [{ adapter: 'hapi', app: 'api' }],
      inventory: {
        routes: [
          { app: 'api', method: '*', template: '/proxy/{any*}', auth: PUBLIC },
          { app: 'api', method: 'GET', template: '/v1/users/{id}', auth: PUBLIC },
          { app: 'api', method: 'GET', template: '/v2/{any*}', auth: PUBLIC },
          { app: 'api', method: 'POST', template: '/v2/{any*}', auth: PUBLIC },
        ],
      },
    });
  });

  it('includes routes added after the server was attached', () => {
    const server = Hapi.server();
    attachHapi(server, { name: 'api' });

    server.route({ method: 'GET', path: '/later', handler: () => 'ok' });

    expect(recorder().drain().inventory.routes).toEqual([{ app: 'api', method: 'GET', template: '/later', auth: PUBLIC }]);
  });

  it('uses the application name "default" when no name is given', () => {
    const server = Hapi.server();
    server.route({ method: 'GET', path: '/health', handler: () => 'ok' });

    attachHapi(server);

    expect(recorder().drain().inventory.routes).toEqual([
      { app: 'default', method: 'GET', template: '/health', auth: PUBLIC },
    ]);
  });

  it('counts each response once when the same server is attached twice with one name', async () => {
    const server = Hapi.server();
    server.route({ method: 'GET', path: '/health', handler: () => 'ok' });

    attachHapi(server, { name: 'api' });
    attachHapi(server, { name: 'api' });
    await server.inject('/health');

    expect(recorder().drain().requests).toEqual([
      { app: 'api', method: 'GET', template: '/health', status: 200, cases: [], count: 1 },
    ]);
  });

  it('rejects attaching one server under a second name', () => {
    const server = Hapi.server();
    attachHapi(server, { name: 'api' });

    expect(() => attachHapi(server, { name: 'admin' })).toThrow(
      'routecov: this Hapi server is already attached as application "api", so it cannot also be attached as "admin".',
    );
  });

  it('rejects an empty application name', () => {
    expect(() => attachHapi(Hapi.server(), { name: '' })).toThrow(
      'routecov: attachHapi() option "name" must be a non-empty string.',
    );
  });

  it('fails discovery with the adapter and application named when the route table cannot be read', () => {
    const server = Hapi.server();
    attachHapi(server, { name: 'api' });
    server.table = () => {
      throw new Error('route table unavailable');
    };

    expect(() => recorder().drain()).toThrow(
      'routecov: route discovery failed in the hapi adapter for application "api": route table unavailable',
    );
  });
});

describe('Hapi versions', () => {
  useRecorder();

  it.each(['19.2.1', '20.1.3', '22.0.0'])('rejects a server from Hapi %s with the supported versions', (version) => {
    expect(() => attachHapi(fakeServer(version))).toThrow(
      `routecov: the Hapi adapter supports @hapi/hapi ^20.2.0 and ^21.0.0, but the attached server is Hapi ${version}.`,
    );
  });

  it('rejects a value that is not a Hapi server', () => {
    expect(() => attachHapi({} as HapiServer)).toThrow('routecov: attachHapi() needs a Hapi server');
  });

  it('rejects a server object without auth.lookup()', () => {
    const server: HapiServer = { ...fakeServer('21.4.14'), auth: {} };

    expect(() => attachHapi(server)).toThrow('routecov: attachHapi() needs a Hapi server');
  });
});

describe('without a recorder', () => {
  it('does nothing, so requests sent before a recorder exists are never recorded', async () => {
    const server = LATEST_HAPI.server();
    server.route({ method: 'GET', path: '/health', handler: () => 'ok' });

    attachHapi(server, { name: 'api' });
    const recorder = installRecorder();
    await server.inject('/health');

    try {
      expect(recorder.drain()).toMatchObject({ applications: [], requests: [], unmatched: { total: 0 } });
    } finally {
      Reflect.deleteProperty(globalThis, RECORDER_KEY);
    }
  });
});
