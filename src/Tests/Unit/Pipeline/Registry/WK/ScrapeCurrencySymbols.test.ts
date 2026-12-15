/**
 * Contract for the WK currency-symbol table that `normalizeCurrency`
 * reads. Every key must be an ISO-4217 code, every symbol must resolve to
 * one code only, and symbols that several currencies share must stay out
 * of the table so they pass through unchanged instead of being guessed.
 * Symbols are compared without a trailing dot, because providers write
 * `Fr` and `Fr.` interchangeably.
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
  'с',
  'р',
  'LS',
  'SR',
  'lei',
  'FCFA',
  'F\u202FCFA',
  '₣',
];

/**
 * Drop a symbol's trailing dot so `Fr` and `Fr.` compare as one symbol.
 * @param symbol - Currency symbol as listed or as a provider sends it.
 * @returns The symbol without its trailing dot.
 */
function bare(symbol: string): string {
  return symbol.replace(/\.$/, '');
}

/** Every ISO-4217 code the table defines. */
const ISO_CODES = Object.keys(CURRENCY_SYMBOLS);

/** Every symbol the table lists, across all codes. */
const LISTED_SYMBOLS = Object.values(CURRENCY_SYMBOLS).flat();

/** Every listed symbol without its trailing dot, once per code. */
const BARE_SYMBOLS = Object.values(CURRENCY_SYMBOLS).flatMap((symbols): string[] => [
  ...new Set(symbols.map(bare)),
]);

describe('WK.CURRENCY_SYMBOLS — currency symbol to ISO-4217 table', () => {
  it.each(ISO_CODES)('CurrencySymbols_%s_ShouldBeThreeLetterIsoCode', code => {
    expect(code).toMatch(/^[A-Z]{3}$/);
  });

  it('CurrencySymbols_EverySymbol_ShouldBelongToOneCode', () => {
    const duplicates = BARE_SYMBOLS.filter(
      (symbol, index): boolean => BARE_SYMBOLS.indexOf(symbol) !== index,
    );
    expect(duplicates).toEqual([]);
  });

  it.each(SHARED_SYMBOLS)('CurrencySymbols_SharedSymbol_%s_ShouldStayUnmapped', symbol => {
    const bareSymbol = bare(symbol);
    expect(BARE_SYMBOLS).not.toContain(bareSymbol);
  });

  it('CurrencySymbols_IsoShapedSymbols_ShouldOnlyBeNis', () => {
    const isoShaped = LISTED_SYMBOLS.filter((symbol): boolean => /^[A-Z]{3}$/.test(symbol));
    expect(isoShaped).toEqual(['NIS']);
  });
});
