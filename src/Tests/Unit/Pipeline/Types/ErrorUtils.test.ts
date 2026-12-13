/**
 * Unit tests for Types/ErrorUtils — normalise thrown values to strings.
 */

import {
  errorCauseCodeOf,
  errorNameOf,
  isErrorLike,
  toError,
  toErrorMessage,
} from '../../../../Scrapers/Pipeline/Types/ErrorUtils.js';
import foreignRealmError from '../../../Helpers/ForeignRealmError.js';
import throwingMessageError from '../../../Helpers/ThrowingMessageError.js';

const UNREPRESENTABLE_ERROR = '[unrepresentable error value]';

/**
 * Custom Error subclass used by the throwing-toString / Symbol.toPrimitive
 * fixtures below. The project lint rule bans bare `throw new Error()`
 * to enforce PII-safe error classes; using a named subclass keeps the
 * fixtures realistic while satisfying the rule.
 */
class FixtureBoomError extends Error {
  /**
   * Creates a new FixtureBoomError.
   *
   * @param message - Marker text identifying the throwing fixture.
   */
  constructor(message: string) {
    super(message);
    this.name = 'FixtureBoomError';
  }
}

/**
 * An error whose `message` property is the given value.
 * @param message - Value of `message`.
 * @returns The error.
 */
function messageError(message: unknown): Error {
  const error = new FixtureBoomError('syn-message-5521');
  return Object.defineProperty(error, 'message', { value: message });
}

/**
 * A value whose prototype lookup throws, so even `instanceof Error` throws.
 * @returns The proxy.
 */
function prototypeTrapProxy(): object {
  return new Proxy(
    {},
    {
      /**
       * Refuse to reveal the prototype.
       * @returns Never.
       */
      getPrototypeOf(): never {
        throw new FixtureBoomError('syn-prototype-trap');
      },
    },
  );
}

describe('toErrorMessage', () => {
  it('returns Error.message for Error instances', () => {
    const err = new Error('something failed');
    const msg = toErrorMessage(err);
    expect(msg).toBe('something failed');
  });

  it('returns original string when value is a string', () => {
    const msg = toErrorMessage('raw string');
    expect(msg).toBe('raw string');
  });

  it('preserves empty Error.message', () => {
    const err = new Error('');
    const msg = toErrorMessage(err);
    expect(msg).toBe('');
  });

  it('preserves empty string', () => {
    const msg = toErrorMessage('');
    expect(msg).toBe('');
  });

  it('preserves subclass of Error (TypeError) message', () => {
    const err = new TypeError('bad type');
    const msg = toErrorMessage(err);
    expect(msg).toBe('bad type');
  });

  it.each([
    ['a message getter that throws', throwingMessageError(), ''],
    ['a message that is no string', messageError(42), ''],
    ['a value whose prototype lookup throws', prototypeTrapProxy(), ''],
    ['a thrown Symbol', Symbol('syn-5521'), 'Symbol(syn-5521)'],
    ['a foreign-realm Error', foreignRealmError('syn-realm-5521'), 'syn-realm-5521'],
  ])('%s → read without throwing', (_label, error, expected) => {
    const msg = toErrorMessage(error);
    expect(msg).toBe(expected);
  });
});

describe('toError — never-throws contract', () => {
  it('returns the same reference for Error instances (preserves .code/.errno)', () => {
    const original = Object.assign(new Error('connect ECONNREFUSED'), {
      code: 'ECONNREFUSED',
      errno: -111,
    });
    const normalized = toError(original);
    expect(normalized).toBe(original);
    expect((normalized as NodeJS.ErrnoException).code).toBe('ECONNREFUSED');
  });

  it('preserves Error subclass identity (TypeError, RangeError, etc.)', () => {
    const original = new TypeError('bad type');
    const normalized = toError(original);
    expect(normalized).toBe(original);
    expect(normalized).toBeInstanceOf(TypeError);
  });

  it('wraps strings without prefixing "Error: "', () => {
    const normalized = toError('raw thrown string');
    expect(normalized).toBeInstanceOf(Error);
    expect(normalized.message).toBe('raw thrown string');
  });

  it('handles empty string thrown', () => {
    const normalized = toError('');
    expect(normalized.message).toBe('');
  });

  it('handles null', () => {
    const normalized = toError(null);
    expect(normalized.message).toBe('null');
  });

  it('handles undefined', () => {
    const normalized = toError(undefined);
    expect(normalized.message).toBe('undefined');
  });

  it('handles numbers (including NaN and Infinity)', () => {
    expect(toError(42).message).toBe('42');
    expect(toError(Number.NaN).message).toBe('NaN');
    expect(toError(Number.POSITIVE_INFINITY).message).toBe('Infinity');
  });

  it('handles booleans', () => {
    expect(toError(true).message).toBe('true');
    expect(toError(false).message).toBe('false');
  });

  it('handles plain objects', () => {
    const normalized = toError({ foo: 'bar' });
    expect(normalized.message).toBe('[object Object]');
  });

  it('handles arrays', () => {
    const normalized = toError([1, 2, 3]);
    expect(normalized.message).toBe('1,2,3');
  });

  it('handles symbols', () => {
    const symbolInput = Symbol('boom');
    const normalized = toError(symbolInput);
    expect(normalized.message).toBe('Symbol(boom)');
  });

  it('handles bigints', () => {
    const bigintInput = BigInt(123);
    const normalized = toError(bigintInput);
    expect(normalized.message).toBe('123');
  });

  it('returns sentinel when toString() itself throws', () => {
    const evil = {
      /**
       * Pathological `toString` override that simulates a value whose
       * coercion crashes — the sentinel branch of `safeStringify`
       * must catch this without re-throwing.
       *
       * @returns Never; always throws {@link FixtureBoomError}.
       */
      toString(): string {
        throw new FixtureBoomError('boom');
      },
    };
    const normalized = toError(evil);
    expect(normalized.message).toBe(UNREPRESENTABLE_ERROR);
  });

  it('returns sentinel when Symbol.toPrimitive throws', () => {
    const evil = {
      /**
       * Pathological `Symbol.toPrimitive` override — `String(value)`
       * prefers this hook over `toString`, so this is the other
       * coercion path the sentinel branch must guard.
       *
       * @returns Never; always throws {@link FixtureBoomError}.
       */
      [Symbol.toPrimitive](): string {
        throw new FixtureBoomError('boom');
      },
    };
    const normalized = toError(evil);
    expect(normalized.message).toBe(UNREPRESENTABLE_ERROR);
  });

  it('detects cross-realm Errors via [[Class]] brand', () => {
    /**
     * Synthetic cross-realm Error — a plain object whose
     * Symbol.toStringTag pretends to be Error. `instanceof Error`
     * returns false (no prototype link) but the [[Class]] brand
     * matches, which is exactly the Jest VM / node:vm / iframe
     * scenario this helper guards against.
     */
    const crossRealmError = Object.create(null) as Record<string, unknown> & {
      [Symbol.toStringTag]?: string;
    };
    crossRealmError.message = 'cross-realm boom';
    crossRealmError[Symbol.toStringTag] = 'Error';
    const normalized = toError(crossRealmError);
    expect(normalized).toBe(crossRealmError as unknown as Error);
  });

  it('recognizes a foreign-realm Error with isErrorLike', () => {
    const error = foreignRealmError('cross-realm');
    expect(error).not.toBeInstanceOf(Error);
    const isError = isErrorLike(error);
    expect(isError).toBe(true);
  });

  it('never throws for any input value', () => {
    const evilToString = {
      /**
       * Pathological `toString` used to assert the never-throws
       * contract holds even when coercion itself crashes.
       *
       * @returns Never; always throws {@link FixtureBoomError}.
       */
      toString(): string {
        throw new FixtureBoomError('inner');
      },
    };
    const inputs: unknown[] = [
      null,
      undefined,
      0,
      '',
      false,
      [],
      {},
      Symbol('x'),
      BigInt(0),
      evilToString,
    ];
    for (const input of inputs) {
      expect(() => toError(input)).not.toThrow();
    }
  });
});

/**
 * An error whose `name` property is the given value.
 * @param name - Value of `name`.
 * @returns The error.
 */
function namedError(name: unknown): Error {
  const error = new FixtureBoomError('syn-message-5521');
  return Object.defineProperty(error, 'name', { value: name });
}

/**
 * An error whose `name` getter throws.
 * @returns The error.
 */
function throwingNameError(): Error {
  const error = new FixtureBoomError('syn-message-5521');
  return Object.defineProperty(error, 'name', {
    /**
     * Refuse to name the error.
     * @returns Never.
     */
    get(): string {
      throw new FixtureBoomError('syn-name-getter');
    },
  });
}

describe('errorNameOf — a caught value names itself only as a class', () => {
  it.each([
    ['a built-in error', new TypeError('syn-ltt-7741'), 'TypeError'],
    ['an abort', namedError('AbortError'), 'AbortError'],
    ['a timeout', namedError('TimeoutError'), 'TimeoutError'],
    ['a library error', namedError('ScraperError'), 'ScraperError'],
    ['an unlisted subclass', new FixtureBoomError('syn-ltt-7741'), 'Error'],
    ['a class-like name carrying a code', namedError('A123456Error'), 'Error'],
    ['a name carrying a token', namedError('syn-ltt-7741'), 'Error'],
    ['a name with spaces', namedError('Bearer syn-1209 Error'), 'Error'],
    ['a name that is no string', namedError(42), 'Error'],
    ['a name getter that throws', throwingNameError(), 'Error'],
    ['a thrown string', 'syn-ltt-7741', 'Error'],
  ])('%s → logged as the class name or Error', (_label, error, expected) => {
    const name = errorNameOf(error);
    expect(name).toBe(expected);
  });
});

/**
 * An error whose `cause` carries the given code, as Node's fetch rejects.
 * @param code - Value of `cause.code`.
 * @returns The error.
 */
function failedFetchWithCode(code: unknown): TypeError {
  return new TypeError('fetch failed', { cause: { code } });
}

/**
 * An error whose `cause` getter throws.
 * @returns The error.
 */
function throwingCauseError(): Error {
  const error = new FixtureBoomError('syn-message-5521');
  return Object.defineProperty(error, 'cause', {
    /**
     * Refuse to reveal the cause.
     * @returns Never.
     */
    get(): string {
      throw new FixtureBoomError('syn-cause-getter');
    },
  });
}

describe('errorCauseCodeOf — a failure reports only a well-formed cause code', () => {
  it.each([
    [
      'a connect timeout',
      failedFetchWithCode('UND_ERR_CONNECT_TIMEOUT'),
      'UND_ERR_CONNECT_TIMEOUT',
    ],
    ['a reset', failedFetchWithCode('ECONNRESET'), 'ECONNRESET'],
    ['a code carrying free text', failedFetchWithCode('reset by 203.0.113.7'), ''],
    ['a lowercase code', failedFetchWithCode('econnreset'), ''],
    ['a code that is no string', failedFetchWithCode(110), ''],
    ['an error without a cause', new TypeError('fetch failed'), ''],
    ['a cause that is no object', new TypeError('fetch failed', { cause: 'timeout' }), ''],
    ['a cause getter that throws', throwingCauseError(), ''],
    ['a thrown string', 'ECONNRESET', ''],
    ['null', null, ''],
  ])('%s → the code or an empty string', (_label, error, expected) => {
    const code = errorCauseCodeOf(error);
    expect(code).toBe(expected);
  });
});
