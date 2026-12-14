/**
 * Boundary validation through the public scraper: invalid options and
 * credentials fail before the enricher or a bank request, an enricher that
 * throws fails the run without its text, and the run's signal and deadline
 * bound the enricher.
 */

import { once } from 'node:events';

import { jest } from '@jest/globals';

import { CompanyTypes } from '../../../../Definitions.js';
import { ScraperErrorTypes } from '../../../../Scrapers/Base/ErrorTypes.js';
import type {
  IScraperScrapingResult,
  ScraperCredentials,
  ScraperOptions,
} from '../../../../Scrapers/Base/Interface.js';
import ScraperError from '../../../../Scrapers/Base/ScraperError.js';
import type { IPipelineDescriptor } from '../../../../Scrapers/Pipeline/Core/PipelineDescriptor.js';
import PipelineScraper from '../../../../Scrapers/Pipeline/Core/PipelineScraper.js';
import { MAX_ENCODED_CHARS } from '../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/PersistentAuthEnvelope.js';
import { fail, type Procedure, succeed } from '../../../../Scrapers/Pipeline/Types/Procedure.js';
import { currentAbortSignal } from '../../../../Scrapers/Pipeline/Types/RunScope.js';
import createScraper from '../../../../Scrapers/Registry/Factory.js';
import { makeJwtExpiringInWithClaims } from '../../../Helpers/Jwt.js';
import { makeStoredState } from '../Mediator/ApiDirectCall/Flow/DurableAuthFixtures.js';

const START = new Date('2026-01-01');
const ALL_BANKS = Object.values(CompanyTypes);
/** Text a failing enrichment hook carries; it must never reach the result. */
const HOOK_TEXT = 'hook text that must not surface';

/** The result of a run whose signal aborted. */
const ABORTED = {
  success: false,
  errorType: ScraperErrorTypes.Timeout,
  errorMessage: 'scrape aborted',
} as const;

/** What an enrichment hook resolves to. */
type EnrichResult = Promise<Procedure<ScraperCredentials>>;

/** An enrichment hook. */
type EnrichHook = (credentials: ScraperCredentials) => EnrichResult;

/**
 * Throw synchronously, as a hook not written as `async` might.
 * @param text - Error message.
 * @returns Never; always throws.
 */
function failSync(text: string): never {
  throw new ScraperError(text);
}

/**
 * Hook that settles only once the run signal it sees has fired. Outside a run
 * there is no signal, so it settles at once.
 * @param credentials - Caller credentials.
 * @returns The credentials unchanged.
 */
async function untilRunAborts(credentials: ScraperCredentials): EnrichResult {
  const signal = currentAbortSignal();
  if (signal !== false && !signal.aborted) await once(signal, 'abort');
  return succeed(credentials);
}

/**
 * Scrape once through a phaseless descriptor that declares the given hook.
 * @param opts - Scraper options.
 * @param enrich - Enrichment hook.
 * @returns The scrape result.
 */
function scrapeWith(opts: ScraperOptions, enrich: EnrichHook): Promise<IScraperScrapingResult> {
  const descriptor: IPipelineDescriptor = { options: opts, phases: [], enrichCredentials: enrich };
  const scraper = new PipelineScraper(opts, () => succeed(descriptor));
  return scraper.scrape({ username: 'u', password: 'p' });
}

/**
 * Build options for one bank.
 * @param companyId - Bank under test.
 * @param overrides - Option values to replace.
 * @returns Scraper options.
 */
function options(companyId: CompanyTypes, overrides: Partial<ScraperOptions> = {}): ScraperOptions {
  return { companyId, startDate: START, ...overrides };
}

/** One invalid-option case for the boundary table. */
interface IInvalidOptionCase {
  readonly label: string;
  readonly companyId: CompanyTypes;
  readonly overrides: Partial<ScraperOptions>;
  readonly message: string;
}

/** Invalid option cases: one date per bank plus an out-of-range window. */
const INVALID_OPTION_CASES: readonly IInvalidOptionCase[] = [
  ...ALL_BANKS.map(companyId => ({
    label: `${companyId} invalid start date`,
    companyId,
    overrides: { startDate: new Date(Number.NaN) },
    message: 'startDate must be a valid date',
  })),
  {
    label: 'Leumi out-of-range future window',
    companyId: CompanyTypes.Leumi,
    overrides: { futureMonthsToScrape: 25 },
    message: 'futureMonthsToScrape must be an integer between 0 and 24',
  },
];

describe('PipelineScraper boundary', () => {
  const originalFetch = globalThis.fetch;
  let fetchMock: jest.Mock<
    ReturnType<typeof globalThis.fetch>,
    Parameters<typeof globalThis.fetch>
  >;

  beforeEach(() => {
    fetchMock = jest.fn<ReturnType<typeof globalThis.fetch>, Parameters<typeof globalThis.fetch>>(
      () => Promise.reject(new Error('fetch must not run')),
    );
    globalThis.fetch = fetchMock;
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it.each(INVALID_OPTION_CASES)('rejects $label before fetch', async (row: IInvalidOptionCase) => {
    const opts = options(row.companyId, row.overrides);
    const scraper = createScraper(opts);
    const result = await scraper.scrape({} as ScraperCredentials);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: row.message,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a null persistent auth state before fetch', async () => {
    const opts = options(CompanyTypes.Leumi, {
      persistentAuthState: null as unknown as string,
    });
    const scraper = createScraper(opts);
    const result = await scraper.scrape({ username: 'u', password: 'p' });
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'persistentAuthState must be a string',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([
    [CompanyTypes.OneZero, {}, 'email'],
    [CompanyTypes.PayBox, {}, 'phoneNumber'],
    [CompanyTypes.Pepper, { phoneNumber: '050' }, 'password'],
    [CompanyTypes.Isracard, { id: '123', password: 'p' }, 'card6Digits'],
    [CompanyTypes.Amex, { id: '123', card6Digits: '123456' }, 'password'],
  ] as const)('rejects missing %s credentials', async (companyId, credentials, field) => {
    const opts = options(companyId);
    const scraper = createScraper(opts);
    const result = await scraper.scrape(credentials as ScraperCredentials);
    expect(result).toMatchObject({ success: false, errorType: ScraperErrorTypes.Generic });
    const message = result.errorMessage ?? '';
    expect(message).toContain('Missing or malformed credentials:');
    expect(message).toContain(field);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a non-object credential bag before fetch', async () => {
    const opts = options(CompanyTypes.Leumi);
    const scraper = createScraper(opts);
    const result = await scraper.scrape(null as unknown as ScraperCredentials);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'credentials must be an object',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('does not enrich credentials the boundary rejects', async () => {
    const opts = options(CompanyTypes.Leumi);
    const enrich = jest.fn((credentials: ScraperCredentials) => {
      const enriched = succeed(credentials);
      return Promise.resolve(enriched);
    });
    const descriptor: IPipelineDescriptor = {
      options: opts,
      phases: [],
      credentialPolicy: { requiredCreds: { username: 'nonEmpty' } },
      enrichCredentials: enrich,
    };
    const scraper = new PipelineScraper(opts, () => succeed(descriptor));
    const result = await scraper.scrape({ password: 'p' } as ScraperCredentials);
    expect(result).toMatchObject({
      success: false,
      errorMessage: 'Missing or malformed credentials: username',
    });
    expect(enrich).not.toHaveBeenCalled();
  });

  it.each([
    ['rejects', (): EnrichResult => Promise.reject(new RangeError(HOOK_TEXT)), 'RangeError'],
    ['throws', (): EnrichResult => failSync(HOOK_TEXT), 'ScraperError'],
  ] as const)('fails by error class when enrichment %s', async (_label, enrich, errorName) => {
    const opts = options(CompanyTypes.Leumi);
    const result = await scrapeWith(opts, enrich);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: `credential enrichment threw: ${errorName}`,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('never starts enrichment for an already aborted run', async () => {
    const controller = new AbortController();
    controller.abort();
    const opts = options(CompanyTypes.Leumi, { signal: controller.signal });
    const enrich = jest.fn((credentials: ScraperCredentials) => {
      const enriched = succeed(credentials);
      return Promise.resolve(enriched);
    });
    const result = await scrapeWith(opts, enrich);
    expect(result).toMatchObject(ABORTED);
    expect(enrich).not.toHaveBeenCalled();
  });

  it('reports the abort that fires while enrichment runs over its outcome', async () => {
    const controller = new AbortController();
    const opts = options(CompanyTypes.Leumi, { signal: controller.signal });
    const result = await scrapeWith(opts, (): EnrichResult => {
      controller.abort();
      const failure = fail(ScraperErrorTypes.Generic, HOOK_TEXT);
      return Promise.resolve(failure);
    });
    expect(result).toMatchObject(ABORTED);
  });

  it('counts enrichment against the run deadline', async () => {
    const opts = options(CompanyTypes.Leumi, { deadlineMs: 5 });
    const result = await scrapeWith(opts, untilRunAborts);
    expect(result).toMatchObject(ABORTED);
  });

  it('validates and executes a snapshot of the caller options', async () => {
    const opts = options(CompanyTypes.Leumi);
    const originalStart = opts.startDate;
    const build = jest.fn((snapshot: ScraperOptions) => {
      opts.startDate = new Date(Number.NaN);
      return succeed({ options: snapshot, phases: [] });
    });
    const scraper = new PipelineScraper(opts, build);
    const result = await scraper.scrape({ username: 'u', password: 'p' });
    expect(result.success).toBe(true);
    const snapshot = build.mock.calls[0][0];
    const snapshotTime = snapshot.startDate.getTime();
    const originalTime = originalStart.getTime();
    expect(snapshot.startDate).not.toBe(originalStart);
    expect(snapshotTime).toBe(originalTime);
  });

  it('keeps a non-enumerable caller signal in the snapshot', async () => {
    const controller = new AbortController();
    const opts = options(CompanyTypes.Leumi);
    /**
     * Read the caller's signal.
     * @returns The abort signal.
     */
    function signalOf(): AbortSignal {
      return controller.signal;
    }
    Object.defineProperty(opts, 'signal', { get: signalOf, enumerable: false });
    const build = jest.fn((snapshot: ScraperOptions) => succeed({ options: snapshot, phases: [] }));
    const scraper = new PipelineScraper(opts, build);
    await scraper.scrape({ username: 'u', password: 'p' });
    const snapshot = build.mock.calls[0][0];
    expect(snapshot.signal).toBe(controller.signal);
  });

  it('accepts a codec-published Pepper state above 16 KiB', async () => {
    const token = makeJwtExpiringInWithClaims(3600, { pad: 'x'.repeat(12_000) });
    const { encoded } = makeStoredState(token);
    expect(encoded.length).toBeGreaterThan(16_384);
    expect(encoded.length).toBeLessThanOrEqual(MAX_ENCODED_CHARS);
    const opts = options(CompanyTypes.Pepper, { persistentAuthState: encoded });
    const descriptor: IPipelineDescriptor = { options: opts, phases: [] };
    const scraper = new PipelineScraper(opts, () => succeed(descriptor));
    const result = await scraper.scrape({
      phoneNumber: '050',
      password: 'p',
    } as ScraperCredentials);
    expect(result.success).toBe(true);
  });
});
