/**
 * Raw carry warm-token codec (UT-WR). A raw token is one carry value — a
 * login hash, a device key or a JWT — wrapped in a `v1.` envelope bound to a
 * provider and account values. A token without the prefix is the legacy raw
 * form and is still accepted by the strategy.
 */

import { ScraperErrorTypes } from '../../../../../../Scrapers/Base/ErrorTypes.js';
import {
  decodeRawCarry,
  encodeRawCarry,
  type IRawCarryExpectation,
  isRawCarryToken,
} from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/WarmRawCarry.js';
import {
  fail,
  type Procedure,
  succeed,
} from '../../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { expectedTag, legacyKeyedTag, legacyTag } from './WarmTagFixture.js';

/** Rejection reason a token shape must produce. */
type RejectionReason =
  'account' | 'encoding' | 'json' | 'prefix' | 'provider' | 'schema' | 'size' | 'unbound' | 'value';

/** The production message for each reason this suite exercises. */
const REJECTION_TEXT: Readonly<Record<RejectionReason, string>> = {
  account: 'token belongs to another account',
  encoding: 'token body is not canonical base64url',
  json: 'token body is not JSON',
  prefix: 'not a v1 raw-carry token',
  provider: 'token belongs to another provider',
  schema: 'token body is not a raw-carry token',
  size: 'token longer than maxTokenChars',
  unbound: 'no account to bind the token to',
  value: 'token carries no value',
};

const PROVIDER = 'syn-bank';
const ACCOUNTS = ['syn-num', 'syn-id'] as const;
const ACCOUNTS_JSON = JSON.stringify(ACCOUNTS);
const IDENTITY = { provider: PROVIDER, accounts: ACCOUNTS } as const;
const VALUE = 'syn-raw-carry-value';
const LIMIT = 16384;
const TAG_KEY = 'syn-password';
const NONCE = '00112233445566778899aabbccddeeff';

/** Who a test token belongs to. */
type RawIdentity = Parameters<typeof encodeRawCarry>[0];

/** The tag fields of a parsed envelope. */
interface ITagView {
  readonly a: string;
  readonly n?: string;
  readonly k?: number;
}

/**
 * Encode a token for an identity.
 * @param identity - Provider and account values.
 * @returns A `v1.` token.
 */
async function encode(identity: RawIdentity): Promise<string> {
  const token = await encodeRawCarry(identity, VALUE);
  expect(token.success).toBe(true);
  if (!token.success) return '';
  return token.value;
}

/**
 * Decode a token against the test identity.
 * @param token - Stored token.
 * @param overrides - Expected values to replace.
 * @returns The raw value, or the rejection.
 */
function decode(
  token: string,
  overrides: Partial<IRawCarryExpectation> = {},
): Promise<Procedure<string>> {
  return decodeRawCarry(token, {
    provider: PROVIDER,
    accounts: ACCOUNTS,
    maxChars: LIMIT,
    ...overrides,
  });
}

/** A stored token and the reason it is refused. */
interface IRejectCase {
  readonly label: string;
  readonly token: string;
  readonly expected: Partial<IRawCarryExpectation>;
  readonly reason: RejectionReason;
}

/**
 * Wrap JSON text as a `v1.` token.
 * @param text - Envelope JSON text.
 * @returns A `v1.` token.
 */
function wrapText(text: string): string {
  const body = Buffer.from(text, 'utf8').toString('base64url');
  return `v1.${body}`;
}

/**
 * Wrap an envelope as a `v1.` token.
 * @param envelope - Envelope fields.
 * @returns A `v1.` token.
 */
function wrapEnvelope(envelope: Record<string, unknown>): string {
  const text = JSON.stringify(envelope);
  return wrapText(text);
}

/**
 * Read a token's tag fields.
 * @param token - A `v1.` token.
 * @returns The parsed envelope's tag fields.
 */
function tagView(token: string): ITagView {
  const encoded = token.slice('v1.'.length);
  const body = Buffer.from(encoded, 'base64url').toString('utf8');
  return JSON.parse(body) as ITagView;
}

const GOOD = await encode(IDENTITY);
const EMPTY_TAG = legacyTag(ACCOUNTS_JSON);
const EMPTY_VALUE = wrapEnvelope({ p: PROVIDER, a: EMPTY_TAG, v: '' });
const KEYED_EXPECTATION = { tagKey: TAG_KEY } as const;
const KEYED = await encode({ ...IDENTITY, tagKey: TAG_KEY });
const REJECTED: readonly IRejectCase[] = [
  { label: 'a foreign prefix', token: `v2${GOOD.slice(2)}`, expected: {}, reason: 'prefix' },
  {
    label: 'a token over the limit',
    token: GOOD,
    expected: { maxChars: GOOD.length - 1 },
    reason: 'size',
  },
  {
    label: 'another provider',
    token: await encode({ ...IDENTITY, provider: 'syn-other' }),
    expected: {},
    reason: 'provider',
  },
  {
    label: 'another account',
    token: await encode({ ...IDENTITY, accounts: ['syn-other'] }),
    expected: {},
    reason: 'account',
  },
  { label: 'no bound account', token: GOOD, expected: { accounts: [] }, reason: 'unbound' },
  {
    label: 'a blank account',
    token: GOOD,
    expected: { accounts: [' '] },
    reason: 'unbound',
  },
  { label: 'unreadable JSON', token: wrapText('{'), expected: {}, reason: 'json' },
  { label: 'a JSON array', token: wrapText('[]'), expected: {}, reason: 'schema' },
  { label: 'a non-canonical body', token: `${GOOD}=`, expected: {}, reason: 'encoding' },
  { label: 'an empty value', token: EMPTY_VALUE, expected: {}, reason: 'value' },
  {
    label: 'an unknown field',
    token: wrapEnvelope({ p: PROVIDER, a: EMPTY_TAG, v: VALUE, x: 1 }),
    expected: {},
    reason: 'schema',
  },
  {
    label: 'a cost outside the allowlist, before deriving it',
    token: wrapEnvelope({ p: PROVIDER, a: EMPTY_TAG, n: NONCE, k: 30, v: VALUE }),
    expected: KEYED_EXPECTATION,
    reason: 'schema',
  },
  {
    label: 'the legacy cost named explicitly',
    token: wrapEnvelope({ p: PROVIDER, a: EMPTY_TAG, n: NONCE, k: 14, v: VALUE }),
    expected: KEYED_EXPECTATION,
    reason: 'schema',
  },
  {
    label: 'a cost that is not a number',
    token: wrapEnvelope({ p: PROVIDER, a: EMPTY_TAG, n: NONCE, k: '17', v: VALUE }),
    expected: KEYED_EXPECTATION,
    reason: 'schema',
  },
  {
    label: 'a cost without a nonce',
    token: wrapEnvelope({ p: PROVIDER, a: EMPTY_TAG, k: 17, v: VALUE }),
    expected: KEYED_EXPECTATION,
    reason: 'schema',
  },
  {
    label: 'a cost with an empty nonce',
    token: wrapEnvelope({ p: PROVIDER, a: EMPTY_TAG, n: '', k: 17, v: VALUE }),
    expected: KEYED_EXPECTATION,
    reason: 'schema',
  },
];

describe('raw carry warm envelope', () => {
  it('round-trips the raw value', async (): Promise<void> => {
    const decoded = await decode(GOOD);
    const expected = succeed(VALUE);
    expect(decoded).toEqual(expected);
  });

  it('looks like a v1 token and never stores an account', (): void => {
    const encoded = GOOD.slice('v1.'.length);
    const bytes = Buffer.from(encoded, 'base64url');
    const body = bytes.toString('utf8');
    const isEnvelope = isRawCarryToken(GOOD);
    const isLegacy = isRawCarryToken(VALUE);
    expect(isEnvelope).toBe(true);
    expect(isLegacy).toBe(false);
    expect(body).not.toContain(ACCOUNTS[0]);
    expect(body).not.toContain(ACCOUNTS[1]);
  });

  it('refuses to encode an empty value', async (): Promise<void> => {
    const encoded = await encodeRawCarry(IDENTITY, '');
    const expected = fail(ScraperErrorTypes.Generic, REJECTION_TEXT.value);
    expect(encoded).toEqual(expected);
  });

  it('refuses to encode without an account', async (): Promise<void> => {
    const encoded = await encodeRawCarry({ ...IDENTITY, accounts: [] }, VALUE);
    const expected = fail(ScraperErrorTypes.Generic, REJECTION_TEXT.unbound);
    expect(encoded).toEqual(expected);
  });

  it.each(REJECTED)('refuses $label', async (row: IRejectCase): Promise<void> => {
    const expected = fail(ScraperErrorTypes.Generic, REJECTION_TEXT[row.reason]);
    const decoded = await decode(row.token, row.expected);
    expect(decoded).toEqual(expected);
  });
});

describe('raw carry keyed account tag', () => {
  const accountFailure = fail(ScraperErrorTypes.Generic, REJECTION_TEXT.account);
  const success = succeed(VALUE);

  it('writes an HMAC tag at the stored 2^17 cost when a key is supplied', (): void => {
    const parsed = tagView(KEYED);
    const tag = expectedTag(ACCOUNTS_JSON, TAG_KEY, parsed.n ?? '');
    expect(parsed.k).toBe(17);
    expect(parsed.a).toBe(tag);
  });

  it('uses a fresh nonce for every token', async (): Promise<void> => {
    const second = await encode({ ...IDENTITY, tagKey: TAG_KEY });
    const firstParsed = tagView(KEYED);
    const secondParsed = tagView(second);
    expect(firstParsed.n).not.toBe(secondParsed.n);
    expect(firstParsed.a).not.toBe(secondParsed.a);
  });

  it('opens a keyed token only with the same key', async (): Promise<void> => {
    const opened = await decode(KEYED, KEYED_EXPECTATION);
    const refused = await decode(KEYED, { tagKey: 'syn-other' });
    expect(opened).toEqual(success);
    expect(refused).toEqual(accountFailure);
  });

  it('opens a keyed token minted before the cost was stored at 2^14', async (): Promise<void> => {
    const tag = legacyKeyedTag(ACCOUNTS_JSON, TAG_KEY, NONCE);
    const token = wrapEnvelope({ p: PROVIDER, a: tag, n: NONCE, v: VALUE });
    const opened = await decode(token, KEYED_EXPECTATION);
    const refused = await decode(token, { tagKey: 'syn-other' });
    expect(opened).toEqual(success);
    expect(refused).toEqual(accountFailure);
  });

  it('rejects a nonce-bearing envelope with an unkeyed tag', async (): Promise<void> => {
    const token = wrapEnvelope({ p: PROVIDER, a: EMPTY_TAG, n: NONCE, v: VALUE });
    const decoded = await decode(token, { tagKey: 'syn-key' });
    expect(decoded).toEqual(accountFailure);
  });

  it('still opens a legacy unkeyed token when a key is supplied', async (): Promise<void> => {
    const opened = await decode(GOOD, KEYED_EXPECTATION);
    expect(opened).toEqual(success);
  });
});
