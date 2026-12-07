// Compile-time check, run by `npm run typecheck`: applications typed with Nest 12's and
// with Nest 10's declarations, for the Express platform and in general, are
// accepted by attachNest().
import type { INestApplication as Nest12Application } from '@nestjs/common';
import type { NestExpressApplication as Nest12ExpressApplication } from '@nestjs/platform-express';
import type { NestApplication } from '../../src/nestjs.js';
import type { INestApplication as Nest10Application } from '../stacks/nest-10/node_modules/@nestjs/common/index.js';
import type { NestExpressApplication as Nest10ExpressApplication } from '../stacks/nest-10/node_modules/@nestjs/platform-express/index.js';

export function acceptNest10Application(app: Nest10Application): NestApplication {
  return app;
}

export function acceptNest10ExpressApplication(app: Nest10ExpressApplication): NestApplication {
  return app;
}

export function acceptNest12Application(app: Nest12Application): NestApplication {
  return app;
}

export function acceptNest12ExpressApplication(app: Nest12ExpressApplication): NestApplication {
  return app;
}
