import { Controller, Get, Module } from '@nestjs/common';
import { Roles } from '../auth.js';

// Not exercised by the fixture's tests, so it appears in the inventory without requests.
@Roles('admin')
@Controller('reports')
export class ReportsController {
  @Get()
  list() {
    return [];
  }
}

@Module({ controllers: [ReportsController] })
export class AdminModule {}
