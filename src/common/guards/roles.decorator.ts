import { Reflector } from '@nestjs/core';
import type { UserRoles } from '../../users/user.types.js';

export const Roles = Reflector.createDecorator<UserRoles>();
