/**
 * Visa Cal HTTP-only login — mocked-gateway E2E for what the shared
 * API-DIRECT flow spec cannot see: the request headers, the password
 * staying off the warm path, and every way step 0
 * can fail. The happy cold and warm runs live in ApiDirectFlow.
 *
 * Rule #18: all credentials + data are synthetic; no real PII.
 */

import { CompanyTypes } from '../../../Definitions.js';
import { ScraperErrorTypes } from '../../../Scrapers/Base/ErrorTypes.js';
import type {
  IScraperScrapingResult,
  ScraperCredentials,
} from '../../../Scrapers/Base/Interface.js';
import {
  CAL_API,
  CAL_WEB_SITE_ID,
} from '../../../Scrapers/Pipeline/Banks/VisaCal/scrape/VisaCalShapeHelpers.js';
import { decodeRawCarry } from '../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/WarmRawCarry.js';
import createScraper from '../../../Scrapers/Registry/Factory.js';
import type { IMockHandle, IRecordedCall } from '../Helpers/FetchMockKit.js';
import type { LoginFault } from './VisaCalFetchMock.js';
import {
  installVisaCalFetchMock,
  rotatedHash,
  SYN_LOGIN_HASH,
  SYN_STORED_HASH,
  VISACAL_DATA_AUTH,
  VISACAL_MOCK_CARDS,
  VISACAL_MOCK_CREDS,
  VISACAL_MOCK_START_DATE,
} from './VisaCalFetchMock.js';

/** What one mocked run produced. */
interface ICalRun {
  readonly result: IScraperScrapingResult;
  readonly calls: readonly IRecordedCall[];
  /** Last path segment of each login-gateway call, in order. */
  readonly steps: readonly string[];
  /** Every call that did not go to the login gateway. */
  readonly data: readonly IRecordedCall[];
  readonly durationMs: number;
}

const LOGIN_PREFIX = `${CAL_API}/Authentication/api/login/`;
const WARM_BUDGET_MS = 12_000;

/**
 * Whether a call went to the login gateway.
 * @param call - A recorded call.
 * @returns True for a login endpoint.
 */
function isLoginCall(call: IRecordedCall): boolean {
  return call.url.startsWith(LOGIN_PREFIX);
}

/**
 * The login step a call named.
 * @param call - A login-gateway call.
 * @returns The last path segment of its URL.
 */
function stepOf(call: IRecordedCall): string {
  return call.url.split('/').pop() ?? '';
}

/**
 * Split a call log into its login steps and data calls.
 * @param calls - The run's call log.
 * @returns The login step names and the data calls.
 */
function splitCalls(calls: readonly IRecordedCall[]): Pick<ICalRun, 'steps' | 'data'> {
  const logins = calls.filter(isLoginCall);
  const data = calls.filter(call => !isLoginCall(call));
  return { steps: logins.map(stepOf), data };
}

/**
 * Scrape Visa Cal against the synthetic gateways.
 * @param creds - Credentials to scrape with.
 * @param fault - Fault the password login answers with.
 * @returns The result and the call log.
 */
async function runCal(creds: ScraperCredentials, fault: LoginFault = 'none'): Promise<ICalRun> {
  const handle = installVisaCalFetchMock(fault);
  try {
    return await scrapeCal(handle, creds);
  } finally {
    handle.dispose();
  }
}

/**
 * Scrape once through an installed CAL mock.
 * @param handle - Installed mock whose new calls belong to this run.
 * @param creds - Credentials to scrape with.
 * @param offset - Existing calls to exclude.
 * @returns The result and the new call log.
 */
async function scrapeCal(
  handle: IMockHandle,
  creds: ScraperCredentials,
  offset = 0,
): Promise<ICalRun> {
  const options = { companyId: CompanyTypes.VisaCal, startDate: VISACAL_MOCK_START_DATE };
  const startedAt = performance.now();
  const result = await createScraper(options).scrape(creds);
  const durationMs = performance.now() - startedAt;
  const calls = handle.calls().slice(offset);
  return { result, calls, ...splitCalls(calls), durationMs };
}

/**
 * Feed a cold run's returned hash into the next run of the same mock session.
 * @returns Cold and warm runs.
 */
async function runColdThenWarm(): Promise<readonly [ICalRun, ICalRun]> {
  const handle = installVisaCalFetchMock();
  try {
    const cold = await scrapeCal(handle, { ...VISACAL_MOCK_CREDS });
    const creds = { ...VISACAL_MOCK_CREDS, otpLongTermToken: cold.result.persistentOtpToken };
    const warm = await scrapeCal(handle, creds, cold.calls.length);
    return [cold, warm];
  } finally {
    handle.dispose();
  }
}

/**
 * Whether any request body carries a value.
 * @param calls - The run's call log.
 * @param value - Value to look for.
 * @returns True when some body contains it.
 */
function isSent(calls: readonly IRecordedCall[], value: string): boolean {
  return calls.some(call => call.body.includes(value));
}

/**
 * The raw hash inside a run's published token.
 * @param token - Published opaque token.
 * @returns The hash the caller would store.
 */
async function persistedRaw(token: string): Promise<string> {
  const decoded = await decodeRawCarry(token, {
    provider: 'visacal',
    accounts: [VISACAL_MOCK_CREDS.username],
    tagKey: VISACAL_MOCK_CREDS.password,
    maxChars: 16384,
  });
  expect(decoded.success).toBe(true);
  if (!decoded.success) return '';
  return decoded.value;
}

/** What the caller stores after a cold run: bioLogin's rotation of the login hash. */
const COLD_RUN_HASH = rotatedHash(SYN_LOGIN_HASH);

/** A stored token with a line break — refused before it reaches the wire. */
const MALFORMED_TOKEN = 'syn-malformed\r\ntoken';

/** Step-0 faults and the failure each must surface, with no response text. */
const STEP_ZERO_FAULTS: readonly (readonly [LoginFault, ScraperErrorTypes, string])[] = [
  ['http500', ScraperErrorTypes.Generic, 'login HTTP 500'],
  ['reject', ScraperErrorTypes.Generic, 'login GENERIC'],
  ['nonJson', ScraperErrorTypes.Generic, 'login GENERIC'],
  ['timeout', ScraperErrorTypes.Timeout, 'login TIMEOUT'],
];

describe('Visa Cal browserless login', () => {
  it('signs in cold, sends the CAL headers on every data call', async () => {
    const run = await runCal({ ...VISACAL_MOCK_CREDS });
    expect(run.result.success).toBe(true);
    expect(run.steps).toEqual(['regularLogin', 'bioLogin']);
    expect(run.data.length).toBeGreaterThan(0);
    const sent = run.data.map(call => [
      call.method,
      call.headers.get('authorization'),
      call.headers.get('x-site-id'),
    ]);
    const required = run.data.map(() => ['POST', VISACAL_DATA_AUTH, CAL_WEB_SITE_ID]);
    expect(sent).toEqual(required);
    const accounts = run.result.accounts ?? [];
    const balances = accounts.map(account => [account.accountNumber, account.balance]);
    const expected = VISACAL_MOCK_CARDS.map(card => [card.last4Digits, card.nextTotalDebit]);
    expect(balances).toEqual(expected);
  });

  it('resumes from the stored hash without sending the password', async () => {
    const creds = { ...VISACAL_MOCK_CREDS, otpLongTermToken: SYN_STORED_HASH };
    const run = await runCal(creds);
    expect(run.result.success).toBe(true);
    expect(run.durationMs).toBeLessThan(WARM_BUDGET_MS);
    expect(run.steps).toEqual(['bioLogin']);
    const isHashSent = isSent(run.calls, SYN_STORED_HASH);
    const isPasswordSent = isSent(run.calls, VISACAL_MOCK_CREDS.password);
    expect(isHashSent).toBe(true);
    expect(isPasswordSent).toBe(false);
  });

  it("uses a cold run's rotated hash on the next warm run", async () => {
    const [cold, warm] = await runColdThenWarm();
    const persisted = await persistedRaw(cold.result.persistentOtpToken ?? '');
    expect(persisted).toBe(COLD_RUN_HASH);
    expect(warm.result.success).toBe(true);
    expect(warm.steps).toEqual(['bioLogin']);
    const isPasswordSent = isSent(warm.calls, VISACAL_MOCK_CREDS.password);
    expect(isPasswordSent).toBe(false);
  });

  it('falls back to exactly one password login when the stored hash is stale', async () => {
    const creds = { ...VISACAL_MOCK_CREDS, otpLongTermToken: 'syn-cal-stale-hash' };
    const run = await runCal(creds);
    expect(run.result.success).toBe(true);
    expect(run.steps).toEqual(['bioLogin', 'regularLogin', 'bioLogin']);
    const persisted = await persistedRaw(run.result.persistentOtpToken ?? '');
    expect(persisted).toBe(COLD_RUN_HASH);
  });

  it('fails a refused password as InvalidPassword before any data call', async () => {
    const run = await runCal({ ...VISACAL_MOCK_CREDS, password: 'synthetic-wrong-pass' });
    expect(run.result.success).toBe(false);
    expect(run.result.errorType).toBe(ScraperErrorTypes.InvalidPassword);
    expect(run.result.errorMessage).toBe('login outcome 4');
    expect(run.steps).toEqual(['regularLogin']);
    expect(run.data).toHaveLength(0);
  });

  it('never sends a malformed stored token and logs in cold instead', async () => {
    const run = await runCal({ ...VISACAL_MOCK_CREDS, otpLongTermToken: MALFORMED_TOKEN });
    expect(run.result.success).toBe(true);
    expect(run.steps).toEqual(['regularLogin', 'bioLogin']);
    const isTokenSent = isSent(run.calls, 'syn-malformed');
    expect(isTokenSent).toBe(false);
  });

  it('malformed token preserves an InvalidPassword cold failure', async () => {
    const creds = { ...VISACAL_MOCK_CREDS, password: 'synthetic-wrong-pass' };
    const run = await runCal({ ...creds, otpLongTermToken: MALFORMED_TOKEN });
    expect(run.result.errorType).toBe(ScraperErrorTypes.InvalidPassword);
    expect(run.result.errorMessage).toBe('login outcome 4');
    expect(run.steps).toEqual(['regularLogin']);
  });

  it('malformed token preserves a cold transport failure', async () => {
    const creds = { ...VISACAL_MOCK_CREDS, otpLongTermToken: MALFORMED_TOKEN };
    const run = await runCal(creds, 'http500');
    expect(run.result.errorType).toBe(ScraperErrorTypes.Generic);
    expect(run.result.errorMessage).toBe('login HTTP 500');
    expect(run.steps).toEqual(['regularLogin']);
  });

  it.each(STEP_ZERO_FAULTS)(
    'fails a step-0 %s after one call, with no retry and no response text',
    async (fault, errorType, message) => {
      const run = await runCal({ ...VISACAL_MOCK_CREDS }, fault);
      expect(run.result.success).toBe(false);
      expect(run.result.errorType).toBe(errorType);
      expect(run.result.errorMessage).toBe(message);
      expect(run.calls).toHaveLength(1);
    },
  );

  it('rejects an empty password before sending any request', async () => {
    const run = await runCal({ ...VISACAL_MOCK_CREDS, password: '' });
    expect(run.result.success).toBe(false);
    expect(run.result.errorType).toBe(ScraperErrorTypes.Generic);
    expect(run.result.errorMessage).toBe('Missing or malformed credentials: password');
    expect(run.calls).toHaveLength(0);
  });
});
