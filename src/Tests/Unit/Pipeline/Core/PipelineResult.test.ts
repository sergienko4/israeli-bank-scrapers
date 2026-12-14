/**
 * The public result is assembled from the scrape state once the scrape
 * phase's last stage has run, and every account keeps the balance on its own
 * record: a bank list that repeats an account number must not hand one
 * record's balance to another.
 */

import toResult from '../../../../Scrapers/Pipeline/Core/PipelineResult.js';
import { buildApiDirectScrapePhase } from '../../../../Scrapers/Pipeline/Phases/ApiDirectScrape/ApiDirectScrapePhase.js';
import type { IApiDirectScrapeShape } from '../../../../Scrapers/Pipeline/Phases/ApiDirectScrape/IApiDirectScrapeShape.js';
import { some } from '../../../../Scrapers/Pipeline/Types/Option.js';
import type { ITransactionsAccount } from '../../../../Transactions.js';
import { makeMockContext } from '../Infrastructure/MockFactories.js';

/** The scrape phase's last stage never calls the shape, so a stub shape is enough. */
const PHASE = buildApiDirectScrapePhase({} as IApiDirectScrapeShape<unknown, unknown>);

/** A returned account's balance, or `'none'` when its record has none. */
type ReturnedBalance = number | 'none';

/**
 * Run the scrape phase's last stage over the accounts, then assemble the
 * public result, as a finished execution does.
 * @param accounts - Accounts the scrape produced.
 * @returns The accounts the caller receives.
 */
async function finishedAccounts(
  accounts: readonly ITransactionsAccount[],
): Promise<readonly ITransactionsAccount[]> {
  const ctx = makeMockContext({ scrape: some({ accounts }) });
  const finished = await PHASE.final(ctx, ctx);
  const result = toResult(finished);
  if (!result.success) throw new TypeError('the scrape phase did not finish');
  return result.accounts ?? [];
}

/**
 * The balance on each account the caller receives.
 * @param accounts - Accounts the scrape produced.
 * @returns One balance per returned account, in order.
 */
async function finishedBalances(
  accounts: readonly ITransactionsAccount[],
): Promise<readonly ReturnedBalance[]> {
  const returned = await finishedAccounts(accounts);
  return returned.map((account): ReturnedBalance => account.balance ?? 'none');
}

describe('toResult/account balances', () => {
  it('keeps each balance when two accounts share a number', async () => {
    const balances = await finishedBalances([
      { accountNumber: '1234', balance: 10, txns: [] },
      { accountNumber: '1234', balance: 20, txns: [] },
    ]);
    expect(balances).toEqual([10, 20]);
  });

  it('leaves a missing balance missing when another account with its number has one', async () => {
    const balances = await finishedBalances([
      { accountNumber: '1234', txns: [] },
      { accountNumber: '1234', balance: 20, txns: [] },
    ]);
    expect(balances).toEqual(['none', 20]);
  });

  it('returns accounts with unique numbers exactly as scraped', async () => {
    const scraped = [
      { accountNumber: 'A1', balance: 150, txns: [] },
      { accountNumber: 'A2', balance: 0, txns: [] },
      { accountNumber: 'A3', txns: [] },
    ];
    const returned = await finishedAccounts(scraped);
    expect(returned).toEqual(scraped);
  });
});
