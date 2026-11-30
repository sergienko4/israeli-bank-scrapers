/**
 * Discount Titan transactions — the bank's empty-window answer.
 *
 * <p>The Titan `/Date` read answers HTTP 200 with an `Error` envelope whose
 * `SeverityCode` is `WARNING` and whose `ReturnedCode` is `RET010297` when the
 * requested window has no transactions. The bank's own message says it found
 * no matching movements. That is an empty page, not a refusal; every other
 * answer stays fail-closed.
 *
 * Rule #18: all values are synthetic. No real PII.
 */

import checkTitanBody from '../../../../../Scrapers/Pipeline/Banks/_Shared/TelebankGroup/TelebankGroupShapeCheck.js';
import DISCOUNT_SHAPE from '../../../../../Scrapers/Pipeline/Banks/Discount/scrape/DiscountShape.js';
import type { ApiBody } from '../../../../../Scrapers/Pipeline/Phases/ApiDirectScrape/IApiDirectScrapeShape.js';

/** The bank's text; it must never reach a result or be read. */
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

/** One answer the transactions check must still refuse. */
interface IRefusal {
  readonly name: string;
  readonly body: ApiBody;
  readonly message: string;
}

const REFUSALS: readonly IRefusal[] = [
  {
    name: 'another ReturnedCode with a matching GeneratedCode',
    body: { Error: { ...EMPTY_ERROR, ReturnedCode: 'RET999999' } },
    message: 'titan answer error',
  },
  {
    name: 'another GeneratedCode',
    body: { Error: { SeverityCode: 'WARNING', GeneratedCode: '111111' } },
    message: 'titan answer error',
  },
  {
    name: 'an ERROR severity',
    body: { Error: { ...EMPTY_ERROR, SeverityCode: 'ERROR' } },
    message: 'titan answer error',
  },
  {
    name: 'a missing severity',
    body: { Error: { ReturnedCode: 'RET010297', GeneratedCode: '577324' } },
    message: 'titan answer error',
  },
  {
    name: 'a malformed ReturnedCode',
    body: { Error: { SeverityCode: 'WARNING', ReturnedCode: {}, GeneratedCode: '577324' } },
    message: 'titan answer error',
  },
  {
    name: 'an array ReturnedCode',
    body: { Error: { SeverityCode: 'WARNING', ReturnedCode: [], GeneratedCode: '577324' } },
    message: 'titan answer error',
  },
  {
    name: 'an unknown field inside Error',
    body: { Error: { ...EMPTY_ERROR, Fatal: true } },
    message: 'titan answer error',
  },
  {
    name: 'a warning beside rows',
    body: { ...EMPTY_WINDOW, CurrentAccountLastTransactions: { OperationEntry: [{}] } },
    message: 'titan answer error',
  },
  {
    name: 'a warning beside a lowercased container',
    body: { ...EMPTY_WINDOW, currentAccountLastTransactions: { OperationEntry: [{}] } },
    message: 'titan answer error',
  },
  {
    name: 'a warning beside an accounts container',
    body: {
      ...EMPTY_WINDOW,
      UserAccountsData: { UserAccounts: [{ NewAccountInfo: { AccountID: 'A1' } }] },
    },
    message: 'titan answer error',
  },
  { name: 'a plain error', body: { Error: 'x' }, message: 'titan answer error' },
  {
    name: 'an action required',
    body: { actionRequired: 1 },
    message: 'titan answer action required',
  },
];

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
    expect(result).toEqual({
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

  it('never reads the bank text', () => {
    let textReads = 0;
    const errorWithText = {
      SeverityCode: 'WARNING',
      ReturnedCode: 'RET010297',
      /**
       * Count a bank-text read; the check must never touch it.
       * @returns The synthetic bank text.
       */
      get MsgText(): string {
        textReads += 1;
        return BANK_TEXT;
      },
    };
    const body: ApiBody = { Error: errorWithText };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
    expect(textReads).toBe(0);
  });

  it('does not mutate the input body', () => {
    const body: ApiBody = { Error: { ...EMPTY_ERROR } };
    const before = JSON.stringify(body);
    const result = TXNS_CHECK?.(body);
    const after = JSON.stringify(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
    expect(after).toBe(before);
  });

  it('accepts the GeneratedCode fallback when ReturnedCode is absent', () => {
    const body = { Error: { SeverityCode: 'WARNING', GeneratedCode: '577324' } };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
  });

  it('accepts the GeneratedCode fallback when ReturnedCode is empty', () => {
    const body = {
      Error: { SeverityCode: 'WARNING', ReturnedCode: '', GeneratedCode: '577324' },
    };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
  });

  it('accepts a lowercase severity', () => {
    const body = { Error: { ...EMPTY_ERROR, SeverityCode: 'warning' } };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
  });

  it('accepts the lowercase error envelope', () => {
    const body: ApiBody = { error: { ...EMPTY_ERROR } };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
  });

  it('ignores null siblings beside the warning', () => {
    const body: ApiBody = { actionRequired: null, Error: { ...EMPTY_ERROR } };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
  });

  it('accepts a lowercase warning beside a null uppercase error', () => {
    const body: ApiBody = { Error: null, error: { ...EMPTY_ERROR } };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: true, value: EMPTY_PAGE });
  });

  it('keeps an accompanying actionRequired refusal', () => {
    const body: ApiBody = { actionRequired: 1, Error: { ...EMPTY_ERROR } };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({
      success: false,
      errorType: 'GENERIC',
      errorMessage: 'titan answer action required',
    });
  });

  it('keeps a separate fatal lowercase error beside the warning', () => {
    const body: ApiBody = { Error: { ...EMPTY_ERROR }, error: 'x' };
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({
      success: false,
      errorType: 'GENERIC',
      errorMessage: 'titan answer error',
    });
  });

  it.each(REFUSALS)('still refuses $name', ({ body, message }) => {
    const result = TXNS_CHECK?.(body);
    expect(result).toEqual({ success: false, errorType: 'GENERIC', errorMessage: message });
  });
});
