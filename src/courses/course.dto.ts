import { Transform } from 'class-transformer';
import {
  IsDateString,
  IsIn,
  IsInt,
  IsNotEmpty,
  IsString,
  Matches,
  Max,
  MaxLength,
  Min,
  Validate,
  ValidateIf,
  ValidationArguments,
  ValidatorConstraint,
  ValidatorConstraintInterface,
} from 'class-validator';

function trimString(value: unknown): unknown {
  return typeof value === 'string' ? value.trim() : value;
}

function integerStringToNumber(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const trimmed = value.trim();
  return /^\d+$/.test(trimmed) ? Number(trimmed) : value;
}

@ValidatorConstraint({ name: 'hasCourseChanges', async: false })
class HasCourseChangesConstraint implements ValidatorConstraintInterface {
  validate(_value: unknown, args: ValidationArguments): boolean {
    const changes = args.object as Record<string, unknown>;
    return (
      changes._changes === undefined &&
      ['name', 'trainer', 'category', 'hours', 'startDate'].some(
        (field) => changes[field] !== undefined,
      )
    );
  }

  defaultMessage(): string {
    return 'Provide at least one valid course field and no internal fields';
  }
}

export class CreateCourseDto {
  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name!: string;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  trainer!: string;

  @Transform(({ value }) => trimString(value))
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category!: string;

  @Transform(({ value }) => integerStringToNumber(value))
  @IsInt()
  @Min(1)
  @Max(1000)
  hours!: number;

  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  startDate!: string;
}

export class UpdateCourseDto {
  @Transform(({ value }) => trimString(value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  name?: string;

  @Transform(({ value }) => trimString(value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  trainer?: string;

  @Transform(({ value }) => trimString(value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category?: string;

  @Transform(({ value }) => integerStringToNumber(value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(1000)
  hours?: number;

  @ValidateIf((_object, value) => value !== undefined)
  @Matches(/^\d{4}-\d{2}-\d{2}$/)
  @IsDateString({ strict: true })
  startDate?: string;

  @Validate(HasCourseChangesConstraint)
  private readonly _changes?: undefined;
}

export class CourseListQueryDto {
  @Transform(({ value }) => trimString(value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(200)
  search?: string;

  @Transform(({ value }) => trimString(value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(100)
  category?: string;

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsIn(['rating', 'date', 'startDate'])
  sortBy?: 'rating' | 'date' | 'startDate';

  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsIn(['asc', 'desc'])
  order?: 'asc' | 'desc';

  @Transform(({ value }) => integerStringToNumber(value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  page?: number;

  @Transform(({ value }) => integerStringToNumber(value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsInt()
  @Min(1)
  @Max(100)
  pageSize?: number;
}

export class UpsertRatingDto {
  @Transform(({ value }) => integerStringToNumber(value))
  @IsInt()
  @Min(1)
  @Max(5)
  rating!: number;

  @Transform(({ value }) => trimString(value))
  @ValidateIf((_object, value) => value !== undefined)
  @IsString()
  @IsNotEmpty()
  @MaxLength(2000)
  comment?: string;
}

export class MarkAttendanceDto {
  @Transform(({ value }) => integerStringToNumber(value))
  @IsInt()
  @Min(1)
  @Max(2_147_483_647)
  traineeId!: number;
}
