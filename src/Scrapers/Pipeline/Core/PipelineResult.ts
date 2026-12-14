/**
 * Pipeline result extraction — converts pipeline context
 * to the public IScraperScrapingResult shape.
 *
 * Every account is returned with the balance on its own record, so two
 * accounts that share a number keep their own balances, and an account
 * with no balance keeps none.
 */

import type { IScraperScrapingResult } from '../../Base/Interface.js';
import type { IPipelineContext } from '../Types/PipelineContext.js';
import type { Procedure } from '../Types/Procedure.js';
import { toLegacy } from '../Types/Procedure.js';

/**
 * Extract the scraped accounts, each with its own balance.
 * @param ctx - The pipeline context.
 * @returns Array of transaction accounts, empty if no scrape.
 */
function extractAccounts(ctx: IPipelineContext): IScraperScrapingResult['accounts'] {
  if (!ctx.scrape.has) return [];
  return [...ctx.scrape.value.accounts];
}

/**
 * Read the durable re-login token the API-direct login chain minted.
 * Surfaced through the public `result.persistentOtpToken`.
 * @param ctx - Pipeline context.
 * @returns The token, or an empty string when the login minted none.
 */
function extractPersistentOtpToken(ctx: IPipelineContext): string {
  if (ctx.durableAuth.has) return ctx.durableAuth.value.persistentOtpToken;
  return '';
}

/**
 * Extract scrape results from a successful pipeline context.
 * @param ctx - The final pipeline context after all phases.
 * @returns Result with accounts and OTP token.
 */
function extractSuccess(ctx: IPipelineContext): IScraperScrapingResult {
  const base: IScraperScrapingResult = {
    success: true,
    accounts: extractAccounts(ctx),
  };
  const durable = extractPersistentOtpToken(ctx);
  if (durable.length > 0) base.persistentOtpToken = durable;
  return base;
}

/**
 * Convert a pipeline Procedure result to the public result shape.
 * @param result - The pipeline Procedure result.
 * @returns IScraperScrapingResult.
 */
function toResult(result: Procedure<IPipelineContext>): IScraperScrapingResult {
  if (result.success) return extractSuccess(result.value);
  return toLegacy(result);
}

export default toResult;
