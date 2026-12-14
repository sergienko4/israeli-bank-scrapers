/**
 * WarmTokenParts — what every `v1.` warm token codec shares: the prefix, the
 * identity tag, the parsed-value guards, the stored-cookie record and the
 * body wrap. Each codec (`WarmCookieJar.ts`, `WarmCarryBundle.ts`) keeps its
 * own envelope, check order and rejection texts.
 */

import { createHash, createHmac, randomBytes, scrypt, type ScryptOptions } from 'node:crypto';
import { promisify } from 'node:util';

import type { IStoredCookie } from '../../../Types/Domain/CookieSession.js';
import type { JsonUnknown, JsonUnknownList, JsonUnknownRecord } from '../../../Types/JsonValue.js';
import type { Procedure } from '../../../Types/Procedure.js';
import { succeed } from '../../../Types/Procedure.js';

/** Every warm token version starts with this. */
const WARM_TOKEN_PREFIX = 'v1.';
const IDENTITY_TAG_CHARS = 16;
const TAG_KEY_BYTES = 32;
const TAG_SALT_BYTES = 16;
/** log2 of the scrypt cost a keyed tag is minted at; stored as `k`. */
const TAG_COST_LOG2 = 17;
/** log2 of the cost of a keyed tag minted before `k` was stored. */
const LEGACY_TAG_COST_LOG2 = 14;
/** scrypt block size; parallelism is 1. */
const SCRYPT_BLOCK_SIZE = 8;
/** One derivation at 2^17 needs about 128 MiB, above Node's 32 MiB default. */
const TAG_MAX_MEMORY_BYTES = 256 * 1024 * 1024;
/** Typed explicitly: inference would bind the overload without options. */
const SCRYPT_ASYNC = promisify<string, string, number, ScryptOptions, Buffer>(scrypt);

/** A scrypt cost a tag check may run at. */
type TagCostLog2 = typeof TAG_COST_LOG2 | typeof LEGACY_TAG_COST_LOG2;

/** The JS type of every cookie field; also the field whitelist. */
const COOKIE_FIELD_TYPES: Readonly<Record<keyof IStoredCookie, 'string' | 'boolean' | 'number'>> = {
  name: 'string',
  value: 'string',
  domain: 'string',
  path: 'string',
  hostOnly: 'boolean',
  secure: 'boolean',
  expiresEpochS: 'number',
};

const COOKIE_FIELDS = Object.keys(COOKIE_FIELD_TYPES) as readonly (keyof IStoredCookie)[];

/** An envelope's account tag and, when keyed, its nonce and stored cost. */
interface ITagFields {
  readonly a: string;
  readonly n?: string;
  readonly k?: typeof TAG_COST_LOG2;
}

/** What one keyed tag is derived from. */
interface ITagKey {
  readonly key: string;
  readonly salt: string;
  readonly costLog2: TagCostLog2;
}

/**
 * A fresh per-token nonce. It makes two tokens for one account carry
 * different tags, so a stolen token is not a reusable password oracle.
 * @returns 16 random bytes as hex.
 */
function randomSalt(): string {
  return randomBytes(TAG_SALT_BYTES).toString('hex');
}

/**
 * The legacy unkeyed tag, still accepted from a token minted without a key.
 * @param text - Identity text, already normalized by the codec.
 * @returns First 16 hex chars of its SHA-256.
 */
function unkeyedTag(text: string): string {
  const digest = createHash('sha256').update(text, 'utf8').digest('hex');
  return digest.slice(0, IDENTITY_TAG_CHARS);
}

/**
 * The scrypt parameters for one cost.
 * @param costLog2 - log2 of the cost N.
 * @returns N, block size, parallelism and the memory ceiling.
 */
function scryptOptionsOf(costLog2: TagCostLog2): ScryptOptions {
  const cost = 2 ** costLog2;
  return { N: cost, r: SCRYPT_BLOCK_SIZE, p: 1, maxmem: TAG_MAX_MEMORY_BYTES };
}

/**
 * The keyed tag: an HMAC-SHA256 under a key scrypt derives from the password
 * or bank fallback. The tag is a password verifier — whoever holds the token
 * can test guesses offline — so each guess costs one scrypt derivation.
 * @param text - Identity text, already normalized by the codec.
 * @param tagKey - Key, per-token nonce and cost.
 * @returns First 16 hex chars of the HMAC.
 * @throws When scrypt cannot allocate its memory.
 */
async function keyedTag(text: string, tagKey: ITagKey): Promise<string> {
  const options = scryptOptionsOf(tagKey.costLog2);
  const derived = await SCRYPT_ASYNC(tagKey.key, tagKey.salt, TAG_KEY_BYTES, options);
  const digest = createHmac('sha256', derived).update(text, 'utf8').digest('hex');
  return digest.slice(0, IDENTITY_TAG_CHARS);
}

/**
 * Whether an envelope's tag fields are well-formed: `a` is text, `n` is
 * absent or text, and `k` is absent or the minted cost beside a nonce. Any
 * other cost is refused before a derivation runs, so a crafted token cannot
 * choose the work or memory a check spends.
 * @param record - Parsed envelope.
 * @returns True when the tag fields can be checked.
 */
function hasTagFields(record: JsonUnknownRecord): boolean {
  if (typeof record.a !== 'string') return false;
  if (record.k === undefined) return record.n === undefined || typeof record.n === 'string';
  return record.k === TAG_COST_LOG2 && typeof record.n === 'string' && record.n.length > 0;
}

/**
 * Whether a stored tag matches the identity under the current key. A token
 * without a nonce carries the legacy unkeyed tag, so a token minted before
 * keying still opens once and is replaced on the next export; one with a
 * nonce is checked at its stored cost, or 2^14 when it names none.
 * @param envelope - Tag fields that passed {@link hasTagFields}.
 * @param text - Identity text, already normalized by the codec.
 * @param tagKey - Password or bank fallback; '' when neither is supplied.
 * @returns True when the tag is the expected digest.
 */
async function identityMatches(envelope: ITagFields, text: string, tagKey = ''): Promise<boolean> {
  const salt = envelope.n ?? '';
  if (salt.length === 0) return envelope.a === unkeyedTag(text);
  // A nonce-bearing envelope must carry a keyed tag; accepting the legacy
  // digest here would let a downgraded token keep the nonce but lose the key.
  if (tagKey.length === 0) return false;
  const costLog2 = envelope.k ?? LEGACY_TAG_COST_LOG2;
  const expected = await keyedTag(text, { key: tagKey, salt, costLog2 });
  return envelope.a === expected;
}

/**
 * The normalized JSON array an account tag covers.
 * @param accounts - Account values; surrounding spaces ignored.
 * @returns The JSON text.
 */
function accountsJson(accounts: readonly string[]): string {
  const trimmed = accounts.map((account): string => account.trim());
  return JSON.stringify(trimmed);
}

/**
 * Build the account-tag fields of an envelope. A key adds a fresh nonce, a
 * keyed tag and its cost; no key keeps the legacy unkeyed tag alone.
 * @param text - Identity text, already normalized.
 * @param key - Password or bank fallback key; '' for the legacy tag.
 * @returns The `a` tag and, only when keyed, the `n` nonce and `k` cost.
 */
async function tagFields(text: string, key = ''): Promise<ITagFields> {
  if (key.length === 0) return { a: unkeyedTag(text) };
  const n = randomSalt();
  const a = await keyedTag(text, { key, salt: n, costLog2: TAG_COST_LOG2 });
  return { a, n, k: TAG_COST_LOG2 };
}

/**
 * Whether a stored tag covers the expected accounts under the current key.
 * @param envelope - Tag fields that passed {@link hasTagFields}.
 * @param accounts - Expected account values.
 * @param tagKey - Password or bank fallback; '' when neither is supplied.
 * @returns True for the expected keyed or legacy tag.
 */
function accountsMatch(
  envelope: ITagFields,
  accounts: readonly string[],
  tagKey = '',
): Promise<boolean> {
  const json = accountsJson(accounts);
  return identityMatches(envelope, json, tagKey);
}

/**
 * Whether a parsed value is a plain object.
 * @param value - Parsed value.
 * @returns True for a non-null, non-array object.
 */
function isRecordValue(value: JsonUnknown): value is JsonUnknownRecord {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether a parsed value is a list.
 * @param value - Parsed value.
 * @returns True for an array.
 */
function isListValue(value: JsonUnknown): value is JsonUnknownList {
  return Array.isArray(value);
}

/**
 * Whether a parsed value carries every cookie field with its type.
 * @param value - Parsed list element.
 * @returns True for a well-typed cookie.
 */
function isStoredCookie(value: JsonUnknown): value is IStoredCookie {
  if (!isRecordValue(value)) return false;
  return COOKIE_FIELDS.every((field): boolean => typeof value[field] === COOKIE_FIELD_TYPES[field]);
}

/**
 * Keep only the whitelisted cookie fields, in a fixed order.
 * @param cookie - Cookie as stored or decoded.
 * @returns The cookie's own fields.
 */
function projectCookie(cookie: IStoredCookie): IStoredCookie {
  const { name, value, domain, path, expiresEpochS } = cookie;
  const flags = { hostOnly: cookie.hostOnly, secure: cookie.secure };
  return { name, value, domain, path, ...flags, expiresEpochS };
}

/**
 * A record's text at a key.
 * @param record - Parsed slots or a flow's carry.
 * @param key - Slot name.
 * @returns The text, or '' when absent or not a string.
 */
function textAt(record: Readonly<JsonUnknownRecord>, key: string): string {
  const value = record[key];
  return typeof value === 'string' ? value : '';
}

/**
 * Wrap an envelope's JSON text as a token.
 * @param json - Envelope JSON text.
 * @returns `v1.` + unpadded base64url of its UTF-8 bytes.
 */
function wrapJsonText(json: string): string {
  const body = Buffer.from(json, 'utf8').toString('base64url');
  return `${WARM_TOKEN_PREFIX}${body}`;
}

/**
 * Parse a token's body text without throwing.
 * @param text - Body JSON text.
 * @param failure - The codec's rejection for unreadable JSON.
 * @returns Parsed value, or the failure.
 */
function parseJsonBody(text: string, failure: Procedure<never>): Procedure<JsonUnknown> {
  try {
    const parsed = JSON.parse(text) as JsonUnknown;
    return succeed(parsed);
  } catch {
    return failure;
  }
}

export type { ITagFields };
export {
  accountsJson,
  accountsMatch,
  hasTagFields,
  identityMatches,
  isListValue,
  isRecordValue,
  isStoredCookie,
  parseJsonBody,
  projectCookie,
  tagFields,
  textAt,
  WARM_TOKEN_PREFIX,
  wrapJsonText,
};
