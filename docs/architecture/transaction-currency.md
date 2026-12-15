---
title: Transaction currency
source-files:
  - src/Scrapers/Pipeline/Mediator/Scrape/TxnMapper/TxnCurrency.ts
  - src/Scrapers/Pipeline/Mediator/Scrape/TxnMapper/TxnMapper.ts
  - src/Scrapers/Pipeline/Registry/WK/ScrapeFieldMappings.ts
  - src/Scrapers/Pipeline/Registry/WK/ScrapeCurrencySymbols.ts
---

# Transaction currency — which code `originalCurrency` reports

> **Who this is for:** anyone mapping a bank or card-issuer payload into a
> `Transaction`, or debugging a row whose `originalCurrency` came back as a
> number or as `ILS` for a foreign purchase.

Consumers read `originalCurrency` as an ISO-4217 code (`ILS`, `USD`, `EUR`).
Providers name the field differently, and some send more than one candidate on
the same row. Picking the right one is owned by
[`src/Scrapers/Pipeline/Mediator/Scrape/TxnMapper/TxnCurrency.ts`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Mediator/Scrape/TxnMapper/TxnCurrency.ts).

## Resolution order — the alias list decides

`findCurrencyHit` matches the WK `currency` alias list in
`ScrapeFieldMappings.ts`. The list is **first-match-wins**, so its order is the
contract. The currency list is the only `ScrapeFieldMappings` table this page
describes, apart from the VisaCal amount pairing below; the transaction
dictionary is that module's default export, and account-side fields no longer
live there.

1. `bancsCurrency`, `trnCurrencySymbol`, `currency`
2. `originalCurrencyIso` — ISO-4217 text
3. `originalCurrency` — on Amex/Isracard DigitalV3 this is a **numeric enum**
4. `currencyCode`, `movementCurrency`

The `bancs*` aliases come first because matching is alias-first: a record flattened by
[`BancsNormalizer.ts`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Banks/Yahav/bancs/BancsNormalizer.ts)
resolves to its computed flat field. No other bank's record carries a `bancs*` key, so
for them the alias fails to match and resolution falls through to the rest of the list.

DigitalV3 (`GetTransactionsList`) rows carry both `originalCurrencyIso` and a
sibling `originalCurrency`. Before
[#614](https://github.com/sergienko4/israeli-bank-scrapers/issues/614) the
numeric field was listed first, so foreign rows reported `"19"` or `"100"`
instead of `USD` or `EUR`. The ISO alias now wins whenever it is present.

Enum values observed in captured DigitalV3 responses:

| `originalCurrency` | `originalCurrencyIso` |
| ------------------ | --------------------- |
| `0`                | `ILS`                 |
| `19`               | `USD`                 |
| `100`              | `EUR`                 |

## A blank value is absent

The shared scalar matcher accepts an empty or whitespace-only string as a match,
and the string coercion that follows turns `''` into the `ILS` default. Left
alone, a blank `originalCurrencyIso` would win the match and silently relabel a
foreign purchase as shekels.

`findCurrencyHit` therefore drops blank and whitespace-only values from each
record **before** matching, so the next usable alias — or the next record in
the tree — gets its turn. `null` was already treated as absent by the matcher.

## Search order — root first

Records are searched in the same order as every other mapped field: the root
record first, then each nested non-array object record breadth-first, down to
`MAX_SEARCH_DEPTH` (10) levels. Arrays and deeper records are not searched — array
contents must already be flattened into transaction rows.
The first record that yields a usable hit decides; alias order applies
**within** that record.

## Normalisation

`normalizeCurrency` looks the raw value up in the WK `CURRENCY_SYMBOLS` table
in `ScrapeCurrencySymbols.ts`, which lists the symbols that resolve to each
ISO-4217 code: `₪`, `שח`, `ש"ח` and `NIS` become `ILS`, `$` becomes `USD`, `€`
becomes `EUR`, `£` becomes `GBP`. A value that is not a listed symbol passes
through unchanged. That covers ISO codes, and it covers symbols that several
currencies share, with or without a trailing dot (`C$`, `kr`, `Fr`, `Rs`,
`lei`, `FCFA` and the like), which the table leaves out on purpose because any
single mapping would mislabel the others. Five shared symbols are mapped
anyway, to the currency that is their common reading: `$` to `USD`, `£` to
`GBP`, `¥` to `JPY`, `₩` to `KRW` and `₡` to `CRC` (El Salvador has used the
US dollar instead of its colón since 2001). A `$` that a provider uses for
another dollar is therefore reported as `USD`. Before
[#931](https://github.com/sergienko4/israeli-bank-scrapers/issues/931) only the
shekel aliases were mapped, so a VisaCal foreign purchase reported `$` instead
of `USD`. When no record yields a usable hit, the mapper falls back to `ILS`.
`chargedCurrency` goes through the same `normalizeCurrency` step. An absent
`chargedCurrency` stays `undefined`; the mapper does not copy
`originalCurrency` into it.

Currency resolution is independent of the sign pass: the mapper resolves both
currency fields from the raw record before it hands the two amounts to the sign
module, and the sign module receives no currency value. A credit
reconciliation therefore never rewrites `originalCurrency` or
`chargedCurrency`.

Mizrahi relies on that fallback. Its `get428Index` rows carry `kodMatbea`,
which is `null` in every captured row and is not in the alias list, so the rows
report `ILS`, as the removed legacy scraper did. `MizrahiShape.test.ts` pins
this.

## Each amount keeps its own currency

`originalCurrency` labels `originalAmount` and `chargedCurrency` labels
`chargedAmount`, so each amount alias must sit in the list that matches its
currency. On VisaCal rows `amtBeforeConvAndIndex` is the billed amount in
`debCrdCurrencySymbol` and maps to `chargedAmount`; `trnAmt` is the purchase
amount in `trnCurrencySymbol` and maps to `originalAmount`. Before
[#931](https://github.com/sergienko4/israeli-bank-scrapers/issues/931) the two
amount aliases were swapped, so a foreign purchase reported its dollar amount
as the shekel charge. `VisaCalShape.test.ts` pins the pairing.

## Rejection diagnostics

When a transaction cannot be mapped because its date or amount is invalid,
the shared mapper logs the rejection without including those values.

## Known limitation — numeric code without an ISO sibling

The enum table above is an observation, not a mapping the code applies. A row
that carries **only** the numeric `originalCurrency` still reports the number.
Every captured DigitalV3 row so far carries the ISO sibling, so no translation
table is maintained; adding one would mean owning an undocumented provider enum.

## Adding a provider

Add the field name to the WK `currency` list at the position that reflects its
trust: ISO text above any numeric or symbolic code that can appear on the same
row. If the provider sends a currency symbol, check that it is in
`CURRENCY_SYMBOLS`. If several currencies share it, leave it out and add it to
`SHARED_SYMBOLS` in `ScrapeCurrencySymbols.test.ts`; the five common readings
above are the only shared symbols the table maps. Then extend the contract
test.

The contract is `CrossBankCurrency.test.ts`. It maps captured-shape Amex and
Isracard fixtures through the real `autoMapTransaction` entry point (the mapper module default), and pins
the alias precedence and the blank-alias fall-through on minimal records.
`ScrapeCurrencySymbols.test.ts` pins the symbol table: every key is a
three-letter code, no symbol belongs to two codes and the shared symbols stay
out (both checks ignore a trailing dot), and `NIS` is the only symbol shaped
like an ISO code, so no listed symbol shadows a real code. The
[docs staleness gate](../workflow/docs-coverage.md) fails if
`TxnCurrency.ts`, `TxnMapper.ts` (the `ILS` fallback and `chargedCurrency`
normalisation), `ScrapeFieldMappings.ts` (the alias order) or
`ScrapeCurrencySymbols.ts` (the symbol table) is edited without this page being
updated.
