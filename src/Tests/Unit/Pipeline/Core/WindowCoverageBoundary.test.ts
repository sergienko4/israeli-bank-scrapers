/**
 * The window verdict must survive the trip from scrape state to the public
 * result — the seam issue #553 reports as broken.
 *
 * <p>`toResult` is the only place a Pipeline account becomes something a
 * caller can hold. A rebuild there that forgets a field loses it silently: the
 * result still type-checks, still reports `success: true`, and still carries
 * the transactions, so nothing above notices. This case pins the field
 * through that seam.
 */

import toResult from '../../../../Scrapers/Pipeline/Core/PipelineResult.js';
import { some } from '../../../../Scrapers/Pipeline/Types/Option.js';
import type { IPipelineContext } from '../../../../Scrapers/Pipeline/Types/PipelineContext.js';
import { succeed } from '../../../../Scrapers/Pipeline/Types/Procedure.js';
import type { IWindowCoverage } from '../../../../WindowCoverage.js';
import { makeMockContext } from '../Infrastructure/MockFactories.js';

/** A verdict distinctive enough that a stale or fabricated one is visible. */
const VERDICT: IWindowCoverage = {
  status: 'unproven',
  reason: 'backfillCeilingReached',
  requestedStart: '2026-01-01T00:00:00.000Z',
  oldest: '2026-02-14',
  gapDays: 44,
};

/**
 * A context whose scrape slot holds one audited account.
 * @returns Pipeline context ready for {@link toResult}.
 */
function auditedContext(): IPipelineContext {
  const account = { accountNumber: 'A1', txns: [], windowCoverage: VERDICT };
  return { ...makeMockContext(), scrape: some({ accounts: [account] }) };
}

/**
 * Read the verdict off the first account of a public result.
 *
 * Answers `'absent'` rather than nothing when the field did not survive, so a
 * lost verdict fails the assertion with the reason spelled out.
 *
 * @returns The verdict the caller would receive, or `'absent'`.
 */
function verdictFromResult(): IWindowCoverage | 'absent' {
  const ctx = auditedContext();
  const proc = succeed(ctx);
  const result = toResult(proc);
  const accounts = result.success ? (result.accounts ?? []) : [];
  const carriers = accounts.filter((a): boolean => 'windowCoverage' in a);
  const verdicts = carriers.map((a): IWindowCoverage | 'absent' => a.windowCoverage ?? 'absent');
  return verdicts.length > 0 ? verdicts[0] : 'absent';
}

describe('toResult/window verdict', () => {
  it('hands the caller the verdict the scrape produced', () => {
    const verdict = verdictFromResult();
    expect(verdict).toEqual(VERDICT);
  });
});
