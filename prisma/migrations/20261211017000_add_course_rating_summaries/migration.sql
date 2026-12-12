-- Add stored rating summaries and backfill them from existing ratings.
ALTER TABLE "Course"
ADD COLUMN "averageRating" DOUBLE PRECISION NOT NULL DEFAULT 0,
ADD COLUMN "ratingsCount" INTEGER NOT NULL DEFAULT 0;

UPDATE "Course" AS c
SET
  "averageRating" = summaries."averageRating",
  "ratingsCount" = summaries."ratingsCount"
FROM (
  SELECT
    "courseId",
    AVG("rating")::DOUBLE PRECISION AS "averageRating",
    COUNT(*)::INTEGER AS "ratingsCount"
  FROM "CourseRating"
  GROUP BY "courseId"
) AS summaries
WHERE c."id" = summaries."courseId";
