/**
 * Contract for the WK currency-symbol table that `normalizeCurrency`
 * reads. Every key must be an ISO-4217 code, every symbol must resolve to
 * one code only, and symbols that several currencies share must stay out
 * of the table so they pass through unchanged instead of being guessed.
 */

import { CURRENCY_SYMBOLS } from '../../../../../Scrapers/Pipeline/Registry/WK/ScrapeWK.js';

/** Symbols that several currencies use; any single mapping would mislabel the rest. */
const SHARED_SYMBOLS: readonly string[] = [
  'Br',
  'Bs.',
  'Fr',
  'K',
  'L',
  'P',
  'Rs',
  'Sh',
  'T',
  'kr',
  'ƒ',
  '₨',
  '﷼',
  'C$',
];

/** Every ISO-4217 code the table defines. */
const ISO_CODES = Object.keys(CURRENCY_SYMBOLS);

/** Every symbol the table lists, across all codes. */
const LISTED_SYMBOLS = Object.values(CURRENCY_SYMBOLS).flat();

describe('WK.CURRENCY_SYMBOLS — currency symbol to ISO-4217 table', () => {
  it.each(ISO_CODES)('CurrencySymbols_%s_ShouldBeThreeLetterIsoCode', code => {
    expect(code).toMatch(/^[A-Z]{3}$/);
  });

  it('CurrencySymbols_EverySymbol_ShouldBelongToOneCode', () => {
    const duplicates = LISTED_SYMBOLS.filter(
      (symbol, index): boolean => LISTED_SYMBOLS.indexOf(symbol) !== index,
    );
    expect(duplicates).toEqual([]);
  });

  it.each(SHARED_SYMBOLS)('CurrencySymbols_SharedSymbol_%s_ShouldStayUnmapped', symbol => {
    expect(LISTED_SYMBOLS).not.toContain(symbol);
  });
});
