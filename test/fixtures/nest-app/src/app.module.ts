import { Module, ValidationPipe, type INestApplication } from '@nestjs/common';
import { APP_GUARD, RouterModule } from '@nestjs/core';
import { AdminModule } from './admin/admin.module.js';
import { AuthGuard } from './auth.js';
import { CrashController, HealthController } from './system.controllers.js';
import { UsersController } from './users.controller.js';

@Module({
  imports: [AdminModule, RouterModule.register([{ path: 'admin', module: AdminModule }])],
  controllers: [HealthController, CrashController, UsersController],
  providers: [{ provide: APP_GUARD, useClass: AuthGuard }],
})
export class AppModule {}

/** Configuration the application applies before it starts, in production and in tests. */
export function configureApp(app: INestApplication): void {
  app.setGlobalPrefix('v2', { exclude: ['health'] });
  app.useGlobalPipes(new ValidationPipe());
  // A status route served by Express directly, outside Nest's controllers.
  app.getHttpAdapter().getInstance().get('/legacy/status', (request: unknown, response: { json(body: unknown): void }) => {
    response.json({ ok: true });
  });
}
