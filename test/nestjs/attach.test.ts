import { Controller, Get, Module, Param, type INestApplication } from '@nestjs/common';
import { FastifyAdapter } from '@nestjs/platform-fastify';
import { Test } from '@nestjs/testing';
import { describe, expect, it } from 'vitest';
import { attachNest, type AttachNestOptions } from '../../src/nestjs.js';
import { listen, NEST_STACK, send, useApps, useRecorder } from './support.js';

@Controller('users')
class UsersController {
  @Get(':id')
  findOne(@Param('id') id: string) {
    return { id };
  }
}

@Module({ controllers: [UsersController] })
class UsersModule {}

// The other stack's @nestjs/testing, loaded by path so the project's aliases do not apply
// and it brings its own copy of @nestjs/core.
const OTHER_STACK_TESTING =
  NEST_STACK === 'nest-12' ? '../stacks/nest-10/node_modules/@nestjs/testing/index.js' : '../../node_modules/@nestjs/testing/index.js';

const ATTACHMENT_KEY = Symbol.for('routecov.nestjs.attachment');

describe(`attaching a NestJS application (${NEST_STACK})`, () => {
  const recorder = useRecorder();
  const createApp = useApps();

  it('records the routes and responses of an application from a testing module served with listen(0)', async () => {
    const app = await createApp({ imports: [UsersModule] });
    attachNest(app, { name: 'api' });
    const url = await listen(app);

    expect(await send(`${url}/users/7`)).toBe(200);

    expect(recorder().drain()).toMatchObject({
      applications: [{ adapter: 'nestjs', app: 'api' }],
      inventory: { routes: [{ app: 'api', method: 'GET', template: '/users/:id', auth: { posture: 'public' } }] },
      requests: [{ app: 'api', method: 'GET', template: '/users/:id', status: 200, cases: [], count: 1 }],
      errors: [],
    });
  });

  it('uses the default application name', async () => {
    const app = await createApp({ imports: [UsersModule] });
    attachNest(app);
    await app.init();

    expect(recorder().drain()).toMatchObject({
      applications: [{ adapter: 'nestjs', app: 'default' }],
      inventory: { routes: [{ app: 'default', method: 'GET', template: '/users/:id' }] },
    });
  });

  it('fails when the application is already initialized', async () => {
    const app = await createApp({ imports: [UsersModule] });
    await app.init();

    expect(() => attachNest(app, { name: 'api' })).toThrow(
      'routecov: attachNest() must be called before the NestJS application is initialized, because it observes ' +
        'responses with middleware that has to run before the routes. Call it before app.init() or app.listen().',
    );
  });

  it('allows attaching again under the same name at any time, and refuses a second name', async () => {
    const app = await createApp({ imports: [UsersModule] });
    attachNest(app, { name: 'api' });
    const url = await listen(app);

    attachNest(app, { name: 'api' });
    expect(() => attachNest(app, { name: 'admin' })).toThrow(
      'routecov: this NestJS application is already attached as application "api", so it cannot also be attached as "admin".',
    );
    expect(await send(`${url}/users/7`)).toBe(200);

    expect(recorder().drain()).toMatchObject({
      applications: [{ adapter: 'nestjs', app: 'api' }],
      requests: [{ app: 'api', method: 'GET', template: '/users/:id', status: 200, count: 1 }],
    });
  });

  it('fails for an application on the Fastify platform', async () => {
    const moduleRef = await Test.createTestingModule({ imports: [UsersModule] }).compile();
    const app = moduleRef.createNestApplication(new FastifyAdapter(), { logger: false });
    try {
      expect(() => attachNest(app, { name: 'api' })).toThrow(
        'routecov: the NestJS adapter supports only the Express platform in this version, but the application uses ' +
          'the fastify platform.',
      );
    } finally {
      await app.close();
    }
  });

  it('fails for an application that uses another copy of @nestjs/core', async () => {
    const { Test: OtherTest } = (await import(OTHER_STACK_TESTING)) as { Test: typeof Test };
    const moduleRef = await OtherTest.createTestingModule({}).compile();
    const app = moduleRef.createNestApplication({ logger: false });
    try {
      expect(() => attachNest(app, { name: 'api' })).toThrow(
        /^routecov: this NestJS application uses a different copy of @nestjs\/core than routecov, which loaded @nestjs\/core \d+\.\d+\.\d+\. Install a single copy of @nestjs\/core\.$/,
      );
    } finally {
      await app.close();
    }
  });

  it('fails for a value that is not a NestJS application', () => {
    expect(() => attachNest({} as INestApplication)).toThrow(
      'routecov: attachNest() needs a NestJS application, such as the one returned by createNestApplication(). ' +
        'The value passed is not one.',
    );
  });

  it.each<[string, AttachNestOptions, string]>([
    ['an empty name', { name: '' }, 'option "name" must be a non-empty string'],
    ['auth keys that are not an array', { authKeys: 'roles' as unknown as string[] }, 'option "authKeys" must be an array of non-empty metadata keys'],
    ['an empty public key', { publicKeys: [''] }, 'option "publicKeys" must be an array of non-empty metadata keys'],
    ['a global auth flag that is not a boolean', { globalAuth: 'yes' as unknown as boolean }, 'option "globalAuth" must be a boolean'],
  ])('rejects %s', async (_label, options, message) => {
    const app = await createApp({ imports: [UsersModule] });

    expect(() => attachNest(app, options)).toThrow(`routecov: attachNest() ${message}.`);
  });
});

describe(`attaching without a routecov coverage run (${NEST_STACK})`, () => {
  const createApp = useApps();

  it('does nothing, even for a value that is not a NestJS application', async () => {
    const app = await createApp({ imports: [UsersModule] });

    attachNest(app, { name: 'api' });
    attachNest({} as INestApplication);
    const url = await listen(app);

    expect(await send(`${url}/users/7`)).toBe(200);
    expect(Object.getOwnPropertySymbols(app)).not.toContain(ATTACHMENT_KEY);
  });
});
