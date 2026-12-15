/**
 * PiiRedactor — shared types and constants.
 *
 * Phase 6 split: this module hosts the bounded vocabulary every
 * per-category redactor depends on. Keeping these declarations in a
 * single module avoids a circular dependency between the per-category
 * modules (which need the types) and the Facade (which composes them).
 *
 * Spec: pipeline-decoupling-master-2026-05-28 / phase-6 / spec.txt §2.
 */

import type { Brand } from '../Brand.js';
import { activeEnvironment } from '../Environment.js';

/**
 * Default-deny replacement string — used whenever a value fails to
 * classify into a known {@link PiiCategory}.
 */
export const REDACTED_HINT = '[REDACTED]' as const;

/**
 * OTP replacement string — emitted by the OTP strategy for 4..8 ASCII
 * digit inputs. Centralised here so per-category modules import the
 * constant instead of hardcoding the literal (CLAUDE.md "Constants
 * from configuration — never hardcode values inline"; CR cycle-1 #9).
 */
export const OTP_HINT = '[OTP]' as const;

/**
 * Strategy-error replacement string — emitted when a redactor throws.
 * Keeps the pipeline running even if a single value triggers a bug.
 */
export const REDACTION_ERROR_HINT = '[REDACTION_ERROR]' as const;

/**
 * Amount-redaction sign markers. Centralised so the per-category
 * Amount strategy + any sibling reader (logs, fixtures, tests) share
 * one definition (CLAUDE.md "Constants from configuration — never
 * hardcode values inline"; CR cycle-2 finding on Amount.ts).
 *
 * `AMOUNT_NEGATIVE_HINT` masks negative magnitudes; `AMOUNT_POSITIVE_HINT`
 * masks positive magnitudes. The sign is preserved deliberately so
 * engineers retain debit/credit signal without exposing the magnitude.
 */
export const AMOUNT_NEGATIVE_HINT = '-***' as const;
export const AMOUNT_POSITIVE_HINT = '+***' as const;

/**
 * Reports whether the active execution switched PII redaction off.
 *
 * Redaction is on by default; `PII_REDACTION=off` in `.env` shows raw values
 * during local debugging. Only the value-only `redact()` entry point in the
 * Facade and the error-log strategies ignore the switch; every other strategy
 * then passes its value through, auth credentials (`token`, `otp`, `cookie`)
 * included, so logs may hold live secrets.
 *
 * Reads the active execution's environment at redaction time, so overlapping
 * runs with different privacy snapshots do not share one import-time flag.
 * @returns Branded true when redaction is off for the active execution.
 */
export function isPiiRedactionDisabled(): PiiClassifierBool {
  return activeEnvironment().piiRedactionOff as PiiClassifierBool;
}

/** Stable PII hint string emitted by every redact strategy. */
export type PiiHintString = Brand<string, 'PiiHintString'>;

/** Boolean predicate result for PII classifiers. */
export type PiiClassifierBool = Brand<boolean, 'PiiClassifierBool'>;

/** Integer count returned by PII helpers (graphemes, indices). */
export type PiiCountInt = Brand<number, 'PiiCountInt'>;

/** Exhaustive PII classification. */
export type PiiCategory =
  | 'account'
  | 'card'
  | 'israeliId'
  | 'phone'
  | 'name'
  | 'merchant'
  | 'amount'
  | 'token'
  | 'otp'
  | 'cookie'
  | 'url'
  | 'html'
  | 'errorLog'
  | 'unknown';

/** Concrete JSON scalar union — used by the walker; no `unknown` leakage. */
export type { IJsonObject, JsonArray, JsonScalar, JsonValue } from '../JsonValue.js';
