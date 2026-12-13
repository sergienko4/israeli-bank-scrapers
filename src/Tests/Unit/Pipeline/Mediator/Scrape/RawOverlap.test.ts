/**
 * Overlap collapse — removing only the rows a second request re-served.
 *
 * The distinction that matters here is multiset versus set. Two genuinely
 * distinct purchases can serialize identically (same day, same merchant, same
 * amount), and a set difference would delete one of them. These cases pin that
 * behaviour, because the loss would be silent and indistinguishable from the
 * truncation the backfill exists to fix.
 */

import { buildOverlapMerge } from '../../../../../Scrapers/Pipeline/Mediator/Scrape/OverlapMerge.js';
import {
  type OverlapCollapse,
  trackOverlap,
} from '../../../../../Scrapers/Pipeline/Mediator/Scrape/RawOverlap.js';
import {
  fetchPaginated,
  type IPage,
} from '../../../../../Scrapers/Pipeline/Strategy/Fetch/Pagination.js';
import { isOk, type Procedure, succeed } from '../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { type IReadCounter, readCountingRow } from './ReadCountingRow.js';

/**
 * One synthetic raw row.
 * @param date - Row date.
 * @param amount - Row amount.
 * @returns A raw row as a shape would extract it.
 */
function row(date: string, amount: number): object {
  return { date, amount, description: 'DEMO' };
}

const LABEL = 'demoBank/txns';

/**
 * Collapse one reply against rows already held, as the first call of a walk.
 * @param collected - Rows already held.
 * @param incoming - Rows the newest reply returned.
 * @returns The fresh rows plus how many were re-served.
 */
function collapseOnce(
  collected: readonly object[],
  incoming: readonly object[],
): ReturnType<OverlapCollapse> {
  const collapse = trackOverlap(LABEL);
  return collapse(collected, incoming);
}

describe('trackOverlap/re-served rows', () => {
  it('drops rows the earlier request already delivered', () => {
    const collected = [row('2026-04-01', 10), row('2026-04-02', 20)];
    const incoming = [row('2026-04-02', 20), row('2026-03-30', 30)];
    const result = collapseOnce(collected, incoming);
    expect(result.dropped).toBe(1);
    expect(result.kept).toEqual([row('2026-03-30', 30)]);
  });

  it('keeps everything when the windows did not overlap', () => {
    const collected = [row('2026-04-01', 10)];
    const incoming = [row('2026-03-30', 30), row('2026-03-29', 40)];
    const result = collapseOnce(collected, incoming);
    expect(result.dropped).toBe(0);
    expect(result.kept).toHaveLength(2);
  });

  it('recognises a re-served row whose fields arrived in a different order', () => {
    // Identity is the row's data, not its serialization. A provider is free to
    // emit the same row's keys in a different order between two replies, and
    // insertion-order serialization would then read it as fresh and hand the
    // caller the same transaction twice.
    const collected = [{ date: '2026-04-02', amount: 20, description: 'DEMO' }];
    const incoming = [{ description: 'DEMO', amount: 20, date: '2026-04-02' }];
    const result = collapseOnce(collected, incoming);
    expect(result.dropped).toBe(1);
    expect(result.kept).toEqual([]);
  });

  it('looks past field order in nested objects too', () => {
    const collected = [{ id: 1, meta: { a: 'x', b: 'y' } }];
    const incoming = [{ meta: { b: 'y', a: 'x' }, id: 1 }];
    const result = collapseOnce(collected, incoming);
    expect(result.dropped).toBe(1);
  });

  it('keeps everything when nothing has been collected yet', () => {
    const incoming = [row('2026-04-01', 10)];
    const result = collapseOnce([], incoming);
    expect(result.kept).toHaveLength(1);
  });
});

describe('trackOverlap/identical but distinct rows', () => {
  it('keeps a second identical row when the provider sent two', () => {
    // Two identical coffees on one day. A set difference would lose one.
    const collected = [row('2026-04-01', 10)];
    const incoming = [row('2026-04-01', 10), row('2026-04-01', 10)];
    const result = collapseOnce(collected, incoming);
    expect(result.dropped).toBe(1);
    expect(result.kept).toHaveLength(1);
  });

  it('cancels copy for copy when both sides hold duplicates', () => {
    const collected = [row('2026-04-01', 10), row('2026-04-01', 10)];
    const incoming = [row('2026-04-01', 10), row('2026-04-01', 10)];
    const result = collapseOnce(collected, incoming);
    expect(result.dropped).toBe(2);
    expect(result.kept).toHaveLength(0);
  });

  it('does not spend an allowance twice across different rows', () => {
    const collected = [row('2026-04-01', 10)];
    const incoming = [row('2026-04-01', 10), row('2026-04-01', 11)];
    const result = collapseOnce(collected, incoming);
    expect(result.kept).toEqual([row('2026-04-01', 11)]);
  });
});

describe('trackOverlap/row identity', () => {
  it('treats rows differing in any field as distinct', () => {
    const collected = [{ id: 1, note: 'a' }];
    const incoming = [{ id: 1, note: 'b' }];
    const result = collapseOnce(collected, incoming);
    expect(result.dropped).toBe(0);
  });

  it('handles an empty incoming page without error', () => {
    const result = collapseOnce([row('2026-04-01', 10)], []);
    expect(result.kept).toHaveLength(0);
    expect(result.dropped).toBe(0);
  });
});

describe('buildOverlapMerge/across replies', () => {
  it('lets a held row absorb its re-served copy on every reply, not just the first', () => {
    const merge = buildOverlapMerge(LABEL);
    const held = [row('2026-04-01', 10)];
    const first = merge(held, [row('2026-04-01', 10)]);
    const second = merge(held, [row('2026-04-01', 10)]);
    expect([first, second]).toEqual([[], []]);
  });

  it('lets a row kept from one reply absorb its copy on the next', () => {
    const merge = buildOverlapMerge(LABEL);
    const held: object[] = [];
    held.push(...merge(held, [row('2026-04-01', 10)]));
    const again = merge(held, [row('2026-04-01', 10)]);
    expect(again).toEqual([]);
  });
});

/** Pages one long walk spans: enough for a per-page re-count of held rows to show. */
const LONG_WALK_PAGES = 50;

/** Fetches one page of a walk, as the paginator asks for it. */
type PageFetcher = (cursor: number | false) => Promise<Procedure<IPage<object, number>>>;

/**
 * Serve pages of two fresh counted rows each, every page pointing at the next.
 * @param reads - Counter the rows report into.
 * @returns A page fetcher for the paginator.
 */
function countedPages(reads: IReadCounter): PageFetcher {
  return (cursor): Promise<Procedure<IPage<object, number>>> => {
    const page = cursor === false ? 0 : cursor;
    const items = [0, 1].map((slot): object => readCountingRow(reads, { id: 2 * page + slot }));
    const nextCursor: number | false = page + 1 < LONG_WALK_PAGES ? page + 1 : false;
    const served = succeed({ items, nextCursor });
    return Promise.resolve(served);
  };
}

/**
 * Stop predicate that never halts, so the walk ends when the cursor runs out.
 * @returns A successful "do not stop".
 */
function neverStop(): Procedure<boolean> {
  return succeed(false);
}

describe('buildOverlapMerge/cost', () => {
  it('keys each row a bounded number of times however many pages the walk spans', async () => {
    // A row is keyed once when its page arrives and once more when it joins
    // the rows held. Re-counting every held row on every page grew with the
    // square of the walk.
    const reads: IReadCounter = { count: 0 };
    const merge = buildOverlapMerge(LABEL);
    const fetchPage = countedPages(reads);
    const walk = await fetchPaginated({ fetchPage, stop: neverStop, merge });
    const held = isOk(walk) ? walk.value.items : [];
    expect(held).toHaveLength(2 * LONG_WALK_PAGES);
    expect(reads.count).toBeLessThanOrEqual(2 * held.length);
  });
});
