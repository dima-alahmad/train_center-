import {
  ArgumentMetadata,
  BadRequestException,
  Injectable,
  PipeTransform,
} from '@nestjs/common';
import { isEmail } from 'class-validator';
import type { UpdateUserChangesDto } from '../../users/user.dto.js';

const MAX_NAME_LENGTH = 100;
const MAX_EMAIL_LENGTH = 254;
const NUMERIC_ONLY_PATTERN = /^\d+$/;
const ALLOWED_USER_UPDATE_FIELDS = new Set(['name', 'email']);

function assertPlainRecord(input: unknown): Record<string, unknown> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw new BadRequestException('Request body must be an object');
  }
  return input as Record<string, unknown>;
}

function assertAllowedKeysOnly(payload: Record<string, unknown>): void {
  const unexpectedKey = Object.keys(payload).find(
    (key) => !ALLOWED_USER_UPDATE_FIELDS.has(key),
  );
  if (unexpectedKey) {
    throw new BadRequestException(`Unknown user field: ${unexpectedKey}`);
  }
}

function normalizeUserName(rawName: unknown): string {
  if (typeof rawName !== 'string') {
    throw new BadRequestException('Name must be a string');
  }
  const cleanName = rawName.trim();
  if (
    !cleanName ||
    cleanName.length > MAX_NAME_LENGTH ||
    NUMERIC_ONLY_PATTERN.test(cleanName)
  ) {
    throw new BadRequestException('Name must be non-empty and valid');
  }
  return cleanName;
}

function normalizeUserEmail(rawEmail: unknown): string {
  if (typeof rawEmail !== 'string') {
    throw new BadRequestException('Email must be a string');
  }
  const cleanEmail = rawEmail.trim().toLowerCase();
  if (cleanEmail.length > MAX_EMAIL_LENGTH || !isEmail(cleanEmail)) {
    throw new BadRequestException('Email format is invalid');
  }
  return cleanEmail;
}

@Injectable()
export class UpdateUserPipe implements PipeTransform<
  unknown,
  UpdateUserChangesDto
> {
  transform(value: unknown, _metadata: ArgumentMetadata): UpdateUserChangesDto {
    const payload = assertPlainRecord(value);
    assertAllowedKeysOnly(payload);

    const patchData: UpdateUserChangesDto = {};

    if ('name' in payload && payload.name !== undefined) {
      patchData.name = normalizeUserName(payload.name);
    }

    if ('email' in payload && payload.email !== undefined) {
      patchData.email = normalizeUserEmail(payload.email);
    }

    if (Object.keys(patchData).length === 0) {
      throw new BadRequestException(
        'Provide at least one field to update: name or email',
      );
    }

    return patchData;
  }
}