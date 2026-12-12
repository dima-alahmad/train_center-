import {
  BadRequestException,
  Injectable,
  UnauthorizedException,
} from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';
import { createHash, randomUUID } from 'node:crypto';
import { PrismaService } from '../prisma/prisma.service.js';
import { UsersService } from '../users/users.service.js';
import type { UserRole } from '../users/user.types.js';
import type { RegisterTraineeDto } from '../users/user.dto.js';
import { hashPassword, verifyPassword } from './password-hash.js';
import { isJwtVerificationError } from './jwt-verification-error.js';

const ACCESS_LIFETIME_SEC = 15 * 60;
const REFRESH_LIFETIME_SEC = 7 * 24 * 60 * 60;
const MAX_SIGNED_INT32 = 2_147_483_647;
const MIN_SECRET_BYTES = 32;

type SessionTokens = {
  accessToken: string;
  refreshToken: string;
  tokenType: 'Bearer';
  expiresIn: number;
  passwordChangeRequired: boolean;
};

type RefreshClaims = {
  sub?: string;
  jti?: string;
  tokenUse?: string;
};

type TokenPrincipal = {
  id: number;
  role: UserRole;
  passwordChangeRequired: boolean;
};

function computeSha256Hex(rawValue: string): string {
  return createHash('sha256').update(rawValue).digest('hex');
}

function parsePositiveIntId(subject: unknown): number | null {
  if (typeof subject !== 'string' || !/^[1-9]\d*$/.test(subject)) {
    return null;
  }

  const parsed = Number(subject);
  if (
    !Number.isSafeInteger(parsed) ||
    parsed < 1 ||
    parsed > MAX_SIGNED_INT32
  ) {
    return null;
  }

  return parsed;
}

@Injectable()
export class AuthService {
  private readonly signingKeyAccess: string;
  private readonly signingKeyRefresh: string;

  constructor(
    private readonly jwtService: JwtService,
    private readonly usersService: UsersService,
    private readonly prisma: PrismaService,
  ) {
    this.signingKeyAccess =
      process.env.JWT_ACCESS_SECRET ?? process.env.JWT_SECRET ?? '';
    this.signingKeyRefresh = process.env.JWT_REFRESH_SECRET ?? '';

    this.validateSigningKeys();
  }

  private validateSigningKeys(): void {
    if (!this.signingKeyAccess || !this.signingKeyRefresh) {
      throw new Error(
        'JWT_ACCESS_SECRET (or JWT_SECRET) and JWT_REFRESH_SECRET must be configured',
      );
    }

    const accessBytes = Buffer.byteLength(this.signingKeyAccess, 'utf8');
    const refreshBytes = Buffer.byteLength(this.signingKeyRefresh, 'utf8');
    if (accessBytes < MIN_SECRET_BYTES || refreshBytes < MIN_SECRET_BYTES) {
      throw new Error(
        'JWT access and refresh secrets must be at least 32 bytes',
      );
    }

    if (this.signingKeyAccess === this.signingKeyRefresh) {
      throw new Error('JWT access and refresh secrets must be different');
    }
  }

  async register(traineeInput: RegisterTraineeDto): Promise<SessionTokens> {
    const passwordHash = await hashPassword(traineeInput.password);
    const createdUser = await this.usersService.createAuthenticatedUser(
      traineeInput.name,
      traineeInput.email,
      passwordHash,
    );

    return this.buildSessionTokens(createdUser);
  }

  async login(email: string, password: string): Promise<SessionTokens> {
    const account = await this.usersService.findCredentialsByEmail(email);
    if (!account) {
      throw new UnauthorizedException('Invalid email or password');
    }

    const passwordMatches = await verifyPassword(password, account.passwordHash);
    if (!passwordMatches) {
      throw new UnauthorizedException('Invalid email or password');
    }

    return this.buildSessionTokens(account.user);
  }

  async changePassword(
    userId: number,
    currentPassword: string,
    newPassword: string,
  ): Promise<SessionTokens> {
    const account = await this.usersService.findCredentialsById(userId);
    if (!account) {
      throw new UnauthorizedException('Invalid current password');
    }

    const currentValid = await verifyPassword(
      currentPassword,
      account.passwordHash,
    );
    if (!currentValid) {
      throw new UnauthorizedException('Invalid current password');
    }

    if (newPassword === currentPassword) {
      throw new BadRequestException('New password must be different');
    }

    const nextHash = await hashPassword(newPassword);

    const updatedPrincipal = await this.prisma.$transaction(async (tx) => {
      const updated = await tx.user.update({
        where: { id: userId },
        data: {
          passwordHash: nextHash,
          passwordChangeRequired: false,
        },
        select: {
          id: true,
          role: true,
          passwordChangeRequired: true,
        },
      });

      await tx.refreshToken.deleteMany({
        where: { userId },
      });

      return updated;
    });

    return this.buildSessionTokens(updatedPrincipal);
  }

  async refresh(refreshToken: string): Promise<SessionTokens> {
    const claims = this.decodeRefreshToken(refreshToken);
    const userId = parsePositiveIntId(claims.sub);

    if (claims.tokenUse !== 'refresh' || !claims.jti || userId === null) {
      throw new UnauthorizedException('Invalid refresh token');
    }

    const tokenKey = computeSha256Hex(refreshToken);
    const storedSession = await this.prisma.refreshToken.findUnique({
      where: { tokenHash: tokenKey },
    });

    const isExpired =
      !storedSession || storedSession.expiresAt.getTime() <= Date.now();
    if (isExpired || storedSession.userId !== userId) {
      await this.revokeTokenByHash(tokenKey);
      throw new UnauthorizedException('Refresh token is no longer active');
    }

    const principal = await this.usersService.findAuthenticatedUserById(userId);
    if (!principal) {
      await this.revokeTokenByHash(tokenKey);
      throw new UnauthorizedException('Refresh token is no longer active');
    }

    const consumedSession = await this.prisma.refreshToken.deleteMany({
      where: {
        tokenHash: tokenKey,
        userId,
        expiresAt: { gt: new Date() },
      },
    });
    if (consumedSession.count !== 1) {
      throw new UnauthorizedException('Refresh token is no longer active');
    }

    return this.buildSessionTokens(principal);
  }

  async logout(refreshToken: string): Promise<void> {
    const tokenKey = computeSha256Hex(refreshToken);
    await this.revokeTokenByHash(tokenKey);
  }

  private decodeRefreshToken(refreshToken: string): RefreshClaims {
    try {
      return this.jwtService.verify<RefreshClaims>(refreshToken, {
        secret: this.signingKeyRefresh,
        algorithms: ['HS256'],
      });
    } catch (error) {
      if (isJwtVerificationError(error)) {
        throw new UnauthorizedException('Invalid or expired refresh token');
      }
      throw error;
    }
  }

  private async revokeTokenByHash(tokenHash: string): Promise<void> {
    await this.prisma.refreshToken.deleteMany({
      where: { tokenHash },
    });
  }

  private async buildSessionTokens(
    principal: TokenPrincipal,
  ): Promise<SessionTokens> {
    const cutoffDate = new Date();
    await this.prisma.refreshToken.deleteMany({
      where: { expiresAt: { lte: cutoffDate } },
    });

    const subject = String(principal.id);
    const accessToken = this.jwtService.sign(
      {
        sub: subject,
        role: principal.role,
        tokenUse: 'access',
        passwordChangeRequired: principal.passwordChangeRequired,
      },
      {
        secret: this.signingKeyAccess,
        expiresIn: ACCESS_LIFETIME_SEC,
        algorithm: 'HS256',
      },
    );

    const tokenId = randomUUID();
    const refreshToken = this.jwtService.sign(
      { sub: subject, jti: tokenId, tokenUse: 'refresh' },
      {
        secret: this.signingKeyRefresh,
        expiresIn: REFRESH_LIFETIME_SEC,
        algorithm: 'HS256',
      },
    );

    const refreshExpiresAt = new Date(Date.now() + REFRESH_LIFETIME_SEC * 1000);
    await this.prisma.refreshToken.create({
      data: {
        tokenHash: computeSha256Hex(refreshToken),
        userId: principal.id,
        expiresAt: refreshExpiresAt,
      },
    });

    return {
      accessToken,
      refreshToken,
      tokenType: 'Bearer',
      expiresIn: ACCESS_LIFETIME_SEC,
      passwordChangeRequired: principal.passwordChangeRequired,
    };
  }
}