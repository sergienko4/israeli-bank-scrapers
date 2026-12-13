/**
 * The page-merge policy for a walk whose pages can re-serve rows.
 *
 * Most walks chunk by date and hand back disjoint pages, so the paginator keeps
 * every row a page carries and pays nothing. A walk that re-asks its boundary
 * inclusively — the only way to recover rows a row-count cap withheld part-way
 * through a day — gets back rows it already holds, and keeping them would emit
 * them twice.
 *
 * This is the seam between the two. It lives apart from {@link trackOverlap}
 * because that function answers "which of these rows are fresh?", while this one
 * answers "which of a page's rows join the walk?" — a paginator concern. The
 * shape declares `pagesMayOverlap` and the collection loop reaches for this;
 * neither has to know how identity is decided.
 */

import { trackOverlap } from './RawOverlap.js';

/** Which of a page's rows join the rows already held; the walk appends them. */
export type PageMerge = (held: readonly object[], incoming: readonly object[]) => readonly object[];

/**
 * A merge that keeps only the rows not already held.
 *
 * <p>It counts the walk's held rows as they grow, so build one per walk.
 *
 * @param label - Bank + step identity for the log line; never row content.
 * @returns A merge function for {@link fetchPaginated}.
 */
export function buildOverlapMerge(label: string): PageMerge {
  const collapse = trackOverlap(label);
  return (held, incoming): readonly object[] => {
    const fresh = collapse(held, incoming);
    return fresh.kept;
  };
}
