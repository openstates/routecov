import {
  Body,
  Catch,
  Controller,
  Delete,
  Get,
  Injectable,
  NotFoundException,
  Param,
  Post,
  Put,
  Req,
  UseFilters,
  UseGuards,
  ValidationPipe,
  type ArgumentsHost,
  type CanActivate,
  type ExceptionFilter,
  type ExecutionContext,
} from '@nestjs/common';
import { IsString } from 'class-validator';
import { describe, expect, it, vi } from 'vitest';
import { caseHeader } from '../../src/index.js';
import { attachNest } from '../../src/nestjs.js';
import { listen, NEST_STACK, send, useApps, useRecorder } from './support.js';

@Injectable()
class TokenGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    return context.switchToHttp().getRequest<{ headers: Record<string, string | undefined> }>().headers.authorization !== undefined;
  }
}

class CreateUserDto {
  @IsString()
  name!: string;
}

class DuplicateEmailError extends Error {}

@Catch(DuplicateEmailError)
class DuplicateEmailFilter implements ExceptionFilter {
  catch(error: DuplicateEmailError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{ status(code: number): { json(body: unknown): void } }>();
    response.status(409).json({ message: 'duplicate email' });
  }
}

@Controller('users')
class UsersController {
  @Get('me')
  me() {
    return { id: 'me' };
  }

  // Users other than 42 belong to another tenant, so they are reported as not found.
  @Get(':id')
  findOne(@Param('id') id: string) {
    if (id !== '42') {
      throw new NotFoundException();
    }
    return { id };
  }

  @Post()
  create(@Body(new ValidationPipe()) body: CreateUserDto) {
    return body;
  }

  @UseFilters(DuplicateEmailFilter)
  @Put(':id')
  replace() {
    throw new DuplicateEmailError('duplicate email');
  }

  @UseGuards(TokenGuard)
  @Delete(':id')
  remove() {
    return {};
  }
}

@Controller('crash')
class CrashController {
  @Get()
  crash() {
    throw new Error('handler failure');
  }
}

function deferred<T>(): { promise: Promise<T>; resolve: (value: T) => void } {
  let resolve: (value: T) => void = () => undefined;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

const slowRequest = { started: deferred<void>(), clientGone: deferred<void>(), release: deferred<string>() };

@Controller('slow')
class SlowController {
  @Get()
  slow(@Req() request: { res: { once(event: 'close', listener: () => void): void } }) {
    request.res.once('close', () => slowRequest.clientGone.resolve());
    slowRequest.started.resolve();
    return slowRequest.release.promise;
  }
}

const JSON_BODY = { 'content-type': 'application/json' };

function request(method: string, template: string, status: number, cases: string[] = []) {
  return { app: 'api', method, template, status, cases, count: 1 };
}

describe(`NestJS response attribution (${NEST_STACK})`, () => {
  const recorder = useRecorder();
  const createApp = useApps();

  async function startUsersApp(): Promise<string> {
    const app = await createApp({ controllers: [UsersController, CrashController] });
    attachNest(app, { name: 'api' });
    return listen(app);
  }

  it('records requests against the route Express matched, including overlapping templates and HEAD', async () => {
    const url = await startUsersApp();

    expect(await send(`${url}/users/42`)).toBe(200);
    expect(await send(`${url}/users/me`)).toBe(200);
    expect(await send(`${url}/users/42`, { method: 'HEAD' })).toBe(200);

    expect(recorder().drain().requests).toEqual([{ ...request('GET', '/users/:id', 200), count: 2 }, request('GET', '/users/me', 200)]);
  });

  it('records the final status from guards, pipes, exception filters and throwing handlers', async () => {
    const url = await startUsersApp();

    expect(await send(`${url}/users/42`, { method: 'DELETE' })).toBe(403);
    expect(await send(`${url}/users`, { method: 'POST', headers: JSON_BODY, body: '{}' })).toBe(400);
    expect(await send(`${url}/users`, { method: 'POST', headers: JSON_BODY, body: '{"name":"Grace"}' })).toBe(201);
    expect(await send(`${url}/users/42`, { method: 'PUT' })).toBe(409);
    expect(await send(`${url}/crash`)).toBe(500);

    expect(recorder().drain().requests).toEqual([
      request('GET', '/crash', 500),
      request('POST', '/users', 201),
      request('POST', '/users', 400),
      request('DELETE', '/users/:id', 403),
      request('PUT', '/users/:id', 409),
    ]);
  });

  it('reports requests that match no route, or are answered by middleware, as unmatched without the query string', async () => {
    const app = await createApp({ controllers: [UsersController] });
    app.setGlobalPrefix('v2');
    attachNest(app, { name: 'api' });
    app.use((request: { url: string }, response: { statusCode: number; end(): void }, next: () => void) => {
      if (request.url !== '/v2/users/limited') {
        next();
        return;
      }
      response.statusCode = 429;
      response.end();
    });
    const url = await listen(app);

    expect(await send(`${url}/v2/missing?token=secret`)).toBe(404);
    expect(await send(`${url}/v2/missing`)).toBe(404);
    expect(await send(`${url}/missing`)).toBe(404);
    expect(await send(`${url}/v2/users/limited`)).toBe(429);

    expect(recorder().drain()).toMatchObject({
      requests: [],
      unmatched: {
        total: 4,
        examples: [
          { app: 'api', method: 'GET', path: '/missing', status: 404, count: 1 },
          { app: 'api', method: 'GET', path: '/v2/missing', status: 404, count: 2 },
          { app: 'api', method: 'GET', path: '/v2/users/limited', status: 429, count: 1 },
        ],
      },
    });
  });

  it('records declared cases with the status the request received', async () => {
    const url = await startUsersApp();

    expect(await send(`${url}/users/7`, { headers: { ...caseHeader('other-tenant') } })).toBe(404);
    expect(
      await send(`${url}/users/7`, {
        headers: [
          ['x-routecov-case', 'other-tenant'],
          ['x-routecov-case', 'deleted-user'],
        ],
      }),
    ).toBe(404);

    expect(recorder().drain().requests).toEqual([
      request('GET', '/users/:id', 404, ['deleted-user', 'other-tenant']),
      request('GET', '/users/:id', 404, ['other-tenant']),
    ]);
  });

  it('records an error for an invalid case name', async () => {
    const url = await startUsersApp();

    expect(await send(`${url}/users/42`, { headers: { 'x-routecov-case': 'Other Tenant' } })).toBe(200);

    expect(recorder().drain().errors).toEqual([
      {
        app: 'api',
        message:
          'Invalid case name "Other Tenant" in the x-routecov-case header of a request to GET /users/:id in ' +
          'application "api". Case names use lowercase letters, digits and hyphens.',
      },
    ]);
  });

  it('records nothing for a request whose client disconnected before the response', async () => {
    const app = await createApp({ controllers: [SlowController] });
    attachNest(app, { name: 'api' });
    const url = await listen(app);
    const client = new AbortController();

    const response = fetch(`${url}/slow`, { signal: client.signal }).catch(() => 'aborted');
    await slowRequest.started.promise;
    client.abort();
    await expect(response).resolves.toBe('aborted');
    await slowRequest.clientGone.promise;
    // The handler still returns, but the response can no longer finish.
    slowRequest.release.resolve('late');
    await app.close();

    expect(recorder().drain()).toMatchObject({ requests: [], unmatched: { total: 0 }, errors: [] });
  });

  it('records an error instead of throwing in the application when a response cannot be recorded', async () => {
    const url = await startUsersApp();
    vi.spyOn(recorder(), 'recordResponse').mockImplementationOnce(() => {
      throw new Error('recorder unavailable');
    });

    expect(await send(`${url}/users/42`)).toBe(200);
    expect(await send(`${url}/users/me`)).toBe(200);

    expect(recorder().drain()).toMatchObject({
      requests: [request('GET', '/users/me', 200)],
      errors: [{ app: 'api', message: 'routecov: the NestJS adapter could not record a response: recorder unavailable' }],
    });
  });
});
