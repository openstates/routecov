import {
  Body,
  Catch,
  Controller,
  Delete,
  Get,
  NotFoundException,
  Param,
  Post,
  UseFilters,
  type ArgumentsHost,
  type ExceptionFilter,
} from '@nestjs/common';
import { IsString } from 'class-validator';
import { Roles } from './auth.js';

export class CreateUserDto {
  @IsString()
  name!: string;
}

export class DuplicateUserError extends Error {}

@Catch(DuplicateUserError)
export class DuplicateUserFilter implements ExceptionFilter {
  catch(error: DuplicateUserError, host: ArgumentsHost): void {
    const response = host.switchToHttp().getResponse<{ status(code: number): { json(body: unknown): void } }>();
    response.status(409).json({ message: error.message });
  }
}

@Controller('users')
export class UsersController {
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

  @UseFilters(DuplicateUserFilter)
  @Post()
  create(@Body() user: CreateUserDto) {
    if (user.name === 'Ada') {
      throw new DuplicateUserError('A user with this name exists.');
    }
    return user;
  }

  @Roles('admin')
  @Delete(':id')
  remove() {
    return { deleted: true };
  }
}
