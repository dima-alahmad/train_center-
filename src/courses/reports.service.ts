import { Injectable } from '@nestjs/common';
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
    return this.prisma.course.findMany({
      where: {
        isDeleted: false,
        ratingsCount: { gte: 3 },
      },
      orderBy: [{ averageRating: 'desc' }, { id: 'asc' }],
      take: 10,
      select: {
        id: true,
        name: true,
        trainer: true,
        category: true,
        hours: true,
        startDate: true,
        averageRating: true,
        ratingsCount: true,
      },
    });
  }

  async trainerAverages(): Promise<TrainerAverageRow[]> {
    const courses = await this.prisma.course.findMany({
      where: { isDeleted: false },
      orderBy: { trainer: 'asc' },
      select: {
        trainer: true,
        averageRating: true,
        ratingsCount: true,
      },
    });

    const grouped = new Map<
      string,
      { weightedRatingSum: number; ratingsCount: number }
    >();

    for (const course of courses) {
      const current = grouped.get(course.trainer) ?? {
        weightedRatingSum: 0,
        ratingsCount: 0,
      };

      const count = course.ratingsCount ?? 0;
      current.weightedRatingSum += course.averageRating * count;
      current.ratingsCount += count;
      grouped.set(course.trainer, current);
    }

    return Array.from(grouped.entries()).map(([trainer, stats]) => ({
      trainer,
      averageRating:
        stats.ratingsCount > 0 ? stats.weightedRatingSum / stats.ratingsCount : 0,
      ratingsCount: stats.ratingsCount,
    }));
  }


 // trainerAverages(): Promise<TrainerAverageRow[]> {
   // return this.prisma.$queryRaw<TrainerAverageRow[]>(Prisma.sql`
   //   SELECT
     //   c."trainer",
       // COALESCE(
         // SUM(c."averageRating" * c."ratingsCount") /
           // NULLIF(SUM(c."ratingsCount"), 0),
          //0
        //)::float8 AS "averageRating",
        //COALESCE(SUM(c."ratingsCount"), 0)::int AS "ratingsCount"
      //FROM "Course" c
      //WHERE c."isDeleted" = false
      //GROUP BY c."trainer"
      //ORDER BY c."trainer" ASC
   // `);
  //}
}
