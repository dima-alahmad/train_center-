import { createParamDecorator, ExecutionContext } from '@nestjs/common';
import type { UserRole } from '../../users/user.types.js';

const ALLOWED_ROLES: ReadonlySet<UserRole> = new Set(['admin', 'trainee']);
const MAX_DB_INT = 2_147_483_647;

type RequestWithActor = {
  user?: {
    sub?: string | number;
    role?: string;
  };
};

function parseRole(raw?: string): UserRole | undefined {
  return raw && ALLOWED_ROLES.has(raw as UserRole)
    ? (raw as UserRole)
    : undefined;
}

export function parseActorUserId(raw: unknown): number | undefined {
  if (typeof raw === 'number') {
    return Number.isSafeInteger(raw) && raw > 0 && raw <= MAX_DB_INT
      ? raw
      : undefined;
  }

  if (typeof raw !== 'string' || !/^[1-9]\d*$/.test(raw)) {
    return undefined;
  }

  const userId = Number(raw);
  return Number.isSafeInteger(userId) && userId <= MAX_DB_INT
    ? userId
    : undefined;
}

export const ActorRole = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): UserRole | undefined => {
    const request = ctx.switchToHttp().getRequest<RequestWithActor>();
    return parseRole(request.user?.role);
  },
);

export const ActorUserId = createParamDecorator(
  (_data: unknown, ctx: ExecutionContext): number | undefined => {
    const request = ctx.switchToHttp().getRequest<RequestWithActor>();
    return parseActorUserId(request.user?.sub);
  },
);
