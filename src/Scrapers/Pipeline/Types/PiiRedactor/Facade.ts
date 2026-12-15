/**
 * PiiRedactor Facade — unified `redact()` entry point + composer.
 *
 * Phase 8.5c / C1: split into per-concern modules. Routing (path-tail
 * classifier) lives in `Routing.ts`; per-category strategy registry
 * + Pino censor factory lives in `Dispatch.ts`. This module is now
 * the thin composer — owns the value-only `redact()` entry point
 * used by call-sites that lack a structured path (CLI, free-form
 * logger arguments) and re-exports the routing/dispatch surfaces
 * the parent barrel (`Types/PiiRedactor.ts`) consumes.
 *
 * `redact()` never reads `PII_REDACTION`: every value, auth credentials
 * (token / OTP / cookie) included, yields a stable hint, so the switch
 * cannot leak anything through this entry point.
 *
 * The Pino censor (`createCensorFn()`) and the per-strategy exports other
 * than the error-log ones, such as `redactJsonBody()` and `redactHtml()`,
 * honour the switch: with `PII_REDACTION=off` they pass values through,
 * auth credentials included. The censor still masks a key it has no
 * strategy for.
 *
 * Spec: pipeline-decoupling-master-2026-05-28 / phase-6 / spec.txt §3.
 */

import { looksLikeCookie, looksLikeOtp, looksLikeToken } from './AuthCredentials.js';
import { OTP_HINT, type PiiHintString, REDACTED_HINT, REDACTION_ERROR_HINT } from './Types.js';

export type { CensorFn, CensorValue } from './Dispatch.js';
export { createCensorFn } from './Dispatch.js';
export { classifyKey, PATH_TAIL_TO_CATEGORY } from './Routing.js';

/**
 * Inner classification body for {@link redact}. Never reads
 * `PII_REDACTION`, so every string, credential or not, maps to a hint.
 * @param value - Candidate string already proven to be a string.
 * @returns Stable hint string.
 */
function redactStringValue(value: string): PiiHintString {
  if (looksLikeToken(value)) return REDACTED_HINT as PiiHintString;
  if (looksLikeOtp(value)) return OTP_HINT as PiiHintString;
  if (looksLikeCookie(value)) return REDACTED_HINT as PiiHintString;
  return REDACTED_HINT as PiiHintString;
}

/**
 * Unified PII redaction entry point. Default-deny: any unclassified
 * value yields {@link REDACTED_HINT}. It never reads `PII_REDACTION`, so
 * auth credentials (token / OTP / cookie) stay masked with the switch off.
 * @param value - Arbitrary input value.
 * @returns Stable hint string.
 */
export function redact(value: unknown): PiiHintString {
  if (typeof value !== 'string') return REDACTED_HINT as PiiHintString;
  try {
    return redactStringValue(value);
  } catch {
    return REDACTION_ERROR_HINT as PiiHintString;
  }
}
