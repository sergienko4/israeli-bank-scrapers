import ScraperError from '../../Scrapers/Base/ScraperError.js';

/**
 * Build an Error whose `message` getter throws. A catch block that reads the
 * message of what it caught, to log it or build a failure, must not let this
 * second throw escape.
 * @returns The error.
 */
export default function throwingMessageError(): Error {
  const error = new ScraperError('syn-message-5521');
  return Object.defineProperty(error, 'message', {
    /**
     * Refuse to read the message.
     * @returns Never.
     */
    get(): string {
      throw new ScraperError('syn-message-getter');
    },
  });
}
