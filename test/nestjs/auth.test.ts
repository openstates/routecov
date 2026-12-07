import {
  Controller,
  Delete,
  Get,
  Injectable,
  Put,
  SetMetadata,
  UseGuards,
  type CanActivate,
  type ExecutionContext,
} from '@nestjs/common';
import { APP_GUARD, Reflector } from '@nestjs/core';
import { describe, expect, it } from 'vitest';
import type { AuthDetails } from '../../src/core/route.js';
import { attachNest } from '../../src/nestjs.js';
import { listen, NEST_STACK, send, useApps, useRecorder } from './support.js';

const IS_PUBLIC = 'isPublic';
const Public = () => SetMetadata(IS_PUBLIC, true);
const Roles = (...roles: string[]) => SetMetadata('roles', roles);

function hasToken(context: ExecutionContext): boolean {
  return context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>().headers.authorization !== undefined;
}

@Injectable()
class TokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    return hasToken(context);
  }
}

// A global guard that lets handlers marked public through, as applications that protect
// every route by default commonly do.
@Injectable()
class GlobalTokenGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const isPublic = this.reflector.getAllAndOverride<boolean | undefined>(IS_PUBLIC, [context.getHandler(), context.getClass()]);
    return isPublic === true || hasToken(context);
  }
}

@Controller('accounts')
class AccountsController {
  @Get()
  list() {
    return [];
  }

  @UseGuards(TokenGuard)
  @Get(':id')
  findOne() {
    return {};
  }

  @Roles('admin')
  @Delete(':id')
  remove() {
    return {};
  }
}

@UseGuards(TokenGuard)
@Roles('member')
@Controller('settings')
class SettingsController {
  @Get()
  show() {
    return {};
  }

  @Roles('owner', 'admin')
  @Put()
  update() {
    return {};
  }

  @Public()
  @Get('status')
  status() {
    return {};
  }
}

@Controller('profile')
class ProfileController {
  @Get()
  show() {
    return {};
  }

  @Public()
  @Get('avatar')
  avatar() {
    return {};
  }
}

function route(method: string, template: string, auth: AuthDetails) {
  return { app: 'api', method, template, auth };
}

interface ExpressRouterLayer {
  readonly route?: { readonly path: string; readonly methods: Record<string, boolean> };
}

// Express 4 keeps the router at app._router and Express 5 at app.router.
function routerStack(expressApp: unknown): ExpressRouterLayer[] {
  const app = expressApp as { _router?: { stack: ExpressRouterLayer[] }; router?: { stack: ExpressRouterLayer[] } };
  const router = app._router ?? app.router;
  if (router === undefined) {
    throw new Error('The Express application has no router.');
  }
  return router.stack;
}

describe(`NestJS auth posture (${NEST_STACK})`, () => {
  const recorder = useRecorder();
  const createApp = useApps();

  it('reports routes with guards on the handler or controller as protected, and others as public', async () => {
    const app = await createApp({ controllers: [AccountsController, SettingsController] });
    attachNest(app, { name: 'api' });
    await app.init();

    expect(recorder().drain().inventory.routes).toEqual([
      route('GET', '/accounts', { posture: 'public' }),
      route('DELETE', '/accounts/:id', { posture: 'public' }),
      route('GET', '/accounts/:id', { posture: 'protected' }),
      route('GET', '/settings', { posture: 'protected' }),
      route('PUT', '/settings', { posture: 'protected' }),
      route('GET', '/settings/status', { posture: 'protected' }),
    ]);
  });

  it('reports auth keys as protected with their roles, and public keys as public', async () => {
    const app = await createApp({ controllers: [AccountsController, SettingsController] });
    attachNest(app, { name: 'api', authKeys: ['roles'], publicKeys: [IS_PUBLIC] });
    await app.init();

    expect(recorder().drain().inventory.routes).toEqual([
      route('GET', '/accounts', { posture: 'public' }),
      route('DELETE', '/accounts/:id', { posture: 'protected', roles: ['admin'] }),
      route('GET', '/accounts/:id', { posture: 'protected' }),
      route('GET', '/settings', { posture: 'protected', roles: ['member'] }),
      route('PUT', '/settings', { posture: 'protected', roles: ['admin', 'owner'] }),
      route('GET', '/settings/status', { posture: 'public' }),
    ]);
  });

  it('reports every route as protected under a global guard unless it carries a public key', async () => {
    const app = await createApp({ controllers: [ProfileController], providers: [{ provide: APP_GUARD, useClass: GlobalTokenGuard }] });
    attachNest(app, { name: 'api', publicKeys: [IS_PUBLIC], globalAuth: true });
    const url = await listen(app);

    expect(await send(`${url}/profile`)).toBe(403);
    expect(await send(`${url}/profile/avatar`)).toBe(200);

    expect(recorder().drain()).toMatchObject({
      inventory: {
        routes: [route('GET', '/profile', { posture: 'protected' }), route('GET', '/profile/avatar', { posture: 'public' })],
      },
      requests: [
        { app: 'api', method: 'GET', template: '/profile', status: 403, count: 1 },
        { app: 'api', method: 'GET', template: '/profile/avatar', status: 200, count: 1 },
      ],
    });
  });

  it('fails discovery, naming the controller and handler, when a handler has no matching Express route', async () => {
    const app = await createApp({ controllers: [AccountsController] });
    attachNest(app, { name: 'api' });
    await app.init();
    const stack = routerStack(app.getHttpAdapter().getInstance());
    stack.splice(
      stack.findIndex((layer) => layer.route?.path === '/accounts/:id' && layer.route.methods.get === true),
      1,
    );

    expect(() => recorder().drain()).toThrow(
      'routecov: route discovery failed in the nestjs adapter for application "api": AccountsController.findOne is ' +
        'registered by NestJS at GET /accounts/:id, but the Express router has no route with that method and path',
    );
  });
});
