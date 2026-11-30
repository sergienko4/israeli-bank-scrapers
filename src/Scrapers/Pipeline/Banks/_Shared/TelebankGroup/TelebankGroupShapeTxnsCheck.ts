/**
 * Telebank transactions-answer check — the bank's empty-window warning.
 *
 * <p>The Titan `/Date` read answers HTTP 200 with an `Error` envelope whose
 * `SeverityCode` is `WARNING` and whose `ReturnedCode` is `RET010297` (or
 * `GeneratedCode` is `577324`) when the requested window has no transactions.
 * The bank's own message says it found no matching movements. That envelope is
 * an empty page, not a refusal, so the transactions read turns it into an empty
 * `OperationEntry` list. Every other envelope still passes through
 * {@link checkTitanBody}, which keeps every other read fail-closed.
 *
 * <p>The bank's text is never read. The check only compares the stable code and
 * severity fields, so no `MsgText`, customer data or raw body leaves the check.
 */

import type { ApiBody } from '../../../Phases/ApiDirectScrape/IApiDirectScrapeShape.js';
import type { Procedure } from '../../../Types/Procedure.js';
import { succeed } from '../../../Types/Procedure.js';
import checkTitanBody from './TelebankGroupShapeCheck.js';

/** The bank's business code for "no transactions in the selected window". */
const EMPTY_WINDOW_CODE = 'RET010297';

/** The numeric code the bank pairs with {@link EMPTY_WINDOW_CODE}. */
const EMPTY_WINDOW_GENERATED = '577324';

/** The severity that marks the envelope as a warning, not a refusal. */
const WARNING = 'WARNING';

/**
 * Whether a value is a JSON object (not null, not an array).
 * @param value - Any value.
 * @returns True for a record.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * A code field as a string. Non-string/non-number values become '' and never
 * match a known code.
 * @param value - Raw field value.
 * @returns The code text, or ''.
 */
function codeOf(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number' ? String(value) : '';
}

/**
 * Whether an `Error`/`error` value is the bank's empty-window warning.
 * @param error - The envelope's error value.
 * @returns True for `WARNING` plus the empty-window code.
 */
function isEmptyWindowWarning(error: unknown): boolean {
  if (!isRecord(error)) return false;
  if (codeOf(error.SeverityCode).toUpperCase() !== WARNING) return false;
  const returned = codeOf(error.ReturnedCode);
  if (returned !== '') return returned === EMPTY_WINDOW_CODE;
  return codeOf(error.GeneratedCode) === EMPTY_WINDOW_GENERATED;
}

/**
 * Whether the answer is the transactions read's empty-window warning.
 *
 * <p>A warning beside a transactions container is not treated as empty: the
 * container may carry rows, and silently replacing it would lose data. That
 * answer falls through to the generic check, which refuses it.
 * @param body - A Titan answer.
 * @returns True when the answer carries only the empty-window warning.
 */
function isEmptyWindowAnswer(body: ApiBody): boolean {
  if (!isRecord(body)) return false;
  if (Object.hasOwn(body, 'CurrentAccountLastTransactions')) return false;
  return isEmptyWindowWarning(body.Error ?? body.error);
}

/**
 * Check a Titan transactions answer, reading the empty-window warning as an
 * empty page and delegating every other answer to the generic check.
 * @param body - Successful transactions response body.
 * @returns An empty transactions page, or the generic check's procedure.
 */
export function checkTitanTxnsBody(body: ApiBody): Procedure<ApiBody> {
  if (!isEmptyWindowAnswer(body)) return checkTitanBody(body);
  return succeed({ CurrentAccountLastTransactions: { OperationEntry: [] } });
}

export default checkTitanTxnsBody;
