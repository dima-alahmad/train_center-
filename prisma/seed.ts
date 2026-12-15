import 'dotenv/config';
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
} from 'node:crypto';
import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma/client.js';

const PASSWORD_HASH_BYTES = 64;
const SALT_BYTE_LENGTH = 16;
const REFRESH_LIFETIME_SEC = 7 * 24 * 60 * 60;
const ADMIN_EMAIL = 'admin@example.com';
const TRAINEE_EMAIL = 'sample.trainee@example.com';
const COURSE_NAME = 'Seeded Training Course';

const connectionString = process.env.DATABASE_URL;
if (!connectionString) {
  throw new Error('DATABASE_URL is not defined in environment variables');
}

const pool = new Pool({ connectionString });
const prisma = new PrismaClient({ adapter: new PrismaPg(pool) });

function scryptAsync(
  password: string,
  salt: Buffer,
  keyLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, keyLength, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey);
    });
  });
}

async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(SALT_BYTE_LENGTH);
  const derivedKey = await scryptAsync(password, salt, PASSWORD_HASH_BYTES);
  return `scrypt$${salt.toString('base64url')}$${derivedKey.toString('base64url')}`;
}

function isValidInitialPassword(
  password: string | undefined,
): password is string {
  return (
    password !== undefined &&
    password.length >= 12 &&
    password.length <= 128 &&
    /\S/.test(password)
  );
}

function createRefreshToken(userId: number, secret: string) {
  const issuedAt = Math.floor(Date.now() / 1000);
  const expiresAt = issuedAt + REFRESH_LIFETIME_SEC;
  const header = Buffer.from(
    JSON.stringify({ alg: 'HS256', typ: 'JWT' }),
  ).toString('base64url');
  const payload = Buffer.from(
    JSON.stringify({
      sub: String(userId),
      jti: randomUUID(),
      tokenUse: 'refresh',
      iat: issuedAt,
      exp: expiresAt,
    }),
  ).toString('base64url');
  const unsignedToken = `${header}.${payload}`;
  const signature = createHmac('sha256', secret)
    .update(unsignedToken)
    .digest('base64url');
  const token = `${unsignedToken}.${signature}`;

  return {
    tokenHash: createHash('sha256').update(token).digest('hex'),
    expiresAt: new Date(expiresAt * 1000),
  };
}

async function main() {
  const seededIds = await prisma.$transaction(async (tx) => {
    let adminId: number;
    const existingAdmin = await tx.user.findUnique({
      where: { email: ADMIN_EMAIL },
      select: { id: true, role: true, isDeleted: true },
    });

    if (existingAdmin) {
      const admin = existingAdmin;
      if (admin.role !== 'admin' || admin.isDeleted) {
        throw new Error(
          `${ADMIN_EMAIL} exists but is not an active administrator account.`,
        );
      }
      adminId = admin.id;
    } else {
      const initialPassword = process.env.INITIAL_ADMIN_PASSWORD;
      if (!isValidInitialPassword(initialPassword)) {
        throw new Error(
          'Set INITIAL_ADMIN_PASSWORD to a non-whitespace value between 12 and 128 characters before seeding.',
        );
      }

      const admin = await tx.user.create({
        data: {
          name: 'Training Center Admin',
          email: ADMIN_EMAIL,
          passwordHash: await hashPassword(initialPassword),
          passwordChangeRequired: true,
          role: 'admin',
        },
        select: { id: true },
      });
      adminId = admin.id;
    }

    let traineeId: number;
    const existingTrainee = await tx.user.findUnique({
      where: { email: TRAINEE_EMAIL },
      select: { id: true, role: true, isDeleted: true },
    });

    if (existingTrainee) {
      const trainee = existingTrainee;
      if (trainee.role !== 'trainee' || trainee.isDeleted) {
        throw new Error(
          `${TRAINEE_EMAIL} exists but is not an active trainee account.`,
        );
      }
      traineeId = trainee.id;
    } else {
      const initialPassword = process.env.INITIAL_TRAINEE_PASSWORD;
      if (!isValidInitialPassword(initialPassword)) {
        throw new Error(
          'Set INITIAL_TRAINEE_PASSWORD to a non-whitespace value between 12 and 128 characters before seeding.',
        );
      }

      const trainee = await tx.user.create({
        data: {
          name: 'Sample Trainee',
          email: TRAINEE_EMAIL,
          passwordHash: await hashPassword(initialPassword),
          passwordChangeRequired: true,
          role: 'trainee',
        },
        select: { id: true },
      });
      traineeId = trainee.id;
    }

    const existingCourse = await tx.course.findFirst({
      where: {
        name: COURSE_NAME,
        trainer: 'Seed Trainer',
        category: 'General',
        isDeleted: false,
      },
      orderBy: { id: 'asc' },
      select: { id: true },
    });
    const course = existingCourse
      ? existingCourse
      : await tx.course.create({
          data: {
            name: COURSE_NAME,
            trainer: 'Seed Trainer',
            category: 'General',
            hours: 8,
            startDate: new Date('2030-01-01T00:00:00.000Z'),
          },
          select: { id: true },
        });
    const courseId = course.id;

    await tx.courseEnrollment.createMany({
      data: [{ courseId, userId: traineeId }],
      skipDuplicates: true,
    });
    await tx.courseAttendance.createMany({
      data: [{ courseId, userId: traineeId }],
      skipDuplicates: true,
    });
    await tx.courseRating.createMany({
      data: [
        {
          courseId,
          userId: traineeId,
          rating: 5,
          comment: 'Seeded sample rating',
        },
      ],
      skipDuplicates: true,
    });

    const ratingSummary = await tx.courseRating.aggregate({
      where: { courseId },
      _avg: { rating: true },
      _count: { _all: true },
    });
    await tx.course.update({
      where: { id: courseId },
      data: {
        averageRating: Number((ratingSummary._avg.rating ?? 0).toFixed(2)),
        ratingsCount: ratingSummary._count._all,
      },
    });

    const activeRefreshToken = await tx.refreshToken.findFirst({
      where: { userId: traineeId, expiresAt: { gt: new Date() } },
      select: { id: true },
    });

    if (!activeRefreshToken) {
      const refreshSecret = process.env.JWT_REFRESH_SECRET;
      if (!refreshSecret || Buffer.byteLength(refreshSecret, 'utf8') < 32) {
        throw new Error(
          'JWT_REFRESH_SECRET must be configured with at least 32 bytes to seed a refresh token.',
        );
      }

      const refreshToken = createRefreshToken(traineeId, refreshSecret);
      await tx.refreshToken.create({
        data: { ...refreshToken, userId: traineeId },
      });
    }

    return { adminId, traineeId, courseId };
  });

  console.log(
    `Seed data ensured (admin id: ${seededIds.adminId}, trainee id: ${seededIds.traineeId}, course id: ${seededIds.courseId}).`,
  );
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    try {
      await prisma.$disconnect();
    } finally {
      await pool.end();
    }
  });
