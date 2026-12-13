/**
 * Retry-on-auth-rejection orchestration for ApiMediator operations.
 */

import { ScraperErrorTypes } from '../../../Base/ErrorTypes.js';
import { getDebug } from '../../Logging/Debug.js';
import { toErrorMessage } from '../../Types/ErrorUtils.js';
import type { Procedure } from '../../Types/Procedure.js';
import { fail, isOk, preferTerminalFailure } from '../../Types/Procedure.js';
import isAuthRejectedFailure from './ApiMediator.authReject.js';
import { getSessionWarmOp, setRawAuthOp, setSessionWarmOp } from './ApiMediator.state.js';
import type { IMediatorState } from './ApiMediator.types.js';
import type { ITokenResolver } from './ITokenResolver.js';

const LOG = getDebug(import.meta.url);

/**
 * Re-mints that auth rejections may start in one run.
 *
 * <p>One: a second rejection means the bank refused a session this run has
 * already re-minted. Re-arming again repeats a full login, or, once the
 * strategy's cold-login budget is spent, re-installs the same bearer, re-fires
 * the recovery hook and retries. The mediator lives for one run, so the count
 * is per run.
 */
const MAX_COLD_REMINTS_PER_RUN = 1;

/**
 * Bundled args for `retryOn401Op` (keeps the signature single-line).
 */
interface IRetryOn401Args<T> {
  readonly state: IMediatorState;
  readonly fire: () => Promise<Procedure<T>>;
}

/** What a re-arm attempt produced: readiness plus the refresh behind it. */
interface IRearmOutcome {
  readonly isRearmed: boolean;
  readonly refreshed: Procedure<string>;
}

/** A re-minted Authorization header value, or why there is none. */
type MintProcedure = Promise<Procedure<string>>;

/** Which resolver call a re-mint makes. */
type ResolverMint = (resolver: ITokenResolver) => MintProcedure;

/**
 * Re-mint through `refresh()` — a fresh login.
 * @param resolver - The registered resolver.
 * @returns Refresh procedure.
 */
function refreshMint(resolver: ITokenResolver): MintProcedure {
  return resolver.refresh();
}

/**
 * Re-mint through `recover()` when the resolver can re-grant a rejected
 * session; otherwise through `refresh()`.
 * @param resolver - The registered resolver.
 * @returns Recover or refresh procedure.
 */
function recoverMint(resolver: ITokenResolver): MintProcedure {
  if (resolver.recover) return resolver.recover();
  return resolver.refresh();
}

/**
 * Invoke a resolver re-mint with an exception safety net.
 * @param state - Mediator state.
 * @param mint - Which resolver call to make.
 * @returns Its procedure (or a Generic failure when the resolver threw).
 */
async function safeMintOp(state: IMediatorState, mint: ResolverMint): MintProcedure {
  try {
    return await mint(state.resolver);
  } catch (error) {
    const message = toErrorMessage(error as Error);
    return fail(ScraperErrorTypes.Generic, `token resolver threw: ${message}`);
  }
}

/**
 * Build the failure returned when a refresh is requested while one is running.
 * @returns Generic failure describing the blocked re-entrant refresh.
 */
function refreshBusyFailure(): Procedure<string> {
  return fail(ScraperErrorTypes.Generic, 'refresh already in progress (re-entrancy guard)');
}

/**
 * Run a re-mint under a re-entrancy guard so it can never trigger a nested
 * re-mint.
 *
 * A cold `refresh()` replays the bank's login flow, whose first step calls back
 * into `apiPost` on the SAME mediator. If that replay also fails with an auth
 * marker it would request another refresh — the exact mutual recursion that
 * fired 7177 requests at a blocking edge and never unwound. While a refresh is
 * in flight the flag short-circuits any nested attempt with a plain failure, so
 * the caller fails loud instead of recursing.
 * @param state - Mediator state.
 * @param mint - Which resolver call to make.
 * @returns Its procedure, or a Generic failure when one is already running.
 */
async function guardedMintOp(state: IMediatorState, mint: ResolverMint): MintProcedure {
  if (state.isRefreshing) return refreshBusyFailure();
  state.isRefreshing = true;
  try {
    return await safeMintOp(state, mint);
  } finally {
    state.isRefreshing = false;
  }
}

/**
 * Run a guarded `refresh()` — the mid-request 401 path.
 * @param state - Mediator state.
 * @returns Refresh procedure, or a Generic failure when one is already running.
 */
async function guardedRefreshOp(state: IMediatorState): Promise<Procedure<string>> {
  return guardedMintOp(state, refreshMint);
}

/**
 * Apply a refreshed Authorization header when present and non-empty. A cookie
 * session (`installHeader` off) re-mints with no header, so a successful
 * refresh is ready on its own: the new session lives in the cookie jar and in
 * the context the recovery hook re-installs.
 * @param state - Mediator state.
 * @param refreshed - Refresh procedure result.
 * @returns True iff the session is re-armed and a retry should proceed.
 */
function applyRefreshedAuth(state: IMediatorState, refreshed: Procedure<string>): boolean {
  if (!isOk(refreshed)) return false;
  if (!state.installHeader) return true;
  if (refreshed.value.length === 0) return false;
  setRawAuthOp(state, refreshed.value);
  return true;
}

/**
 * Decide whether the first attempt's failure is worth a token re-mint.
 *
 * A Cloudflare WAF block answers with a 403 page whose message carries the same
 * `<sp>403:<sp>` marker a stale bearer does, but the edge rejected the request
 * BEFORE the API saw it — re-minting cannot help and only feeds an unbounded
 * retry storm. A `WafBlocked` failure is therefore terminal. An integrity
 * refusal is also terminal even if it resembles an auth rejection; the
 * classifier already excludes both, so this gate only asks the auth question.
 * @param first - First-attempt procedure.
 * @returns True iff the failure is a genuine auth rejection (never a WAF block).
 */
function isUnauthorizedFailure<T>(first: Procedure<T>): boolean {
  if (first.success) return false;
  return isAuthRejectedFailure(first);
}

/**
 * Fire the post-recovery re-cache hook with the freshly minted header.
 *
 * The hook (installed by the ACTION phase) re-installs the new carry/session
 * context onto the bus and re-surfaces the new long-term token to the caller's
 * `onAuthFlowComplete` so a server-degraded-but-locally-fresh token is
 * re-cached to disk and reused next run instead of re-OTP'ing every time.
 * @param state - Mediator state.
 * @param refreshed - Successful refresh procedure carrying the new header.
 * @param wasWarm - Session warmth captured before recovery flipped it cold.
 * @returns True once the hook ran (false when absent or refresh failed).
 */
async function runRecoveredHook(
  state: IMediatorState,
  refreshed: Procedure<string>,
  wasWarm: boolean,
): Promise<boolean> {
  if (!isOk(refreshed)) return false;
  if (state.onRecovered === undefined) return false;
  await state.onRecovered(refreshed.value, wasWarm);
  return true;
}

/**
 * Re-mint the bearer after an auth rejection and re-arm the session.
 *
 * Warmth is read *before* the cold flip so the re-cache hook can still tell a
 * degraded warm session from one that was already cold. On success the new
 * header is installed, the session is flipped cold (recover-once) and the hook
 * fires, which is what carries the fresh long-term token out to
 * `onAuthFlowComplete` instead of letting it die in memory.
 * @param state - Mediator state.
 * @returns Whether a fresh bearer is installed, plus the refresh outcome.
 */
async function rearmAfterAuthRejection(state: IMediatorState): Promise<IRearmOutcome> {
  const wasWarm = getSessionWarmOp(state);
  const refreshed = await guardedRefreshOp(state);
  const isRearmed = applyRefreshedAuth(state, refreshed);
  if (!isRearmed) return { isRearmed, refreshed };
  setSessionWarmOp(state, false);
  await runRecoveredHook(state, refreshed, wasWarm);
  return { isRearmed, refreshed };
}

/**
 * Refuse a re-mint once the run has spent its cap. Logged because the caller
 * only sees the bank's rejection, with no sign that a cap intervened.
 * @returns False.
 */
function refuseColdRemint(): false {
  const meta = { cap: MAX_COLD_REMINTS_PER_RUN };
  LOG.warn(meta, 'Re-mint cap reached — returning the auth rejection as is');
  return false;
}

/**
 * Take one of the run's re-mints for an auth rejection.
 *
 * <p>A call made while a re-mint is in flight is refused by the re-entrancy
 * guard anyway, so it is not charged. That keeps the explicit
 * `recoverSession`, whose login can replay a rejected call, off the count.
 * @param state - Mediator state.
 * @returns True when a re-mint may start; it is then counted.
 */
function claimColdRemint(state: IMediatorState): boolean {
  if (state.isRefreshing) return false;
  if (state.coldRemints >= MAX_COLD_REMINTS_PER_RUN) return refuseColdRemint();
  state.coldRemints += 1;
  return true;
}

/**
 * Run a request once, and on an auth rejection refresh and retry once.
 *
 * <p>This is the *mainline* recovery path: every `apiPost`/`apiGet`/`apiQuery`
 * funnels through here, so it — not the explicit `recoverSession` — is where a
 * mid-scrape re-mint usually happens. It therefore fires the same
 * {@link runRecoveredHook} `recoverSession` fires: without that, the new
 * long-term token would live only in memory, the caller's cache would keep the
 * dead one, and the next run would spend another SMS OTP replaying it.
 * Re-arming happens *before* the retry so the retried attempt is signed
 * with the session context the refresh just minted rather than the dead one.
 * A failed refresh answers with the original rejection, except when the
 * refresh itself ended in a terminal edge or integrity refusal.
 * A bank whose policy turns `rearmOnReject` off (a cookie session) gets the
 * rejection back at once: no refresh, no second login, no retry. So does any
 * rejection after the run's one re-mint ({@link MAX_COLD_REMINTS_PER_RUN}),
 * whether that re-mint worked or not.
 * @param args - Bundled mediator-state + fire-callable.
 * @returns Procedure from the first or second attempt, or the refresh's block.
 */
async function retryOn401Op<T>(args: IRetryOn401Args<T>): Promise<Procedure<T>> {
  const first = await args.fire();
  if (!isUnauthorizedFailure(first)) return first;
  if (!args.state.rearmOnReject) return first;
  if (!claimColdRemint(args.state)) return first;
  const rearm = await rearmAfterAuthRejection(args.state);
  if (rearm.isRearmed) return args.fire();
  return preferTerminalFailure(rearm.refreshed, first);
}

/**
 * Discard the stale bearer when a recovery refresh fails (defense-in-depth).
 * @param state - Mediator state.
 * @param refreshed - The failed refresh procedure (propagated unchanged).
 * @returns The same failed procedure so the caller fails loud.
 */
function discardOnFailedRecovery(
  state: IMediatorState,
  refreshed: Procedure<string>,
): Procedure<string> {
  setRawAuthOp(state, '');
  return refreshed;
}

/**
 * Clear the rejected header only after the re-entrancy guard is available.
 * @param state - Mediator state.
 * @returns Newly minted auth, or a busy failure.
 */
async function mintWithoutStaleAuth(state: IMediatorState): MintProcedure {
  if (state.isRefreshing) return refreshBusyFailure();
  setRawAuthOp(state, '');
  return guardedMintOp(state, recoverMint);
}

/**
 * Discard the current (degraded) session and re-mint via a full cold flow.
 *
 * Reuses the proven recovery primitives: {@link guardedMintOp} runs the
 * resolver's `recover()` when it can re-grant the session, else its cold
 * `refresh()`, and {@link applyRefreshedAuth} installs the new Authorization
 * header on success. The session is flipped cold
 * (`sessionWarm=false`) on BOTH success and failure (recover-once). On success
 * the re-cache hook re-installs session context + re-surfaces the new token; on
 * failure the stale bearer is cleared and the failure propagates so the caller
 * fails loud instead of masking degradation. The pre-flip warmth is handed to
 * the hook, which could not otherwise observe it.
 * @param state - Mediator state.
 * @returns Refresh procedure (success carries the fresh header value).
 */
async function recoverSessionOp(state: IMediatorState): Promise<Procedure<string>> {
  const wasWarm = getSessionWarmOp(state);
  const refreshed = await mintWithoutStaleAuth(state);
  const isReady = applyRefreshedAuth(state, refreshed);
  setSessionWarmOp(state, false);
  if (!isReady) return discardOnFailedRecovery(state, refreshed);
  await runRecoveredHook(state, refreshed, wasWarm);
  return refreshed;
}

export { recoverSessionOp, retryOn401Op };
