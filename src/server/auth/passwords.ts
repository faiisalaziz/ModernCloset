import { hash, verify } from '@node-rs/argon2';
import { COMMON_PASSWORDS } from './common-passwords';

// argon2id (the library default) with OWASP's recommended minimum cost.
const ARGON2_OPTIONS = { memoryCost: 19_456, timeCost: 2, parallelism: 1, outputLen: 32 };

export function hashPassword(password: string) {
  return hash(password, ARGON2_OPTIONS);
}

export async function verifyPassword(passwordHash: string, password: string) {
  try {
    return await verify(passwordHash, password);
  } catch {
    return false; // malformed hash
  }
}

let dummyHash: Promise<string> | undefined;

/**
 * Does the same hashing work as a real check when the user doesn't exist,
 * so response time doesn't reveal which emails are registered.
 */
export async function burnPasswordCheck(password: string) {
  dummyHash ??= hashPassword('not-a-real-password-placeholder');
  await verifyPassword(await dummyHash, password);
}

const common = new Set(COMMON_PASSWORDS);

export function isCommonPassword(password: string) {
  return common.has(password.trim().toLowerCase());
}
