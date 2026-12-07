import { Test } from '@nestjs/testing';
import { attachNest } from 'routecov/nestjs';
import { AppModule, configureApp } from '../../src/app.module.js';

// Starts the application for one test file, attached to routecov before it initializes.
// Without a routecov coverage run, attachNest() does nothing.
export async function startTestApp() {
  const moduleRef = await Test.createTestingModule({ imports: [AppModule] }).compile();
  const app = moduleRef.createNestApplication({ logger: false });
  attachNest(app, { name: 'api', authKeys: ['roles'], publicKeys: ['isPublic'], globalAuth: true });
  configureApp(app);
  await app.listen(0, '127.0.0.1');
  return { app, url: await app.getUrl() };
}
