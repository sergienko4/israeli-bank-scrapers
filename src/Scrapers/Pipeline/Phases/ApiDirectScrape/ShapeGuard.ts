/**
 * Guarded boundary for bank-shape callbacks.
 *
 * A shape is data plus a handful of callbacks, and a callback that throws would
 * otherwise escape the phase's `Procedure` contract: `PipelineExecutor`'s
 * cleanup catch would still see it, but `runScrapeWithRecovery` would not, so a
 * warm session that served an unusable body could never re-login and retry
 * once. Every callback at that boundary — the seven that read a payload or
 * decide the walk — therefore funnels through here, turning one throw into one
 * typed `Generic` failure that names the callback.
 *
 * <p>Dispatch-argument builders (`accountNumberOf`, the `buildVars` family,
 * URL and header producers) run earlier, while a request is being assembled,
 * and stay outside this guard: they cannot return a `Procedure` without
 * reshaping dispatch, and a throw there is a programming error rather than an
 * unusable response.
 *
 * <p>A thrown message can quote the bank's answer (a refusal envelope's fields,
 * a parse error's excerpt), so no guard carries it: every converted failure
 * names the callback and the error class, and the debug log gets only the
 * message's length. The callbacks that vet or consume a bank answer (body checks
 * and the response-session patch) use {@link guardAnswerCallback}, whose failure
 * carries no shape-guard mark.
 */

import { ScraperErrorTypes } from '../../../Base/ErrorTypes.js';
import { getDebug } from '../../Logging/Debug.js';
import { errorNameOf, toErrorMessage } from '../../Types/ErrorUtils.js';
import { redactErrorMessage } from '../../Types/PiiRedactor.js';
import type { IProcedureFailure, Procedure } from '../../Types/Procedure.js';
import { fail, succeed } from '../../Types/Procedure.js';

const LOG = getDebug(import.meta.url);

/**
 * Turn a caught callback throw into a typed failure naming the callback and the
 * error class, never the thrown message.
 *
 * <p>Both reads are guarded: `errorNameOf` and `toErrorMessage` take any caught
 * value without throwing. A `Symbol` throws again when interpolated, and an
 * `Error` can carry a `message` getter that throws; either would otherwise
 * escape the catch block meant to contain it.
 *
 * @param name - Callback identity carried by the failure message.
 * @param error - The caught value.
 * @returns A `Generic` failure naming the callback and the error class.
 */
function callbackThrew(name: string, error: unknown): IProcedureFailure {
  const errorName = errorNameOf(error);
  const thrownMessage = toErrorMessage(error);
  const errorMessage = redactErrorMessage(thrownMessage);
  LOG.debug({ shape: name, errorName, errorMessage, message: 'shape callback threw' });
  return fail(ScraperErrorTypes.Generic, `shape ${name} threw: ${errorName}`);
}

/**
 * Turn a caught shape throw into the phase's typed failure.
 * @param name - Callback identity carried by the failure message.
 * @param error - The caught value.
 * @returns A `Generic` failure naming the callback, marked as a shape throw.
 */
function shapeThrew(name: string, error: unknown): IProcedureFailure {
  const failure = callbackThrew(name, error);
  return { ...failure, shapeGuardFailure: true };
}

/**
 * Run one value-returning shape callback under the guarded boundary.
 * @param name - Callback identity carried by the failure message.
 * @param invoke - The callback invocation.
 * @returns The callback's value, or a typed `Generic` failure when it throws.
 */
export function guardShape<T>(name: string, invoke: () => T): Procedure<T> {
  try {
    const value = invoke();
    return succeed(value);
  } catch (error) {
    return shapeThrew(name, error);
  }
}

/**
 * Run one `Procedure`-returning shape callback under the same boundary.
 *
 * <p>The callback already speaks `Procedure`, but it can still throw before
 * producing one — a shape reading a missing field while building its failure.
 * Wrapping the invocation keeps that throw from escaping while preserving the
 * callback's own typed rejection.
 *
 * @param name - Callback identity carried by any converted failure.
 * @param invoke - The callback invocation.
 * @returns The callback's procedure, or a typed `Generic` failure when it throws.
 */
export function guardShapeProcedure<T>(name: string, invoke: () => Procedure<T>): Procedure<T> {
  try {
    return invoke();
  } catch (error) {
    return shapeThrew(name, error);
  }
}

/**
 * Run one `Procedure`-returning callback that reads a bank answer (a body
 * check or a response-session patch) under the same boundary.
 *
 * <p>The converted failure is a plain `Generic` one, so `shouldRecoverSession`
 * does not treat it as auth-shaped: a warm per-request session does not re-login
 * for it, and whole-scrape recovery needs a 401 or 403. The callback's own typed
 * rejection is returned untouched; a 401/403 marker can still recover, while a
 * WAF or integrity refusal never does.
 * @param name - Callback identity carried by any converted failure.
 * @param invoke - The callback invocation.
 * @returns The callback's procedure, or a typed `Generic` failure when it throws.
 */
export function guardAnswerCallback<T>(name: string, invoke: () => Procedure<T>): Procedure<T> {
  try {
    return invoke();
  } catch (error) {
    return callbackThrew(name, error);
  }
}
