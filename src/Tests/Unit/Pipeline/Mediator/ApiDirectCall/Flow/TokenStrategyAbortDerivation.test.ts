/**
 * A cancelled run starts no warm-token key derivation and keeps nothing one
 * produced. The strategy checks the run signal before and after it verifies a
 * stored token or mints the next one: a derivation already running cannot be
 * interrupted, so it settles and its outcome is dropped. scrypt is wrapped to
 * count the derivations each prime starts and to cancel the run as a chosen
 * one starts; one case cancels it as its warm step is sent instead.
 */

import * as nodeCrypto from 'node:crypto';

import { jest } from '@jest/globals';

import { CompanyTypes } from '../../../../../../Definitions.js';
import { ScraperErrorTypes } from '../../../../../../Scrapers/Base/ErrorTypes.js';
import { runWithBankContext } from '../../../../../../Scrapers/Pipeline/Logging/BankContext.js';
import type { IApiDirectCallConfig } from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/ConfigContracts/index.js';
import type { IConfigTokenStrategy } from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/Lifecycle/TokenStrategyFromConfig.js';
import { registerWkUrl } from '../../../../../../Scrapers/Pipeline/Registry/WK/UrlsWK.js';
import type { IPipelineContext } from '../../../../../../Scrapers/Pipeline/Types/PipelineContext.js';
import type { Procedure } from '../../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { succeed } from '../../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { assertOk } from '../../../../../Helpers/AssertProcedure.js';
import { type IApiPostCapture, makeStubMediator } from './StubMediator.js';
import { makeJwt, WARM_STEP_TAG, warmTwoStepConfig } from './WarmStartFixtures.js';

/** Counts the derivations a prime starts and cancels its run as one starts. */
interface IDerivationProbe {
  count: number;
  /** The 1-based derivation whose start aborts the run; 0 aborts none. */
  abortAt: number;
  controller: AbortController;
}

const DERIVATIONS: IDerivationProbe = { count: 0, abortAt: 0, controller: new AbortController() };

/** These cases count derivations, not their cost, which the codec tests pin. */
const CHEAP_COST = 2 ** 10;

jest.unstable_mockModule('node:crypto', () => ({
  ...nodeCrypto,
  /**
   * Count one derivation, cancel the run when it is the chosen one, then run
   * a real derivation at a cheap cost, which the abort cannot interrupt.
   * @param args - scrypt's arguments, callback last.
   * @returns Nothing; the callback receives the key.
   */
  scrypt: (...args: Parameters<typeof nodeCrypto.scrypt>): void => {
    DERIVATIONS.count += 1;
    if (DERIVATIONS.count === DERIVATIONS.abortAt) DERIVATIONS.controller.abort();
    const [password, salt, keylen, options, callback] = args;
    nodeCrypto.scrypt(password, salt, keylen, { ...options, N: CHEAP_COST }, callback);
  },
}));

const STRATEGY =
  await import('../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/Lifecycle/TokenStrategyFromConfig.js');
const RAW_CARRY =
  await import('../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/WarmRawCarry.js');

const BANK = CompanyTypes.OneZero;
const PROVIDER = 'onezero';
const USER = 'syn-user';
const PASSWORD = 'syn-password';
const CTX = { companyId: BANK } as unknown as IPipelineContext;
const ABORTED = {
  success: false,
  errorType: ScraperErrorTypes.Timeout,
  errorMessage: 'scrape aborted',
};

/** One prime in flight inside a cancellable run. */
interface IPrimeRun {
  readonly strategy: IConfigTokenStrategy;
  readonly pending: Promise<Procedure<string>>;
  readonly sent: readonly IApiPostCapture[];
}

/**
 * The two-step warm config bound to one provider and user, so its token is
 * keyed and its warm resume sends one request.
 * @returns API-direct-call config.
 */
function boundConfig(): IApiDirectCallConfig {
  const warmStart = {
    credsField: 'otpLongTermToken',
    carryField: 'token',
    fromStepIndex: 1,
    provider: PROVIDER,
    accountFields: ['username'],
  };
  return { ...warmTwoStepConfig(), warmStart };
}

/**
 * Credentials carrying a keyed token for the bound user.
 * @returns Credential bag with the stored token.
 */
async function storedCreds(): Promise<Record<string, string>> {
  const accounts = { provider: PROVIDER, accounts: [USER], tagKey: PASSWORD };
  const jwt = makeJwt(3600);
  const encoded = await RAW_CARRY.encodeRawCarry(accounts, jwt);
  assertOk(encoded);
  return { username: USER, password: PASSWORD, otpLongTermToken: encoded.value };
}

/** The stored token, minted once so each case counts only its own prime. */
const CREDS = await storedCreds();

/**
 * A fresh run controller, armed to abort as the chosen derivation starts.
 * @param abortAt - 1-based derivation number; 0 aborts none.
 * @returns The run's abort controller.
 */
function armRun(abortAt: number): AbortController {
  DERIVATIONS.count = 0;
  DERIVATIONS.abortAt = abortAt;
  DERIVATIONS.controller = new AbortController();
  return DERIVATIONS.controller;
}

/**
 * Start a prime inside a run scope the test can cancel.
 * @param controller - The run's abort controller.
 * @param abortOnPost - Optional controller to abort as each request is sent.
 * @returns The strategy, its pending prime and the requests it sent.
 */
function primeInRun(controller: AbortController, abortOnPost?: AbortController): IPrimeRun {
  const built = STRATEGY.createTokenStrategyFromConfig({ config: boundConfig() });
  assertOk(built);
  const strategy = built.value;
  const sent: IApiPostCapture[] = [];
  const warmStepOk = succeed({ access_token: makeJwt(3600) });
  const bus = makeStubMediator({ responses: [warmStepOk], captures: sent, abortOnPost });
  /**
   * Prime inside the run scope.
   * @returns The prime's header value or failure.
   */
  const work = (): Promise<Procedure<string>> => strategy.primeInitial(bus, CTX, CREDS);
  const pending = runWithBankContext(BANK, work, { signal: controller.signal });
  return { strategy, pending, sent };
}

describe('warm-token key derivation under cancellation', () => {
  beforeAll((): void => {
    registerWkUrl(WARM_STEP_TAG, BANK, 'https://example.test/api/warm-tag');
  });

  it('a live run verifies the stored token, resumes and mints the next', async (): Promise<void> => {
    const controller = armRun(0);
    const run = primeInRun(controller);
    const proc = await run.pending;
    assertOk(proc);
    const published = run.strategy.getLatestLongTermToken();
    expect(DERIVATIONS.count).toBe(2);
    expect(run.sent).toHaveLength(1);
    expect(published).not.toBe('');
  });

  it('an aborted run verifies no stored token', async (): Promise<void> => {
    const controller = armRun(0);
    controller.abort();
    const run = primeInRun(controller);
    const proc = await run.pending;
    expect(proc).toMatchObject(ABORTED);
    expect(DERIVATIONS.count).toBe(0);
    expect(run.sent).toHaveLength(0);
  });

  it('an abort during verification sends nothing and mints nothing', async (): Promise<void> => {
    const controller = armRun(1);
    const run = primeInRun(controller);
    const proc = await run.pending;
    const published = run.strategy.getLatestLongTermToken();
    expect(proc).toMatchObject(ABORTED);
    expect(DERIVATIONS.count).toBe(1);
    expect(run.sent).toHaveLength(0);
    expect(published).toBe('');
  });

  it('an abort as the warm step is sent mints no next token', async (): Promise<void> => {
    const controller = armRun(0);
    const run = primeInRun(controller, controller);
    const proc = await run.pending;
    const published = run.strategy.getLatestLongTermToken();
    expect(proc).toMatchObject(ABORTED);
    expect(DERIVATIONS.count).toBe(1);
    expect(run.sent).toHaveLength(1);
    expect(published).toBe('');
  });

  it('an abort while the next token is minted publishes nothing', async (): Promise<void> => {
    const controller = armRun(2);
    const run = primeInRun(controller);
    const proc = await run.pending;
    const published = run.strategy.getLatestLongTermToken();
    expect(proc).toMatchObject(ABORTED);
    expect(DERIVATIONS.count).toBe(2);
    expect(run.sent).toHaveLength(1);
    expect(published).toBe('');
  });
});
