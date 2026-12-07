// routecov reads the @nestjs/core version from the package manifest it resolves, which is
// replaced here, so this file does not use the shared support module that checks it.
import 'reflect-metadata';
import { Test } from '@nestjs/testing';
import { expect, it, vi } from 'vitest';
import { attachNest } from '../../src/nestjs.js';
import { useRecorder } from '../support/recorder.js';

vi.mock('@nestjs/core/package.json', () => ({ default: { version: '9.4.3' } }));

useRecorder();

it('fails for a @nestjs/core version outside the supported majors', async () => {
  const app = (await Test.createTestingModule({}).compile()).createNestApplication({ logger: false });
  try {
    expect(() => attachNest(app, { name: 'api' })).toThrow(
      'routecov: the NestJS adapter supports @nestjs/core ^10.0.0, ^11.0.0 and ^12.0.0, but the installed @nestjs/core is 9.4.3.',
    );
  } finally {
    await app.close();
  }
});
