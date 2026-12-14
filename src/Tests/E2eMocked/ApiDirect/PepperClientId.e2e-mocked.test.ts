/**
 * Pepper's x-pepper-id over real executions: every GraphQL call of one scrape
 * sends the same client id, and the next scrape in the same process draws its
 * own, so two runs are never linked by a shared id.
 */

import { jest } from '@jest/globals';

import { CompanyTypes } from '../../../Definitions.js';
import createScraper from '../../../Scrapers/Registry/Factory.js';
import { installPepperFetchMock, PEPPER_MOCK_CREDS } from '../Pepper/PepperFetchMock.js';

/** One recorded fetch call: the request target and its init. */
type FetchCall = Parameters<typeof globalThis.fetch>;

/** What one scrape sent and how it ended. */
interface IScrapeRecord {
  readonly isSuccess: boolean;
  /** How many GraphQL calls carried an x-pepper-id. */
  readonly idCalls: number;
  /** The distinct x-pepper-id values those calls sent. */
  readonly ids: ReadonlySet<string>;
}

/**
 * Fake OTP retriever — mock mode never sends a real SMS.
 * @returns A synthetic code.
 */
function fakeOtpRetriever(): Promise<string> {
  return Promise.resolve('fixt-otp-pep-7c1a');
}

/** Scrape options: a window opening before the fixture's synthetic rows. */
const SCRAPE_OPTIONS = {
  companyId: CompanyTypes.Pepper,
  startDate: new Date('2026-01-01'),
  otpCodeRetriever: fakeOtpRetriever,
};

/**
 * The x-pepper-id a GraphQL call sent.
 * @param call - One recorded fetch call.
 * @returns The header value; false for any other call or a missing header.
 */
function pepperIdOf(call: FetchCall): string | false {
  const [target, init] = call;
  const isGraphql = typeof target === 'string' && target.includes('/graphql');
  if (!isGraphql) return false;
  const headers = new Headers(init?.headers);
  return headers.get('x-pepper-id') ?? false;
}

/**
 * Run one Pepper scrape against the installed mock, recording its calls.
 * @returns Whether it succeeded and the client ids its GraphQL calls sent.
 */
async function recordedScrape(): Promise<IScrapeRecord> {
  const fetchSpy = jest.spyOn(globalThis, 'fetch');
  const scraper = createScraper(SCRAPE_OPTIONS);
  const result = await scraper.scrape({ ...PEPPER_MOCK_CREDS });
  const found = fetchSpy.mock.calls.map(pepperIdOf);
  fetchSpy.mockRestore();
  const sent = found.filter((id): id is string => id !== false);
  return { isSuccess: result.success, idCalls: sent.length, ids: new Set(sent) };
}

describe('Pepper x-pepper-id across scrapes (mocked)', () => {
  it('sends one id on every call of a scrape and a new one on the next scrape', async () => {
    const handle = installPepperFetchMock();
    try {
      const first = await recordedScrape();
      const second = await recordedScrape();
      const [firstId] = first.ids;
      const isReused = second.ids.has(firstId);
      expect([first.isSuccess, second.isSuccess]).toEqual([true, true]);
      expect(first.idCalls).toBeGreaterThanOrEqual(3);
      expect([first.ids.size, second.ids.size]).toEqual([1, 1]);
      expect(isReused).toBe(false);
    } finally {
      handle.dispose();
    }
  });
});
