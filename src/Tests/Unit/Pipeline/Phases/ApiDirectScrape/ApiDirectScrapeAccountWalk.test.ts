/**
 * The account cap on the ApiDirectScrape walk.
 *
 * <p>Every account costs a balance call and a paginated transactions walk, so
 * the length of a list the bank sends decides how much work one run does. The
 * walk refuses a list over its cap before a single per-account call, rather
 * than walking part of it: a truncated list would publish a partial scrape as
 * if it were whole.
 */

import { ScraperErrorTypes } from '../../../../../Scrapers/Base/ErrorTypes.js';
import type { IApiMediator } from '../../../../../Scrapers/Pipeline/Mediator/Api/ApiMediator.js';
import { some } from '../../../../../Scrapers/Pipeline/Types/Option.js';
import type { IActionContext } from '../../../../../Scrapers/Pipeline/Types/PipelineContext.js';
import type { Procedure } from '../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { succeed } from '../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { assertHas, assertOk } from '../../../../Helpers/AssertProcedure.js';
import runScrapeAction from '../../../../Helpers/ScrapeAction.js';
import { makeMockContext } from '../../Infrastructure/MockFactories.js';
import { SYN_CASE } from './ApiDirectScrapeBankShapes.js';
import { makeRouterBus } from './ApiDirectScrapeRouterBus.js';

/** Accounts one run may walk, restated as the contract under test. */
const ACCOUNT_CAP = 100;

/**
 * One synthetic account per index.
 * @param count - How many accounts the bank lists.
 * @returns The account list.
 */
function accountsOf(count: number): readonly object[] {
  return Array.from({ length: count }, (_unused, index): object => ({
    id: `acct-${String(index)}`,
    num: `num-${String(index)}`,
  }));
}

/**
 * The same successful response, once per expected call.
 * @param body - Response body.
 * @param count - How many calls it answers.
 * @returns The response queue.
 */
function repeated(body: object, count: number): readonly Procedure<unknown>[] {
  return Array.from({ length: count }, (): Procedure<unknown> => succeed(body));
}

/**
 * A bank listing `count` accounts, each with a balance and one empty page.
 * @param count - How many accounts the bank lists.
 * @returns Mock mediator.
 */
function bankListing(count: number): IApiMediator {
  const accts = accountsOf(count);
  const balance = repeated({ balance: 1 }, count);
  const transactions = repeated({ items: [], nextCursor: false }, count);
  return makeRouterBus({ customer: [succeed({ accts })], balance, transactions });
}

/**
 * Run the synthetic scrape against a bus.
 * @param bus - Mock mediator.
 * @returns The scrape procedure.
 */
function scrapeWith(bus: IApiMediator): Promise<Procedure<IActionContext>> {
  const scrape = runScrapeAction(SYN_CASE.shape);
  const ctx = makeMockContext({ apiMediator: some(bus) });
  return scrape(ctx);
}

describe('the account cap', () => {
  it('walks a list exactly at the cap', async () => {
    const bus = bankListing(ACCOUNT_CAP);
    const result = await scrapeWith(bus);
    assertOk(result);
    const scrape = result.value.scrape;
    assertHas(scrape);
    expect(scrape.value.accounts).toHaveLength(ACCOUNT_CAP);
  });

  it('refuses a list one over the cap before any per-account call', async () => {
    const bus = bankListing(ACCOUNT_CAP + 1);
    const result = await scrapeWith(bus);
    const errorMessage = `accounts cap ${String(ACCOUNT_CAP)} exceeded`;
    expect(result).toMatchObject({ success: false, errorType: ScraperErrorTypes.Generic });
    expect(result).toMatchObject({ errorMessage });
    expect(bus.apiQuery).toHaveBeenCalledTimes(1);
  });
});
