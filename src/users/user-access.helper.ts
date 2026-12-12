import { ForbiddenException } from '@nestjs/common';
import type { UserRole } from './user.types.js';

export function assertUserAccess(
  userId: number,
  actorRole: UserRole | undefined,
  actorUserId: number | undefined,
): void {
  if (actorRole === 'admin') {
    return;
  }

  if (actorRole !== 'trainee' || actorUserId !== userId) {
    throw new ForbiddenException('You can only access your own user data', {
      errorCode: 'USER_ACCESS_FORBIDDEN',
    });
  }
}
