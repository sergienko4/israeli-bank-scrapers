/**
 * Length tags (`<msg:N>`, `<name:N>`, `<merchant:N>`) report how many
 * graphemes a redacted value has. Counting stops one past a fixed cap, so
 * the redactor reads at most cap + 1 graphemes of a huge bank string.
 */

import { jest } from '@jest/globals';

import {
  redactErrorMessage,
  redactHtml,
  redactMerchant,
  redactName,
} from '../../../../../Scrapers/Pipeline/Types/PiiRedactor.js';
import { buildSegmenter } from '../../../../../Scrapers/Pipeline/Types/PiiRedactor/CommonHelpers.js';

/** Largest count a tag reports exactly, as documented for log readers. */
const TAG_CAP = 1000;

/** Label for a value of exactly the cap. */
const EXACT_LABEL = String(TAG_CAP);

/** Label for any value longer than the cap. */
const OVER_LABEL = `${EXACT_LABEL}+`;

/** One grapheme made of two code points, so code units are not graphemes. */
const GRAPHEME = 'e\u0301';

/** A redactor and the text its output puts around the count label. */
interface ITagCase {
  readonly name: string;
  readonly redact: (value: string) => string;
  readonly open: string;
  readonly close: string;
}

/**
 * Redact a value held in an HTML input's `value` attribute.
 * @param value - Raw attribute value.
 * @returns The redacted HTML.
 */
function redactValueAttr(value: string): string {
  return redactHtml(`<input value="${value}">`);
}

const TAG_CASES: readonly ITagCase[] = [
  { name: 'error message', redact: redactErrorMessage, open: '<msg:', close: '>' },
  { name: 'name', redact: redactName, open: '<name:', close: '>' },
  { name: 'merchant', redact: redactMerchant, open: '<merchant:', close: '>' },
  {
    name: 'html value attribute',
    redact: redactValueAttr,
    open: '<input value="<name:',
    close: '>">',
  },
];

/**
 * The prototype every grapheme iterator shares. Spying on its `next`
 * counts the graphemes a redactor pulls.
 * @returns The shared segment-iterator prototype.
 */
function segmentCursorPrototype(): Iterator<Intl.SegmentData> {
  const segments = buildSegmenter().segment('');
  const cursor = segments[Symbol.iterator]();
  return Object.getPrototypeOf(cursor) as Iterator<Intl.SegmentData>;
}

describe('length tags', () => {
  it.each(TAG_CASES)('tags $name of exactly the cap length', ({ redact, open, close }) => {
    const value = GRAPHEME.repeat(TAG_CAP);
    const hint = redact(value);
    expect(hint).toBe(`${open}${EXACT_LABEL}${close}`);
  });

  it.each(TAG_CASES)('tags $name longer than the cap as cap+', ({ redact, open, close }) => {
    const value = GRAPHEME.repeat(TAG_CAP + 1);
    const hint = redact(value);
    expect(hint).toBe(`${open}${OVER_LABEL}${close}`);
  });

  it('stops pulling graphemes one past the cap', () => {
    const cursorPrototype = segmentCursorPrototype();
    const pulls = jest.spyOn(cursorPrototype, 'next');
    try {
      const value = GRAPHEME.repeat(TAG_CAP * 50);
      const hint = redactErrorMessage(value);
      expect(pulls).toHaveBeenCalledTimes(TAG_CAP + 1);
      expect(hint).toBe(`<msg:${OVER_LABEL}>`);
    } finally {
      pulls.mockRestore();
    }
  });
});
