const JWT_VERIFICATION_ERROR_NAMES = new Set([
  'JsonWebTokenError',
  'TokenExpiredError',
  'NotBeforeError',
]);

export function isJwtVerificationError(error: unknown): error is Error {
  return error instanceof Error && JWT_VERIFICATION_ERROR_NAMES.has(error.name);
}
