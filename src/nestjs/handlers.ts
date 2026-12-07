// Computes the Express paths of every NestJS handler the way Nest registers them (design
// D5): Nest's own RoutePathFactory, given the metadata that Nest's RoutesResolver and
// RouterExplorer pass it, followed by the HTTP adapter's normalizePath() where it exists.
// RoutePathFactory and the shared-utils helper are deep imports; both have the same API on
// Nest 10 and 12 (verified in compat/nest-10 and compat/nest-12).
import { RequestMethod, type VersioningOptions } from '@nestjs/common';
import { METHOD_METADATA, MODULE_PATH, PATH_METADATA, VERSION_METADATA } from '@nestjs/common/constants.js';
import { addLeadingSlash } from '@nestjs/common/utils/shared.utils.js';
import { ApplicationConfig, DiscoveryService, MetadataScanner, ModulesContainer } from '@nestjs/core';
import { RoutePathFactory } from '@nestjs/core/router/route-path-factory.js';
import type { SupportedNestApplication } from './application.js';
import { ALL_METHODS } from './express.js';
import { getMetadata } from './metadata.js';

type RoutePathMetadata = Parameters<RoutePathFactory['create']>[0];

/** One path that Nest registers on Express for a handler. */
export interface HandlerRoute {
  readonly method: string;
  readonly template: string;
  readonly controller: object;
  readonly handler: object;
  /** `Controller.method`, as error messages name the handler. */
  readonly name: string;
}

export interface HandlerRoutes {
  readonly routes: HandlerRoute[];
  /** Paths where Nest 12 adds an all-methods route that answers method misses with 404. */
  readonly notFoundPaths: ReadonlySet<string>;
}

interface PathContext {
  readonly factory: RoutePathFactory;
  readonly globalPrefix: string;
  readonly versioning: VersioningOptions | undefined;
  readonly applicationId: string;
  readonly normalizePath: (path: string) => string;
}

interface ControllerPaths {
  readonly controller: { readonly name: string };
  readonly ctrlPaths: readonly string[];
  readonly modulePath: string | undefined;
  readonly controllerVersion: RoutePathMetadata['controllerVersion'];
}

interface ControllerWrapper {
  readonly metatype: unknown;
  readonly host?: { readonly metatype: unknown };
}

// Decorators store a path as a string or an array of strings.
function pathList(value: unknown): string[] {
  const paths = Array.isArray(value) ? value : [value];
  return paths.filter((path): path is string => typeof path === 'string');
}

function methodKey(requestMethod: unknown): string | undefined {
  if (requestMethod === RequestMethod.ALL) {
    return ALL_METHODS;
  }
  return typeof requestMethod === 'number' ? RequestMethod[requestMethod] : undefined;
}

// A RouterModule path is stored under a key that includes the application's id, so one
// module can be mounted at different paths in different applications.
function modulePathOf(wrapper: ControllerWrapper, applicationId: string): string | undefined {
  const moduleClass = wrapper.host?.metatype;
  if (typeof moduleClass !== 'function') {
    return undefined;
  }
  const modulePath = getMetadata(MODULE_PATH + applicationId, moduleClass) ?? getMetadata(MODULE_PATH, moduleClass);
  return modulePath as string | undefined;
}

// Nest applies the versioning default to controllers without their own version.
function controllerVersionOf(controller: object, versioning: VersioningOptions | undefined): ControllerPaths['controllerVersion'] {
  if (versioning === undefined) {
    return undefined;
  }
  const version = getMetadata(VERSION_METADATA, controller) ?? versioning.defaultVersion;
  return version as ControllerPaths['controllerVersion'];
}

function handlerRoutes(controllerPaths: ControllerPaths, handler: object, name: string, context: PathContext): HandlerRoute[] {
  const methodPaths = pathList(getMetadata(PATH_METADATA, handler));
  const requestMethod = getMetadata(METHOD_METADATA, handler) as RequestMethod;
  const method = methodKey(requestMethod);
  if (method === undefined) {
    throw new Error(`${name} has request method ${String(requestMethod)}, which @nestjs/common does not define`);
  }
  const metadata: RoutePathMetadata = {
    modulePath: controllerPaths.modulePath,
    globalPrefix: context.globalPrefix,
    versioningOptions: context.versioning,
    controllerVersion: controllerPaths.controllerVersion,
    methodVersion: getMetadata(VERSION_METADATA, handler) as RoutePathMetadata['methodVersion'],
  };
  return controllerPaths.ctrlPaths.flatMap((ctrlPath) =>
    methodPaths.flatMap((methodPath) =>
      context.factory
        .create({ ...metadata, ctrlPath, methodPath: addLeadingSlash(methodPath) }, requestMethod)
        .map((path) => ({ method, template: context.normalizePath(path), controller: controllerPaths.controller, handler, name })),
    ),
  );
}

function controllerRoutes(wrapper: ControllerWrapper, context: PathContext, scanner: MetadataScanner): HandlerRoute[] {
  const controller = wrapper.metatype;
  if (typeof controller !== 'function') {
    return [];
  }
  const controllerPaths: ControllerPaths = {
    controller,
    ctrlPaths: pathList(getMetadata(PATH_METADATA, controller)).map((path) => addLeadingSlash(path)),
    modulePath: modulePathOf(wrapper, context.applicationId),
    controllerVersion: controllerVersionOf(controller, context.versioning),
  };
  const prototype = controller.prototype as Record<string, unknown>;
  return scanner.getAllMethodNames(prototype).flatMap((methodName) => {
    const handler = prototype[methodName];
    if (typeof handler !== 'function' || getMetadata(PATH_METADATA, handler) === undefined) {
      return [];
    }
    return handlerRoutes(controllerPaths, handler, `${controller.name}.${methodName}`, context);
  });
}

// Nest 12 adds these routes in setNotFoundHandler(), only under a global prefix, at the
// paths getExcludedRoutePaths() returns once every handler's paths have been created.
// Nest 10 adds none and has no getExcludedRoutePaths().
function notFoundPaths(context: PathContext): Set<string> {
  const factory = context.factory as { getExcludedRoutePaths?: () => ReadonlyArray<{ readonly path: string }> };
  if (!context.globalPrefix || typeof factory.getExcludedRoutePaths !== 'function') {
    return new Set();
  }
  return new Set(factory.getExcludedRoutePaths().map((route) => addLeadingSlash(route.path)));
}

function createPathContext(app: SupportedNestApplication, modulesContainer: ModulesContainer): PathContext {
  const config = app.get(ApplicationConfig) as ApplicationConfig;
  const adapter = app.getHttpAdapter() as { normalizePath?: (path: string) => string };
  return {
    factory: new RoutePathFactory(config),
    globalPrefix: addLeadingSlash(config.getGlobalPrefix()),
    versioning: config.getVersioning(),
    applicationId: modulesContainer.applicationId,
    normalizePath: (path) => (typeof adapter.normalizePath === 'function' ? adapter.normalizePath(path) : path),
  };
}

/** Lists every path Nest registers on Express for the application's controllers. */
export function listHandlerRoutes(app: SupportedNestApplication): HandlerRoutes {
  const modulesContainer = app.get(ModulesContainer) as ModulesContainer;
  const context = createPathContext(app, modulesContainer);
  const scanner = new MetadataScanner();
  const routes = new DiscoveryService(modulesContainer)
    .getControllers()
    .flatMap((wrapper) => controllerRoutes(wrapper, context, scanner));
  return { routes, notFoundPaths: notFoundPaths(context) };
}
