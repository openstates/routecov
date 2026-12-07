import { All, Controller, Get, Module, Version, VersioningType } from '@nestjs/common';
import { RouterModule } from '@nestjs/core';
import express from 'express';
import { describe, expect, it } from 'vitest';
import { sortRoutes, type AuthDetails } from '../../src/core/route.js';
import { attachNest } from '../../src/nestjs.js';
import { listen, NEST_MAJOR, NEST_STACK, send, useApps, useRecorder } from './support.js';

const PUBLIC: AuthDetails = { posture: 'public' };
const UNKNOWN: AuthDetails = { posture: 'unknown' };

function route(method: string, template: string, auth: AuthDetails = PUBLIC) {
  return { app: 'api', method, template, auth };
}

function request(method: string, template: string, status: number) {
  return { app: 'api', method, template, status, cases: [], count: 1 };
}

@Controller('organizations')
class OrganizationsController {
  @Get(':orgId')
  findOne() {
    return {};
  }
}

@Controller({ path: 'users', version: '2' })
class VersionedUsersController {
  @Get(':id')
  findOne() {
    return {};
  }

  @Version('3')
  @Get('latest')
  latest() {
    return {};
  }

  @Version(['1', '2'])
  @Get('legacy')
  legacy() {
    return {};
  }
}

@Controller('reports')
class ReportsController {
  @Get()
  list() {
    return [];
  }
}

@Controller('settings')
class SettingsController {
  @Get()
  show() {
    return {};
  }
}

@Module({ controllers: [SettingsController] })
class AdminModule {}

@Controller('health')
class HealthController {
  @Get()
  check() {
    return { ok: true };
  }
}

@Controller(['files', 'documents'])
class FilesController {
  @Get('*')
  read() {
    return {};
  }

  @All('any')
  any() {
    return {};
  }
}

// Nest 12 converts legacy wildcards for Express 5 with the adapter's normalizePath().
const WILDCARD = NEST_MAJOR >= 12 ? '{*path}' : '*';

describe(`NestJS route discovery (${NEST_STACK})`, () => {
  const recorder = useRecorder();
  const createApp = useApps();

  it('lists routes with the global prefix and path parameters', async () => {
    const app = await createApp({ controllers: [OrganizationsController] });
    app.setGlobalPrefix('v2');
    attachNest(app, { name: 'api' });
    await app.init();

    expect(recorder().drain().inventory.routes).toEqual([route('GET', '/v2/organizations/:orgId')]);
  });

  it('lists URI-versioned routes, including handler versions and the default version', async () => {
    const app = await createApp({ controllers: [VersionedUsersController, ReportsController] });
    app.setGlobalPrefix('api');
    app.enableVersioning({ type: VersioningType.URI, defaultVersion: '1' });
    attachNest(app, { name: 'api' });
    const url = await listen(app);

    expect(await send(`${url}/api/v2/users/7`)).toBe(200);

    expect(recorder().drain()).toMatchObject({
      inventory: {
        routes: [
          route('GET', '/api/v1/reports'),
          route('GET', '/api/v1/users/legacy'),
          route('GET', '/api/v2/users/:id'),
          route('GET', '/api/v2/users/legacy'),
          route('GET', '/api/v3/users/latest'),
        ],
      },
      requests: [request('GET', '/api/v2/users/:id', 200)],
    });
  });

  it('lists routes under a RouterModule path', async () => {
    const app = await createApp({ imports: [AdminModule, RouterModule.register([{ path: 'admin', module: AdminModule }])] });
    app.setGlobalPrefix('v2');
    attachNest(app, { name: 'api' });
    await app.init();

    expect(recorder().drain().inventory.routes).toEqual([route('GET', '/v2/admin/settings')]);
  });

  it('lists a route excluded from the global prefix once, and reports other requests to it as unmatched', async () => {
    const app = await createApp({ controllers: [HealthController, OrganizationsController] });
    app.setGlobalPrefix('v2', { exclude: ['health'] });
    attachNest(app, { name: 'api' });
    const url = await listen(app);

    expect(await send(`${url}/health`)).toBe(200);
    expect(await send(`${url}/health`, { method: 'POST' })).toBe(404);
    expect(await send(`${url}/v2/missing`)).toBe(404);

    expect(recorder().drain()).toMatchObject({
      inventory: { routes: [route('GET', '/health'), route('GET', '/v2/organizations/:orgId')] },
      requests: [request('GET', '/health', 200)],
      unmatched: {
        total: 2,
        examples: [
          { app: 'api', method: 'POST', path: '/health', status: 404, count: 1 },
          { app: 'api', method: 'GET', path: '/v2/missing', status: 404, count: 1 },
        ],
      },
    });
  });

  it('lists every controller path, wildcard routes as Express stores them, and @All() routes as *', async () => {
    const app = await createApp({ controllers: [FilesController] });
    app.setGlobalPrefix('v2');
    attachNest(app, { name: 'api' });
    const url = await listen(app);

    expect(await send(`${url}/v2/files/a/b`)).toBe(200);
    expect(await send(`${url}/v2/documents/any`, { method: 'DELETE' })).toBe(200);

    expect(recorder().drain()).toMatchObject({
      inventory: {
        routes: sortRoutes([
          route('*', '/v2/documents/any'),
          route('GET', `/v2/documents/${WILDCARD}`),
          route('*', '/v2/files/any'),
          route('GET', `/v2/files/${WILDCARD}`),
        ]),
      },
      requests: [request('*', '/v2/documents/any', 200), request('GET', `/v2/files/${WILDCARD}`, 200)],
    });
  });

  it('lists routes added to Express directly as unknown, and leaves out mounted routers and non-string paths', async () => {
    const app = await createApp({ controllers: [OrganizationsController] });
    attachNest(app, { name: 'api' });
    const expressApp = app.getHttpAdapter().getInstance() as express.Express;
    expressApp.get('/legacy/:id', (req, res) => {
      res.json({ legacy: true });
    });
    // app.all() flags every method on the route, while route.all() flags `_all`.
    expressApp.all('/hooks', (req, res) => {
      res.json({ hook: true });
    });
    expressApp.route('/webhooks').all((req, res) => {
      res.json({ hook: true });
    });
    expressApp.get(/^\/pattern$/, (req, res) => {
      res.json({ pattern: true });
    });
    expressApp.get(['/first', '/second'], (req, res) => {
      res.json({ paths: true });
    });
    const mounted = express.Router();
    mounted.get('/thing/:id', (req, res) => {
      res.json({ mounted: true });
    });
    expressApp.use('/mounted', mounted);
    const url = await listen(app);

    expect(await send(`${url}/legacy/5`)).toBe(200);
    expect(await send(`${url}/hooks`, { method: 'PATCH' })).toBe(200);
    expect(await send(`${url}/webhooks`, { method: 'PUT' })).toBe(200);
    expect(await send(`${url}/mounted/thing/3`)).toBe(200);
    expect(await send(`${url}/pattern`)).toBe(200);
    expect(await send(`${url}/second`)).toBe(200);

    expect(recorder().drain()).toMatchObject({
      inventory: {
        routes: [
          route('*', '/hooks', UNKNOWN),
          route('GET', '/legacy/:id', UNKNOWN),
          route('GET', '/organizations/:orgId'),
          route('*', '/webhooks', UNKNOWN),
        ],
      },
      requests: [request('*', '/hooks', 200), request('GET', '/legacy/:id', 200), request('*', '/webhooks', 200)],
      unmatched: {
        total: 3,
        examples: [
          { app: 'api', method: 'GET', path: '/mounted/thing/3', status: 200, count: 1 },
          { app: 'api', method: 'GET', path: '/pattern', status: 200, count: 1 },
          { app: 'api', method: 'GET', path: '/second', status: 200, count: 1 },
        ],
      },
    });
  });

  it('lists no routes before the application is initialized, and keeps listing them after it closes', async () => {
    const app = await createApp({ controllers: [OrganizationsController] });
    attachNest(app, { name: 'api' });

    expect(recorder().drain().inventory.routes).toEqual([]);

    attachNest(app, { name: 'api' });
    await app.init();
    await app.close();

    expect(recorder().drain().inventory.routes).toEqual([route('GET', '/organizations/:orgId')]);
  });
});
