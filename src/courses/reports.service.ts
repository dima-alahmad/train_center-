import { Injectable } from '@nestjs/common';
import { Prisma } from '../../generated/prisma/client.js';
import { PrismaService } from '../prisma/prisma.service.js';

type TopRatedCourseRow = {
  id: number;
  name: string;
  trainer: string;
  category: string;
  hours: number;
  startDate: Date;
  averageRating: number;
  ratingsCount: number;
};

type TrainerAverageRow = {
  trainer: string;
  averageRating: number;
  ratingsCount: number;
};

@Injectable()
export class ReportsService {
  constructor(private readonly prisma: PrismaService) {}

  topRatedCourses(): Promise<TopRatedCourseRow[]> {
    return this.prisma.$queryRaw<TopRatedCourseRow[]>(Prisma.sql`
      SELECT
        c."id",
        c."name",
        c."trainer",
        c."category",
        c."hours",
        c."startDate",
        c."averageRating",
        c."ratingsCount"
      FROM "Course" c
      WHERE c."isDeleted" = false AND c."ratingsCount" >= 3
      ORDER BY c."averageRating" DESC, c."id" ASC
      LIMIT 10
    `);
  }

  trainerAverages(): Promise<TrainerAverageRow[]> {
    return this.prisma.$queryRaw<TrainerAverageRow[]>(Prisma.sql`
      SELECT
        c."trainer",
        COALESCE(
          SUM(c."averageRating" * c."ratingsCount") /
            NULLIF(SUM(c."ratingsCount"), 0),
          0
        )::float8 AS "averageRating",
        COALESCE(SUM(c."ratingsCount"), 0)::int AS "ratingsCount"
      FROM "Course" c
      WHERE c."isDeleted" = false
      GROUP BY c."trainer"
      ORDER BY c."trainer" ASC
    `);
  }
}
