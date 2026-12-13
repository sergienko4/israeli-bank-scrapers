/**
 * Generic cursor pagination helper — transport-agnostic.
 * Works for REST cursor, GraphQL cursor, page-number, offset — any cursor shape.
 * Zero bank-name coupling; driven by caller-supplied fetchPage + stop predicate.
 */

import { getDebug } from '../../Logging/Debug.js';
import type { Procedure } from '../../Types/Procedure.js';
import { isOk, succeed } from '../../Types/Procedure.js';

const LOG = getDebug(import.meta.url);

/**
 * Hard ceiling on pages per walk — a runaway backstop, not a budget.
 *
 * A shape derives its own cursor from the rows it just received, so a provider
 * that ignores the bound and re-serves the same page would otherwise walk for
 * ever. The cursor-repeat halt catches that exact case; this ceiling catches
 * the ones that creep — a cursor that moves by a day against an account whose
 * history outruns the window.
 *
 * Sized so it cannot fire on legitimate work, because hitting it truncates in
 * whichever direction the shape walks. Month-chunked shapes (Yahav, Max) walk
 * **oldest-first**, so a ceiling reached mid-walk drops the most RECENT months
 * — and the window guardrails would not see it, since they assert the old end
 * of the range against `startDate`. At 300 a month-chunked walk covers 25
 * years, well beyond any Israeli bank's retention, while a genuine infinite
 * loop still terminates.
 */
const MAX_PAGES = 300;

/**
 * Most rows one walk may hold and still ask for another page.
 *
 * The page ceiling bounds how many requests a walk makes, not what each page
 * carries, so a provider serving oversized pages could otherwise grow the held
 * rows without limit. Past this many the walk halts the way it does at the page
 * ceiling: it keeps what it holds and reports `rowCeiling`, which the coverage
 * audit counts as loss. It is checked only while another page is on offer, so a
 * walk whose final page crosses the line still completes. The cap applies per
 * walk, and the backfill loop runs a bounded number of walks per account.
 */
const MAX_PAGINATED_ROWS = 100_000;

/** A single page plus its next cursor and optional explicit terminal evidence. */
interface IPage<TItem, TCursor> {
  readonly items: readonly TItem[];
  readonly nextCursor: TCursor | false;
  /** Overrides inferred exhaustion when a shape ended the walk locally. */
  readonly termination?: PaginationTermination;
}

/**
 * How a paginated walk ended.
 *
 * Deliberately a *pagination* fact and nothing more. `exhausted` is the
 * historical name for normal completion without a detected halt: it may mean
 * the provider returned no cursor, or that a finite local month plan completed.
 * It is not proof about provider retention. Callers that care about data
 * completeness map these codes to their own vocabulary.
 */
type PaginationTermination =
  'exhausted' | 'cursorRepeat' | 'pageCeiling' | 'rowCeiling' | 'predicateStop';

/** Everything one paginated walk produced: the rows, and how it ended. */
interface IPaginatedWalk<TItem> {
  readonly items: readonly TItem[];
  readonly termination: PaginationTermination;
}

/** Halt codes that carry a log line, and the line each one emits. */
const HALT_MESSAGE = Object.freeze({
  cursorRepeat: 'cursor repeated — the walk stopped making progress',
  pageCeiling: `page ceiling ${String(MAX_PAGES)} reached`,
  rowCeiling: `row ceiling ${String(MAX_PAGINATED_ROWS)} exceeded`,
});

/** A termination that ends the walk abnormally, mid-cursor. */
type HaltCode = keyof typeof HALT_MESSAGE;

/** Arguments for fetchPaginated — callers supply the page fetcher and stop predicate. */
interface IFetchPaginatedArgs<TItem, TCursor> {
  readonly fetchPage: (cursor: TCursor | false) => Promise<Procedure<IPage<TItem, TCursor>>>;
  /**
   * Caller-supplied halt rule. A failure is propagated unchanged, before the
   * next page is fetched, so a shape callback that throws and the guard that
   * converts it cannot be hidden by the paginator.
   */
  readonly stop: (acc: readonly TItem[]) => Procedure<boolean>;
  /**
   * Which of a fetched page's rows join the walk. Defaults to all of them.
   *
   * A shape whose cursor re-asks a boundary inclusively — the only way to
   * recover rows a row-count cap withheld mid-day — receives rows it already
   * holds, and declares a merge that keeps only the fresh ones. The walk
   * appends whatever it returns, so `held` is the live accumulator: read it
   * during the call, never keep it, and never return it.
   */
  readonly merge?: (held: readonly TItem[], incoming: readonly TItem[]) => readonly TItem[];
}

/** Internal recursion state — carries the accumulator, cursor and pages spent. */
interface IPaginationState<TItem, TCursor> {
  /** Rows kept so far, appended in place rather than copied per page. */
  readonly acc: TItem[];
  readonly cursor: TCursor | false;
  readonly page: number;
  /** Serialized cursors this walk has already handed back. */
  readonly seen: ReadonlySet<string>;
  readonly termination?: PaginationTermination;
}

/**
 * Default page merge — every row the page carried joins the walk.
 *
 * Exported so a caller that must supply a merge unconditionally can name this
 * one rather than reimplement it.
 *
 * @param _held - Rows already accumulated; not consulted.
 * @param incoming - Rows the new page carried.
 * @returns Every row of the page, in walk order.
 */
export function keepEveryRow<TItem>(
  _held: readonly TItem[],
  incoming: readonly TItem[],
): readonly TItem[] {
  return incoming;
}

/**
 * Append the rows of a page that the merge keeps, in place.
 *
 * Bounded by the count read before the first push: spreading a page into one
 * `push` call overflows the stack on a large page, and walking a merge result
 * that aliases the accumulator would never end.
 *
 * @param args - Caller-supplied merge, if any.
 * @param acc - The walk's accumulator, extended in place.
 * @param incoming - Rows the new page carried.
 * @returns The same accumulator, now holding the kept rows too.
 */
function appendKept<TItem, TCursor>(
  args: IFetchPaginatedArgs<TItem, TCursor>,
  acc: TItem[],
  incoming: readonly TItem[],
): TItem[] {
  const kept = (args.merge ?? keepEveryRow)(acc, incoming);
  const count = kept.length;
  for (let index = 0; index < count; index += 1) acc.push(kept[index]);
  return acc;
}

/**
 * Merge a fetched page into the accumulator, producing the next recursion state.
 * @param args - Caller-supplied fetchPage, stop predicate and optional merge.
 * @param state - Current recursion state.
 * @param page - The freshly fetched page.
 * @returns The next state to hand to the recursive call.
 */
function advance<TItem, TCursor>(
  args: IFetchPaginatedArgs<TItem, TCursor>,
  state: IPaginationState<TItem, TCursor>,
  page: IPage<TItem, TCursor>,
): IPaginationState<TItem, TCursor> {
  const acc = appendKept(args, state.acc, page.items);
  const termination = page.nextCursor === false ? page.termination : undefined;
  const seen = nextSeen(state.seen, page.nextCursor);
  return { acc, cursor: page.nextCursor, page: state.page + 1, seen, termination };
}

/**
 * Add a page's cursor to the walk's seen set.
 * @param seen - Cursors already handed back.
 * @param cursor - Cursor the new page handed back, or false at exhaustion.
 * @returns The updated seen set.
 */
function nextSeen(seen: ReadonlySet<string>, cursor: unknown): ReadonlySet<string> {
  if (cursor === false) return seen;
  return new Set([...seen, JSON.stringify(cursor)]);
}

/**
 * Whether the walk handed back a cursor it already used.
 *
 * The seed cursor is `false`, meaning "none yet" rather than a value, so it can
 * never count as a repeat.
 *
 * @param next - Cursor the new page handed back.
 * @param seen - Cursors already handed back by this walk.
 * @returns True when the cursor was seen before.
 */
function isCursorRepeat(next: unknown, seen: ReadonlySet<string>): boolean {
  if (next === false) return false;
  const key = JSON.stringify(next);
  return seen.has(key);
}

/**
 * Which abnormal halt applies, if any.
 * @param next - State the fetched page produced.
 * @param state - State the request was issued under.
 * @returns The halt code, or false to keep walking.
 */
function haltCode<TItem, TCursor>(
  next: IPaginationState<TItem, TCursor>,
  state: IPaginationState<TItem, TCursor>,
): HaltCode | false {
  if (isCursorRepeat(next.cursor, state.seen)) return 'cursorRepeat';
  if (next.page >= MAX_PAGES) return 'pageCeiling';
  if (next.acc.length > MAX_PAGINATED_ROWS) return 'rowCeiling';
  return false;
}

/**
 * Close the walk, naming how it ended.
 * @param items - Rows gathered.
 * @param termination - How the walk ended.
 * @returns The completed walk.
 */
function walked<TItem>(
  items: readonly TItem[],
  termination: PaginationTermination,
): Procedure<IPaginatedWalk<TItem>> {
  return succeed({ items, termination });
}

/**
 * Stop the walk and say so. Counts and the reason only — never row content.
 * @param acc - Rows gathered before the halt.
 * @param code - Which abnormal halt fired.
 * @returns The rows gathered so far, carrying the halt.
 */
function halt<TItem>(acc: readonly TItem[], code: HaltCode): Procedure<IPaginatedWalk<TItem>> {
  const message = `pagination halted: ${HALT_MESSAGE[code]} (rows=${String(acc.length)})`;
  LOG.warn({ message });
  return walked(acc, code);
}

/**
 * Fetch the next page and fold it into the walk state.
 * @param args - Caller-supplied fetchPage + merge.
 * @param state - Current walk state.
 * @returns The advanced state, or the propagated fail.
 */
async function advanceOnce<TItem, TCursor>(
  args: IFetchPaginatedArgs<TItem, TCursor>,
  state: IPaginationState<TItem, TCursor>,
): Promise<Procedure<IPaginationState<TItem, TCursor>>> {
  const pageResult = await args.fetchPage(state.cursor);
  if (!isOk(pageResult)) return pageResult;
  const advanced = advance(args, state, pageResult.value);
  return succeed(advanced);
}

/**
 * The walk's final answer for this page, or false when it may take another.
 * @param next - State the fetched page produced.
 * @param state - State the request was issued under.
 * @returns The rows to return, or false to keep walking.
 */
function terminalOf<TItem, TCursor>(
  next: IPaginationState<TItem, TCursor>,
  state: IPaginationState<TItem, TCursor>,
): Procedure<IPaginatedWalk<TItem>> | false {
  if (next.cursor === false) return walked(next.acc, next.termination ?? 'exhausted');
  const code = haltCode(next, state);
  return code === false ? false : halt(next.acc, code);
}

/**
 * Check the caller's stop predicate before the next page is fetched.
 *
 * <p>A stop predicate firing is its own termination, never `exhausted`: the
 * caller's own rule ended the walk, and the provider may well have had more.
 *
 * @param args - Caller-supplied stop predicate.
 * @param state - Current recursion state (accumulator + cursor).
 * @returns The walk when the predicate stops, else true to fetch the next page.
 */
function stopBeforeFetch<TItem, TCursor>(
  args: IFetchPaginatedArgs<TItem, TCursor>,
  state: IPaginationState<TItem, TCursor>,
): Procedure<IPaginatedWalk<TItem>> | true {
  const stop = args.stop(state.acc);
  if (!isOk(stop)) return stop;
  if (!stop.value) return true;
  return walked(state.acc, 'predicateStop');
}

/**
 * Recurse onto a fetched page unless it terminated the walk.
 * @param args - Caller-supplied fetchPage + stop predicate.
 * @param state - State the page was fetched under.
 * @param next - State the fetched page produced.
 * @returns The walk when the page terminated it, else the next page's walk.
 */
async function continueWalk<TItem, TCursor>(
  args: IFetchPaginatedArgs<TItem, TCursor>,
  state: IPaginationState<TItem, TCursor>,
  next: IPaginationState<TItem, TCursor>,
): Promise<Procedure<IPaginatedWalk<TItem>>> {
  const terminal = terminalOf(next, state);
  return terminal === false ? paginateStep(args, next) : terminal;
}

/**
 * Recursive pagination step — fetches one page, merges, recurses or stops.
 *
 * <p>A stop predicate firing is its own termination, never `exhausted`: the
 * caller's own rule ended the walk, and the provider may well have had more.
 *
 * @param args - Caller-supplied fetchPage + stop predicate.
 * @param state - Current recursion state (accumulator + cursor).
 * @returns Procedure carrying the walk, or the propagated fail.
 */
async function paginateStep<TItem, TCursor>(
  args: IFetchPaginatedArgs<TItem, TCursor>,
  state: IPaginationState<TItem, TCursor>,
): Promise<Procedure<IPaginatedWalk<TItem>>> {
  const stopped = stopBeforeFetch(args, state);
  if (stopped !== true) return stopped;
  const stepped = await advanceOnce(args, state);
  if (!isOk(stepped)) return stepped;
  return continueWalk(args, state, stepped.value);
}

/**
 * Build the seed state for one walk.
 * @returns Empty accumulator, no cursor and an empty seen set.
 */
function initialState<TItem, TCursor>(): IPaginationState<TItem, TCursor> {
  return { acc: [], cursor: false, page: 0, seen: new Set<string>() };
}

/**
 * Accumulate items across pages until stop predicate fires or cursor exhausts.
 * @param args - Caller-supplied fetchPage (cursor → Procedure<Page>) + stop predicate.
 * @returns Procedure carrying the walk and how it ended, or the first propagated fail.
 */
async function fetchPaginated<TItem, TCursor>(
  args: IFetchPaginatedArgs<TItem, TCursor>,
): Promise<Procedure<IPaginatedWalk<TItem>>> {
  const initial = initialState<TItem, TCursor>();
  return paginateStep(args, initial);
}

export type { IPage, IPaginatedWalk, PaginationTermination };
export { fetchPaginated };
