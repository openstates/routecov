// Verifies the NestJS-on-Express behavior that routecov's NestJS adapter relies on
// (design.md Context, D4 and D5). Each compat project passes in its own installed Nest and
// Express packages, so the same checks run against every supported stack.
//
// Plain JavaScript has no decorator syntax, so Nest's decorators are applied by calling
// them the way TypeScript's compiled output does.
import assert from 'node:assert/strict';
import { METHODS } from 'node:http';
import { after, before, describe, it } from 'node:test';

const NON_NEST_ROUTES = ['GET /legacy/:id'];

function decorateClass(target, ...decorators) {
  for (const decorator of decorators) {
    decorator(target);
  }
}

function decorateMethod(target, methodName, ...decorators) {
  const descriptor = Object.getOwnPropertyDescriptor(target.prototype, methodName);
  for (const decorator of decorators) {
    decorator(target.prototype, methodName, descriptor);
  }
}

function defineGuard(common) {
  class AdminHeaderGuard {
    canActivate(context) {
      return context.switchToHttp().getRequest().headers.authorization === 'admin';
    }
  }
  decorateClass(AdminHeaderGuard, common.Injectable());
  return AdminHeaderGuard;
}

function defineUsersController(common, guard) {
  class UsersController {
    findOne() {
      return { id: 1 };
    }
    create() {
      return { created: true };
    }
    replace() {
      throw new common.ConflictException();
    }
    anyMethod() {
      return { any: true };
    }
  }
  decorateClass(UsersController, common.Controller('users'));
  decorateMethod(UsersController, 'findOne', common.Get(':id'));
  decorateMethod(UsersController, 'create', common.Post(), common.UseGuards(guard), common.SetMetadata('roles', ['admin']));
  decorateMethod(UsersController, 'replace', common.Put(':id'));
  decorateMethod(UsersController, 'anyMethod', common.All('any'));
  return UsersController;
}

function defineOtherControllers(common, guard) {
  class FilesController {
    read() {
      return { file: true };
    }
  }
  decorateClass(FilesController, common.Controller('files'));
  decorateMethod(FilesController, 'read', common.Get('*'));

  class HealthController {
    check() {
      return { ok: true };
    }
  }
  decorateClass(HealthController, common.Controller('health'), common.SetMetadata('isPublic', true));
  decorateMethod(HealthController, 'check', common.Get());

  class ReportsController {
    list() {
      return [];
    }
    latest() {
      return {};
    }
  }
  decorateClass(ReportsController, common.Controller({ path: 'reports', version: '1' }));
  decorateMethod(ReportsController, 'list', common.Get());
  decorateMethod(ReportsController, 'latest', common.Get('latest'), common.Version('2'));

  class SettingsController {
    show() {
      return {};
    }
  }
  decorateClass(SettingsController, common.Controller('settings'), common.UseGuards(guard));
  decorateMethod(SettingsController, 'show', common.Get());

  return { FilesController, HealthController, ReportsController, SettingsController };
}

function defineAppModule({ common, core }) {
  const guard = defineGuard(common);
  const UsersController = defineUsersController(common, guard);
  const { FilesController, HealthController, ReportsController, SettingsController } = defineOtherControllers(common, guard);

  class AdminModule {}
  decorateClass(AdminModule, common.Module({ controllers: [SettingsController] }));

  class AppModule {}
  decorateClass(
    AppModule,
    common.Module({
      imports: [AdminModule, core.RouterModule.register([{ path: 'admin', module: AdminModule }])],
      controllers: [UsersController, FilesController, HealthController, ReportsController],
    }),
  );
  return { AppModule, UsersController, HealthController, ReportsController, SettingsController };
}

function recordFinishedResponses(responses) {
  return (req, res) => {
    res.on('finish', () => {
      responses.push({
        request: `${req.method} ${req.originalUrl}`,
        baseUrl: req.baseUrl ?? null,
        route: req.route?.path ?? null,
        status: res.statusCode,
      });
    });
  };
}

function middlewareRecorder(responses) {
  const record = recordFinishedResponses(responses);
  return (req, res, next) => {
    record(req, res);
    next();
  };
}

function addNonNestRoutes(express, expressApp) {
  expressApp.get('/legacy/:id', (req, res) => res.json({ legacy: true }));
  const mounted = express.Router();
  mounted.get('/thing/:id', (req, res) => res.json({ mounted: true }));
  expressApp.use('/mounted', mounted);
}

// Builds the application the way NestJS tests commonly do: a testing module,
// createNestApplication, then listen(0) and requests over a real socket.
async function startApplication(stack) {
  const { common, testing, express } = stack;
  const definitions = defineAppModule(stack);
  const moduleRef = await testing.Test.createTestingModule({ imports: [definitions.AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  app.setGlobalPrefix('v2', { exclude: ['health'] });
  app.enableVersioning({ type: common.VersioningType.URI });

  const observed = { beforeInit: [], afterInit: [], serverListener: [] };
  app.use(middlewareRecorder(observed.beforeInit));
  addNonNestRoutes(express, app.getHttpAdapter().getInstance());
  await app.listen(0, '127.0.0.1');
  app.use(middlewareRecorder(observed.afterInit));
  app.getHttpServer().on('request', recordFinishedResponses(observed.serverListener));

  const { port } = app.getHttpServer().address();
  return { app, definitions, observed, baseUrl: `http://127.0.0.1:${port}` };
}

const REQUESTS = [
  { method: 'GET', path: '/v2/users/7' },
  { method: 'HEAD', path: '/v2/users/7' },
  { method: 'POST', path: '/v2/users' },
  { method: 'PUT', path: '/v2/users/7' },
  { method: 'DELETE', path: '/v2/users/any' },
  { method: 'GET', path: '/v2/files/a/b' },
  { method: 'GET', path: '/health' },
  { method: 'GET', path: '/v2/v1/reports' },
  { method: 'GET', path: '/v2/v2/reports/latest' },
  { method: 'GET', path: '/v2/admin/settings' },
  { method: 'GET', path: '/legacy/5' },
  { method: 'GET', path: '/mounted/thing/3' },
  { method: 'GET', path: '/v2/nope' },
  { method: 'GET', path: '/nope' },
  { method: 'POST', path: '/health' },
];

// Responses to matched routes. Unmatched requests differ per stack, so each stack lists
// those itself in `unmatchedResponses`. filesRoute is the Express path of the
// `@Get('*')` handler, which Nest converts for Express 5.
function expectedResponses(stack) {
  return [
    { request: 'GET /v2/users/7', baseUrl: '', route: '/v2/users/:id', status: 200 },
    { request: 'HEAD /v2/users/7', baseUrl: '', route: '/v2/users/:id', status: 200 },
    { request: 'POST /v2/users', baseUrl: '', route: '/v2/users', status: 403 },
    { request: 'PUT /v2/users/7', baseUrl: '', route: '/v2/users/:id', status: 409 },
    { request: 'DELETE /v2/users/any', baseUrl: '', route: '/v2/users/any', status: 200 },
    { request: 'GET /v2/files/a/b', baseUrl: '', route: stack.filesRoute, status: 200 },
    { request: 'GET /health', baseUrl: '', route: '/health', status: 200 },
    { request: 'GET /v2/v1/reports', baseUrl: '', route: '/v2/v1/reports', status: 200 },
    { request: 'GET /v2/v2/reports/latest', baseUrl: '', route: '/v2/v2/reports/latest', status: 200 },
    { request: 'GET /v2/admin/settings', baseUrl: '', route: '/v2/admin/settings', status: 403 },
    { request: 'GET /legacy/5', baseUrl: '', route: '/legacy/:id', status: 200 },
    { request: 'GET /mounted/thing/3', baseUrl: '/mounted', route: '/thing/:id', status: 200 },
    ...stack.unmatchedResponses,
  ];
}

function expectedExpressRoutes(stack) {
  return [
    '* /v2/users/any',
    'GET /health',
    'GET /legacy/:id',
    'GET /v2/admin/settings',
    `GET ${stack.filesRoute}`,
    'GET /v2/users/:id',
    'GET /v2/v1/reports',
    'GET /v2/v2/reports/latest',
    'POST /v2/users',
    'PUT /v2/users/:id',
    ...stack.nestNotFoundRoutes,
  ].sort();
}

async function sendRequests(baseUrl) {
  for (const { method, path } of REQUESTS) {
    const response = await fetch(`${baseUrl}${path}`, { method });
    await response.arrayBuffer();
  }
}

async function waitForCount(list, count) {
  const deadline = Date.now() + 2000;
  while (list.length < count && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

// Express 5 marks an all-methods route with `_all`. Express 4's app.all(), which Nest's
// @All() uses, instead flags every method in http.METHODS on the route.
function routeMethods(route) {
  const flagged = Object.keys(route.methods).filter((method) => route.methods[method]);
  const coversEveryMethod = METHODS.every((method) => flagged.includes(method.toLowerCase()));
  if (flagged.includes('_all') || coversEveryMethod) {
    return ['*'];
  }
  return flagged.map((method) => method.toUpperCase());
}

function expressRouteKeys(router) {
  return router.stack
    .filter((layer) => layer.route)
    .flatMap((layer) => routeMethods(layer.route).map((method) => `${method} ${layer.route.path}`))
    .sort();
}

function routerOf(app, stack) {
  return app.getHttpAdapter().getInstance()[stack.routerProperty];
}

// Routes inside a mounted router keep paths relative to the mount; Express stores the
// mount path only as a matcher, not as a string.
function mountedRouterRouteKeys(router) {
  return router.stack
    .filter((layer) => !layer.route && Array.isArray(layer.handle?.stack))
    .map((layer) => expressRouteKeys(layer.handle))
    .filter((keys) => keys.length > 0);
}

function withLeadingSlash(path) {
  return path.startsWith('/') ? path : `/${path}`;
}

function modulePathOf(wrapper, modulesContainer, constants) {
  const moduleClass = wrapper.host.metatype;
  return (
    Reflect.getMetadata(constants.MODULE_PATH + modulesContainer.applicationId, moduleClass) ??
    Reflect.getMetadata(constants.MODULE_PATH, moduleClass)
  );
}

function requestMethodName(common, requestMethod) {
  const name = common.RequestMethod[requestMethod];
  return name === 'ALL' ? '*' : name;
}

// Computes each handler's registered path from Nest metadata with Nest's own
// RoutePathFactory, then applies the HTTP adapter's path conversion where it has one.
function nestRouteKeys(app, stack) {
  const { common, core, constants, RoutePathFactory } = stack;
  const modulesContainer = app.get(core.ModulesContainer);
  const applicationConfig = app.get(core.ApplicationConfig);
  const pathFactory = new RoutePathFactory(applicationConfig);
  const adapter = app.getHttpAdapter();
  const keys = [];
  for (const wrapper of new core.DiscoveryService(modulesContainer).getControllers()) {
    const controller = wrapper.metatype;
    for (const methodName of new core.MetadataScanner().getAllMethodNames(controller.prototype)) {
      const handler = controller.prototype[methodName];
      const methodPath = Reflect.getMetadata(constants.PATH_METADATA, handler);
      if (methodPath === undefined) {
        continue;
      }
      const requestMethod = Reflect.getMetadata(constants.METHOD_METADATA, handler);
      const paths = pathFactory.create(
        {
          ctrlPath: withLeadingSlash(Reflect.getMetadata(constants.PATH_METADATA, controller)),
          methodPath: withLeadingSlash(methodPath),
          modulePath: modulePathOf(wrapper, modulesContainer, constants),
          globalPrefix: withLeadingSlash(applicationConfig.getGlobalPrefix()),
          versioningOptions: applicationConfig.getVersioning(),
          controllerVersion: Reflect.getMetadata(constants.VERSION_METADATA, controller),
          methodVersion: Reflect.getMetadata(constants.VERSION_METADATA, handler),
        },
        requestMethod,
      );
      for (const path of paths) {
        const registeredPath = typeof adapter.normalizePath === 'function' ? adapter.normalizePath(path) : path;
        keys.push(`${requestMethodName(common, requestMethod)} ${registeredPath}`);
      }
    }
  }
  return keys.sort();
}

export function defineNestSpike(stack) {
  describe(stack.label, () => {
    let running;
    before(async () => {
      running = await startApplication(stack);
      await sendRequests(running.baseUrl);
      await waitForCount(running.observed.serverListener, REQUESTS.length);
    });
    after(() => running?.app.close());

    it('runs the expected package versions', () => {
      assert.deepEqual(stack.installedVersions(), stack.expectedVersions);
    });

    it(`keeps every route on the Express app's own router, at app.${stack.routerProperty}`, () => {
      assert.deepEqual(expressRouteKeys(routerOf(running.app, stack)), expectedExpressRoutes(stack));
    });

    it('middleware added with app.use() before init sees req.route.path and the status at finish', () => {
      assert.deepEqual(running.observed.beforeInit, expectedResponses(stack));
    });

    it('middleware added with app.use() after init sees no matched request', () => {
      assert.deepEqual(running.observed.afterInit, stack.afterInitResponses);
    });

    it("an HTTP server 'request' listener sees the same as early middleware, whenever it is added", () => {
      assert.deepEqual(running.observed.serverListener, expectedResponses(stack));
    });

    it('DiscoveryService works without DiscoveryModule when built from ModulesContainer', () => {
      const { core } = stack;
      assert.throws(() => running.app.get(core.DiscoveryService));
      const controllers = new core.DiscoveryService(running.app.get(core.ModulesContainer)).getControllers();

      assert.deepEqual(controllers.map((wrapper) => wrapper.metatype.name).sort(), [
        'FilesController',
        'HealthController',
        'ReportsController',
        'SettingsController',
        'UsersController',
      ]);
    });

    it('reads guards, versions and custom keys from controller and handler metadata', () => {
      const { constants } = stack;
      const { UsersController, HealthController, ReportsController, SettingsController } = running.definitions;
      const create = UsersController.prototype.create;

      assert.equal(Reflect.getMetadata(constants.GUARDS_METADATA, create).length, 1);
      assert.deepEqual(Reflect.getMetadata('roles', create), ['admin']);
      assert.equal(Reflect.getMetadata(constants.GUARDS_METADATA, UsersController.prototype.findOne), undefined);
      assert.equal(Reflect.getMetadata(constants.GUARDS_METADATA, SettingsController).length, 1);
      assert.equal(Reflect.getMetadata('isPublic', HealthController), true);
      assert.equal(Reflect.getMetadata(constants.VERSION_METADATA, ReportsController), '1');
      assert.equal(Reflect.getMetadata(constants.VERSION_METADATA, ReportsController.prototype.latest), '2');
    });

    it('RoutePathFactory output joins every Nest handler to exactly one Express route', () => {
      const notFromNestHandlers = [...NON_NEST_ROUTES, ...stack.nestNotFoundRoutes];
      const expressNestRoutes = expressRouteKeys(routerOf(running.app, stack)).filter(
        (key) => !notFromNestHandlers.includes(key),
      );

      assert.deepEqual(nestRouteKeys(running.app, stack), expressNestRoutes);
    });

    it('routes added outside Nest controllers appear on the router without a Nest handler', () => {
      const router = routerOf(running.app, stack);
      const nestKeys = nestRouteKeys(running.app, stack);

      for (const key of [...NON_NEST_ROUTES, ...stack.nestNotFoundRoutes]) {
        assert.ok(expressRouteKeys(router).includes(key), `${key} is on the Express router`);
        assert.ok(!nestKeys.includes(key), `${key} has no Nest handler`);
      }
      assert.deepEqual(mountedRouterRouteKeys(router), stack.mountedRouterRoutes);
    });
  });
}
