import { randomBytes, scryptSync, timingSafeEqual } from 'node:crypto';

/**
 * API key generation and hashing.
 *
 * The raw key is shown to the user exactly once, at creation — only
 * `key_prefix` (for the UI to tell keys apart afterward) and `key_hash` are
 * ever persisted (migration 0018's `api_keys` table). Uses Node's built-in
 * `scrypt` rather than adding an argon2 dependency — the schema doc
 * (docs/architecture/02-database-schema.md) mentions argon2 as an example,
 * but the column is a library-agnostic opaque hash string, and scrypt is a
 * memory-hard KDF with no new dependency to audit.
 */

const KEY_PREFIX = 'arvo_live_';
const SCRYPT_KEY_LENGTH = 64;

export interface GeneratedApiKey {
  /** The full secret — shown once, never stored. */
  rawKey: string;
  /** Shown in the UI afterward so a tenant can tell keys apart. */
  keyPrefix: string;
  /** What gets persisted to `api_keys.key_hash`. */
  keyHash: string;
}

export function generateApiKey(): GeneratedApiKey {
  const secret = randomBytes(32).toString('base64url');
  const rawKey = `${KEY_PREFIX}${secret}`;
  const keyPrefix = rawKey.slice(0, KEY_PREFIX.length + 8);
  const keyHash = hashApiKey(rawKey);

  return { rawKey, keyPrefix, keyHash };
}

export function hashApiKey(rawKey: string): string {
  const salt = randomBytes(16);
  const derived = scryptSync(rawKey, salt, SCRYPT_KEY_LENGTH);
  return `${salt.toString('hex')}:${derived.toString('hex')}`;
}

export function verifyApiKey(rawKey: string, storedHash: string): boolean {
  const [saltHex, hashHex] = storedHash.split(':');
  if (!saltHex || !hashHex) return false;

  const salt = Buffer.from(saltHex, 'hex');
  const expected = Buffer.from(hashHex, 'hex');
  const actual = scryptSync(rawKey, salt, expected.length);

  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
