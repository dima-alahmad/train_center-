-- AlterTable
ALTER TABLE "Course" ADD COLUMN     "deletedAt" TIMESTAMP(3),
ADD COLUMN     "isDeleted" BOOLEAN NOT NULL DEFAULT false;

-- AlterTable
ALTER TABLE "CourseRating" ALTER COLUMN "comment" DROP NOT NULL;

-- CreateIndex
CREATE INDEX "Course_isDeleted_idx" ON "Course"("isDeleted");
