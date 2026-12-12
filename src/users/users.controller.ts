import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  HttpCode,
  HttpStatus,
  Res,
  ValidationPipe,
} from '@nestjs/common';
import type { Response } from 'express';
import { RegisterTraineeDto, UpdateUserChangesDto } from './user.dto.js';
import { UsersService } from './users.service.js';
import { DbIntPipe } from '../common/pipes/strict-positive-int.pipe.js';
import { Roles } from '../common/guards/roles.decorator.js';
import { UpdateUserPipe } from '../common/pipes/update-user.pipe.js';
import {
  ActorRole,
  ActorUserId,
} from '../common/decorators/actor-role.decorator.js';
import type { UserRole } from './user.types.js';
import { assertUserAccess } from './user-access.helper.js';

const validationPipe = new ValidationPipe({
  transform: true,
  whitelist: true,
  forbidNonWhitelisted: true,
});

@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  @Get()
  @Roles(['admin'])
  findAllUsers() {
    return this.usersService.findAll();
  }

  @Get(':id')
  @Roles(['admin', 'trainee'])
  findUser(
    @Param('id', DbIntPipe) id: number,
    @ActorRole() actorRole?: UserRole,
    @ActorUserId() actorUserId?: number,
  ) {
    assertUserAccess(id, actorRole, actorUserId);
    return this.usersService.findById(id);
  }

  @Post()
  @Roles(['admin'])
  @HttpCode(HttpStatus.CREATED)
  createUser(
    @Body(validationPipe)
    userData: RegisterTraineeDto,
  ) {
    return this.usersService.createUser(
      userData.name,
      userData.email,
      userData.password,
    );
  }

  @Patch(':id')
  @Roles(['admin', 'trainee'])
  updateUserChanges(
    @Param('id', DbIntPipe) id: number,
    @Body(UpdateUserPipe) changes: UpdateUserChangesDto,
    @ActorRole() actorRole?: UserRole,
    @ActorUserId() actorUserId?: number,
  ) {
    assertUserAccess(id, actorRole, actorUserId);
    return this.usersService.updateChanges(id, changes);
  }

  @Delete(':id')
  @Roles(['admin'])
  @HttpCode(HttpStatus.NO_CONTENT)
  async deleteUser(
    @Param('id', DbIntPipe) id: number,
    @Res({ passthrough: true }) res: Response,
  ): Promise<void> {
    await this.usersService.remove(id);
    res.setHeader('X-Removed-User-Id', String(id));
  }
}
