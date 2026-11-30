/**
 * Discount Titan transactions — the bank's empty-window answer.
 *
 * <p>The Titan `/Date` read answers HTTP 200 with an `Error` envelope whose
 * `SeverityCode` is `WARNING` and whose `ReturnedCode` is `RET010297` when the
 * requested window has no transactions. The bank's own message says it found
 * no matching movements. That is an empty page, not a refusal; every other
 * error envelope stays fail-closed.
 *
 * Rule #18: all values are synthetic. No real PII.
 */

import checkTitanBody from '../../../../../Scrapers/Pipeline/Banks/_Shared/TelebankGroup/TelebankGroupShapeCheck.js';
import DISCOUNT_SHAPE from '../../../../../Scrapers/Pipeline/Banks/Discount/scrape/DiscountShape.js';
import type { ApiBody } from '../../../../../Scrapers/Pipeline/Phases/ApiDirectScrape/IApiDirectScrapeShape.js';

/** The bank's text; it must never reach a result. */
const BANK_TEXT = 'SYNTHETIC bank notice 4417';

/** The error fields the bank pairs with the empty-window answer. */
const EMPTY_ERROR = {
  MsgText: BANK_TEXT,
  ReturnedCode: 'RET010297',
  SeverityCode: 'WARNING',
  GeneratedCode: '577324',
} as const;

/** The Titan transactions answer for a window with no rows. */
const EMPTY_WINDOW: ApiBody = { Error: { ...EMPTY_ERROR } };

/** The page the transactions read must yield for that answer. */
const EMPTY_PAGE = { CurrentAccountLastTransactions: { OperationEntry: [] } };

/** The transactions check the Discount shape wires. */
const TXNS_CHECK = DISCOUNT_SHAPE.checkBodyByOperation?.txns;

describe('Titan empty-window warning', () => {
  it('wires a transactions-specific check', () => {
    expect(TXNS_CHECK).toBeDefined();
  });

  it('turns RET010297/WARNING into an empty transactions page', () => {
    const result = TXNS_CHECK?.(EMPTY_WINDOW);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
  });

  it('keeps the generic check fail-closed for the same warning', () => {
    const result = checkTitanBody(EMPTY_WINDOW);
    expect(result).toMatchObject({
      success: false,
      errorType: 'GENERIC',
      errorMessage: 'titan answer error',
    });
  });

  it('never echoes the bank text', () => {
    const result = TXNS_CHECK?.(EMPTY_WINDOW);
    const serialized = JSON.stringify(result);
    expect(serialized).not.toContain(BANK_TEXT);
  });

  it('accepts the GeneratedCode fallback when ReturnedCode is absent', () => {
    const body = { Error: { SeverityCode: 'WARNING', GeneratedCode: '577324' } };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
  });

  it('accepts the lowercase error envelope', () => {
    const body: ApiBody = { error: { ...EMPTY_ERROR } };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
  });

  it.each([
    ['another code', { Error: { ...EMPTY_ERROR, ReturnedCode: 'RET999999' } }],
    [
      'another generated code',
      {
        Error: { SeverityCode: 'WARNING', GeneratedCode: '111111' },
      },
    ],
    ['an ERROR severity', { Error: { ...EMPTY_ERROR, SeverityCode: 'ERROR' } }],
    [
      'a missing severity',
      {
        Error: { ReturnedCode: 'RET010297', GeneratedCode: '577324' },
      },
    ],
    [
      'a warning beside rows',
      {
        ...EMPTY_WINDOW,
        CurrentAccountLastTransactions: { OperationEntry: [{}] },
      },
    ],
    ['a plain error', { Error: 'x' }],
    ['an action required', { actionRequired: 1 }],
  ])('still refuses %s', (_name, body: ApiBody) => {
    const result = TXNS_CHECK?.(body);
    expect(result).toMatchObject({ success: false, errorType: 'GENERIC' });
  });
});
