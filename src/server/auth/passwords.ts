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

// Words an attacker would try first against this particular site.
const SITE_WORDS = ['moderncloset', 'modern closet', 'modern-closet'];

/**
 * True for passwords on the common list, and for a common word with digits or
 * symbols stuck on either end ("password123", "Qwerty@2024", "!!iloveyou"),
 * the site's own name, or one character repeated ("aaaaaaaa").
 */
export function isCommonPassword(password: string) {
  const p = password.trim().toLowerCase();
  if (common.has(p)) return true;
  const core = p.replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (core.length >= 4 && common.has(core)) return true;
  if (SITE_WORDS.some((w) => p.includes(w))) return true;
  return /^(.)\1+$/.test(p);
}
