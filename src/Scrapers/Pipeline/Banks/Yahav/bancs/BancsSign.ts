/**
 * BaNCS transaction sign resolution.
 *
 * <p>Live Bank Yahav BaNCS rows already carry signed values in
 * `TotalCurAmt.Amt.Value` (negative for debits, positive for credits), matching
 * `StmtRunningBal[i] − StmtRunningBal[i + 1]` on newest-first pages. A batch
 * containing at least one negative raw amount is treated as explicitly signed
 * and every raw amount is preserved verbatim. Batches whose amounts are all
 * positive are indistinguishable from legacy unsigned magnitudes; they use the
 * fallback: `sign(runBal[k] − runBal[k−1])` after chronological sort, with
 * same-day tie order oriented from running-balance consistency (equal scores
 * default to newest-first, matching live pages), and the `TxnType` map as the
 * boundary/missing-balance/zero-delta fallback. Debits are negative (matches
 * the library's `resolveAmount` credit−debit convention).
 */

import { getDebug } from '../../../Logging/Debug.js';
import type { ApiRecord } from '../../../Mediator/Scrape/AutoMapperFacade/AutoMapperTypes.js';
import { readAmountValue, readDateIso, readRunningBalance, readTypeCode } from './BancsFields.js';

const LOG = getDebug(import.meta.url);

/** Absolute step tolerance absorbing binary floating-point noise (half a cent). */
const BALANCE_MATCH_TOLERANCE = 0.005;

/**
 * Lowercased BaNCS type codes used as debit fallback when no balance signal
 * exists. Live `OutPymntOrd` is bidirectional, so signed amounts or the
 * running-balance delta take precedence over this map.
 */
const BANCS_DEBIT_TYPES = new Set(['outpymntord', 'payment']);

/**
 * Lowercased BaNCS type codes used as credit fallback when no balance signal
 * exists. Live `OutPymntOrd` and `InwardClearing` are bidirectional, so
 * signed amounts or the running-balance delta take precedence over this map.
 */
const BANCS_CREDIT_TYPES = new Set(['inpymntord']);

/** One transaction reduced to the scalars the sign engine needs. */
interface IBancsRow {
  readonly index: number;
  readonly iso: string;
  readonly rawAmount: number;
  readonly magnitude: number;
  readonly runBal: number;
  readonly typeCode: string;
}

/**
 * Parse the numeric amount, preserving any explicit sign.
 * @param root - Raw BaNCS record.
 * @returns Signed numeric value, or NaN when the field is not numeric.
 */
function parseRawAmount(root: ApiRecord): number {
  const raw = readAmountValue(root).trim();
  if (raw === '') return Number.NaN;
  const n = Number(raw);
  return Number.isFinite(n) ? n : Number.NaN;
}

/**
 * Reduce a raw BaNCS record to an {@link IBancsRow}.
 * @param root - Raw BaNCS record.
 * @param index - Original position in the hunt array.
 * @returns Sign-engine row (index preserved for realignment).
 */
function toRow(root: ApiRecord, index: number): IBancsRow {
  const rawAmount = parseRawAmount(root);
  const magnitude = Math.abs(rawAmount);
  const runBal = readRunningBalance(root);
  const typeCode = readTypeCode(root).toLowerCase();
  const iso = readDateIso(root, 'OrigDt');
  return { index, iso, rawAmount, magnitude, runBal, typeCode };
}

/**
 * Whether a batch carries at least one explicit negative amount.
 *
 * <p>Bare positive amounts cannot be told apart from legacy unsigned
 * magnitudes, so positive-only batches stay on the fallback path.
 * @param rows - Extracted BaNCS rows.
 * @returns True when a row has a negative raw amount.
 */
function hasSignedAmounts(rows: readonly IBancsRow[]): boolean {
  return rows.some((row): boolean => row.rawAmount < 0);
}

/**
 * Whether rows arrived newest-first across distinct dates.
 * @param rows - Extracted BaNCS rows.
 * @returns True when the first row's date is strictly later than the last's.
 */
function isNewestFirst(rows: readonly IBancsRow[]): boolean {
  if (rows.length < 2) return false;
  const last = rows.at(-1);
  if (last === undefined) return false;
  return rows[0].iso.localeCompare(last.iso) > 0;
}

/**
 * Whether every row shares one calendar date (no page-level date direction).
 * @param rows - Extracted BaNCS rows.
 * @returns True when there are at least two rows and all share one ISO date.
 */
function allSameDate(rows: readonly IBancsRow[]): boolean {
  if (rows.length < 2) return false;
  return rows.every((row): boolean => row.iso === rows[0].iso);
}

/**
 * Build the chronological comparator (`YYYY-MM-DD` sorts lexicographically).
 *
 * <p>Same-day ties have no time component in `OrigDt`; ties break by index
 * direction so callers can test chronological and reversed arrival orders.
 * @param shouldReverseTies - Whether same-day ties break by descending index.
 * @returns Comparator for {@link IBancsRow}.
 */
function makeChronologicalComparator(
  shouldReverseTies: boolean,
): (a: IBancsRow, b: IBancsRow) => number {
  return (a: IBancsRow, b: IBancsRow): number => {
    const byDate = a.iso.localeCompare(b.iso);
    if (byDate !== 0) return byDate;
    return shouldReverseTies ? b.index - a.index : a.index - b.index;
  };
}

/**
 * Sort rows chronologically with same-day ties in the chosen direction.
 * @param rows - Extracted BaNCS rows.
 * @param shouldReverseTies - Whether same-day ties break by descending index.
 * @returns New chronologically sorted array.
 */
function sortChronologically(
  rows: readonly IBancsRow[],
  shouldReverseTies: boolean,
): readonly IBancsRow[] {
  const comparator = makeChronologicalComparator(shouldReverseTies);
  return [...rows].sort(comparator);
}

/**
 * Whether one same-day row's running-balance step matches its magnitude.
 *
 * <p>Only same-date pairs are eligible: cross-date steps do not depend on the
 * same-day tie direction. Pairs with a non-finite amount or balance on either
 * side are excluded so malformed rows cannot supply misleading order evidence.
 * @param cur - Current row in the candidate chronological order.
 * @param prev - Previous (older) row.
 * @returns True when both rows are usable same-date rows and the step matches.
 */
function stepMatches(cur: IBancsRow, prev: IBancsRow): boolean {
  if (cur.iso !== prev.iso) return false;
  if (!Number.isFinite(cur.magnitude) || !Number.isFinite(prev.magnitude)) return false;
  if (!Number.isFinite(cur.runBal) || !Number.isFinite(prev.runBal)) return false;
  const delta = cur.runBal - prev.runBal;
  const change = Math.abs(delta);
  return Math.abs(change - cur.magnitude) <= BALANCE_MATCH_TOLERANCE;
}

/**
 * Count running-balance steps consistent with their row magnitudes.
 * @param sorted - Chronologically sorted candidate order.
 * @returns Number of rows whose balance step matches the magnitude.
 */
function countMatchingSteps(sorted: readonly IBancsRow[]): number {
  const later = sorted.slice(1);
  const matches = later.map((cur, at): boolean => stepMatches(cur, sorted[at]));
  return matches.filter(Boolean).length;
}

/**
 * Choose chronological row order using balance/magnitude consistency.
 *
 * <p>Scores both same-day tie directions; ties fall back to page-level
 * newest-first detection. A single-date page has no date signal, so ties
 * follow the live newest-first convention; ascending pages keep arrival order.
 * @param rows - Extracted BaNCS rows.
 * @returns New array in the chosen chronological order.
 */
function orderChronologically(rows: readonly IBancsRow[]): readonly IBancsRow[] {
  const forward = sortChronologically(rows, false);
  const reversed = sortChronologically(rows, true);
  const forwardScore = countMatchingSteps(forward);
  const reverseScore = countMatchingSteps(reversed);
  if (reverseScore > forwardScore) return reversed;
  if (forwardScore > reverseScore) return forward;
  return isNewestFirst(rows) || allSameDate(rows) ? reversed : forward;
}

/**
 * Direction sign from the running-balance delta (unsigned fallback).
 * @param cur - Current row.
 * @param prev - Previous (older) row.
 * @returns -1/+1 from the delta, or 0 when a balance is unusable (NaN).
 */
function deltaSign(cur: IBancsRow, prev: IBancsRow): number {
  if (Number.isNaN(cur.runBal) || Number.isNaN(prev.runBal)) return 0;
  return Math.sign(cur.runBal - prev.runBal);
}

/**
 * Direction sign from the `TxnType` code (boundary fallback).
 * @param code - Lowercased BaNCS type code.
 * @returns -1 for known debits, +1 for known credits, 0 when unknown.
 */
function typeSign(code: string): number {
  if (BANCS_DEBIT_TYPES.has(code)) return -1;
  if (BANCS_CREDIT_TYPES.has(code)) return 1;
  return 0;
}

/**
 * Collapse a resolved signal to a concrete sign, defaulting to debit.
 * @param chosen - Resolved signal (-1/0/+1).
 * @returns +1 for a positive signal, -1 otherwise (default debit).
 */
function finalizeSign(chosen: number): number {
  if (chosen > 0) return 1;
  return -1;
}

/**
 * Build the "sign unresolved" warning (PII-safe: index + type code only).
 * @param k - Chronological row index.
 * @param typeCode - Unrecognised type code.
 * @returns Warning message.
 */
function unresolvedMsg(k: number, typeCode: string): string {
  const where = `row ${String(k)} type="${typeCode}"`;
  return `BaNCS sign unresolved (${where}) — default debit; verify on real-E2E`;
}

/**
 * Build the "signs disagree" warning (PII-safe: index + signs only).
 * @param k - Chronological row index.
 * @param delta - Balance-delta sign.
 * @param ts - Type-map sign.
 * @returns Warning message.
 */
function disagreeMsg(k: number, delta: number, ts: number): string {
  const nums = `row ${String(k)} delta=${String(delta)} type=${String(ts)}`;
  return `BaNCS sign disagreement (${nums}) — trusting balance delta`;
}

/**
 * Cross-check the two direction signals; empty string means "no issue".
 * @param k - Chronological row index.
 * @param row - Current row.
 * @param delta - Balance-delta sign.
 * @returns Warning message, or empty string when the signals are fine.
 */
function warnFor(k: number, row: IBancsRow, delta: number): string {
  const ts = typeSign(row.typeCode);
  if (delta === 0 && ts === 0) return unresolvedMsg(k, row.typeCode);
  if (delta !== 0 && ts !== 0 && delta !== ts) return disagreeMsg(k, delta, ts);
  return '';
}

/**
 * Resolve one unsigned row's sign: balance delta first, then type fallback.
 * @param sorted - Chronologically-sorted rows.
 * @param k - Index into `sorted`.
 * @returns Concrete direction sign (-1/+1).
 */
function resolveSign(sorted: readonly IBancsRow[], k: number): number {
  const cur = sorted[k];
  const delta = k > 0 ? deltaSign(cur, sorted[k - 1]) : 0;
  const message = warnFor(k, cur, delta);
  if (message !== '') LOG.warn({ message });
  return finalizeSign(delta === 0 ? typeSign(cur.typeCode) : delta);
}

/**
 * Map every sorted row to its sign, keyed by original index.
 * @param sorted - Chronologically-sorted rows.
 * @returns Map of original index → direction sign.
 */
function signSorted(sorted: readonly IBancsRow[]): ReadonlyMap<number, number> {
  const entries = sorted.map((row, k): [number, number] => [row.index, resolveSign(sorted, k)]);
  return new Map(entries);
}

/**
 * Compute signed charged amounts aligned to the input order.
 * @param items - Hunt-collected records (BaNCS + any passers-through).
 * @returns Signed amounts; index-aligned to `items`.
 */
function computeSignedAmounts(items: readonly ApiRecord[]): readonly number[] {
  const rows = items.map((root, index): IBancsRow => toRow(root, index));
  if (hasSignedAmounts(rows)) return rows.map((row): number => row.rawAmount);
  const sorted = orderChronologically(rows);
  const signByIndex = signSorted(sorted);
  return rows.map((row): number => (signByIndex.get(row.index) ?? -1) * row.magnitude);
}

export default computeSignedAmounts;
