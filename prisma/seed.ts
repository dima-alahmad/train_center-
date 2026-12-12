import 'dotenv/config';
import {
  createHash,
  createHmac,
  randomBytes,
  randomUUID,
  scrypt as scryptCallback,
} from 'node:crypto';
import { Pool } from 'pg';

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
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    let adminId: number;
    const existingAdmin = await client.query(
      'SELECT "id", "role", "isDeleted" FROM "User" WHERE "email" = $1',
      [ADMIN_EMAIL],
    );

    if (existingAdmin.rows[0]) {
      const admin = existingAdmin.rows[0];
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

      const result = await client.query(
        `INSERT INTO "User"
          ("name", "email", "passwordHash", "passwordChangeRequired", "role", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, true, 'admin', NOW(), NOW())
         RETURNING "id"`,
        [
          'Training Center Admin',
          ADMIN_EMAIL,
          await hashPassword(initialPassword),
        ],
      );
      adminId = result.rows[0].id;
    }

    let traineeId: number;
    const existingTrainee = await client.query(
      'SELECT "id", "role", "isDeleted" FROM "User" WHERE "email" = $1',
      [TRAINEE_EMAIL],
    );

    if (existingTrainee.rows[0]) {
      const trainee = existingTrainee.rows[0];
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

      const result = await client.query(
        `INSERT INTO "User"
          ("name", "email", "passwordHash", "passwordChangeRequired", "role", "createdAt", "updatedAt")
         VALUES ($1, $2, $3, true, 'trainee', NOW(), NOW())
         RETURNING "id"`,
        ['Sample Trainee', TRAINEE_EMAIL, await hashPassword(initialPassword)],
      );
      traineeId = result.rows[0].id;
    }

    const existingCourse = await client.query(
      `SELECT "id" FROM "Course"
       WHERE "name" = $1 AND "trainer" = $2 AND "category" = $3 AND "isDeleted" = false
       ORDER BY "id" ASC
       LIMIT 1`,
      [COURSE_NAME, 'Seed Trainer', 'General'],
    );
    const courseId: number = existingCourse.rows[0]
      ? existingCourse.rows[0].id
      : (
          await client.query(
            `INSERT INTO "Course"
              ("name", "trainer", "category", "hours", "startDate", "createdAt", "updatedAt")
             VALUES ($1, $2, $3, 8, DATE '2030-01-01', NOW(), NOW())
             RETURNING "id"`,
            [COURSE_NAME, 'Seed Trainer', 'General'],
          )
        ).rows[0].id;

    await client.query(
      `INSERT INTO "CourseEnrollment" ("courseId", "userId")
       VALUES ($1, $2)
       ON CONFLICT ("courseId", "userId") DO NOTHING`,
      [courseId, traineeId],
    );
    await client.query(
      `INSERT INTO "CourseAttendance" ("courseId", "userId")
       VALUES ($1, $2)
       ON CONFLICT ("courseId", "userId") DO NOTHING`,
      [courseId, traineeId],
    );
    await client.query(
      `INSERT INTO "CourseRating" ("courseId", "userId", "rating", "comment", "createdAt", "updatedAt")
       VALUES ($1, $2, 5, 'Seeded sample rating', NOW(), NOW())
       ON CONFLICT ("courseId", "userId") DO NOTHING`,
      [courseId, traineeId],
    );

    const ratingSummary = await client.query(
      `SELECT AVG("rating")::float8 AS "averageRating", COUNT(*)::int AS "ratingsCount"
       FROM "CourseRating"
       WHERE "courseId" = $1`,
      [courseId],
    );
    await client.query(
      `UPDATE "Course"
       SET "averageRating" = $2, "ratingsCount" = $3, "updatedAt" = NOW()
       WHERE "id" = $1`,
      [
        courseId,
        Number((ratingSummary.rows[0].averageRating ?? 0).toFixed(2)),
        ratingSummary.rows[0].ratingsCount,
      ],
    );

    const activeRefreshToken = await client.query(
      `SELECT "id" FROM "RefreshToken"
       WHERE "userId" = $1 AND "expiresAt" > NOW()
       LIMIT 1`,
      [traineeId],
    );

    if (activeRefreshToken.rowCount === 0) {
      const refreshSecret = process.env.JWT_REFRESH_SECRET;
      if (!refreshSecret || Buffer.byteLength(refreshSecret, 'utf8') < 32) {
        throw new Error(
          'JWT_REFRESH_SECRET must be configured with at least 32 bytes to seed a refresh token.',
        );
      }

      const refreshToken = createRefreshToken(traineeId, refreshSecret);
      await client.query(
        `INSERT INTO "RefreshToken" ("tokenHash", "userId", "expiresAt")
         VALUES ($1, $2, $3)`,
        [refreshToken.tokenHash, traineeId, refreshToken.expiresAt],
      );
    }

    await client.query('COMMIT');
    console.log(
      `Seed data ensured (admin id: ${adminId}, trainee id: ${traineeId}, course id: ${courseId}).`,
    );
  } catch (error) {
    try {
      await client.query('ROLLBACK');
    } catch (rollbackError) {
      throw new AggregateError(
        [error, rollbackError],
        'Seed failed and its transaction could not be rolled back.',
      );
    }
    throw error;
  } finally {
    client.release();
  }
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await pool.end();
  });
