/**
 * Telebank transactions-answer check — the bank's empty-window warning.
 *
 * <p>The Titan `/Date` read answers HTTP 200 with an `Error` envelope whose
 * `SeverityCode` is `WARNING` and whose `ReturnedCode` is `RET010297` (or
 * `GeneratedCode` is `577324` when `ReturnedCode` is empty) when the requested
 * window has no transactions. That envelope is an empty page, not a refusal,
 * so the transactions read turns it into an empty `OperationEntry` list.
 *
 * <p>Only an answer whose one set field is that warning is normalized. Null or
 * undefined siblings are ignored; any other set field — `actionRequired`,
 * another error, a data container, or a future refusal — delegates the answer
 * to {@link checkTitanBody} unchanged. An unknown field set inside the error
 * object also fails closed. The check never reads or copies the bank's text.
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

/** The uppercase error field the bank uses. */
const ERROR_FIELD = 'Error';

/** The lowercase error field the bank may use. */
const LOWER_ERROR_FIELD = 'error';

/** The fields the bank's warning envelope carries; any other set field fails. */
const KNOWN_WARNING_FIELDS: Readonly<Record<string, true>> = Object.freeze({
  MsgText: true,
  ReturnedCode: true,
  SeverityCode: true,
  GeneratedCode: true,
});

/**
 * Whether a value is a JSON object (not null, not an array).
 * @param value - Any value.
 * @returns True for a record.
 */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Whether a field is set to anything but null.
 * @param value - Field value.
 * @returns True when the field is not null or undefined.
 */
function isSet(value: unknown): boolean {
  return value !== undefined && value !== null;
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
 * The answer's own keys whose value is set.
 * @param body - A Titan answer.
 * @returns Keys whose value is neither null nor undefined.
 */
function setKeysOf(body: ApiBody): readonly string[] {
  const keys = Object.keys(body);
  return keys.filter(key => isSet(body[key]));
}

/**
 * Whether the warning object carries an unknown set field.
 * @param error - The warning object.
 * @returns True when a field outside the known warning set is set.
 */
function hasUnknownWarningField(error: Record<string, unknown>): boolean {
  const keys = Object.keys(error);
  return keys.some(key => !Object.hasOwn(KNOWN_WARNING_FIELDS, key) && isSet(error[key]));
}

/**
 * Whether an `Error`/`error` value is the bank's empty-window warning.
 *
 * <p>`ReturnedCode` wins whenever it is a non-empty scalar. A malformed value
 * (object, array, boolean) is not treated as absent; it fails closed.
 * @param error - The envelope's error value.
 * @returns True for `WARNING` plus the empty-window code.
 */
function isEmptyWindowWarning(error: unknown): boolean {
  if (!isRecord(error)) return false;
  if (hasUnknownWarningField(error)) return false;
  if (codeOf(error.SeverityCode).toUpperCase() !== WARNING) return false;
  const returned = error.ReturnedCode;
  const hasReturnedCode = isSet(returned) && returned !== '';
  if (hasReturnedCode) return codeOf(returned) === EMPTY_WINDOW_CODE;
  return codeOf(error.GeneratedCode) === EMPTY_WINDOW_GENERATED;
}

/**
 * Whether a key names an error field.
 * @param key - Answer key.
 * @returns True for `Error` or `error`.
 */
function isErrorField(key: string): boolean {
  return key === ERROR_FIELD || key === LOWER_ERROR_FIELD;
}

/**
 * Whether the answer is exactly one set error field carrying the warning.
 *
 * <p>Any second set field means the answer may carry rows, a refusal or a
 * future signal this check does not know. It is delegated to the generic check
 * instead of being replaced with an empty page.
 * @param body - A Titan answer.
 * @returns True when the only set field is the recognized warning.
 */
function isWarningOnlyAnswer(body: ApiBody): boolean {
  if (!isRecord(body)) return false;
  const keys = setKeysOf(body);
  if (keys.length !== 1) return false;
  const [key] = keys;
  if (!isErrorField(key)) return false;
  return isEmptyWindowWarning(body[key]);
}

/**
 * Check a Titan transactions answer, reading the empty-window warning as an
 * empty page and delegating every other answer to the generic check.
 * @param body - Successful transactions response body.
 * @returns An empty transactions page, or the generic check's procedure.
 */
function checkTitanTxnsBody(body: ApiBody): Procedure<ApiBody> {
  if (!isWarningOnlyAnswer(body)) return checkTitanBody(body);
  return succeed({ CurrentAccountLastTransactions: { OperationEntry: [] } });
}

export default checkTitanTxnsBody;
