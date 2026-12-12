import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import type { UserRole } from '../../users/user.types.js';
import { Roles } from './roles.decorator.js';

const TRAINEE_CENTER_ROLES: ReadonlySet<UserRole> = new Set([
  'admin',
  'trainee',
]);

type RequestWithPrincipal = {
  user?: {
    role?: string;
  };
};

function isValidCenterRole(roleValue: unknown): roleValue is UserRole {
  return (
    typeof roleValue === 'string' &&
    TRAINEE_CENTER_ROLES.has(roleValue as UserRole)
  );
}

@Injectable()
export class RolesGuard implements CanActivate {
  constructor(private readonly reflector: Reflector) {}

  canActivate(context: ExecutionContext): boolean {
    const requiredRoles = this.reflector.getAllAndOverride(Roles, [
      context.getHandler(),
      context.getClass(),
    ]);

    if (!requiredRoles || requiredRoles.length === 0) {
      return true;
    }

    const request = context.switchToHttp().getRequest<RequestWithPrincipal>();
    const principalRole = this.extractValidatedRole(request);

    if (!requiredRoles.includes(principalRole)) {
      throw new ForbiddenException(
        `Requires one of the following roles: ${requiredRoles.join(', ')}`,
        { errorCode: 'FORBIDDEN_ROLE' },
      );
    }

    return true;
  }

  private extractValidatedRole(request: RequestWithPrincipal): UserRole {
    if (!request.user) {
      throw new UnauthorizedException('Authentication required');
    }

    if (!isValidCenterRole(request.user.role)) {
      throw new UnauthorizedException('Invalid authenticated role');
    }

    return request.user.role;
  }
}