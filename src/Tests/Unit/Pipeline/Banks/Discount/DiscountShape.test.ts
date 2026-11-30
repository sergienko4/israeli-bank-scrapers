/**
 * Discount hard-model scrape shape — unit coverage for the account,
 * balance, and transactions extractors + the Titan GET urlTag builders.
 *
 * Bodies are synthetic (structural only, fake values) so the test is
 * self-contained and carries zero PII. Field paths mirror the captured
 * Discount CrossBank fixtures (UserAccountsData.UserAccounts,
 * AccountInfoAndBalance, CurrentAccountLastTransactions.OperationEntry).
 */

import checkTitanBody from '../../../../../Scrapers/Pipeline/Banks/_Shared/TelebankGroup/TelebankGroupShapeCheck.js';
import {
  accountNumberOf,
  balanceExtract,
  balanceUrl,
  customerUrl,
  extractAccounts,
  type ITelebankAcct,
  titanHeaders,
} from '../../../../../Scrapers/Pipeline/Banks/_Shared/TelebankGroup/TelebankGroupShapeHelpers.js';
import {
  txnsExtractPage,
  txnsUrl,
} from '../../../../../Scrapers/Pipeline/Banks/_Shared/TelebankGroup/TelebankGroupShapeTxns.js';
import checkTitanTxnsBody from '../../../../../Scrapers/Pipeline/Banks/_Shared/TelebankGroup/TelebankGroupShapeTxnsCheck.js';
import DISCOUNT_SHAPE from '../../../../../Scrapers/Pipeline/Banks/Discount/scrape/DiscountShape.js';
import type {
  ApiBody,
  IExtractAccountsArgs,
} from '../../../../../Scrapers/Pipeline/Phases/ApiDirectScrape/IApiDirectScrapeShape.js';
import type { IActionContext } from '../../../../../Scrapers/Pipeline/Types/PipelineContext.js';
import { AMBIENT_ZONE_CASES, underZone } from '../../../../Helpers/AmbientZone.js';

const ACCT: ITelebankAcct = { accountId: 'ACCT-1', displayNumber: '12-345-6' };

/**
 * Wrap a raw response body in the extractAccounts args bundle.
 * @param body - Synthetic response body.
 * @returns Extract-accounts args bundle.
 */
function accountsArgs(body: ApiBody): IExtractAccountsArgs {
  return { body, sessionContext: {} };
}

/**
 * Minimal action context carrying a fixed local startDate.
 * @param startDate - Requested transaction-window start.
 * @returns Action context carrying the requested start.
 */
function ctxWithStart(startDate = new Date('2024-01-15T12:00:00Z')): IActionContext {
  return { options: { startDate } } as unknown as IActionContext;
}

describe('DiscountShape helpers', () => {
  it('extractAccounts maps AccountID (path) + FormatAccountID (display)', () => {
    const body = {
      UserAccountsData: {
        UserAccounts: [{ NewAccountInfo: { AccountID: 'ACCT-1' }, FormatAccountID: '12-345-6' }],
      },
    };
    const args = accountsArgs(body);
    const accounts = extractAccounts(args);
    expect(accounts).toEqual([{ accountId: 'ACCT-1', displayNumber: '12-345-6' }]);
  });

  it('extractAccounts falls back to accountId when FormatAccountID is absent', () => {
    const body = { UserAccountsData: { UserAccounts: [{ NewAccountInfo: { AccountID: 'X-9' } }] } };
    const args = accountsArgs(body);
    const accounts = extractAccounts(args);
    expect(accounts[0]).toEqual({ accountId: 'X-9', displayNumber: 'X-9' });
  });

  it('extractAccounts returns empty list when the container is missing', () => {
    const args = accountsArgs({});
    const accounts = extractAccounts(args);
    expect(accounts).toEqual([]);
  });

  it('extractAccounts drops an account whose AccountID is absent', () => {
    const body = { UserAccountsData: { UserAccounts: [{ FormatAccountID: '12-345-6' }] } };
    const args = accountsArgs(body);
    const accounts = extractAccounts(args);
    expect(accounts).toEqual([]);
  });

  it('accountNumberOf returns the display number', () => {
    const number = accountNumberOf(ACCT);
    expect(number).toBe('12-345-6');
  });

  it('balanceExtract prefers AccountBalance', () => {
    const body = {
      AccountInfoAndBalance: { AccountBalance: 1234.5, AccountAvailableBalance: 1000 },
    };
    const balance = balanceExtract(body);
    expect(balance).toBe(1234.5);
  });

  it('balanceExtract falls back to available then 0', () => {
    const available = balanceExtract({ AccountInfoAndBalance: { AccountAvailableBalance: 42 } });
    const missing = balanceExtract({});
    expect(available).toBe(42);
    expect(missing).toBe(0);
  });

  it('customerUrl is the static Titan accounts endpoint', () => {
    const url = customerUrl();
    expect(url).toBe(
      'https://start.telebank.co.il/Titan/gatewayAPI/userAccountsData?FetchAccountsNickName=true&FirstTimeEntry=true',
    );
  });

  it('balanceUrl embeds the account path id', () => {
    const url = balanceUrl(ACCT);
    expect(url).toBe(
      'https://start.telebank.co.il/Titan/gatewayAPI/accountDetails/infoAndBalance/ACCT-1',
    );
  });
});

describe('DiscountShape transactions', () => {
  it.each(AMBIENT_ZONE_CASES)('renders the bank start day under %s', zone => {
    const ctx = ctxWithStart(new Date('2026-02-28T22:30:00.000Z'));
    const url = underZone(zone, (): string => txnsUrl(ACCT, false, ctx));
    expect(url).toContain('FromDate=20260301');
  });

  it('txnsUrl targets the full-history /Date endpoint with FromDate', () => {
    const ctx = ctxWithStart();
    const url = txnsUrl(ACCT, false, ctx);
    expect(url).toBe(
      'https://start.telebank.co.il/Titan/gatewayAPI/lastTransactions/transactions/ACCT-1/Date' +
        '?IsCategoryDescCode=True&IsTransactionDetails=True&IsEventNames=True' +
        '&IsFutureTransactionFlag=True&FromDate=20240115',
    );
  });

  it('txnsExtractPage returns raw OperationEntry rows and a terminal cursor', () => {
    const body = {
      CurrentAccountLastTransactions: {
        OperationEntry: [
          { OperationDate: '20240102', OperationAmount: -50 },
          { OperationDate: '20240103', OperationAmount: 120 },
        ],
      },
    };
    const ctx = ctxWithStart();
    const page = txnsExtractPage({ body, cursor: false, acct: ACCT, ctx });
    expect(page.items).toHaveLength(2);
    expect(page.nextCursor).toBe(false);
  });

  it('txnsExtractPage yields an empty page when the container is missing', () => {
    const ctx = ctxWithStart();
    const page = txnsExtractPage({ body: {}, cursor: false, acct: ACCT, ctx });
    expect(page.items).toEqual([]);
  });
});

describe('DISCOUNT_SHAPE wiring', () => {
  it('declares GET for all three Titan calls', () => {
    expect(DISCOUNT_SHAPE.customer.method).toBe('GET');
    expect(DISCOUNT_SHAPE.balance.method).toBe('GET');
    expect(DISCOUNT_SHAPE.transactions.method).toBe('GET');
  });

  it('carries the DiscountScrape step name', () => {
    expect(DISCOUNT_SHAPE.stepName).toBe('DiscountScrape');
  });

  it('checks every Titan answer and sends the Titan headers on every call', () => {
    expect(DISCOUNT_SHAPE.checkBody).toBe(checkTitanBody);
    expect(DISCOUNT_SHAPE.checkBodyByOperation?.txns).toBe(checkTitanTxnsBody);
    expect(DISCOUNT_SHAPE.checkBodyByOperation?.customer).toBeUndefined();
    expect(DISCOUNT_SHAPE.checkBodyByOperation?.balance).toBeUndefined();
    expect(DISCOUNT_SHAPE.customer.extraHeaders).toBe(titanHeaders);
    expect(DISCOUNT_SHAPE.balance.extraHeaders).toBe(titanHeaders);
    expect(DISCOUNT_SHAPE.transactions.extraHeaders).toBe(titanHeaders);
  });

  it('names an account to the headers by its Titan path id', () => {
    const accountId = DISCOUNT_SHAPE.callAccountIdOf?.(ACCT);
    expect(accountId).toBe('ACCT-1');
  });
});
