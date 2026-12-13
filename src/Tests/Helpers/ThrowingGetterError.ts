import ScraperError from '../../Scrapers/Base/ScraperError.js';

/**
 * Build an Error whose `message` or `name` getter throws.
 *
 * <p>A catch block that reads that field, to log it or build a failure, must
 * not let the second throw escape. By default the getter throws a plain error,
 * so a regression still fails the test cleanly. Pass another error built here
 * as `thrown` to chain them past an outer catch that reads the same field.
 * @param field - The field whose getter throws.
 * @param thrown - What the getter throws; a plain error by default.
 * @returns The error.
 */
export default function throwingGetterError(
  field: 'message' | 'name',
  thrown: Error = new ScraperError(`syn-${field}-getter`),
): Error {
  const error = new ScraperError(`syn-${field}-5521`);
  return Object.defineProperty(error, field, {
    /**
     * Refuse to read the field.
     * @returns Never.
     */
    get(): string {
      throw thrown;
    },
  });
}
