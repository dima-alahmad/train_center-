import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { hashPassword } from '../auth/password-hash.js';
import { PrismaService } from '../prisma/prisma.service.js';
import type { UserChanges, UserId, UserRole } from './user.types.js';

const publicUserSelect = {
  id: true,
  name: true,
  email: true,
  role: true,
  passwordChangeRequired: true,
  createdAt: true,
  updatedAt: true,
} as const;

const MAX_DB_INT = 2_147_483_647;

function parseUserId(id: UserId): number | undefined {
  const numericId = Number(id);
  return Number.isSafeInteger(numericId) &&
    numericId >= 1 &&
    numericId <= MAX_DB_INT
    ? numericId
    : undefined;
}

function isUniqueConstraintError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === 'P2002'
  );
}

@Injectable()
export class UsersService {
  constructor(private readonly prisma: PrismaService) {}

  async createUser(name: string, email: string, password: string) {
    const passwordHash = await hashPassword(password);
    return this.createAuthenticatedUser(
      name,
      email,
      passwordHash,
      'trainee',
      true,
    );
  }

  async createAuthenticatedUser(
    name: string,
    email: string,
    passwordHash: string,
    role?: UserRole,
    passwordChangeRequired = false,
  ) {
    const normalizedEmail = email.trim().toLowerCase();

    const existing = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existing) {
      throw new ConflictException('An account with this email already exists');
    }

    try {
      return await this.prisma.user.create({
        data: {
          name: name.trim(),
          email: normalizedEmail,
          passwordHash,
          passwordChangeRequired,
          ...(role !== undefined ? { role } : {}),
        },
        select: publicUserSelect,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
      throw error;
    }
  }

  async findCredentialsByEmail(email: string) {
    const normalizedEmail = email.trim().toLowerCase();

    const user = await this.prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        passwordHash: true,
        passwordChangeRequired: true,
        isDeleted: true,
      },
    });

    if (!user || user.isDeleted || !user.passwordHash) {
      return undefined;
    }

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        passwordChangeRequired: user.passwordChangeRequired,
      },
      passwordHash: user.passwordHash,
    };
  }

  async findCredentialsById(id: UserId) {
    const numericId = parseUserId(id);
    if (numericId === undefined) {
      return undefined;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: numericId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        passwordHash: true,
        passwordChangeRequired: true,
        isDeleted: true,
      },
    });

    if (!user || user.isDeleted || !user.passwordHash) {
      return undefined;
    }

    return {
      user: {
        id: user.id,
        name: user.name,
        email: user.email,
        role: user.role,
        passwordChangeRequired: user.passwordChangeRequired,
      },
      passwordHash: user.passwordHash,
    };
  }

  async findAuthenticatedUserById(id: UserId) {
    const numericId = parseUserId(id);
    if (numericId === undefined) {
      return undefined;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: numericId },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        passwordHash: true,
        passwordChangeRequired: true,
        isDeleted: true,
      },
    });

    if (!user || user.isDeleted || !user.passwordHash) {
      return undefined;
    }

    return {
      id: user.id,
      name: user.name,
      email: user.email,
      role: user.role,
      passwordChangeRequired: user.passwordChangeRequired,
    };
  }

  async findAll() {
    return this.prisma.user.findMany({
      where: {
        isDeleted: false,
      },
      orderBy: { id: 'asc' },
      select: publicUserSelect,
    });
  }

  async findById(id: UserId) {
    const numericId = parseUserId(id);
    if (numericId === undefined) {
      throw new NotFoundException('User not found');
    }

    const user = await this.prisma.user.findUnique({
      where: { id: numericId },
      select: {
        ...publicUserSelect,
        isDeleted: true,
      },
    });

    if (!user || user.isDeleted) {
      throw new NotFoundException('User not found');
    }

    const { isDeleted: _isDeleted, ...publicUser } = user;
    return publicUser;
  }

  async findAuthContextById(
    id: UserId,
  ): Promise<{ role: UserRole; passwordChangeRequired: boolean } | undefined> {
    const numericId = parseUserId(id);
    if (numericId === undefined) {
      return undefined;
    }

    const user = await this.prisma.user.findUnique({
      where: { id: numericId },
      select: {
        role: true,
        passwordChangeRequired: true,
        isDeleted: true,
      },
    });

    if (!user || user.isDeleted) {
      return undefined;
    }

    return {
      role: user.role,
      passwordChangeRequired: user.passwordChangeRequired,
    };
  }

  async updateChanges(id: UserId, changes: UserChanges) {
    const numericId = parseUserId(id);
    if (numericId === undefined) {
      throw new NotFoundException('User not found');
    }
    await this.findById(numericId);

    const normalizedEmail =
      changes.email !== undefined
        ? changes.email.trim().toLowerCase()
        : undefined;

    if (normalizedEmail !== undefined) {
      const conflict = await this.prisma.user.findFirst({
        where: {
          email: normalizedEmail,
          id: { not: numericId },
        },
        select: { id: true },
      });

      if (conflict) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
    }

    try {
      return await this.prisma.user.update({
        where: { id: numericId },
        data: {
          ...(changes.name !== undefined ? { name: changes.name.trim() } : {}),
          ...(normalizedEmail !== undefined ? { email: normalizedEmail } : {}),
        },
        select: publicUserSelect,
      });
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(
          'An account with this email already exists',
        );
      }
      throw error;
    }
  }
  async remove(id: UserId): Promise<void> {
    const numericId = parseUserId(id);
    if (numericId === undefined) {
      throw new NotFoundException('User not found');
    }

    await this.prisma.$transaction(async (tx) => {
      const user = await tx.user.findUnique({
        where: { id: numericId },
        select: { id: true, isDeleted: true },
      });

      if (!user || user.isDeleted) {
        throw new NotFoundException('User not found');
      }

      await tx.refreshToken.deleteMany({
        where: { userId: numericId },
      });

      await tx.user.update({
        where: { id: numericId },
        data: {
          isDeleted: true,
          deletedAt: new Date(),
        },
      });
    });
  }
}
