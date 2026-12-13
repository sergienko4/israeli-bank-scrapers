/**
 * Boundary validation — options and credentials fail before enrichment or a
 * bank request, with stable PII-free messages.
 */

import { runInNewContext } from 'node:vm';

import { CompanyTypes } from '../../../../Definitions.js';
import { ScraperErrorTypes } from '../../../../Scrapers/Base/ErrorTypes.js';
import type { ScraperCredentials, ScraperOptions } from '../../../../Scrapers/Base/Interface.js';
import validateBoundary from '../../../../Scrapers/Pipeline/Core/BoundaryValidation.js';
import { MAX_ENCODED_CHARS } from '../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/PersistentAuthEnvelope.js';

const START = new Date('2026-01-01');

/**
 * Build valid options.
 * @param overrides - Option values to replace.
 * @returns Scraper options.
 */
function options(overrides: Partial<ScraperOptions> = {}): ScraperOptions {
  return {
    companyId: CompanyTypes.Leumi,
    startDate: START,
    ...overrides,
  };
}

/** Valid ordinary credentials. */
const CREDS = { username: 'user', password: 'pass' } as ScraperCredentials;

/** The optional bank policy argument. */
type Policy = Parameters<typeof validateBoundary>[2];

/**
 * Validate one case.
 * @param overrides - Option values to replace.
 * @param creds - Credentials to validate.
 * @param policy - Bank-declared required credentials.
 * @returns Validation result.
 */
function check(
  overrides: Partial<ScraperOptions> = {},
  creds: ScraperCredentials = CREDS,
  policy?: Policy,
): ReturnType<typeof validateBoundary> {
  const opts = options(overrides);
  return validateBoundary(opts, creds, policy);
}

describe('validateBoundary — startDate', () => {
  it('accepts a finite Date', () => {
    const result = check();
    expect(result.success).toBe(true);
  });

  it.each([
    ['a NaN date', new Date(Number.NaN)],
    ['a non-Date value', '2026-01-01'],
  ])('refuses %s', (_label, startDate) => {
    const result = check({ startDate: startDate as Date });
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'startDate must be a valid date',
    });
  });

  it('accepts a Date from another realm', () => {
    const foreign = runInNewContext('new Date("2026-01-01T00:00:00.000Z")') as Date;
    const result = check({ startDate: foreign });
    expect(result.success).toBe(true);
  });

  it('ignores an overridden getTime method', () => {
    const hostile = new Date('2026-01-01T00:00:00.000Z');
    /**
     * Poison a prototype-based read.
     * @returns An invalid timestamp.
     */
    function hostileGetTime(): number {
      return Number.NaN;
    }
    Object.defineProperty(hostile, 'getTime', { value: hostileGetTime });
    const result = check({ startDate: hostile });
    expect(result.success).toBe(true);
  });
});

describe('validateBoundary — futureMonthsToScrape', () => {
  it.each([0, 24])('accepts the bound %s', futureMonthsToScrape => {
    const result = check({ futureMonthsToScrape });
    expect(result.success).toBe(true);
  });

  it.each([-1, 25, 1.5, Number.NaN, Number.POSITIVE_INFINITY])(
    'refuses %s',
    futureMonthsToScrape => {
      const result = check({ futureMonthsToScrape });
      expect(result).toMatchObject({
        success: false,
        errorType: ScraperErrorTypes.Generic,
        errorMessage: 'futureMonthsToScrape must be an integer between 0 and 24',
      });
    },
  );
});

describe('validateBoundary — required credentials', () => {
  const policy = { requiredCreds: { username: 'nonEmpty', password: 'nonEmpty' } } as const;

  it('names missing fields without their values', () => {
    const result = check({}, { username: ' ', password: 'secret' }, policy);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'Missing or malformed credentials: username',
    });
    expect(result.success ? '' : result.errorMessage).not.toContain('secret');
  });

  it('passes when every required field is sound', () => {
    const result = check({}, CREDS, policy);
    expect(result.success).toBe(true);
  });
});

describe('validateBoundary — credential lengths', () => {
  it('accepts an ordinary credential at the 256-character cap', () => {
    const result = check({}, { username: 'a'.repeat(256), password: 'p' });
    expect(result.success).toBe(true);
  });

  it('refuses an ordinary credential over 256 characters', () => {
    const result = check({}, { username: 'a'.repeat(257), password: 'p' });
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'username exceeds 256 characters',
    });
  });

  it('treats an inherited field name as an ordinary credential', () => {
    const creds = { constructor: 'x'.repeat(257) } as unknown as ScraperCredentials;
    const result = check({}, creds);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'constructor exceeds 256 characters',
    });
  });

  it('accepts a device signature at its own cap', () => {
    const creds = { userCode: 'u', password: 'p', deviceSignature: 'd'.repeat(8192) };
    const result = check({}, creds);
    expect(result.success).toBe(true);
  });

  it('refuses a device signature over its cap', () => {
    const creds = { userCode: 'u', password: 'p', deviceSignature: 'd'.repeat(8193) };
    const result = check({}, creds);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'deviceSignature exceeds 8192 characters',
    });
  });

  it('accepts a long-term token at its own cap', () => {
    const creds = { username: 'u', password: 'p', otpLongTermToken: 't'.repeat(16_384) };
    const result = check({}, creds);
    expect(result.success).toBe(true);
  });

  it('refuses a long-term token over its cap', () => {
    const creds = { username: 'u', password: 'p', otpLongTermToken: 't'.repeat(16_385) };
    const result = check({}, creds);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'otpLongTermToken exceeds 16384 characters',
    });
  });

  it('accepts a persistent auth state at the codec envelope cap', () => {
    const result = check({ persistentAuthState: 's'.repeat(MAX_ENCODED_CHARS) });
    expect(result.success).toBe(true);
  });

  it('refuses persistent auth state over the codec envelope cap', () => {
    const result = check({ persistentAuthState: 's'.repeat(MAX_ENCODED_CHARS + 1) });
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: `persistentAuthState exceeds ${String(MAX_ENCODED_CHARS)} characters`,
    });
  });

  it('refuses a non-string persistent auth state', () => {
    const result = check({ persistentAuthState: null as unknown as string });
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'persistentAuthState must be a string',
    });
  });
});

/**
 * A synthetic one-time-code retriever, the one credential that is a function.
 * @returns A fixed code.
 */
function retrieveCode(): Promise<string> {
  return Promise.resolve('135790');
}

/** Values that are not text; each is refused in a text field. */
const NON_TEXT_VALUES = [
  { label: 'an array', value: ['a'.repeat(300)] },
  { label: 'an object', value: { nested: 'a' } },
  { label: 'a number', value: 42 },
  { label: 'a boolean', value: true },
  { label: 'a function', value: retrieveCode },
] as const;

/** The two ways a JSON caller leaves an optional field empty. */
const ABSENT_VALUES = [
  { label: 'undefined', value: undefined },
  { label: 'null', value: null },
] as const;

/**
 * Build credentials for an email bank with one optional field replaced.
 * @param extra - Optional fields to add or replace.
 * @returns The credentials, deliberately not type-checked.
 */
function emailCreds(extra: Record<string, unknown>): ScraperCredentials {
  return { email: 'e', password: 'p', phoneNumber: 'syn-phone', ...extra } as ScraperCredentials;
}

describe('validateBoundary — credential types', () => {
  it.each(NON_TEXT_VALUES)('refuses $label in an optional text field by name', ({ value }) => {
    const creds = emailCreds({ phoneNumber: value });
    const result = check({}, creds);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'phoneNumber must be a string',
    });
  });

  it('refuses a non-text ordinary field', () => {
    const creds = { username: ['a'], password: 'x' } as unknown as ScraperCredentials;
    const result = check({}, creds);
    expect(result).toMatchObject({ success: false, errorMessage: 'username must be a string' });
  });

  it.each(ABSENT_VALUES)('accepts an optional field set to $label as absent', ({ value }) => {
    const creds = emailCreds({ otpLongTermToken: value });
    const result = check({}, creds);
    expect(result.success).toBe(true);
  });

  it('accepts a function one-time-code retriever', () => {
    const creds = emailCreds({ otpCodeRetriever: retrieveCode });
    const result = check({}, creds);
    expect(result.success).toBe(true);
  });

  it('refuses a one-time-code retriever that is not a function', () => {
    const creds = emailCreds({ otpCodeRetriever: '135790' });
    const result = check({}, creds);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'otpCodeRetriever must be a function',
    });
  });
});

describe('validateBoundary — credential shape', () => {
  it('refuses a null credential bag without throwing', () => {
    const result = check({}, null as unknown as ScraperCredentials);
    expect(result).toMatchObject({
      success: false,
      errorType: ScraperErrorTypes.Generic,
      errorMessage: 'credentials must be an object',
    });
  });
});
