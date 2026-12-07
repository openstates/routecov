import { Controller, Get } from '@nestjs/common';
import { Public } from './auth.js';

@Public()
@Controller('health')
export class HealthController {
  @Get()
  check() {
    return { ok: true };
  }
}

@Public()
@Controller('crash')
export class CrashController {
  @Get()
  crash() {
    throw new Error('handler failure');
  }
}
