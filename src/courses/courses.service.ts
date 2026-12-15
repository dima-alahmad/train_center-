import {
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type {
  CourseListQueryDto,
  CreateCourseDto,
  MarkAttendanceDto,
  UpdateCourseDto,
} from './course.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';

const DEFAULT_PAGE = 1;
const DEFAULT_PAGE_SIZE = 10;
const MAX_ATTENDANCE_RETRIES = 3;
const TRAINEE_ROLE = 'trainee';

const PRISMA_UNIQUE_CONSTRAINT_CODE = 'P2002';
const PRISMA_FOREIGN_KEY_CODE = 'P2003';
const PRISMA_SERIALIZATION_CONFLICT_CODE = 'P2034';

const COURSE_ERROR_CODES = {
  courseHasRatings: 'COURSE_HAS_RATINGS',
  concurrentCourseChange: 'CONCURRENT_COURSE_CHANGE',
  inactiveTrainee: 'INACTIVE_TRAINEE',
  traineeNotEnrolled: 'TRAINEE_NOT_ENROLLED',
  alreadyEnrolled: 'ALREADY_ENROLLED',
  attendanceRetryExhausted: 'ATTENDANCE_RETRY_EXHAUSTED',
  courseHasAttendance: 'COURSE_HAS_ATTENDANCE'
} as const;

type CourseListRow = {
  id: number;
  name: string;
  trainer: string;
  category: string;
  hours: number;
  startDate: Date;
  createdAt: Date;
  updatedAt: Date;
  averageRating: number;
  ratingsCount: number;
};

type PrismaDbClient = PrismaService | Prisma.TransactionClient;

function hasPrismaErrorCode(error: unknown, code: string): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === code
  );
}

function isForeignKeyConstraintError(error: unknown): boolean {
  return hasPrismaErrorCode(error, PRISMA_FOREIGN_KEY_CODE);
}

function isUniqueConstraintError(error: unknown): boolean {
  return hasPrismaErrorCode(error, PRISMA_UNIQUE_CONSTRAINT_CODE);
}

function isTransactionConflictError(error: unknown): boolean {
  return hasPrismaErrorCode(error, PRISMA_SERIALIZATION_CONFLICT_CODE);
}

function isRetryableUpsertError(error: unknown): boolean {
  return isTransactionConflictError(error) || isUniqueConstraintError(error);
}

function toUtcStartOfDay(isoDate: string): Date {
  return new Date(`${isoDate}T00:00:00.000Z`);
}

function buildWhereClause(query: CourseListQueryDto): Prisma.Sql {
  const conditions: Prisma.Sql[] = [Prisma.sql`c."isDeleted" = false`];

  if (query.search) {
    conditions.push(
      Prisma.sql`STRPOS(LOWER(c."name"), LOWER(${query.search})) > 0`,
    );
  }

  if (query.category) {
    conditions.push(
      Prisma.sql`LOWER(c."category") = LOWER(${query.category})`,
    );}
   
  return Prisma.sql`WHERE ${Prisma.join(conditions, ' AND ')}`;
}

function buildOrderClause(query: CourseListQueryDto): Prisma.Sql {
  const direction =
    (query.order ?? 'desc').toUpperCase() === 'ASC' ? 'ASC' : 'DESC';

  const secondaryOrdering =
    query.sortBy === 'date' || query.sortBy === 'startDate'
      ? Prisma.sql`c."startDate" ${Prisma.raw(direction)}, c."id" ASC`
      : Prisma.sql`c."averageRating" ${Prisma.raw(direction)}, c."id" ASC`;

  if (!query.search) {
    return secondaryOrdering;
  }

  const relevanceOrdering = Prisma.sql`
    CASE
      WHEN LOWER(c."name") = LOWER(${query.search}) THEN 0
      WHEN STRPOS(LOWER(c."name"), LOWER(${query.search})) = 1 THEN 1
      ELSE 2
    END ASC,
  `;

  return Prisma.sql`${relevanceOrdering} ${secondaryOrdering}`;
}

function buildCourseUpdatePayload(
  changes: UpdateCourseDto,
): Prisma.CourseUpdateInput {
  const patchData: Prisma.CourseUpdateInput = {};

  if (changes.name !== undefined) {
    patchData.name = changes.name;
  }
  if (changes.trainer !== undefined) {
    patchData.trainer = changes.trainer;
  }
  if (changes.category !== undefined) {
    patchData.category = changes.category;
  }
  if (changes.hours !== undefined) {
    patchData.hours = changes.hours;
  }
  if (changes.startDate !== undefined) {
    patchData.startDate = toUtcStartOfDay(changes.startDate);
  }

  return patchData;
}

@Injectable()
export class CoursesService {
  constructor(private readonly prisma: PrismaService) {}

  async findMany(query: CourseListQueryDto) {
    const page = query.page ?? DEFAULT_PAGE;
    const pageSize = query.pageSize ?? DEFAULT_PAGE_SIZE;
    const offset = (page - 1) * pageSize;
    const whereClause = buildWhereClause(query);
    const orderClause = buildOrderClause(query);

    const [items, countRows] = await Promise.all([
      this.prisma.$queryRaw<CourseListRow[]>(Prisma.sql`
        SELECT
          c."id",
          c."name",
          c."trainer",
          c."category",
          c."hours",
          c."startDate",
          c."createdAt",
          c."updatedAt",
          c."averageRating",
          c."ratingsCount"
        FROM "Course" c
        ${whereClause}
        ORDER BY ${orderClause}
        LIMIT ${pageSize}
        OFFSET ${offset}
      `),
      this.prisma.$queryRaw<{ total: number }[]>(Prisma.sql`
        SELECT COUNT(*)::int AS total
        FROM "Course" c
        ${whereClause}
      `),
    ]);

    const total = countRows[0]?.total ?? 0;
    const totalPages = Math.ceil(total / pageSize);

    return {
      items,
      meta: {
        page,
        pageSize,
        total,
        totalPages,
        hasNextPage: page < totalPages,
        hasPrevPage: page > 1 && total > 0,
      },
    };
  }

  async findById(id: number) {
    const course = await this.prisma.course.findUnique({
      where: { id, isDeleted: false },
      include: {
        ratings: {
          orderBy: [{ createdAt: 'desc' }, { id: 'asc' }],
          select: {
            id: true,
            rating: true,
            comment: true,
            createdAt: true,
            updatedAt: true,
            user: { select: { id: true, name: true } },
          },
        },
      },
    });

    if (!course) {
      throw new NotFoundException('Course not found');
    }

    return course;
  }

  create(data: CreateCourseDto) {
    return this.prisma.course.create({
      data: {
        name: data.name,
        trainer: data.trainer,
        category: data.category,
        hours: data.hours,
        startDate: toUtcStartOfDay(data.startDate),
      },
    });
  }

  async update(id: number, changes: UpdateCourseDto) {
    const patchData = buildCourseUpdatePayload(changes);

    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.ensureActiveCourse(tx, id);

          if (changes.startDate !== undefined) {
            const attendanceCount = await tx.courseAttendance.count({
              where: { courseId: id },
            });

            if (attendanceCount > 0) {
              throw new ConflictException(
                'Cannot change start date for a course that already has attendance records',
                { errorCode: COURSE_ERROR_CODES.courseHasAttendance },
              );
            }
          }

          return tx.course.update({
            where: { id, isDeleted: false },
            data: patchData,
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (isTransactionConflictError(error)) {
        throw new ConflictException(
          'Course changed while it was being updated; retry the request',
          { errorCode: COURSE_ERROR_CODES.concurrentCourseChange },
        );
      }
      throw error;
    }
  }

  async remove(id: number): Promise<void> {
    try {
      await this.prisma.$transaction(
        async (tx) => {
          await this.ensureActiveCourse(tx, id);

          const ratingCount = await tx.courseRating.count({
            where: { courseId: id },
          });
          if (ratingCount > 0) {
            throw new ConflictException(
              'Cannot delete a course that already has ratings',
              { errorCode: COURSE_ERROR_CODES.courseHasRatings },
            );
          }

          await tx.course.update({
            where: { id },
            data: { isDeleted: true, deletedAt: new Date() },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (isTransactionConflictError(error)) {
        throw new ConflictException(
          'Course changed while it was being deleted; retry the request',
          { errorCode: COURSE_ERROR_CODES.concurrentCourseChange },
        );
      }
      throw error;
    }
  }

  async markAttendance(courseId: number, data: MarkAttendanceDto) {
    for (let attempt = 1; attempt <= MAX_ATTENDANCE_RETRIES; attempt += 1) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            await this.ensureActiveCourse(tx, courseId);
            await this.ensureActiveTrainee(tx, data.traineeId, 'conflict');

            const enrollment = await tx.courseEnrollment.findUnique({
              where: {
                courseId_userId: { courseId, userId: data.traineeId },
              },
              select: { id: true },
            });
            if (!enrollment) {
              throw new ConflictException(
                'Trainee must be enrolled before attendance can be recorded',
                { errorCode: COURSE_ERROR_CODES.traineeNotEnrolled },
              );
            }

            return tx.courseAttendance.upsert({
              where: {
                courseId_userId: { courseId, userId: data.traineeId },
              },
              create: { courseId, userId: data.traineeId },
              update: {},
              select: {
                id: true,
                courseId: true,
                userId: true,
                createdAt: true,
              },
            });
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        if (isRetryableUpsertError(error)) {
          if (attempt < MAX_ATTENDANCE_RETRIES) {
            continue;
          }
          throw new ConflictException(
            'Course or trainee changed repeatedly while recording attendance; retry the request',
            { errorCode: COURSE_ERROR_CODES.concurrentCourseChange },
          );
        }
        throw error;
      }
    }

    throw new ConflictException(
      'Unable to record attendance after retries',
      { errorCode: COURSE_ERROR_CODES.attendanceRetryExhausted },
    );
  }

  async enroll(courseId: number, userId: number) {
    try {
      return await this.prisma.$transaction(
        async (tx) => {
          await this.ensureActiveCourse(tx, courseId);
          await this.ensureActiveTrainee(tx, userId, 'notFound');

          return tx.courseEnrollment.create({
            data: { courseId, userId },
            select: {
              id: true,
              courseId: true,
              userId: true,
              createdAt: true,
            },
          });
        },
        { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
      );
    } catch (error) {
      if (isUniqueConstraintError(error)) {
        throw new ConflictException(
          'Trainee is already enrolled in this course',
          { errorCode: COURSE_ERROR_CODES.alreadyEnrolled },
        );
      }
      if (isTransactionConflictError(error)) {
        throw new ConflictException(
          'Course or trainee changed while enrolling; retry the request',
          { errorCode: COURSE_ERROR_CODES.concurrentCourseChange },
        );
      }
      if (isForeignKeyConstraintError(error)) {
        throw new NotFoundException('Course or trainee not found');
      }
      throw error;
    }
  }

  private async ensureActiveCourse(
    db: PrismaDbClient,
    id: number,
  ): Promise<void> {
    const course = await db.course.findUnique({
      where: { id, isDeleted: false },
      select: { id: true },
    });
    if (!course) {
      throw new NotFoundException('Course not found');
    }
  }

  private async ensureActiveTrainee(
    db: PrismaDbClient,
    userId: number,
    missingErrorMode: 'conflict' | 'notFound',
  ): Promise<void> {
    const trainee = await db.user.findUnique({
      where: { id: userId },
      select: { id: true, role: true, isDeleted: true },
    });

    const isActiveTrainee =
      Boolean(trainee) && !trainee?.isDeleted && trainee?.role === TRAINEE_ROLE;

    if (isActiveTrainee) {
      return;
    }

    if (missingErrorMode === 'conflict') {
      throw new ConflictException(
        'Attendance can only be recorded for an active trainee',
        { errorCode: COURSE_ERROR_CODES.inactiveTrainee },
      );
    }

    throw new NotFoundException('Active trainee not found');
  }
}