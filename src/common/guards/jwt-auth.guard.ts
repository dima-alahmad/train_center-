import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { JwtService } from '@nestjs/jwt';
import { UsersService } from '../../users/users.service.js';
import { parseActorUserId } from '../decorators/actor-role.decorator.js';
import { MUST_CHANGE_PASSWORD_KEY } from './must-change-password.decorator.js';
import { IS_PUBLIC_KEY } from './public.decorator.js';
import type { UserRole } from '../../users/user.types.js';
import { isJwtVerificationError } from '../../auth/jwt-verification-error.js';

type AccessClaims = {
  sub?: string | number;
  role?: string;
  tokenUse?: string;
  passwordChangeRequired?: boolean;
};

type HttpAuthRequest = {
  headers?: Record<string, string | string[] | undefined>;
  user?: AccessClaims;
};

const VALID_ROLES = new Set<UserRole>(['admin', 'trainee']);

function hasValidRole(value: unknown): value is UserRole {
  return typeof value === 'string' && VALID_ROLES.has(value as UserRole);
}

@Injectable()
export class JwtAuthGuard implements CanActivate {
  constructor(
    private readonly jwtService: JwtService,
    private readonly reflector: Reflector,
    private readonly usersService: UsersService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const publicRoute =
      this.reflector.getAllAndOverride<boolean>(IS_PUBLIC_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;

    if (publicRoute) {
      return true;
    }

    const passwordRoute =
      this.reflector.getAllAndOverride<boolean>(MUST_CHANGE_PASSWORD_KEY, [
        context.getHandler(),
        context.getClass(),
      ]) ?? false;

    const httpRequest = context.switchToHttp().getRequest<HttpAuthRequest>();
    const rawAuthHeader = httpRequest.headers?.['authorization'];
    const bearerToken = this.extractBearerToken(rawAuthHeader);

    const claims = await this.verifyAccessToken(bearerToken);
    if (claims.tokenUse !== 'access') {
      throw new UnauthorizedException('Invalid access token');
    }

    const traineeId = parseActorUserId(claims.sub);
    if (traineeId === undefined) {
      throw new UnauthorizedException('Invalid access token subject');
    }

    const activeAccount =
      await this.usersService.findAuthContextById(traineeId);
    if (!activeAccount) {
      throw new UnauthorizedException('Account no longer exists');
    }

    this.assertClaimsMatchAccount(claims, activeAccount);

    if (activeAccount.passwordChangeRequired && !passwordRoute) {
      throw new ForbiddenException(
        'Change your password before accessing this route',
        { errorCode: 'PASSWORD_CHANGE_REQUIRED' },
      );
    }

    httpRequest.user = {
      sub: claims.sub,
      role: activeAccount.role,
      tokenUse: 'access',
      passwordChangeRequired: activeAccount.passwordChangeRequired,
    };

    return true;
  }

  private extractBearerToken(headerValue: unknown): string {
    if (typeof headerValue !== 'string' || !headerValue.startsWith('Bearer ')) {
      throw new UnauthorizedException(
        'Missing or invalid Authorization header',
      );
    }

    const tokenValue = headerValue.slice(7).trim();
    if (!tokenValue) {
      throw new UnauthorizedException('Missing JWT token');
    }

    return tokenValue;
  }

  private async verifyAccessToken(token: string): Promise<AccessClaims> {
    try {
      return await this.jwtService.verifyAsync<AccessClaims>(token, {
        secret: process.env.JWT_ACCESS_SECRET ?? process.env.JWT_SECRET,
        algorithms: ['HS256'],
      });
    } catch (error) {
      if (isJwtVerificationError(error)) {
        throw new UnauthorizedException('Invalid or expired token');
      }
      throw error;
    }
  }

  private assertClaimsMatchAccount(
    claims: AccessClaims,
    account: { role: UserRole; passwordChangeRequired: boolean },
  ): void {
    const roleValid = hasValidRole(claims.role) && claims.role === account.role;
    const flagValid =
      typeof claims.passwordChangeRequired === 'boolean' &&
      claims.passwordChangeRequired === account.passwordChangeRequired;

    if (!roleValid || !flagValid) {
      throw new UnauthorizedException(
        'Access token claims are stale or invalid',
      );
    }
  }
}