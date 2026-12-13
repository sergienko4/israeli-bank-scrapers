/**
 * Reporting for products a shape excludes at discovery (issue #550).
 *
 * <p>A shape may decline to walk a product it knows the transactions resolver
 * cannot serve — Pepper's non-`Ils` products are the motivating case. That is
 * the right call: attempting them aborts the whole scrape. But an exclusion is
 * a SILENT omission of money unless an operator can see it happened, so any
 * shape that filters must also declare `customer.countDiscovered`, and the
 * driver reports the delta here.
 *
 * <p>Shapes that declare no `countDiscovered` filter nothing and emit nothing,
 * which is why the other api-direct banks sharing this driver are unaffected.
 */

import type { Brand } from '../../Types/Brand.js';
import { errorNameOf } from '../../Types/ErrorUtils.js';
import type { IDriverCtx } from './ApiDirectScrapeTypes.js';
import type { IExtractAccountsArgs } from './IApiDirectScrapeShape.js';

/** Count of products a shape excluded at discovery — branded for Rule #15. */
type ExcludedProductCount = Brand<number, 'ExcludedProductCount'>;

/**
 * Log message reporting products a shape excluded at discovery.
 *
 * <p>Exported so specs assert the exact production string rather than
 * re-declaring it and drifting.
 */
const ACCOUNTS_FILTERED_LOG = 'api-direct-scrape.accounts.filtered';

/**
 * Log message reporting a FAILURE of the exclusion report itself.
 *
 * <p>Contained is not the same as hidden: swallowing the throw keeps a
 * healthy scrape alive, but a diagnostics channel that has stopped working
 * is itself an operational fact an operator has to be able to see.
 */
const EXCLUSION_REPORT_FAILED = 'api-direct-scrape.accounts.filtered.failed';

/** Counts describing one filtered discovery pass. */
interface IExclusionCounts {
  readonly discovered: number;
  readonly selected: number;
  readonly excluded: number;
}

/**
 * Emit the exclusion report line.
 * @param d - Driver context.
 * @param counts - Discovered / kept / excluded totals.
 * @returns How many products were excluded.
 */
function logExclusion<TAcct, TCursor>(
  d: IDriverCtx<TAcct, TCursor>,
  counts: IExclusionCounts,
): number {
  d.ctx.logger.info({ message: ACCOUNTS_FILTERED_LOG, ...counts });
  return counts.excluded;
}

/**
 * Emit the single warning that says reporting itself could not be done.
 *
 * <p>The emission is itself contained. A logger that cannot log is the one
 * failure that cannot be reported, and losing a warning is survivable where
 * losing an already-fetched scrape is not.
 * @param d - Driver context.
 * @param reason - Why the report could not be produced. Must be a string this
 * module composed itself — never text authored by a bank shape.
 * @returns Zero — nothing could be reported as excluded.
 */
function warnReportFailed<TAcct, TCursor>(
  d: IDriverCtx<TAcct, TCursor>,
  reason: string,
): ExcludedProductCount {
  try {
    d.ctx.logger.warn({ message: EXCLUSION_REPORT_FAILED, reason });
  } catch {
    // Nothing left to report with. Deliberately swallowed.
  }
  return 0 as ExcludedProductCount;
}

/**
 * Describe why a shape's discovered count cannot be believed.
 *
 * <p>`countDiscovered` is arbitrary bank-specific code. A count that is not
 * a whole number, or that is smaller than the number of accounts the
 * extractor actually kept, cannot describe a real discovery pass: the delta
 * would either be published as a measurement it is not (`excluded: NaN`) or
 * fall below zero and suppress the report entirely. Both are silent-omission
 * defects, so neither is allowed to reach the log.
 * @param discovered - What the shape's counter returned.
 * @param selected - How many accounts the extractor kept.
 * @returns The problem, or an empty string when the count is usable.
 */
function countProblem(discovered: number, selected: number): string {
  const isUsable = Number.isInteger(discovered);
  const got = String(discovered);
  const kept = String(selected);
  if (!isUsable) return `discovered is not a whole number: ${got}`;
  if (discovered < selected) return `discovered ${got} < selected ${kept}`;
  return '';
}

/**
 * Log the exclusion delta of a VALIDATED discovery pass.
 * @param d - Driver context.
 * @param discovered - How many products the payload declared.
 * @param selected - How many accounts the extractor kept.
 * @returns How many products were excluded.
 */
function logDelta<TAcct, TCursor>(
  d: IDriverCtx<TAcct, TCursor>,
  discovered: number,
  selected: number,
): ExcludedProductCount {
  const counts = { discovered, selected, excluded: discovered - selected };
  // Validated, so `excluded` can only be zero or positive. Reporting a clean
  // run would train operators to ignore the line.
  if (counts.excluded === 0) return 0 as ExcludedProductCount;
  return logExclusion(d, counts) as ExcludedProductCount;
}

/**
 * Run the shape's counter, contained, so a throw names the counter.
 *
 * <p>Attribution has to happen HERE. Everything else inside the report — the
 * exclusion line's own emission included — can fail for reasons no bank shape
 * caused, and a warning that blames `countDiscovered` for those would send an
 * operator to read blameless code. Only this call site knows the counter ran.
 * @param count - The shape's counter.
 * @param args - The bundle handed to the shape's extractor.
 * @returns The count, or the reason the counter could not produce one.
 */
function discover(
  count: (args: IExtractAccountsArgs) => number,
  args: IExtractAccountsArgs,
): number | string {
  try {
    return runCounter(count, args);
  } catch (error) {
    return failureReason('countDiscovered threw', error);
  }
}

/**
 * Run the shape's counter and accept only a number from it.
 *
 * <p>The counter is typed to return a number, but a cast over bank JSON can
 * hand back a string or an array. A string would be taken for a failure
 * reason and an array formatted into one, so either would carry text a bank
 * chose into the warning.
 * @param count - The shape's counter.
 * @param args - The bundle handed to the shape's extractor.
 * @returns The count, or why it cannot be used.
 */
function runCounter(
  count: (args: IExtractAccountsArgs) => number,
  args: IExtractAccountsArgs,
): number | string {
  const discovered: unknown = count(args);
  if (typeof discovered === 'number') return discovered;
  return 'countDiscovered returned no number';
}

/**
 * Name a caught throw by type, never by message (which may carry PII).
 *
 * <p>The thrower sets an error's `name` as freely as its message, so only a
 * known error class is named. Reading the name cannot throw either: an error
 * whose name getter throws another such error would otherwise escape both
 * catch blocks of this report.
 * @param prefix - What failed, as this module names it.
 * @param error - The caught value.
 * @returns The attribution string.
 */
function failureReason(prefix: string, error: unknown): string {
  const errorName = errorNameOf(error);
  return `${prefix} ${errorName}`;
}

/**
 * Validate the shape's count, then report the delta it describes.
 *
 * <p>A shape that declares no counter has nothing to report, so the clean
 * zero is answered before any bank-authored code runs.
 * @param d - Driver context.
 * @param args - The bundle handed to the shape's extractor.
 * @param selected - How many accounts the extractor kept.
 * @returns How many products were excluded.
 */
function reportChecked<TAcct, TCursor>(
  d: IDriverCtx<TAcct, TCursor>,
  args: IExtractAccountsArgs,
  selected: number,
): ExcludedProductCount {
  const count = d.shape.customer.countDiscovered;
  if (count === undefined) return 0 as ExcludedProductCount;
  const discovered = discover(count, args);
  return reportCount(d, discovered, selected);
}

/**
 * Report a completed discovery count, or the failure that replaced it.
 * @param d - Driver context.
 * @param discovered - The declared count, or why it could not be produced.
 * @param selected - How many accounts the extractor kept.
 * @returns How many products were excluded.
 */
function reportCount<TAcct, TCursor>(
  d: IDriverCtx<TAcct, TCursor>,
  discovered: number | string,
  selected: number,
): ExcludedProductCount {
  if (typeof discovered === 'string') return warnReportFailed(d, discovered);
  return validDelta(d, discovered, selected);
}

/**
 * Report a validated discovery count's exclusion delta.
 * @param d - Driver context.
 * @param discovered - The (believable) declared product count.
 * @param selected - How many accounts the extractor kept.
 * @returns How many products were excluded.
 */
function validDelta<TAcct, TCursor>(
  d: IDriverCtx<TAcct, TCursor>,
  discovered: number,
  selected: number,
): ExcludedProductCount {
  const problem = countProblem(discovered, selected);
  if (problem) return warnReportFailed(d, problem);
  return logDelta(d, discovered, selected);
}

/**
 * Report how many discovered products a shape's filter excluded.
 *
 * <p>TOTAL BY CONSTRUCTION — it reports, so it must never decide. A shape's
 * `countDiscovered` is arbitrary bank-specific code that can throw or return
 * a number that cannot be believed. Letting a throw escape would discard a
 * scrape that had already fetched real money, turning an observability
 * defect into data loss; believing a bad number would publish a lie or
 * silently drop the report. Both are contained here and re-surfaced through
 * the same {@link EXCLUSION_REPORT_FAILED} warning.
 *
 * <p>Only a non-zero exclusion is worth a line — reporting on every clean run
 * would train operators to ignore it. The report carries counts ONLY: account
 * ids, numbers and product categories never reach the log
 * (`logging-pii-guidlines.md`). That is why a failure is reported by TYPE and
 * never by message: an exception raised inside bank-authored code can carry
 * account data in its text, so copying it into a log payload would leak
 * through the diagnostics channel.
 *
 * @param d - Driver context.
 * @param args - The bundle handed to the shape's extractor.
 * @param selected - How many accounts the extractor kept.
 * @returns How many products were excluded; `0` if reporting itself failed.
 */
export default function reportExcludedProducts<TAcct, TCursor>(
  d: IDriverCtx<TAcct, TCursor>,
  args: IExtractAccountsArgs,
  selected: number,
): ExcludedProductCount {
  return containReport(d, () => reportChecked(d, args, selected));
}

/**
 * Run the report, containing anything the report itself throws.
 *
 * <p>The catch below is the LAST resort, and stays deliberately unattributed.
 * The counter is contained at its own call site, which is the only place that
 * can honestly name it; anything reaching here failed elsewhere in the report.
 * @param d - Driver context.
 * @param produce - The report to run.
 * @returns The report's count, or zero once the failure warning was emitted.
 */
function containReport<TAcct, TCursor>(
  d: IDriverCtx<TAcct, TCursor>,
  produce: () => ExcludedProductCount,
): ExcludedProductCount {
  try {
    return produce();
  } catch (error) {
    return failedReport(d, error);
  }
}

/**
 * Report a failure that happened outside the counter's own contained call.
 * @param d - Driver context.
 * @param error - The caught value.
 * @returns Zero, after the warning has been emitted.
 */
function failedReport<TAcct, TCursor>(
  d: IDriverCtx<TAcct, TCursor>,
  error: unknown,
): ExcludedProductCount {
  const reason = failureReason('exclusion report failed:', error);
  return warnReportFailed(d, reason);
}
