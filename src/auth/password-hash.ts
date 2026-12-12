import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';

const SALT_BYTE_LENGTH = 16;
const DERIVED_KEY_LENGTH = 64;
const HASH_SCHEME_PREFIX = 'scrypt';

function deriveKey(plainPassword: string, salt: Buffer): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scrypt(plainPassword, salt, DERIVED_KEY_LENGTH, (error, derivedKey) => {
      if (error) {
        reject(error);
        return;
      }
      resolve(derivedKey as Buffer);
    });
  });
}

function parseStoredCredential(storedValue: string): {
  salt: Buffer;
  expectedKey: Buffer;
} | null {
  const parts = storedValue.split('$');
  if (parts.length !== 3) {
    return null;
  }

  const [scheme, encodedSalt, encodedKey] = parts;
  if (scheme !== HASH_SCHEME_PREFIX || !encodedSalt || !encodedKey) {
    return null;
  }

  const salt = Buffer.from(encodedSalt, 'base64url');
  const expectedKey = Buffer.from(encodedKey, 'base64url');

  if (
    salt.length !== SALT_BYTE_LENGTH ||
    expectedKey.length !== DERIVED_KEY_LENGTH
  ) {
    return null;
  }

  return { salt, expectedKey };
}

export async function hashPassword(plainPassword: string): Promise<string> {
  const salt = randomBytes(SALT_BYTE_LENGTH);
  const derivedKey = await deriveKey(plainPassword, salt);

  return `${HASH_SCHEME_PREFIX}$${salt.toString('base64url')}$${derivedKey.toString('base64url')}`;
}

export async function verifyPassword(
  plainPassword: string,
  storedValue: string,
): Promise<boolean> {
  const parsed = parseStoredCredential(storedValue);
  if (!parsed) {
    return false;
  }

  const candidateKey = await deriveKey(plainPassword, parsed.salt);

  if (candidateKey.length !== parsed.expectedKey.length) {
    return false;
  }

  return timingSafeEqual(candidateKey, parsed.expectedKey);
}