/**
 * PiiRedactor — Common helpers shared across per-category modules.
 *
 * Phase 6: hosts utilities used by 2+ per-category redactors so each
 * module stays under the 200-LoC cap without duplicating code. Phase
 * 6 §1 forbids duplicating helpers — anything used in more than one
 * category module lives here.
 *
 * Spec: pipeline-decoupling-master-2026-05-28 / phase-6 / spec.txt §1.
 */

import type { PiiCountInt, PiiHintString } from './Types.js';
import { REDACTED_HINT } from './Types.js';

/** Longest value a length tag reports exactly; anything longer reads `1000+`. */
const MAX_TAGGED_GRAPHEMES = 1000;

/** Count label of a value longer than the cap. */
const OVER_CAP_LABEL = `${String(MAX_TAGGED_GRAPHEMES)}+`;

/**
 * PII regex set applied to free-form literal text content (not
 * structured JSON keys / values). Shared by:
 *
 *  - `JsonBody.applyFallbackPatterns` — both the non-JSON fallback
 *    path AND the post-stringify defense-in-depth scrub.
 *  - `Html.redactHtml`                — text-node content scrub.
 *
 * Co-locating the table prevents the two redaction surfaces from
 * drifting — adding a new PII pattern (e.g., a new BIN range) updates
 * both surfaces atomically.
 */
export const LITERAL_TEXT_PII_PATTERNS: readonly { readonly re: RegExp; readonly to: string }[] = [
  { re: /\b(\d{2}-\d{3}-)\d+(\d{4})\b/g, to: '$1***$2' },
  { re: /(?<!\d)\d{5}(\d{4})(?!\d)/g, to: '***$1' },
  { re: /eyJ[\w-]{20,}/g, to: REDACTED_HINT },
];

/**
 * Build a Segmenter via Reflect.construct (DI rule). Exported so
 * specialised callers (e.g. test harnesses) can build their own
 * segmenter without duplicating the construction site.
 * @returns Grapheme segmenter (Intl.Segmenter is required by Node 22+).
 */
export function buildSegmenter(): Intl.Segmenter {
  return Reflect.construct(Intl.Segmenter, ['und', { granularity: 'grapheme' }]);
}

/**
 * Count Unicode graphemes, stopping one past `limit`. The loop counts up
 * to `limit`; a grapheme still waiting after it makes the count
 * `limit + 1`. Pulling one grapheme at a time, instead of building an
 * array of them all, reads at most `limit + 1` of a huge value.
 * @param input - String to measure.
 * @param limit - Largest count the caller needs exactly.
 * @returns Grapheme count, at most `limit + 1`.
 */
function graphemeCount(input: string, limit: number): PiiCountInt {
  const cursor = buildSegmenter().segment(input)[Symbol.iterator]();
  let count = 0;
  let step = cursor.next();
  for (; !step.done && count < limit; step = cursor.next()) count += 1;
  if (!step.done) count += 1;
  return count as PiiCountInt;
}

/**
 * Length tag such as `<msg:12>`: the grapheme count of a redacted value
 * (correct for Hebrew, emoji and combining marks). A value longer than
 * the cap reads `<msg:1000+>`.
 * @param kind - Tag name, e.g. `msg`, `name` or `merchant`.
 * @param input - Raw value to measure.
 * @returns The length tag.
 */
export function lengthTag(kind: string, input: string): PiiHintString {
  const count = graphemeCount(input, MAX_TAGGED_GRAPHEMES);
  if (count > MAX_TAGGED_GRAPHEMES) return `<${kind}:${OVER_CAP_LABEL}>` as PiiHintString;
  return `<${kind}:${String(count)}>` as PiiHintString;
}
