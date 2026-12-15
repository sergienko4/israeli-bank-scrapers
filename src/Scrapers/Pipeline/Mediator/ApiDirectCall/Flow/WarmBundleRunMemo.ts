/**
 * WarmBundleRunMemo — a run opens a stored warm bundle once. Device identity
 * reads its seed from the stored token, then the warm-start strategy restores
 * the same token; a keyed bundle costs one scrypt derivation per decode, so the
 * second open reuses the first.
 *
 * <p>The run keeps one entry: the token, a copy of the expectation and the
 * pending decode. An open of the same token under an equal expectation joins
 * it and gets what it gave, a bundle or a refusal, since decoding is
 * deterministic; any other open decodes afresh and replaces it. A decode that
 * threw (scrypt could not get its memory, say) rejects its own open and is
 * never reused: the first open that waited on it, or comes later, decodes
 * afresh, and the other waiters join that retry rather than starting their
 * own. Outside a run nothing is kept, so every open decodes. Every open, the
 * first included, receives its own copy of a bundle, as a fresh decode gives.
 */

import { isDeepStrictEqual } from 'node:util';

import type { Procedure } from '../../../Types/Procedure.js';
import { isOk, succeed } from '../../../Types/Procedure.js';
import createRunSlot, { type IRunSlot } from '../../../Types/RunSlot.js';
import type { decodeWarmBundle, IWarmBundle } from './WarmCarryBundle.js';
import { projectCookie } from './WarmTokenParts.js';

/** The bundle decoder a memo wraps. */
type BundleDecoder = typeof decodeWarmBundle;

/** What a stored bundle is checked against. */
type BundleExpectation = Parameters<BundleDecoder>[1];

/** A bundle or its refusal. */
type BundleOutcome = Promise<Procedure<IWarmBundle>>;

/** One open: the stored token and what it must hold. */
interface IOpenRequest {
  readonly token: string;
  readonly expected: BundleExpectation;
}

/** The run's kept open: its request, as copied, and its pending decode. */
interface IMemoEntry extends IOpenRequest {
  readonly outcome: BundleOutcome;
}

/** A memo's decoder and the run slot that keeps its entry. */
interface IMemo {
  readonly decode: BundleDecoder;
  readonly slot: IRunSlot<IMemoEntry>;
}

/**
 * Copy a request's lists, so a later change by the caller cannot alter it.
 * @param request - Token and expectation.
 * @returns The request with its own account and slot lists.
 */
function keptRequest(request: IOpenRequest): IOpenRequest {
  const { expected } = request;
  const lists = { accounts: [...expected.accounts], slots: [...expected.slots] };
  return { token: request.token, expected: { ...expected, ...lists } };
}

/**
 * The kept entry, when it serves the same token under an equal expectation.
 * @param kept - The run's entry, or false.
 * @param request - Token and expectation.
 * @returns The entry, or false.
 */
function servingEntry(kept: IMemoEntry | false, request: IOpenRequest): IMemoEntry | false {
  if (kept === false || kept.token !== request.token) return false;
  return isDeepStrictEqual(kept.expected, request.expected) ? kept : false;
}

/**
 * Hand an open its own copy of a bundle, so no open can change what another
 * receives. A refusal is handed on as it is.
 * @param outcome - The decoded bundle, or the refusal.
 * @returns A new carry record and new cookie records, or the refusal.
 */
function ownCopy(outcome: Procedure<IWarmBundle>): Procedure<IWarmBundle> {
  if (!isOk(outcome)) return outcome;
  const { carry, cookies } = outcome.value;
  const jar = cookies === false ? false : cookies.map(projectCookie);
  const copy: IWarmBundle = { carry: { ...carry }, cookies: jar };
  return succeed(copy);
}

/**
 * What a kept decode settled to.
 * @param entry - The run's serving entry.
 * @returns The bundle or refusal it gave, or false when it threw.
 */
function settledOutcome(entry: IMemoEntry): Promise<Procedure<IWarmBundle> | false> {
  return entry.outcome.catch((): false => false);
}

/**
 * Decode afresh, keeping the pending decode as the run's entry.
 * @param memo - Decoder and run slot.
 * @param request - Token and expectation.
 * @returns The caller's own copy of the bundle, or the refusal.
 */
async function freshOpen(memo: IMemo, request: IOpenRequest): BundleOutcome {
  const kept = keptRequest(request);
  const outcome = memo.decode(kept.token, kept.expected);
  memo.slot.write({ ...kept, outcome });
  const settled = await outcome;
  return ownCopy(settled);
}

/**
 * Open a stored bundle, reusing the run's kept decode of an equal request.
 * With no serving entry it decodes without yielding first, so a concurrent
 * equal open finds the pending decode. When the kept decode threw, the first
 * waiter to wake decodes afresh; a waiter that wakes to a replaced entry opens
 * again, so it joins that retry.
 * @param memo - Decoder and run slot.
 * @param request - Token and expectation.
 * @returns The caller's own copy of the bundle, or the refusal.
 */
async function openOnce(memo: IMemo, request: IOpenRequest): BundleOutcome {
  const kept = memo.slot.read();
  const entry = servingEntry(kept, request);
  if (entry === false) return freshOpen(memo, request);
  const reused = await settledOutcome(entry);
  if (reused !== false) return ownCopy(reused);
  if (memo.slot.read() !== entry) return openOnce(memo, request);
  return freshOpen(memo, request);
}

/**
 * Wrap a bundle decoder so a run decodes an equal open once.
 * @param decode - The decoder to wrap.
 * @returns A decoder with the same contract, kept per run.
 */
function createWarmBundleMemo(decode: BundleDecoder): BundleDecoder {
  const memo: IMemo = { decode, slot: createRunSlot<IMemoEntry>() };
  /**
   * Open a stored bundle in the current run.
   * @param token - Stored token.
   * @param expected - What the bundle must hold.
   * @returns The caller's own copy of the bundle, or the refusal.
   */
  const open = (token: string, expected: BundleExpectation): BundleOutcome =>
    openOnce(memo, { token, expected });
  return open;
}

export default createWarmBundleMemo;
