/**
 * Guarded-boundary contract for shape callbacks.
 *
 * <p>A shape may throw, and an escaping exception would bypass
 * `runScrapeWithRecovery`. These specs pin both guard forms: a value-returning
 * callback and one that already returns a `Procedure`. They also pin the
 * non-`Error` throw — a `Symbol` throws again when interpolated, so the guard
 * must normalise it before building the failure message.
 *
 * <p>A thrown message can quote the bank's answer, so every guard names only
 * the callback and the error class, and the debug log gets only its length.
 */

import { jest } from '@jest/globals';

import { ScraperErrorTypes } from '../../../../../Scrapers/Base/ErrorTypes.js';
import ScraperError from '../../../../../Scrapers/Base/ScraperError.js';
import type { Procedure } from '../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { fail, isOk, succeed } from '../../../../../Scrapers/Pipeline/Types/Procedure.js';
import throwingGetterError from '../../../../Helpers/ThrowingGetterError.js';

/** Logger shared by the guard under test and the assertions. */
const LOG = {
  trace: jest.fn(),
  debug: jest.fn(),
  info: jest.fn(),
  warn: jest.fn(),
  error: jest.fn(),
};

jest.unstable_mockModule('../../../../../Scrapers/Pipeline/Logging/Debug.js', async () => ({
  ...(await import('../../../../../Scrapers/Pipeline/Logging/BankContext.js')),
  /**
   * The guard derives its logger from `import.meta.url`.
   * @returns The shared mock logger, so its calls are visible here.
   */
  getDebug: (): typeof LOG => LOG,
}));

const SHAPE_GUARD =
  await import('../../../../../Scrapers/Pipeline/Phases/ApiDirectScrape/ShapeGuard.js');

/** A bank-sized refusal; none of its text may reach a failure or a log line. */
const BANK_TEXT = `request refused (PII-MARKER ${'x'.repeat(10_240)})`;

/** The only message any guard may build for {@link throwBankText}. */
const NAMED_ONLY = 'shape transactions.extractPage threw: ScraperError';

/**
 * Throw the bank-quoting refusal the way a shape callback would.
 * @returns Never returns.
 */
function throwBankText(): never {
  throw new ScraperError(BANK_TEXT);
}

/**
 * Everything the guard logged, rendered for a substring check.
 * @returns The JSON of every logger call.
 */
function loggedText(): string {
  const levels = [LOG.trace, LOG.debug, LOG.info, LOG.warn, LOG.error];
  const calls = levels.flatMap((level): unknown[][] => level.mock.calls as unknown[][]);
  return JSON.stringify(calls);
}

/** One guard form, called the way the phase calls it. */
type GuardUnderTest = (name: string, invoke: () => never) => Procedure<unknown>;

/** Each guard form, and whether its failure carries the shape-guard mark. */
const GUARD_CASES: readonly { guard: string; run: GuardUnderTest; isMarked: boolean }[] = [
  { guard: 'guardShape', run: SHAPE_GUARD.guardShape, isMarked: true },
  { guard: 'guardShapeProcedure', run: SHAPE_GUARD.guardShapeProcedure, isMarked: true },
  { guard: 'guardAnswerCallback', run: SHAPE_GUARD.guardAnswerCallback, isMarked: false },
];

beforeEach(() => {
  jest.clearAllMocks();
});

describe('shape guards keep thrown text out of failures and logs', () => {
  it.each(GUARD_CASES)('$guard names only the callback and error class', ({ run }) => {
    const result = run('transactions.extractPage', throwBankText);
    expect(result).toMatchObject({
      errorType: ScraperErrorTypes.Generic,
      errorMessage: NAMED_ONLY,
    });
    const logged = loggedText();
    expect(logged).not.toContain('PII-MARKER');
  });

  it.each(GUARD_CASES)('$guard keeps its shape-guard mark', ({ run, isMarked }) => {
    const result = run('transactions.extractPage', throwBankText);
    const hasMark = !isOk(result) && result.shapeGuardFailure === true;
    expect(hasMark).toBe(isMarked);
  });

  it('logs the callback, error class and message length at debug level', () => {
    SHAPE_GUARD.guardShape('transactions.extractPage', throwBankText);
    const lengthOnly: unknown = expect.stringMatching(/^<msg:\d+\+?>$/u);
    expect(LOG.debug).toHaveBeenCalledWith({
      shape: 'transactions.extractPage',
      errorName: 'ScraperError',
      errorMessage: lengthOnly,
      message: 'shape callback threw',
    });
  });

  it.each(GUARD_CASES)('$guard contains an error whose message getter throws', ({ run }) => {
    const result = run('transactions.extractPage', () => {
      throw throwingGetterError('message');
    });
    expect(result).toMatchObject({
      errorType: ScraperErrorTypes.Generic,
      errorMessage: NAMED_ONLY,
    });
    const emptyLength: unknown = expect.objectContaining({ errorMessage: '<msg:0>' });
    expect(LOG.debug).toHaveBeenCalledWith(emptyLength);
  });
});

describe('guardShape', () => {
  it('returns the callback value when nothing throws', () => {
    const result = SHAPE_GUARD.guardShape('extractAccounts', () => ['a', 'b']);
    const expected = succeed(['a', 'b']);
    expect(result).toEqual(expected);
  });

  it('converts a throw into a Generic failure naming the callback', () => {
    const result = SHAPE_GUARD.guardShape('extractAccounts', () => {
      throw new ScraperError('missing its branch code');
    });
    expect(result.success).toBe(false);
    if (!isOk(result)) {
      expect(result.errorType).toBe(ScraperErrorTypes.Generic);
      expect(result.errorMessage).toBe('shape extractAccounts threw: ScraperError');
    }
  });

  it('normalises a Symbol throw instead of rethrowing on interpolation', () => {
    const thrown: unknown = Symbol('boom');
    const result = SHAPE_GUARD.guardShape('balance.extract', () => {
      throw thrown;
    });
    expect(result.success).toBe(false);
    if (!isOk(result)) {
      expect(result.errorMessage).toBe('shape balance.extract threw: Error');
    }
  });
});

describe('guardShapeProcedure', () => {
  it("preserves the callback's own typed success", () => {
    const result = SHAPE_GUARD.guardShapeProcedure('bootstrap.extractPatch', () =>
      succeed({ pid: 'P-1' }),
    );
    const expected = succeed({ pid: 'P-1' });
    expect(result).toEqual(expected);
  });

  it("preserves the callback's own typed failure", () => {
    const refusal = fail(ScraperErrorTypes.Generic, 'no portfolio id');
    const result = SHAPE_GUARD.guardShapeProcedure('bootstrap.extractPatch', () => refusal);
    expect(result).toEqual(refusal);
  });

  it('converts a throw before the callback can answer into a Generic failure', () => {
    const result = SHAPE_GUARD.guardShapeProcedure(
      'transactions.validatePlan',
      (): Procedure<void> => {
        throw new ScraperError('plan guard exploded');
      },
    );
    expect(result.success).toBe(false);
    if (!isOk(result)) {
      expect(result.errorType).toBe(ScraperErrorTypes.Generic);
      expect(result.errorMessage).toBe('shape transactions.validatePlan threw: ScraperError');
    }
  });
});
