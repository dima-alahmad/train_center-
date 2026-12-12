# Training Center API

A NestJS and Prisma API for a training center. Trainees register and rate courses they attended; administrators manage courses, attendance, and reports.

## Setup

1. Copy `.env.example` to `.env`.
2. Set `DATABASE_URL` to the PostgreSQL database and set two different JWT secrets, each at least 32 bytes long.
3. Before seeding, set `INITIAL_ADMIN_PASSWORD` and `INITIAL_TRAINEE_PASSWORD` to private passwords of at least 12 characters.
4. Install dependencies and apply migrations:

   ```sh
   npm install
   npx prisma migrate deploy --config prisma7.config.ts
   npx prisma generate --config prisma7.config.ts
   npx prisma db seed --config prisma7.config.ts
   ```

The seed creates `admin@example.com` and `sample.trainee@example.com` if they do not already exist. Their passwords come from `INITIAL_ADMIN_PASSWORD` and `INITIAL_TRAINEE_PASSWORD`, are stored as scrypt hashes, and must be changed at first login. The seed also ensures a sample course, enrollment, attendance record, rating, and a valid seven-day refresh-token hash for the sample trainee. It is idempotent and does not reset existing account passwords or duplicate sample relations. The raw refresh token is not printed. New trainees can register through the API.

Start the API with `npm run start:dev`. Successful responses use `{ "success": true, "data": ... }`; errors are returned by the global exception filter.

## API

All IDs are positive PostgreSQL 32-bit integers. Unless noted as public, endpoints require a JWT access token in `Authorization: Bearer <token>`. Roles are `admin` and `trainee`.
Access-token role and password-change claims are checked against the active user record. Request DTOs are transformed and validated; unknown fields, invalid values, and empty required fields are rejected.
Global guards enforce JWT authentication, exact role permissions, and mandatory first-login password changes. `@ActorUserId()` and `@ActorRole()` provide the authenticated identity; the global exception filter formats errors, interceptors envelope responses and log timing, and middleware validates or generates `X-Request-ID`.
Expected client errors are logged without request bodies; unexpected server errors are logged with server-side details but returned only as a generic error message.

### Authentication

- `POST /auth/register` — create a trainee account.
- `POST /auth/login` — return access and refresh tokens.
- `POST /auth/refresh` and `POST /auth/logout` — rotate or revoke a refresh token.
- `POST /auth/change-password` — change a password; this is the only protected route available while a password change is required.

### Users

- `GET /users` (admin) — list active users.
- `GET /users/:id` (admin or trainee) — an admin can view any profile; a trainee can view only their own.
- `POST /users` (admin) — create a trainee account that must change its initial password.
- `PATCH /users/:id` (admin or the same trainee) — update the account name or email; role and password are not editable here.
- `DELETE /users/:id` (admin) — soft-delete a user. Deactivated users cannot authenticate; their historical ratings and attendance remain.

### Courses

- `GET /courses` (public) — search by partial `search` match (case-insensitive), filter by exact `category`, sort by `sortBy=rating|startDate` (the legacy query alias `date` is also accepted) and `order=asc|desc`, and paginate with `page` and `pageSize` (maximum 100). Search results rank exact name matches first, then names starting with the query, then other partial matches; selected rating/date ordering applies within each relevance group. Ties use course ID for deterministic ordering.
- Course responses include the transactionally maintained `averageRating` and `ratingsCount` summary fields.
- `GET /courses/:id` (public) — course details and ratings.
- `POST /courses` (admin) — create a course with `name`, `trainer`, `category`, `hours`, and `startDate` (`YYYY-MM-DD`).
- `PATCH /courses/:id` (admin) — update one or more course fields.
- `DELETE /courses/:id` (admin) — soft-delete a course only when it has no ratings. The course is removed from public listings and reports without physically deleting its record.
- `POST /courses/:id/enrollment` (trainee) — enroll the authenticated trainee in the course. Enrollment is unique per trainee and course.
- `POST /courses/:id/attendance` (admin) — record attendance with `{ "traineeId": 123 }`. The unique course/trainee constraint makes repeated attendance recording idempotent.
- `PUT /courses/:id/rating` (trainee) — create or replace that trainee's rating using `{ "rating": 1, "comment": "..." }`; comment is optional and ratings are never mandatory. Attendance must be recorded first.
- `DELETE /courses/:id/rating` (trainee) — delete the caller's own rating.

### Administration reports

- `GET /reports/top-rated-courses` (admin) — up to ten highest-rated courses, including only courses with at least three ratings.
- `GET /reports/trainer-averages` (admin) — average rating and number of ratings for each trainer.

Attendance can only be recorded for a trainee who is enrolled. Users and courses are soft-deleted, so their records and historical relations are preserved; deleted courses are hidden from the catalog and reports, and cannot be enrolled in, attended, or rated. A course with any ratings cannot be deleted. Rating averages and counts are stored on each course and recalculated transactionally when ratings are created, replaced, or deleted; the migration backfills these summaries from existing ratings. Serializable transactions and unique database constraints protect rating updates and course deletion under concurrent requests. Unique constraints also prevent duplicate enrollments and attendance. Pagination uses deterministic database ordering with course ID as a tie-breaker.

## Validation

```sh
npm run build
npm run lint
npm test
npm run test:e2e
```
