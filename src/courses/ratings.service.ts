import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import type { UpsertRatingDto } from './course.dto.js';
import { PrismaService } from '../prisma/prisma.service.js';

const MAX_TRANSACTION_ATTEMPTS = 3;

function isRetryableTransactionError(error: unknown): boolean {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    (error.code === 'P2034' || error.code === 'P2002')
  );
}

@Injectable()
export class RatingsService {
  constructor(private readonly prisma: PrismaService) {}

  async upsert(courseId: number, userId: number, data: UpsertRatingDto) {
    for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        return await this.prisma.$transaction(
          async (tx) => {
            const trainee = await tx.user.findUnique({
              where: { id: userId },
              select: { id: true, role: true, isDeleted: true },
            });
            if (!trainee || trainee.isDeleted || trainee.role !== 'trainee') {
              throw new ForbiddenException(
                'Only active trainees can rate courses',
              );
            }

            const course = await tx.course.findUnique({
              where: { id: courseId, isDeleted: false },
              select: { id: true },
            });
            if (!course) {
              throw new NotFoundException('Course not found');
            }

            const attendance = await tx.courseAttendance.findUnique({
              where: {
                courseId_userId: { courseId, userId },
              },
              select: { id: true },
            });
            if (!attendance) {
              throw new ForbiddenException(
                'Only trainees recorded as attending this course can rate it',
                { errorCode: 'COURSE_ATTENDANCE_REQUIRED' },
              );
            }

            const rating = await tx.courseRating.upsert({
              where: {
                courseId_userId: { courseId, userId },
              },
              create: {
                courseId,
                userId,
                rating: data.rating,
                comment: data.comment ?? null,
              },
              update: {
                rating: data.rating,
                ...(data.comment !== undefined
                  ? { comment: data.comment }
                  : {}),
              },
              select: {
                id: true,
                courseId: true,
                userId: true,
                rating: true,
                comment: true,
                createdAt: true,
                updatedAt: true,
              },
            });
            await this.updateCourseRatingSummary(tx, courseId);
            return rating;
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
      } catch (error) {
        if (isRetryableTransactionError(error)) {
          if (attempt < MAX_TRANSACTION_ATTEMPTS) continue;
          throw new ConflictException(
            'Course or rating changed repeatedly while saving; retry the request',
            { errorCode: 'CONCURRENT_COURSE_CHANGE' },
          );
        }
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2003'
        ) {
          const stillExists = await this.prisma.course.findUnique({
            where: { id: courseId, isDeleted: false },
            select: { id: true },
          });
          if (!stillExists) {
            throw new NotFoundException('Course not found');
          }
          throw new ConflictException(
            'Attendance or trainee account changed while saving the rating',
          );
        }
        throw error;
      }
    }

    throw new ConflictException('Unable to save rating after retries');
  }

  async remove(courseId: number, userId: number): Promise<void> {
    for (let attempt = 1; attempt <= MAX_TRANSACTION_ATTEMPTS; attempt += 1) {
      try {
        await this.prisma.$transaction(
          async (tx) => {
            const course = await tx.course.findUnique({
              where: { id: courseId, isDeleted: false },
              select: { id: true },
            });
            if (!course) {
              throw new NotFoundException('Course not found');
            }

            const result = await tx.courseRating.deleteMany({
              where: { courseId, userId },
            });
            if (result.count === 0) {
              throw new NotFoundException(
                'Your rating for this course was not found',
              );
            }

            await this.updateCourseRatingSummary(tx, courseId);
          },
          { isolationLevel: Prisma.TransactionIsolationLevel.Serializable },
        );
        return;
      } catch (error) {
        if (isRetryableTransactionError(error)) {
          if (attempt < MAX_TRANSACTION_ATTEMPTS) continue;
          throw new ConflictException(
            'Course or rating changed repeatedly while deleting; retry the request',
            { errorCode: 'CONCURRENT_COURSE_CHANGE' },
          );
        }
        throw error;
      }
    }

    throw new ConflictException('Unable to delete rating after retries');
  }

 private async updateCourseRatingSummary(
    transaction: Prisma.TransactionClient,
    courseId: number,
  ): Promise<void> {
    const aggregate = await transaction.courseRating.aggregate({
      where: { courseId },
      _avg: { rating: true },
      _count: { _all: true },
    });

    const rawAverage = aggregate._avg.rating ?? 0;
    const averageRating = Number(rawAverage.toFixed(2));

    await transaction.course.update({
      where: { id: courseId },
      data: {
        averageRating,
        ratingsCount: aggregate._count._all,
      },
    });
  }
}
