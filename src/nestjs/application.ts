// The parts of a NestJS application the adapter uses, and the checks made when attaching.
// The public type is structural, so routecov's declarations never import Nest's own types.
//
// The adapter reads Nest internals (design D5) from the @nestjs/core that routecov itself
// resolves as a peer dependency. The version check therefore reads that copy, and attaching
// fails unless the application uses the same copy.
import { ModulesContainer } from '@nestjs/core';
import nestCoreManifest from '@nestjs/core/package.json' with { type: 'json' };

/** The parts of a NestJS application that routecov uses. Nest 10, 11 and 12 applications match it. */
export interface NestApplication {
  getHttpAdapter(): { getType(): string; getInstance(): unknown };
  use(...args: unknown[]): unknown;
  get(typeOrToken: unknown): unknown;
}

/**
 * A NestJS application whose shape was checked when attaching. `isInitialized` is not part
 * of Nest's public interface, but Nest 10 and 12 both keep it on the application and set
 * it at the end of `init()`, and `close()` leaves it set.
 */
export interface SupportedNestApplication extends NestApplication {
  readonly isInitialized: boolean;
}

export const NEST_CORE_VERSION: string = nestCoreManifest.version;

const SUPPORTED_MAJORS: readonly number[] = [10, 11, 12];
const SUPPORTED_VERSIONS = '^10.0.0, ^11.0.0 and ^12.0.0';

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function hasMethod(value: Record<string, unknown>, name: string): boolean {
  return typeof value[name] === 'function';
}

function isNestApplication(value: unknown): value is SupportedNestApplication {
  return (
    isObject(value) &&
    hasMethod(value, 'getHttpAdapter') &&
    hasMethod(value, 'use') &&
    hasMethod(value, 'get') &&
    typeof value.isInitialized === 'boolean'
  );
}

function assertSupportedNestVersion(): void {
  const major = Number(/^(\d+)\./.exec(NEST_CORE_VERSION)?.[1]);
  if (!SUPPORTED_MAJORS.includes(major)) {
    throw new Error(
      `routecov: the NestJS adapter supports @nestjs/core ${SUPPORTED_VERSIONS}, ` +
        `but the installed @nestjs/core is ${NEST_CORE_VERSION}.`,
    );
  }
}

function assertExpressPlatform(app: SupportedNestApplication): void {
  const platform = app.getHttpAdapter().getType();
  if (platform !== 'express') {
    throw new Error(
      'routecov: the NestJS adapter supports only the Express platform in this version, ' +
        `but the application uses the ${platform} platform.`,
    );
  }
}

// Nest resolves providers by class, so the application finds routecov's ModulesContainer
// only when both use one copy of @nestjs/core.
function assertSameNestCore(app: SupportedNestApplication): void {
  try {
    app.get(ModulesContainer);
  } catch (error) {
    throw new Error(
      'routecov: this NestJS application uses a different copy of @nestjs/core than routecov, ' +
        `which loaded @nestjs/core ${NEST_CORE_VERSION}. Install a single copy of @nestjs/core.`,
      { cause: error },
    );
  }
}

/** Throws unless the value is a NestJS application on Express that routecov can read. */
export function assertSupportedApplication(value: unknown): asserts value is SupportedNestApplication {
  if (!isNestApplication(value)) {
    throw new TypeError(
      'routecov: attachNest() needs a NestJS application, such as the one returned by ' +
        'createNestApplication(). The value passed is not one.',
    );
  }
  assertSupportedNestVersion();
  assertExpressPlatform(value);
  assertSameNestCore(value);
}

// Responses are observed by middleware, which sees matched requests only when it is added
// before Nest registers its routes during init.
export function assertNotInitialized(app: SupportedNestApplication): void {
  if (app.isInitialized) {
    throw new Error(
      'routecov: attachNest() must be called before the NestJS application is initialized, ' +
        'because it observes responses with middleware that has to run before the routes. ' +
        'Call it before app.init() or app.listen().',
    );
  }
}
