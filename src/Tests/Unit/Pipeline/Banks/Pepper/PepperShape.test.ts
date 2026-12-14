/**
 * Coverage for Pepper's per-call headers: x-user-id, and the x-pepper-id
 * each run draws for itself.
 *
 * Pepper uses `phoneNumberFormat: 'international-flat'` so the login
 * BODY templates receive `972XXXXXXXXX`. The x-user-id HEADER is a
 * separate concern (header vs body) and the server expects the local
 * form, so the header producer strips the `972` prefix when present.
 */

import PEPPER_SHAPE from '../../../../../Scrapers/Pipeline/Banks/Pepper/scrape/PepperShape.js';
import { runWithBankContext } from '../../../../../Scrapers/Pipeline/Logging/BankContext.js';
import type {
  ApiDirectScrapeHeadersLike,
  HeaderMap,
  IScrapeCallInfo,
} from '../../../../../Scrapers/Pipeline/Phases/ApiDirectScrape/IApiDirectScrapeShape.js';
import type { IActionContext } from '../../../../../Scrapers/Pipeline/Types/PipelineContext.js';

/**
 * Build a minimal IActionContext carrying just credentials.phoneNumber.
 * @param phone - Phone string in Pepper's wire format (`972XXXXXXXXX`)
 *   or the local fallback (`XXXXXXXXX`).
 * @returns Action context with the phone wired into credentials.
 */
function makeCtxWithPhone(phone: string): IActionContext {
  return {
    credentials: { phoneNumber: phone },
  } as unknown as IActionContext;
}

/** No account scope is needed for the customer-call headers. */
const CUSTOMER_CALL: IScrapeCallInfo = {};

/**
 * Read x-user-id from the shape's real customer header producer.
 * @param ctx - Action context carrying credentials.
 * @returns The header value.
 */
function userIdOf(ctx: IActionContext): string {
  const headers = PEPPER_SHAPE.customer.extraHeaders;
  if (typeof headers !== 'function') throw new TypeError('customer headers are not dynamic');
  return headers(ctx, CUSTOMER_CALL)['x-user-id'];
}

describe('PepperShape x-user-id header', () => {
  it('strips the 972 country-code prefix from the international-flat form', () => {
    const ctx = makeCtxWithPhone('972000000001');
    const result = userIdOf(ctx);
    expect(result).toBe('000000001');
  });

  it('propagates a phone that already lacks the 972 prefix', () => {
    const ctx = makeCtxWithPhone('000000001');
    const result = userIdOf(ctx);
    expect(result).toBe('000000001');
  });

  it('returns empty string when credentials.phoneNumber is empty', () => {
    const ctx = makeCtxWithPhone('');
    const result = userIdOf(ctx);
    expect(result).toBe('');
  });

  /**
   * Deliberate non-repair. The Israeli local form `05…` can never reach
   * here on the production path: Pepper declares `international-flat`, and
   * the API-direct ACTION now refuses a phone it cannot normalise to it.
   *
   * Rewriting the value here anyway would hide a broken upstream invariant
   * inside a header builder — the same silent-repair pattern this change
   * set removes. The credential boundary is the only place allowed to
   * reject, so this helper passes an unexpected shape through untouched
   * and lets the failure stay visible.
   */
  it('does not repair a local trunk form — the credential boundary owns rejection', () => {
    const ctx = makeCtxWithPhone('0500000001');
    const result = userIdOf(ctx);
    expect(result).toBe('0500000001');
  });
});

/**
 * Build one call's headers from a shape step's producer. Pepper's producers
 * ignore the call info, so every step can share the customer call's.
 * @param producer - The step's `extraHeaders`.
 * @returns The header map that call sends.
 */
function headersFrom(producer?: ApiDirectScrapeHeadersLike): HeaderMap {
  if (typeof producer !== 'function') throw new TypeError('step headers are not dynamic');
  const ctx = makeCtxWithPhone('972000000001');
  return producer(ctx, CUSTOMER_CALL);
}

/**
 * The headers of one scrape's three calls: customer, balance, transactions.
 * @returns One header map per call, in scrape order.
 */
function scrapeCallHeaders(): readonly HeaderMap[] {
  const { customer, balance, transactions } = PEPPER_SHAPE;
  const producers = [customer.extraHeaders, balance.extraHeaders, transactions.extraHeaders];
  return producers.map((producer): HeaderMap => headersFrom(producer));
}

/**
 * How many different values one header took across calls.
 * @param calls - Header maps, one per call.
 * @param name - The header to read.
 * @returns The number of distinct values sent.
 */
function distinctCount(calls: readonly HeaderMap[], name: string): number {
  const values = calls.map((headers): string => headers[name]);
  return new Set(values).size;
}

describe('PepperShape x-pepper-id header', () => {
  it('sends one id on every call of a run, with a fresh transaction id per call', () => {
    const calls = runWithBankContext('pepper', scrapeCallHeaders);
    const pepperIds = distinctCount(calls, 'x-pepper-id');
    const transactionIds = distinctCount(calls, 'x-transaction-id');
    expect(pepperIds).toBe(1);
    expect(transactionIds).toBe(calls.length);
  });

  it('draws a new id on every call outside a run', () => {
    const calls = scrapeCallHeaders();
    const pepperIds = distinctCount(calls, 'x-pepper-id');
    expect(pepperIds).toBe(calls.length);
  });
});
