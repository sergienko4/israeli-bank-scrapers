/**
 * Unit tests for ApiMediator's retry-on-401 wrapper, driven
 * through the public withTokenStrategy API. 401 detection reads
 * the error-message format produced by NativeFetchStrategy:
 * `"<VERB> <URL> 401: <body>"`.
 */

import { CompanyTypes } from '../../../../../Definitions.js';
import { ScraperErrorTypes } from '../../../../../Scrapers/Base/ErrorTypes.js';
import ScraperError from '../../../../../Scrapers/Base/ScraperError.js';
import { createApiMediator } from '../../../../../Scrapers/Pipeline/Mediator/Api/ApiMediator.js';
import type ITokenStrategy from '../../../../../Scrapers/Pipeline/Mediator/Api/ITokenStrategy.js';
import type {
  IConfigTokenStrategy,
  PersistentAuthMode,
} from '../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/Lifecycle/TokenStrategyFromConfig.js';
import { registerWkUrl } from '../../../../../Scrapers/Pipeline/Registry/WK/UrlsWK.js';
import type { IFetchStrategy } from '../../../../../Scrapers/Pipeline/Strategy/Fetch/FetchStrategy.js';
import type GraphQLFetchStrategy from '../../../../../Scrapers/Pipeline/Strategy/Fetch/GraphQLFetchStrategy.js';
import type { IPipelineContext } from '../../../../../Scrapers/Pipeline/Types/PipelineContext.js';
import type { Procedure } from '../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { fail, succeed } from '../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { cappedNative } from '../../../../Helpers/CappedTransport.js';
import {
  type IStateRecorder,
  loadPepperConfig,
  makeDurableStrategy,
  makeRecorder,
  makeStoredState,
  PEPPER_ACCOUNT,
  pepperBlock,
} from '../ApiDirectCall/Flow/DurableAuthFixtures.js';
import { makeJwt } from '../ApiDirectCall/Flow/WarmStartFixtures.js';

/** Test-only creds shape — opaque to the mediator + builder. */
interface ITestCreds {
  readonly marker: string;
}

/** Fake Authorization header value used as the refresh success payload. */
const FRESH_HEADER = 'Bearer refresh-token-abc';

/** Reuse an existing WKUrlGroup so the factory's URL resolver succeeds. */
const TEST_URL_TAG = 'auth.bind' as const;

/** 401 error-message patterns matching NativeFetchStrategy output. */
const MSG_401_FIRST = 'POST https://bank.example.com/customer 401: not authorised';
const MSG_401_SECOND = 'POST https://bank.example.com/customer 401: still denied';

/**
 * 403 pattern matching Pepper's edge, which answers an expired or invalid
 * bearer with a CloudFront 403 block page instead of a 401.
 */
const MSG_403_FIRST = 'POST https://bank.example.com/customer 403: <!DOCTYPE HTML PUBLIC';

/** A cookie session's expiry: HTTP 403 with an empty body. */
const MSG_403_EMPTY = 'POST https://bank.example.com/customer 403: ';

/** Non-auth status that must never spend an OTP on a cold re-mint. */
const MSG_404 = 'POST https://bank.example.com/customer 404: no such route';

/**
 * Minimal pipeline-context stub — withTokenStrategy never inspects it
 * in these tests because the strategies are fakes.
 * @returns Empty ctx.
 */
function makeStubCtx(): IPipelineContext {
  return {} as unknown as IPipelineContext;
}

/**
 * Record each header bag the transport hands the sink.
 * @param reads - Output list, oldest first.
 * @param headers - Headers the final response carried.
 * @returns How many headers were read.
 */
function recordingTake(
  reads: Record<string, string>[],
  headers: Readonly<Record<string, string>>,
): number {
  reads.push(headers);
  return Object.keys(headers).length;
}

/**
 * Build a fetch strategy that replays a scripted sequence across
 * sequential fetchPost calls.
 * @param sequence - Results to emit, oldest first.
 * @returns Fetch strategy stub.
 */
function scriptedFetchStrategy(sequence: readonly Procedure<unknown>[]): IFetchStrategy {
  const queue = [...sequence];
  /**
   * Pull the next scripted response.
   * @returns Next queued procedure, or a generic failure once exhausted.
   */
  function nextResponse(): Procedure<unknown> {
    const next = queue.shift();
    if (next === undefined) return fail(ScraperErrorTypes.Generic, 'queue exhausted');
    return next;
  }
  /**
   * Stub for every fetchPost call — returns the next scripted response.
   * @returns Queued procedure.
   */
  async function fetchPost(): Promise<Procedure<unknown>> {
    await Promise.resolve();
    return nextResponse();
  }
  /**
   * Unused fetchGet — tests don't hit this path.
   * @returns Wired-off failure.
   */
  async function fetchGet(): Promise<Procedure<unknown>> {
    await Promise.resolve();
    return fail(ScraperErrorTypes.Generic, 'not wired');
  }
  return { fetchPost, fetchGet } as unknown as IFetchStrategy;
}

/**
 * Build a stub GraphQL strategy — needed as a factory argument.
 * @returns Minimal stub.
 */
function stubGraphqlStrategy(): GraphQLFetchStrategy {
  /**
   * No-op GraphQL entrypoint.
   * @returns Empty object.
   */
  async function query(): Promise<unknown> {
    await Promise.resolve();
    return {};
  }
  return { query } as unknown as GraphQLFetchStrategy;
}

/**
 * Build a scripted ITokenStrategy whose primeFresh returns a
 * pre-scripted Procedure.
 * @param freshResults - Ordered results to emit on successive primeFresh calls.
 * @returns Strategy stub.
 */
function scriptedStrategy(freshResults: readonly Procedure<string>[]): ITokenStrategy<ITestCreds> {
  const queue = [...freshResults];
  /**
   * primeInitial is not exercised through retryOn401 — returns
   * a default success to satisfy the port shape.
   * @returns Success procedure.
   */
  async function primeInitial(): Promise<Procedure<string>> {
    await Promise.resolve();
    return succeed(FRESH_HEADER);
  }
  /**
   * Pull the next scripted fresh result.
   * @returns Queued procedure.
   */
  async function primeFresh(): Promise<Procedure<string>> {
    await Promise.resolve();
    const next = queue.shift();
    if (next === undefined) return fail(ScraperErrorTypes.Generic, 'fresh exhausted');
    return next;
  }
  /**
   * Static warm-state flag — always true so the builder's ladder
   * will retry on a primeInitial failure (not used by these tests).
   * @returns True.
   */
  function hasWarmState(): boolean {
    return true;
  }
  return { name: 'test-strategy', primeInitial, primeFresh, hasWarmState };
}

/**
 * Throwing primeFresh used to exercise ApiMediator.safeRefresh.
 * @throws Always throws a ScraperError on invocation.
 */
async function throwingPrimeFresh(): Promise<Procedure<string>> {
  await Promise.resolve();
  throw new ScraperError('resolver boom');
}

/**
 * primeInitial stub for the throwing strategy — never reached
 * via retryOn401.
 * @returns Success procedure.
 */
async function throwingPrimeInitial(): Promise<Procedure<string>> {
  await Promise.resolve();
  return succeed(FRESH_HEADER);
}

/**
 * Warm-state flag for the throwing strategy.
 * @returns True.
 */
function throwingHasWarmState(): boolean {
  return true;
}

/** Register a fake URL before the suite runs so apiPost can resolve it. */
beforeAll(() => {
  registerWkUrl(TEST_URL_TAG, CompanyTypes.OneZero, 'https://bank.example.com/customer');
});

describe('ApiMediator.retryOn401 — NULL_RESOLVER path', () => {
  it('returns 401 verbatim when no strategy is registered', async () => {
    const initial401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
    const strategy = scriptedFetchStrategy([initial401]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, strategy, graphql);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errorMessage).toContain('401');
  });
});

describe('ApiMediator.retryOn401 — strategy registered via withTokenStrategy', () => {
  it('does NOT refresh on a 200 response', async () => {
    const fetchStrat = scriptedFetchStrategy([succeed({ ok: true })]);
    const graphql0 = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql0);
    let freshCount = 0;
    /**
     * Counting primeFresh — increments on every invocation.
     * @returns Success procedure.
     */
    async function countingFresh(): Promise<Procedure<string>> {
      await Promise.resolve();
      freshCount = freshCount + 1;
      return succeed(FRESH_HEADER);
    }
    /**
     * primeInitial used during withTokenStrategy registration only.
     * @returns Success procedure.
     */
    async function countingInitial(): Promise<Procedure<string>> {
      await Promise.resolve();
      return succeed(FRESH_HEADER);
    }
    /**
     * Warm-state flag — unused here (no fail on primeInitial).
     * @returns True.
     */
    function warmYes(): boolean {
      return true;
    }
    const countingStrategy: ITokenStrategy<ITestCreds> = {
      name: 'count',
      primeInitial: countingInitial,
      primeFresh: countingFresh,
      hasWarmState: warmYes,
    };
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(countingStrategy, ctx0, creds0);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result.success).toBe(true);
    expect(freshCount).toBe(0);
  });

  it('does not refresh on a 500 whose body quotes an auth marker', async () => {
    const quoted = fail(
      ScraperErrorTypes.Generic,
      'POST https://bank.example.com/customer 500: upstream said 401: expired',
      500,
    );
    const fetchStrat = scriptedFetchStrategy([quoted]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const strategy = scriptedStrategy([succeed(FRESH_HEADER)]);
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(strategy, ctx0, creds0);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result).toEqual(quoted);
  });

  it('refreshes once + retries on 401 + returns success', async () => {
    const initial401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
    const retriedOk = succeed({ ok: 'retried' });
    const fetchStrat = scriptedFetchStrategy([initial401, retriedOk]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const refreshOk = succeed(FRESH_HEADER);
    const strategy = scriptedStrategy([refreshOk]);
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(strategy, ctx0, creds0);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result.success).toBe(true);
  });

  it('returns second 401 without infinite loop', async () => {
    const initial401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
    const second401 = fail(ScraperErrorTypes.Generic, MSG_401_SECOND);
    const fetchStrat = scriptedFetchStrategy([initial401, second401]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const refreshOk = succeed(FRESH_HEADER);
    const strategy = scriptedStrategy([refreshOk]);
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(strategy, ctx0, creds0);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errorMessage).toContain('denied');
  });

  it('returns the ORIGINAL 401 when primeFresh itself fails', async () => {
    const initial401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
    const fetchStrat = scriptedFetchStrategy([initial401]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const refreshFail = fail(ScraperErrorTypes.Generic, 'refresh denied');
    const strategy = scriptedStrategy([refreshFail]);
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(strategy, ctx0, creds0);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errorMessage).toContain('not authorised');
  });

  it('returns the refresh WAF block instead of the original 401', async () => {
    const initial401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
    const retriedOk = succeed({ ok: 'must not be retried' });
    const fetchStrat = scriptedFetchStrategy([initial401, retriedOk]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const refreshBlocked = fail(ScraperErrorTypes.WafBlocked, 'identity host refused by the edge');
    const strategy = scriptedStrategy([refreshBlocked]);
    const ctx0 = makeStubCtx();
    mediator.withTokenStrategy(strategy, ctx0, { marker: 'x' });
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result).toMatchObject({ success: false, errorType: ScraperErrorTypes.WafBlocked });
  });

  it('returns an integrity refusal from refresh instead of the original 401', async () => {
    const initial401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
    const fetchStrat = scriptedFetchStrategy([initial401]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const refreshRefused = {
      ...fail(ScraperErrorTypes.Generic, 'response exceeds integrity byte limit'),
      responseIntegrityRefusal: true as const,
    };
    const strategy = scriptedStrategy([refreshRefused]);
    const ctx = makeStubCtx();
    mediator.withTokenStrategy(strategy, ctx, { marker: 'x' });
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result).toEqual(refreshRefused);
  });

  it('converts a thrown primeFresh into a failure + returns the original 401', async () => {
    const initial401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
    const fetchStrat = scriptedFetchStrategy([initial401]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const throwingStrategy: ITokenStrategy<ITestCreds> = {
      name: 'throws',
      primeInitial: throwingPrimeInitial,
      primeFresh: throwingPrimeFresh,
      hasWarmState: throwingHasWarmState,
    };
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(throwingStrategy, ctx0, creds0);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errorMessage).toContain('not authorised');
  });
});

describe('ApiMediator.retryOn401 — response-header carry', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it('carries the retried 200 answer header, never the 401 one', async () => {
    const answers = [
      new Response('not authorised', { status: 401, headers: { 'x-session-id': 'stale' } }),
      Response.json({ ok: true }, { headers: { 'x-session-id': 'fresh' } }),
    ];
    /**
     * Answer the next request with the next scripted response.
     * @returns The next response.
     */
    function answer(): Promise<Response> {
      return Promise.resolve(answers.shift() ?? new Response(null));
    }
    globalThis.fetch = answer;
    const transport = cappedNative('https://bank.example.com');
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, transport, graphql);
    const strategy = scriptedStrategy([succeed(FRESH_HEADER)]);
    const ctx = makeStubCtx();
    mediator.withTokenStrategy(strategy, ctx, { marker: 'x' });
    const reads: Record<string, string>[] = [];
    const headerSink = { names: ['x-session-id'], take: recordingTake.bind(null, reads) };
    const result = await mediator.apiPost(TEST_URL_TAG, {}, { policy: { headerSink } });
    expect(result.success).toBe(true);
    expect(reads).toEqual([{ 'x-session-id': 'stale' }, { 'x-session-id': 'fresh' }]);
  });
});

describe('ApiMediator.retryOn401 — 403 auth rejection (Pepper edge)', () => {
  it('refreshes once + retries when the edge answers 403 instead of 401', async () => {
    const initial403 = fail(ScraperErrorTypes.Generic, MSG_403_FIRST);
    const retriedOk = succeed({ ok: 'retried' });
    const fetchStrat = scriptedFetchStrategy([initial403, retriedOk]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const refreshOk = succeed(FRESH_HEADER);
    const strategy = scriptedStrategy([refreshOk]);
    const ctx0 = makeStubCtx();
    mediator.withTokenStrategy(strategy, ctx0, { marker: 'x' });
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result.success).toBe(true);
  });

  it('does NOT refresh on a non-auth status such as 404', async () => {
    const initial404 = fail(ScraperErrorTypes.Generic, MSG_404);
    const retriedOk404 = succeed({ ok: 'retried' });
    const fetchStrat = scriptedFetchStrategy([initial404, retriedOk404]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const refreshOk = succeed(FRESH_HEADER);
    const strategy = scriptedStrategy([refreshOk]);
    const ctx0 = makeStubCtx();
    mediator.withTokenStrategy(strategy, ctx0, { marker: 'x' });
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errorMessage).toContain('no such route');
  });
});

/** A refresh that mints a fresh header. */
const REFRESH_OK = succeed(FRESH_HEADER);

/**
 * Token strategy whose every refresh is logged and answers the same way.
 * @param calls - Mutable log; one entry per refresh.
 * @param answer - What every refresh returns.
 * @returns Counting strategy.
 */
function loggingRefreshStrategy(
  calls: string[],
  answer: Procedure<string> = REFRESH_OK,
): ITokenStrategy<ITestCreds> {
  /**
   * Log the refresh and return the scripted answer.
   * @returns The answer.
   */
  async function primeFresh(): Promise<Procedure<string>> {
    await Promise.resolve();
    calls.push('fresh');
    return answer;
  }
  const base = scriptedStrategy([]);
  return { ...base, primeFresh };
}

/**
 * Wire a mediator to a scripted edge and a token strategy.
 * @param replies - Edge answers, oldest first.
 * @param strategy - Token strategy to register.
 * @returns Ready-to-fire mediator.
 */
function wireMediator(
  replies: readonly Procedure<unknown>[],
  strategy: ITokenStrategy<ITestCreds>,
): ReturnType<typeof createApiMediator> {
  const fetchStrat = scriptedFetchStrategy(replies);
  const graphql = stubGraphqlStrategy();
  const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
  const ctx = makeStubCtx();
  mediator.withTokenStrategy(strategy, ctx, { marker: 'x' });
  return mediator;
}

describe('ApiMediator.retryOn401 — auth-mode policy', () => {
  it.each<[boolean, number, Record<string, unknown>]>([
    [false, 0, { success: false, errorType: ScraperErrorTypes.Generic }],
    [true, 1, { success: true }],
  ])('rearmOnReject=%s refreshes %s time(s) on a 403', async (rearmOnReject, refreshes, shape) => {
    const calls: string[] = [];
    const initial403 = fail(ScraperErrorTypes.Generic, MSG_403_EMPTY);
    const strategy = loggingRefreshStrategy(calls);
    const mediator = wireMediator([initial403, succeed({ ok: 'retried' })], strategy);
    mediator.setAuthPolicy({ installHeader: true, rearmOnReject });
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(calls).toHaveLength(refreshes);
    expect(result).toMatchObject(shape);
  });
});

/** Edge answers the re-mint cap rows replay. */
const FIRST_401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
const SECOND_401 = fail(ScraperErrorTypes.Generic, MSG_401_SECOND);
const RETRIED_OK = succeed({ ok: 'retried' });

/** A rejection a later call meets once the run has spent its one re-mint. */
const LATER_401 = fail(
  ScraperErrorTypes.Generic,
  'POST https://bank.example.com/customer 401: later',
);

/** A refresh the bank refused, so the re-mint did not re-arm the session. */
const REFRESH_REFUSED = fail(ScraperErrorTypes.Generic, 'login refused');

/** How the run's one re-mint ended, and the edge answers around it. */
interface IRemintCapRow {
  readonly label: string;
  readonly answer: Procedure<string>;
  readonly replies: readonly Procedure<unknown>[];
}

/** A later call gets LATER_401; a retry after a second re-mint would read SECOND_401. */
const REMINT_CAP_ROWS: readonly IRemintCapRow[] = [
  {
    label: 'succeeded',
    answer: REFRESH_OK,
    replies: [FIRST_401, RETRIED_OK, LATER_401, SECOND_401],
  },
  { label: 'failed', answer: REFRESH_REFUSED, replies: [FIRST_401, LATER_401, SECOND_401] },
];

describe('ApiMediator.retryOn401 — one re-mint per run', () => {
  it.each(REMINT_CAP_ROWS)(
    'returns a later rejection as is once the re-mint $label',
    async ({ answer, replies }) => {
      const calls: string[] = [];
      const strategy = loggingRefreshStrategy(calls, answer);
      const mediator = wireMediator(replies, strategy);
      await mediator.apiPost(TEST_URL_TAG, {});
      const later = await mediator.apiPost(TEST_URL_TAG, {});
      expect(calls).toHaveLength(1);
      expect(later).toEqual(LATER_401);
    },
  );
});

describe('ApiMediator.retryOn401 — warm-flag hygiene (F2)', () => {
  it('clears the warm flag after a 401-driven refresh + retry', async () => {
    const initial401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
    const retriedOk = succeed({ ok: 'retried' });
    const fetchStrat = scriptedFetchStrategy([initial401, retriedOk]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const refreshOk = succeed(FRESH_HEADER);
    const strategy = scriptedStrategy([refreshOk]);
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(strategy, ctx0, creds0);
    mediator.setSessionWarm(true);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    const wasWarm = mediator.wasSessionWarm();
    expect(result.success).toBe(true);
    expect(wasWarm).toBe(false);
  });

  it('keeps the warm flag set on a 200 response (no refresh)', async () => {
    const okFirst = succeed({ ok: true });
    const fetchStrat = scriptedFetchStrategy([okFirst]);
    const graphql = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
    const refreshOk = succeed(FRESH_HEADER);
    const strategy = scriptedStrategy([refreshOk]);
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(strategy, ctx0, creds0);
    mediator.setSessionWarm(true);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    const wasWarm = mediator.wasSessionWarm();
    expect(result.success).toBe(true);
    expect(wasWarm).toBe(true);
  });
});

describe('ApiMediator.primeSession — direct invocation', () => {
  it('NULL_RESOLVER path fails without a registered strategy', async () => {
    const noOp = scriptedFetchStrategy([]);
    const graphqlNoOp = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, noOp, graphqlNoOp);
    const result = await mediator.primeSession();
    expect(result.success).toBe(false);
  });

  it('returns the header value when a strategy primes successfully', async () => {
    const noOp = scriptedFetchStrategy([]);
    const graphqlNoOp = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, noOp, graphqlNoOp);
    const refreshOk = succeed(FRESH_HEADER);
    const strategy = scriptedStrategy([refreshOk]);
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(strategy, ctx0, creds0);
    const result = await mediator.primeSession();
    expect(result.success).toBe(true);
    if (result.success) expect(result.value).toBe(FRESH_HEADER);
  });

  it('ignores empty-string refresh result and returns original 401', async () => {
    const empty = succeed('');
    const initial401 = fail(ScraperErrorTypes.Generic, MSG_401_FIRST);
    const fetchStrat = scriptedFetchStrategy([initial401]);
    const graphql0 = stubGraphqlStrategy();
    const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql0);
    const strategy = scriptedStrategy([empty]);
    const ctx0 = makeStubCtx();
    const creds0 = { marker: 'x' };
    mediator.withTokenStrategy(strategy, ctx0, creds0);
    const result = await mediator.apiPost(TEST_URL_TAG, {});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errorMessage).toContain('not authorised');
  });
});

/**
 * Fetch strategy answering the first post with an auth rejection and any
 * later post with success, recording every post it receives.
 * @param rejection - Auth-rejection message for the first post.
 * @param posts - Output slot — one entry per post.
 * @returns Fetch strategy stub.
 */
function rejectingThenOkFetch(rejection: string, posts: string[]): IFetchStrategy {
  const queue = [fail(ScraperErrorTypes.Generic, rejection), succeed({ ok: 'retried' })];
  /**
   * Record the post, then answer from the queue.
   * @returns Queued procedure.
   */
  async function fetchPost(): Promise<Procedure<unknown>> {
    await Promise.resolve();
    posts.push('post');
    return queue.shift() ?? fail(ScraperErrorTypes.Generic, 'queue exhausted');
  }
  return { fetchPost } as unknown as IFetchStrategy;
}

/**
 * Real durable strategy on Pepper's config; resume holds a fresh token.
 * @param kind - Durable mode kind.
 * @param recorder - State recorder.
 * @returns Strategy.
 */
async function durableStrategy(
  kind: 'enroll' | 'resume',
  recorder: IStateRecorder,
): Promise<IConfigTokenStrategy> {
  const config = await loadPepperConfig();
  const block = pepperBlock(config);
  const base = { block, onUpdate: recorder.onUpdate, account: PEPPER_ACCOUNT };
  const freshToken = makeJwt(3600);
  const stored = makeStoredState(freshToken);
  const resume = { kind: 'resume', ...base, encodedState: stored.encoded } as const;
  const mode: PersistentAuthMode = kind === 'enroll' ? { kind: 'enroll', ...base } : resume;
  return makeDurableStrategy(config, mode);
}

/** Durable mode × auth rejection the mediator must not recover from. */
const DURABLE_REJECTIONS = [
  ['enroll', MSG_401_FIRST],
  ['enroll', MSG_403_FIRST],
  ['resume', MSG_401_FIRST],
  ['resume', MSG_403_FIRST],
] as const;

describe('ApiMediator.retryOn401 — durable persistent auth', () => {
  it.each(DURABLE_REJECTIONS)(
    '%s returns the original rejection without renewal, retry or publish (%s)',
    async (kind, rejection) => {
      const posts: string[] = [];
      const fetchStrat = rejectingThenOkFetch(rejection, posts);
      const graphql = stubGraphqlStrategy();
      const mediator = createApiMediator(CompanyTypes.OneZero, fetchStrat, graphql);
      const recorder = makeRecorder();
      const strategy = await durableStrategy(kind, recorder);
      const ctx0 = makeStubCtx();
      mediator.withTokenStrategy(strategy, ctx0, {});
      const result = await mediator.apiPost(TEST_URL_TAG, {});
      expect(result).toMatchObject({ success: false, errorMessage: rejection });
      expect(posts).toHaveLength(1);
      expect(recorder.invocations).toHaveLength(0);
    },
  );
});
