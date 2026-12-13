/**
 * Edge coverage for ApiMediator.transport helpers that the mediator
 * integration tests do not naturally reach: query-string appending onto a
 * URL that already carries a `?`, the GraphQL transport-failure
 * short-circuit in fireQuery, and the stored Authorization merge.
 *
 * The URL and header helpers are module-private; these cases observe their
 * output through the public fireGet entry point.
 */

import { ScraperErrorTypes } from '../../../../../Scrapers/Base/ErrorTypes.js';
import {
  fireGet,
  fireQuery,
} from '../../../../../Scrapers/Pipeline/Mediator/Api/ApiMediator.transport.js';
import type {
  IFireGetArgs,
  IFireQueryArgs,
} from '../../../../../Scrapers/Pipeline/Mediator/Api/ApiMediator.types.js';
import {
  fail,
  isOk,
  type Procedure,
  succeed,
} from '../../../../../Scrapers/Pipeline/Types/Procedure.js';

/** One captured outbound GET. */
interface ICapturedGet {
  url: string;
  headers: Record<string, string>;
}

/** FireGet args plus the slot its transport records into. */
interface IGetProbe {
  args: IFireGetArgs;
  captured: ICapturedGet;
}

/** Inputs for one fireGet probe. */
interface IGetProbeInput {
  url: string;
  rawAuth: string;
  extraHeaders: Record<string, string>;
  query: Record<string, string>;
}

/**
 * Build fireGet args whose transport records the final URL and headers.
 * @param input - Request URL, auth value, per-call headers and query params.
 * @returns FireGet args and the capture slot.
 */
function probeGet(input: IGetProbeInput): IGetProbe {
  const captured: ICapturedGet = { url: '', headers: {} };
  /**
   * Record the final URL and headers, then answer with a success.
   * @param finalUrl - URL after query assembly.
   * @param opts - Merged fetch options.
   * @param opts.extraHeaders - Headers the request would send.
   * @returns Successful procedure.
   */
  const fetchGet = <T>(
    finalUrl: string,
    opts: { extraHeaders: Record<string, string> },
  ): Promise<Procedure<T>> => {
    captured.url = finalUrl;
    captured.headers = opts.extraHeaders;
    const answer = succeed(undefined as T);
    return Promise.resolve(answer);
  };
  const deps = { fetchStrategy: { fetchGet } };
  const raw = { deps, ...input };
  return { args: raw as unknown as IFireGetArgs, captured };
}

/**
 * GraphQL query stub that always resolves to a failed procedure.
 * @returns Failed transport procedure.
 */
function failingQuery(): Promise<Procedure<unknown>> {
  const failure = fail(ScraperErrorTypes.Generic, 'graphql transport down');
  return Promise.resolve(failure);
}

/**
 * Build fireQuery args whose GraphQL strategy always fails.
 * @returns Cast fireQuery args with a failing transport.
 */
function argsWithFailingGraphql(): IFireQueryArgs {
  const deps = { graphqlStrategy: { query: failingQuery } };
  const raw = { deps, queryString: 'q', variables: {}, rawAuth: '', extraHeaders: {} };
  return raw as unknown as IFireQueryArgs;
}

/** A bank-sized GraphQL error text; none of it may reach a default failure. */
const BANK_ERROR_TEXT = `card declined (PII-MARKER ${'x'.repeat(10_240)})`;

/**
 * Build fireQuery args whose GraphQL strategy answers with one envelope error.
 * @param omitBankText - The strategy's bank-text policy, or undefined for none.
 * @returns Cast fireQuery args.
 */
function argsWithEnvelopeError(omitBankText?: boolean): IFireQueryArgs {
  const envelope = succeed({ errors: [{ message: BANK_ERROR_TEXT }] });
  /**
   * Answer every query with the error envelope.
   * @returns The envelope procedure.
   */
  const query = (): Promise<Procedure<unknown>> => Promise.resolve(envelope);
  const deps = { graphqlStrategy: { query, omitBankText } };
  const queryString = 'query Movements { movements { id } }';
  const raw = { deps, queryString, variables: {}, rawAuth: '', extraHeaders: {} };
  return raw as unknown as IFireQueryArgs;
}

/** How each bank-text policy renders the first GraphQL error. */
const ENVELOPE_TEXT_CASES = [
  {
    policy: 'no declared policy',
    omitBankText: undefined,
    expected: 'graphql errors [Movements]: error message omitted',
  },
  {
    policy: 'omitBankText true',
    omitBankText: true,
    expected: 'graphql errors [Movements]: error message omitted',
  },
  {
    policy: 'omitBankText false',
    omitBankText: false,
    expected: `graphql errors [Movements]: ${BANK_ERROR_TEXT}`,
  },
] as const;

describe('ApiMediator.transport query assembly (edge)', () => {
  it('joins with & when the url already has a query string', async () => {
    const { args, captured } = probeGet({
      url: 'https://x.test/p?a=1',
      rawAuth: '',
      extraHeaders: {},
      query: { b: '2' },
    });
    await fireGet(args);
    expect(captured.url).toBe('https://x.test/p?a=1&b=2');
  });

  it('returns the url unchanged when no params are supplied', async () => {
    const { args, captured } = probeGet({
      url: 'https://x.test/p',
      rawAuth: '',
      extraHeaders: {},
      query: {},
    });
    await fireGet(args);
    expect(captured.url).toBe('https://x.test/p');
  });

  it.each([
    ['https://x.test/p#s', 'https://x.test/p?b=2#s'],
    ['https://x.test/p?a=1#s', 'https://x.test/p?a=1&b=2#s'],
    ['https://x.test/p#s?x=1', 'https://x.test/p?b=2#s?x=1'],
  ])('puts the params before the fragment of %s', async (url, expected) => {
    const { args, captured } = probeGet({ url, rawAuth: '', extraHeaders: {}, query: { b: '2' } });
    await fireGet(args);
    expect(captured.url).toBe(expected);
  });
});

describe('ApiMediator.transport.fireQuery (edge)', () => {
  it('propagates a failed GraphQL transport procedure', async () => {
    const args = argsWithFailingGraphql();
    const result = await fireQuery(args);
    const didSucceed = isOk(result);
    expect(didSucceed).toBe(false);
  });

  it.each(ENVELOPE_TEXT_CASES)(
    'renders the bank error text by its policy: $policy',
    async ({ omitBankText, expected }) => {
      const args = argsWithEnvelopeError(omitBankText);
      const result = await fireQuery(args);
      expect(result).toMatchObject({ errorMessage: expected, messageOnlyFailure: true });
    },
  );
});

describe('ApiMediator.transport header merge (edge)', () => {
  it('lets the stored token replace a caller Authorization in any case', async () => {
    const { args, captured } = probeGet({
      url: 'https://x.test/p',
      rawAuth: 'syn-stored',
      extraHeaders: { Authorization: 'syn-caller', 'X-Trace': 't' },
      query: {},
    });
    await fireGet(args);
    expect(captured.headers).toEqual({ 'X-Trace': 't', authorization: 'syn-stored' });
  });

  it('keeps the caller Authorization when no token is stored', async () => {
    const { args, captured } = probeGet({
      url: 'https://x.test/p',
      rawAuth: '',
      extraHeaders: { Authorization: 'syn-caller' },
      query: {},
    });
    await fireGet(args);
    expect(captured.headers).toEqual({ Authorization: 'syn-caller' });
  });
});
