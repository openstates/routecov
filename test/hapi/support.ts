// Shared setup for the Hapi adapter tests: the two Hapi versions under test (20.2.2 from
// the oldest supported major, and the latest 21), a recorder installed per test, and a
// token auth scheme. Hapi 20 ships no type declarations, so both versions are typed with
// Hapi 21's.
import { createRequire } from 'node:module';
import Boom from '@hapi/boom';
import type * as Hapi21 from 'hapi21';
import { afterEach, beforeEach } from 'vitest';
import { installRecorder, RECORDER_KEY, type Recorder } from '../../src/core/recorder.js';

const require = createRequire(import.meta.url);

export type Hapi = typeof Hapi21;

export const LATEST_HAPI = require('hapi21') as Hapi;

export const HAPI_VERSIONS: ReadonlyArray<{ readonly version: string; readonly Hapi: Hapi }> = [
  { version: '20.2.2', Hapi: require('hapi20') as Hapi },
  { version: '21.4.14', Hapi: LATEST_HAPI },
];

/** Installs a recorder before each test and removes it afterwards. */
export function useRecorder(): () => Recorder {
  let recorder: Recorder | undefined;
  beforeEach(() => {
    recorder = installRecorder();
  });
  afterEach(() => {
    recorder = undefined;
    Reflect.deleteProperty(globalThis, RECORDER_KEY);
  });
  return () => {
    if (recorder === undefined) {
      throw new Error('The recorder is only available inside a test.');
    }
    return recorder;
  };
}

// Authenticates any `authorization` header; the token "admin" carries the admin scope.
function tokenScheme(): Hapi21.ServerAuthSchemeObject {
  return {
    authenticate(request, h) {
      const token = request.headers.authorization;
      if (token === undefined) {
        throw Boom.unauthorized(null, 'token');
      }
      return h.authenticated({ credentials: { token, scope: token === 'admin' ? ['admin'] : [] } });
    },
  };
}

/** Adds the `token` strategy to a server, optionally as its default. */
export function addTokenAuth(server: Hapi21.Server, options: { readonly asDefault: boolean }): void {
  server.auth.scheme('token', tokenScheme);
  server.auth.strategy('token', 'token');
  if (options.asDefault) {
    server.auth.default('token');
  }
}
