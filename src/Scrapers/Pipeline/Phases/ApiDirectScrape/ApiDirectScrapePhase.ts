/**
 * ApiDirectScrape phase — post-login data fetch via the configured
 * IApiDirectScrapeShape. The phase is a thin orchestration wrapper:
 * the real work (customer → per-account balance + paginated txns,
 * row mapping, context merge) lives in ApiDirectScrapeActions so
 * the per-file LOC ceiling is respected.
 *
 * Zero bank-name coupling per Rule #11. The bank's SHAPE config
 * is supplied by the PipelineBuilder via withApiDirect(CALL, SHAPE),
 * which wires this phase in after the API-direct login phase. A failed
 * scrape is never retried here, so real API calls are not re-invoked.
 */

import logForensicAudit from '../../Mediator/Scrape/ForensicAuditAction.js';
import type {
  IActionContext,
  IPipelineContext,
  IScrapeState,
} from '../../Types/PipelineContext.js';
import type { Procedure } from '../../Types/Procedure.js';
import { isOk, succeed } from '../../Types/Procedure.js';
import BasePhase from '../Base/BasePhase.js';
import buildGenericApiDirectScrape from './ApiDirectScrapeActions.js';
import type { ApiDirectScrapeFn } from './ApiDirectScrapeTypes.js';
import type {
  IApiDirectScrapeGuardSummary,
  IApiDirectScrapeShape,
} from './IApiDirectScrapeShape.js';
import withZeroAccountsFloor from './ZeroAccountsGuard.js';

export type { ApiDirectScrapeFn, ApiDirectScrapeResult } from './ApiDirectScrapeTypes.js';

/** Result-guard fn — a shape may convert a degraded scrape into a failure. */
type ResultGuardFn = (summary: IApiDirectScrapeGuardSummary) => Procedure<void>;

/** ApiDirectScrape phase — BasePhase bound to a shape literal. */
class ApiDirectScrapePhase extends BasePhase {
  public readonly name = 'api-direct-scrape' as const;
  private readonly _scrapeFn: ApiDirectScrapeFn;
  private readonly _resultGuard?: ResultGuardFn;

  /**
   * Create the phase bound to a bank's shape literal.
   * @param scrapeFn - Bound scrape function from the API-direct scrape driver.
   * @param resultGuard - Optional fail-closed guard run in POST.
   */
  constructor(scrapeFn: ApiDirectScrapeFn, resultGuard?: ResultGuardFn) {
    super();
    this._scrapeFn = scrapeFn;
    this._resultGuard = resultGuard;
  }

  /** @inheritdoc */
  public async action(
    _ctx: IActionContext,
    input: IActionContext,
  ): Promise<Procedure<IActionContext>> {
    return this._scrapeFn(input);
  }

  /**
   * POST stage — emit the forensic-audit summary so the per-account
   * txn-count line lands in `pipeline.log` for every api-direct
   * scrape, then run the shape's optional fail-closed {@link ResultGuardFn}.
   * Observability + guard only: no state mutation. When the shape
   * supplies no guard the stage always succeeds; when it does, a
   * degraded/empty scrape is converted into a loud typed failure
   * (e.g. PayBox zero-txns from a degraded warm session) instead of
   * a silent empty result. Required because `pipeline.log` is the
   * primary post-run debug surface; without this line, root-causing
   * bank issues forces a re-run of the live E2E (SMS OTP, minutes of
   * wall time).
   * @param _ctx - Unused incoming context.
   * @param input - Pipeline context after the scrape action.
   * @returns Input unchanged on success, or the guard's typed failure.
   */
  public post(
    _ctx: IPipelineContext,
    input: IPipelineContext,
  ): Promise<Procedure<IPipelineContext>> {
    input.logger.debug({ phase: this.name, message: 'api-direct-scrape.post' });
    if (input.scrape.has) logForensicAudit(input);
    const outcome = runResultGuard(input, this._resultGuard);
    return Promise.resolve(outcome);
  }

  /**
   * FINAL stage — log it and hand the context on unchanged. Each account
   * already carries the balance the scrape put on its own record.
   *
   * @param _ctx - Unused incoming context.
   * @param input - Pipeline context after .post.
   * @returns Input unchanged.
   */
  public final(
    _ctx: IPipelineContext,
    input: IPipelineContext,
  ): Promise<Procedure<IPipelineContext>> {
    input.logger.debug({ phase: this.name, message: 'api-direct-scrape.final' });
    return this.passThrough(input);
  }
}

/**
 * Run the optional shape result-guard against the post-scrape context.
 * Converts a degraded/empty scrape into a loud typed failure when the
 * guard says so; otherwise passes the context through unchanged.
 * Hoisted so `this` is not implicated (class-methods-use-this).
 *
 * @param input - Pipeline context after the scrape action.
 * @param guard - Optional shape-supplied result guard.
 * @returns Guard failure, or the input wrapped in success.
 */
function runResultGuard(
  input: IPipelineContext,
  guard?: ResultGuardFn,
): Procedure<IPipelineContext> {
  if (guard === undefined || !input.scrape.has) return succeed(input);
  const summary = summarizeScrapeForGuard(input.scrape.value);
  const verdict = guard(summary);
  if (!isOk(verdict)) return verdict;
  return succeed(input);
}

/**
 * Fold the scrape slice into the PII-free summary a shape inspects:
 * account count, total transactions, and whether any account's balance
 * fetch fell back (the degraded-warm-session signal).
 *
 * @param scrape - Scrape state committed by the action.
 * @returns Summary consumed by a shape's resultGuard.
 */
function summarizeScrapeForGuard(scrape: IScrapeState): IApiDirectScrapeGuardSummary {
  const accountCount = scrape.accounts.length;
  const totalTxns = scrape.accounts.reduce((n, a) => n + a.txns.length, 0);
  const hasDegraded = scrape.balanceDegraded ?? false;
  const observed = scrape.observedCaveats;
  const evidence = observed === undefined ? {} : { observedCaveats: observed };
  return { accountCount, totalTxns, balanceDegraded: hasDegraded, ...evidence };
}

/**
 * Build an ApiDirectScrape BasePhase bound to a shape literal.
 * Used by PipelineBuilder.withApiDirect(call, shape) to wire the phase
 * into the chain.
 *
 * @param shape - Bank-supplied shape declaration (data only).
 * @returns BasePhase instance with name 'api-direct-scrape'.
 */
function buildApiDirectScrapePhase<TAcct, TCursor>(
  shape: IApiDirectScrapeShape<TAcct, TCursor>,
): BasePhase {
  const fn = buildGenericApiDirectScrape(shape);
  const guard = withZeroAccountsFloor(shape.resultGuard);
  return Reflect.construct(ApiDirectScrapePhase, [fn, guard]);
}

export { buildApiDirectScrapePhase };
