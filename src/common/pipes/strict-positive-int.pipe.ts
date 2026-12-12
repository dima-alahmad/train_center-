import {
  ArgumentMetadata,
  BadRequestException,
  Injectable,
  PipeTransform,
} from '@nestjs/common';

const MIN_BOUND = 1;
const MAX_BOUND = 2_147_483_647;
const DIGITS_ONLY_PATTERN = /^\d+$/;

function throwInvalidValueError(targetName: string): never {
  throw new BadRequestException(`${targetName} must be a positive integer`, {
    errorCode: 'INVALID_DB_INT',
  });
}

function throwBoundsExceededError(targetName: string): never {
  throw new BadRequestException(
    `${targetName} must be an integer between ${MIN_BOUND} and ${MAX_BOUND}`,
    { errorCode: 'DB_INT_OUT_OF_RANGE' },
  );
}

@Injectable()
export class DbIntPipe implements PipeTransform<unknown, number> {
  transform(value: unknown, metadata: ArgumentMetadata): number {
    const targetName = metadata.data ?? 'id';
    const parsedNumber = this.extractIntegerCandidate(value, targetName);

    if (
      !Number.isSafeInteger(parsedNumber) ||
      parsedNumber < MIN_BOUND ||
      parsedNumber > MAX_BOUND
    ) {
      throwBoundsExceededError(targetName);
    }

    return parsedNumber;
  }

  private extractIntegerCandidate(rawValue: unknown, targetName: string): number {
    if (
      rawValue === undefined ||
      rawValue === null ||
      typeof rawValue === 'boolean' ||
      typeof rawValue === 'object'
    ) {
      throwInvalidValueError(targetName);
    }

    if (typeof rawValue === 'string') {
      const normalizedText = rawValue.trim();
      if (
        normalizedText.length === 0 ||
        !DIGITS_ONLY_PATTERN.test(normalizedText)
      ) {
        throwInvalidValueError(targetName);
      }
      return Number(normalizedText);
    }

    return typeof rawValue === 'number' ? rawValue : Number(rawValue);
  }
}