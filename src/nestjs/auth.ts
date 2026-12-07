// Auth posture of a NestJS handler from its decorator metadata (design D5). Nest has no
// standard auth metadata, so any guard on the handler or controller counts as auth, and
// applications name their own auth and public metadata keys when attaching. Global
// guards are not visible per route, so the application declares them with `globalAuth`.
import { GUARDS_METADATA } from '@nestjs/common/constants.js';
import type { AuthDetails } from '../core/route.js';
import { getMetadata } from './metadata.js';

export interface NestAuthOptions {
  readonly authKeys: readonly string[];
  readonly publicKeys: readonly string[];
  readonly globalAuth: boolean;
}

interface MetadataTargets {
  readonly handler: object;
  readonly controller: object;
}

// Reads a key as Nest's Reflector.getAllAndOverride() does: the handler's value when it
// has one, otherwise the controller's.
function overriddenMetadata(metadataKey: string, { handler, controller }: MetadataTargets): unknown {
  const handlerValue = getMetadata(metadataKey, handler);
  return handlerValue !== undefined ? handlerValue : getMetadata(metadataKey, controller);
}

function hasGuards(target: object): boolean {
  const guards = getMetadata(GUARDS_METADATA, target);
  return Array.isArray(guards) && guards.length > 0;
}

function roleNames(value: unknown): string[] {
  const values: unknown[] = Array.isArray(value) ? value : [value];
  return values.filter((item): item is string => typeof item === 'string');
}

/**
 * A public key wins over guards and auth keys: reporting a guarded route as public only
 * asks for an allowlist entry, while reporting a public route as protected would hide it
 * from the public-route policy.
 */
export function handlerAuthDetails(targets: MetadataTargets, options: NestAuthOptions): AuthDetails {
  if (options.publicKeys.some((key) => Boolean(overriddenMetadata(key, targets)))) {
    return { posture: 'public' };
  }
  const authValues = options.authKeys.map((key) => overriddenMetadata(key, targets)).filter((value) => value !== undefined);
  const guarded = hasGuards(targets.handler) || hasGuards(targets.controller);
  if (!guarded && authValues.length === 0 && !options.globalAuth) {
    return { posture: 'public' };
  }
  return { posture: 'protected', roles: authValues.flatMap(roleNames) };
}
