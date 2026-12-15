/**
 * A run opens a stored warm bundle once: an equal second open in the same
 * run reuses the first decode, a bundle or a refusal, and each open receives
 * its own copy of a bundle. Another run, another request, a decode that threw,
 * or no run at all decodes again; opens waiting on a throw share one retry.
 */

import { jest } from '@jest/globals';

import { ScraperErrorTypes } from '../../../../../../Scrapers/Base/ErrorTypes.js';
import { runWithBankContext } from '../../../../../../Scrapers/Pipeline/Logging/BankContext.js';
import createWarmBundleMemo from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/WarmBundleRunMemo.js';
import type {
  decodeWarmBundle,
  IWarmBundle,
} from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/WarmCarryBundle.js';
import type { Procedure } from '../../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { fail, succeed } from '../../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { assertOk } from '../../../../../Helpers/AssertProcedure.js';
import { WARM_COOKIES } from './WarmJarSpy.js';

/** The decoder a memo wraps. */
type BundleDecoder = typeof decodeWarmBundle;
/** What a stored bundle is checked against. */
type BundleExpectation = Parameters<BundleDecoder>[1];
/** A settled open. */
type BundleResult = Procedure<IWarmBundle>;
/** A decoder spy. */
type DecoderSpy = jest.Mock<Promise<BundleResult>, Parameters<BundleDecoder>>;

/** The stored token every open names unless a case says otherwise. */
const TOKEN = 'v1.stored';

/**
 * A fresh expectation, so equal opens never share an object.
 * @param overrides - Fields that differ from the default open.
 * @returns The expectation.
 */
function expectationOf(overrides: Partial<BundleExpectation> = {}): BundleExpectation {
  const owner = { provider: 'hapoalim', accounts: ['user-a'], tagKey: 'key-a' };
  return { ...owner, slots: ['seed', 'auth'], hasCookies: true, maxChars: 4096, ...overrides };
}

/**
 * A decoder spy that decodes a fresh bundle, a carry and a jar, per call.
 * @param decoded - Collects every bundle the spy decodes, in call order.
 * @returns The spy.
 */
function okDecoder(decoded: IWarmBundle[] = []): DecoderSpy {
  return jest.fn<Promise<BundleResult>, Parameters<BundleDecoder>>((): Promise<BundleResult> => {
    const cookies = WARM_COOKIES.map((cookie): typeof cookie => ({ ...cookie }));
    const bundle: IWarmBundle = { carry: { seed: 'seed-a', auth: 'auth-a' }, cookies };
    decoded.push(bundle);
    const result = succeed(bundle);
    return Promise.resolve(result);
  });
}

/**
 * Open the default request with a fresh, equal expectation.
 * @param open - The memoised opener.
 * @returns The settled open.
 */
function openDefault(open: BundleDecoder): Promise<BundleResult> {
  const expected = expectationOf();
  return open(TOKEN, expected);
}

/**
 * Open the default request, then a second one, one after the other in one run.
 * @param open - The memoised opener.
 * @param second - The second open's token and expectation.
 * @returns Both settled opens.
 */
function openTwiceInOneRun(
  open: BundleDecoder,
  second: readonly [string, BundleExpectation] = [TOKEN, expectationOf()],
): Promise<readonly BundleResult[]> {
  return runWithBankContext('hapoalim', async (): Promise<readonly BundleResult[]> => {
    const first = await openDefault(open);
    const next = await open(...second);
    return [first, next];
  });
}

/**
 * Every object a bundle hands out: itself, its carry, its jar and each cookie.
 * @param bundle - A decoded bundle.
 * @returns The objects.
 */
function objectsOf(bundle: IWarmBundle): readonly object[] {
  const jar = bundle.cookies === false ? [] : [bundle.cookies, ...bundle.cookies];
  return [bundle, bundle.carry, ...jar];
}

/** Opens that differ from the default request in exactly one field. */
const OTHER_OPENS = [
  { label: 'another token', open: ['v1.other', expectationOf()] },
  { label: 'another provider', open: [TOKEN, expectationOf({ provider: 'other' })] },
  { label: 'another account', open: [TOKEN, expectationOf({ accounts: ['user-b'] })] },
  { label: 'another tag key', open: [TOKEN, expectationOf({ tagKey: 'key-b' })] },
  { label: 'other slots', open: [TOKEN, expectationOf({ slots: ['seed'] })] },
  { label: 'no jar', open: [TOKEN, expectationOf({ hasCookies: false })] },
  { label: 'another size limit', open: [TOKEN, expectationOf({ maxChars: 2048 })] },
] as const;

describe('createWarmBundleMemo', () => {
  it('decodes once for two equal opens in one run', async () => {
    const decode = okDecoder();
    const open = createWarmBundleMemo(decode);
    const [first, second] = await openTwiceInOneRun(open);
    const expected = expectationOf();
    expect(decode).toHaveBeenCalledTimes(1);
    expect(decode).toHaveBeenCalledWith(TOKEN, expected);
    assertOk(first);
    expect(second).toEqual(first);
  });

  it('hands every open its own copy, never the decoded objects', async () => {
    const decoded: IWarmBundle[] = [];
    const decode = okDecoder(decoded);
    const open = createWarmBundleMemo(decode);
    const [first, second] = await openTwiceInOneRun(open);
    assertOk(first);
    assertOk(second);
    const handedOut = [first.value, second.value, ...decoded].flatMap(objectsOf);
    expect(decoded).toHaveLength(1);
    expect(new Set(handedOut).size).toBe(handedOut.length);
    expect(first.value).toEqual(decoded[0]);
  });

  it('lets a concurrent equal open join the pending decode', async () => {
    const decode = okDecoder();
    const open = createWarmBundleMemo(decode);
    const both = runWithBankContext('hapoalim', () =>
      Promise.all([openDefault(open), openDefault(open)]),
    );
    const [first, second] = await both;
    expect(decode).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it('decodes again in another run, even a concurrent one', async () => {
    const decode = okDecoder();
    const open = createWarmBundleMemo(decode);
    const runA = runWithBankContext('hapoalim', () => openDefault(open));
    const runB = runWithBankContext('hapoalim', () => openDefault(open));
    await Promise.all([runA, runB]);
    expect(decode).toHaveBeenCalledTimes(2);
  });

  it.each(OTHER_OPENS)('decodes again for $label', async ({ open: second }) => {
    const decode = okDecoder();
    const open = createWarmBundleMemo(decode);
    await openTwiceInOneRun(open, second);
    expect(decode).toHaveBeenCalledTimes(2);
  });

  it('keeps its own copy of the expectation lists', async () => {
    const decode = okDecoder();
    const open = createWarmBundleMemo(decode);
    const lists = { accounts: ['user-a'], slots: ['seed', 'auth'] };
    const expected = expectationOf(lists);
    await runWithBankContext('hapoalim', async (): Promise<BundleResult> => {
      await open(TOKEN, expected);
      lists.accounts.push('user-b');
      lists.slots.push('extra');
      return openDefault(open);
    });
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('reuses a refusal, as decoding is deterministic', async () => {
    const decode = okDecoder();
    const refusal = fail(ScraperErrorTypes.Generic, 'token belongs to another account');
    decode.mockResolvedValueOnce(refusal);
    const open = createWarmBundleMemo(decode);
    const [first, second] = await openTwiceInOneRun(open);
    expect(first).toEqual(refusal);
    expect(second).toEqual(refusal);
    expect(decode).toHaveBeenCalledTimes(1);
  });

  it('never reuses a decode that threw', async () => {
    const decode = okDecoder();
    decode.mockRejectedValueOnce(new Error('scrypt could not allocate'));
    const open = createWarmBundleMemo(decode);
    const second = await runWithBankContext('hapoalim', async (): Promise<BundleResult> => {
      const thrown = openDefault(open);
      await expect(thrown).rejects.toThrow('scrypt could not allocate');
      return openDefault(open);
    });
    assertOk(second);
    expect(decode).toHaveBeenCalledTimes(2);
  });

  it('lets opens waiting on a decode that threw share one retry', async () => {
    const decode = okDecoder();
    decode.mockRejectedValueOnce(new Error('scrypt could not allocate'));
    const open = createWarmBundleMemo(decode);
    const opens = runWithBankContext('hapoalim', () =>
      Promise.allSettled([openDefault(open), openDefault(open), openDefault(open)]),
    );
    const [thrown, retried, joined] = await opens;
    expect(thrown.status).toBe('rejected');
    expect(retried.status).toBe('fulfilled');
    expect(joined).toEqual(retried);
    expect(decode).toHaveBeenCalledTimes(2);
  });

  it('decodes every open outside a run', async () => {
    const decode = okDecoder();
    const open = createWarmBundleMemo(decode);
    await openDefault(open);
    await openDefault(open);
    expect(decode).toHaveBeenCalledTimes(2);
  });
});
