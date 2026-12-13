/**
 * Raw rows that count how often they are read whole.
 *
 * <p>Overlap identity reads every field of a row, so a counting getter turns
 * "how many times was this row keyed?" into a number a test can bound. Any
 * field search that walks every value reaches the getter too, so a test that
 * also runs the page audit compares walks rather than reading a raw total.
 */

/** Reads of the counted field, shared by every row of one walk. */
export interface IReadCounter {
  count: number;
}

/**
 * A getter that counts each read, then answers a fixed value.
 * @param reads - Counter to advance on every read.
 * @returns The getter.
 */
function countingGetter(reads: IReadCounter): () => string {
  return (): string => {
    reads.count += 1;
    return 'DEMO';
  };
}

/**
 * Give a row a `counted` field that counts each read.
 * @param reads - Counter shared by every row of the walk.
 * @param fields - The row's other fields; the row is extended in place.
 * @returns The same row, now counting whole-row reads.
 */
export function readCountingRow(reads: IReadCounter, fields: object): object {
  const get = countingGetter(reads);
  return Object.defineProperty(fields, 'counted', { enumerable: true, get });
}
