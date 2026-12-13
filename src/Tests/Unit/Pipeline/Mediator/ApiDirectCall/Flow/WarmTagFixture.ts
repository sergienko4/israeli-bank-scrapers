/**
 * Independent account-tag vectors for the warm-token codecs. The derivation
 * is repeated here deliberately: a codec test that calls the production tag
 * helper cannot catch a change to the KDF, its cost or the HMAC step.
 */

import { createHash, createHmac, scryptSync } from 'node:crypto';

/** Tag characters the codecs publish. */
const TAG_CHARS = 16;
/** The scrypt cost a tag is minted at, stored in the envelope as `k: 17`. */
const MINTED_COST = 2 ** 17;
/** The cost of a keyed tag minted before the envelope stored one. */
const LEGACY_COST = 2 ** 14;
/** Room for the 2^17 derivation, which needs about 128 MiB. */
const MAX_MEMORY = 256 * 1024 * 1024;

/** One keyed tag's inputs. */
interface IKeyedTagInput {
  readonly text: string;
  readonly key: string;
  readonly salt: string;
}

/**
 * The legacy unkeyed tag.
 * @param text - Identity text.
 * @returns The first 16 hex characters of its SHA-256.
 */
function legacyTag(text: string): string {
  const digest = createHash('sha256').update(text, 'utf8').digest('hex');
  return digest.slice(0, TAG_CHARS);
}

/**
 * The keyed tag at one scrypt cost.
 * @param input - Identity text, key and nonce.
 * @param cost - scrypt cost N.
 * @returns The first 16 hex characters of the keyed HMAC.
 */
function keyedTagAt(input: IKeyedTagInput, cost: number): string {
  const derived = scryptSync(input.key, input.salt, 32, { N: cost, maxmem: MAX_MEMORY });
  const digest = createHmac('sha256', derived).update(input.text, 'utf8').digest('hex');
  return digest.slice(0, TAG_CHARS);
}

/**
 * The keyed tag a freshly minted envelope should carry.
 * @param text - Identity text.
 * @param key - Password or bank fallback.
 * @param salt - Per-token nonce.
 * @returns The first 16 hex characters of the keyed HMAC at 2^17.
 */
function expectedTag(text: string, key: string, salt: string): string {
  return keyedTagAt({ text, key, salt }, MINTED_COST);
}

/**
 * The keyed tag of an envelope minted before the cost was stored.
 * @param text - Identity text.
 * @param key - Password or bank fallback.
 * @param salt - Per-token nonce.
 * @returns The first 16 hex characters of the keyed HMAC at 2^14.
 */
function legacyKeyedTag(text: string, key: string, salt: string): string {
  return keyedTagAt({ text, key, salt }, LEGACY_COST);
}

export { expectedTag, legacyKeyedTag, legacyTag };
