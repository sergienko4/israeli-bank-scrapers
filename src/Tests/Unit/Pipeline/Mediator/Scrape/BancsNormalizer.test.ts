/**
 * BaNCS (Yahav) normalizer — synthetic, PII-free tests.
 *
 * <p>Proves the shape-guarded normalizer that Yahav's transaction extractor
 * applies to TCS BaNCS `Payload.DataEntity[]` records:
 *   1. a single boundary row (no usable prior balance) signs via the
 *      `TxnType` fallback map (`OutPymntOrd` → debit → negative);
 *   2. a multi-row set (deliberately shuffled) signs via the
 *      running-balance delta — debits negative, credits positive —
 *      after chronological sort;
 *   3. live signed batches preserve `TotalCurAmt.Amt.Value` signs verbatim;
 *   4. unsigned same-day ties orient chronologically from running-balance
 *      consistency; equal scores prefer newest-first (single-date too) and
 *      ascending multi-date pages keep arrival order;
 *   5. `normalizeBancsRecords` is a provable no-op for a non-BaNCS
 *      record (returned by reference, no `bancs*` keys added).
 *
 * Every value is fabricated (`FAKE-*`) — no real account data appears.
 */

import normalizeBancsRecords from '../../../../../Scrapers/Pipeline/Banks/Yahav/bancs/BancsNormalizer.js';

/** Synthetic BaNCS record parameters (all values fabricated — zero PII). */
interface IBancsArgs {
  readonly id: string;
  readonly day: number;
  readonly amountValue: string;
  readonly runBal: string;
  readonly typeCode: string;
  readonly srcId?: string;
}

/**
 * Build a BaNCS `{Day,Month,Year}` calendar-date object (Jan 2026).
 * @param day - Day of month.
 * @returns Numeric calendar-date object (Month is 1-based, as BaNCS emits).
 */
function calDate(day: number): Record<string, number> {
  return { Day: day, Month: 1, Year: 2026 };
}

/**
 * Build the `TxnRef` envelope carrying a per-row source-transaction id,
 * shaped as the live BaNCS capture emits it.
 * @param srcId - Synthetic source-transaction reference; empty when absent.
 * @returns Nested `TxnRef` object, or `{}` when no reference is given.
 */
function txnRefFor(srcId = ''): Record<string, unknown> {
  if (srcId === '') return {};
  return { TxnRef: { TrnRefSrcTrns: { TrnIdentLst: [{ Id: { Id: srcId } }] } } };
}

/**
 * Build one synthetic BaNCS `DataEntity[]` record.
 * @param args - Synthetic record parameters.
 * @returns A raw BaNCS transaction record.
 */
function buildBancsRecord(args: IBancsArgs): Record<string, unknown> {
  const date = calDate(args.day);
  const amount = { Amt: { Value: args.amountValue }, CurrCode: { CDE: 'ILS', SYM: '₪' } };
  const type = {
    Desc: args.typeCode,
    OthrSubTyp: args.typeCode,
    TypVal: { CDE: 'PAYMENT', DSC: 'Payment' },
  };
  const runningBal = [{ CurrAmt: { Amt: { Value: args.runBal } }, BalType: { CDE: 'CURRENT' } }];
  const txnId = { TxnIds: { TRANSACTIONID: args.id } };
  return {
    ...txnRefFor(args.srcId),
    OrigDt: date,
    PostedDt: date,
    TotalCurAmt: amount,
    TxnType: type,
    StmtRunningBal: runningBal,
    TxnId: txnId,
    Memo: `FAKE MEMO ${args.id}`,
  };
}

/**
 * Find a normalized row's signed amount by its normalized identifier.
 * @param rows - Normalized BaNCS rows.
 * @param id - Identifier to locate.
 * @returns The signed amount, or NaN when not found.
 */
function amountById(rows: readonly Record<string, unknown>[], id: string): number {
  const hit = rows.find((row): boolean => row.bancsIdentifier === id);
  const amount = hit?.bancsAmount;
  return typeof amount === 'number' ? amount : Number.NaN;
}

/**
 * Build a `StmtRunningBal` list carrying one CURRENT balance value.
 * @param value - Running-balance magnitude (string, as BaNCS emits).
 * @returns Single-element running-balance list.
 */
function runningBal(value: string): readonly Record<string, unknown>[] {
  return [{ CurrAmt: { Amt: { Value: value } }, BalType: { CDE: 'CURRENT' } }];
}

describe('BaNCS normalizer — sign resolution', () => {
  it('single OutPymntOrd (boundary row) → negative amount', () => {
    const record = buildBancsRecord({
      id: 'FAKE-SINGLE',
      day: 10,
      amountValue: '150',
      runBal: '500',
      typeCode: 'OutPymntOrd',
    });
    const rows = normalizeBancsRecords([record]);
    expect(rows).toHaveLength(1);
    expect(rows[0].bancsAmount).toBe(-150);
    expect(rows[0].bancsIdentifier).toBe('FAKE-SINGLE');
  });

  it('three rows incl. a credit → running-balance delta assigns signs', () => {
    const rowA = buildBancsRecord({
      id: 'FAKE-A',
      day: 10,
      amountValue: '200',
      runBal: '1000',
      typeCode: 'OutPymntOrd',
    });
    const rowB = buildBancsRecord({
      id: 'FAKE-B',
      day: 11,
      amountValue: '200',
      runBal: '1200',
      typeCode: 'InDeposit',
    });
    const rowC = buildBancsRecord({
      id: 'FAKE-C',
      day: 12,
      amountValue: '300',
      runBal: '900',
      typeCode: 'OutPymntOrd',
    });
    const rows = normalizeBancsRecords([rowB, rowA, rowC]);
    const amountA = amountById(rows, 'FAKE-A');
    const amountB = amountById(rows, 'FAKE-B');
    const amountC = amountById(rows, 'FAKE-C');
    expect(rows).toHaveLength(3);
    expect(amountA).toBe(-200);
    expect(amountB).toBe(200);
    expect(amountC).toBe(-300);
  });
});

describe('BaNCS normalizer — per-row identifier', () => {
  it('distinguishes two rows that share one batch TRANSACTIONID', () => {
    const feeA = buildBancsRecord({
      id: 'FAKE-BATCH-1',
      day: 5,
      amountValue: '2.8',
      runBal: '1000',
      typeCode: 'InvcApplication',
      srcId: 'FAKE-SRC-1',
    });
    const feeB = buildBancsRecord({
      id: 'FAKE-BATCH-1',
      day: 5,
      amountValue: '1.2',
      runBal: '998.8',
      typeCode: 'InvcApplication',
      srcId: 'FAKE-SRC-2',
    });
    const rows = normalizeBancsRecords([feeA, feeB]);
    const ids = rows.map((row): unknown => row.bancsIdentifier);
    expect(new Set(ids).size).toBe(2);
    expect(ids).toContain('FAKE-SRC-1');
    expect(ids).toContain('FAKE-SRC-2');
  });
});

describe('BaNCS normalizer — default-deny for non-BaNCS records', () => {
  it('returns a non-BaNCS record by reference', () => {
    const plain = { movementId: 'x', movementAmount: 90, description: 'demo' };
    const out = normalizeBancsRecords([plain]);
    expect(out).toHaveLength(1);
    expect(out[0]).toBe(plain);
    expect('bancsAmount' in out[0]).toBe(false);
  });
});

describe('BaNCS normalizer — boundary + fallback branches', () => {
  it('unknown type + no balance → default debit and fills currency/date fallbacks', () => {
    const minimal = {
      OrigDt: { Day: 5, Month: 3, Year: 2026 },
      TotalCurAmt: { Amt: { Value: '75' } },
      TxnType: { OthrSubTyp: 'MysteryType' },
    };
    const out = normalizeBancsRecords([minimal]);
    const row = out[0];
    expect(row.bancsAmount).toBe(-75);
    expect(row.bancsCurrency).toBe('ILS');
    expect(row.bancsProcessedDate).toBe('2026-03-05');
    expect(row.bancsDescription).toBe('');
  });

  it('single InPymntOrd (boundary credit) → positive charged amount', () => {
    const credit = {
      OrigDt: { Day: 8, Month: 3, Year: 2026 },
      TotalCurAmt: { Amt: { Value: '250' } },
      TxnType: { OthrSubTyp: 'InPymntOrd' },
    };
    const out = normalizeBancsRecords([credit]);
    expect(out[0].bancsAmount).toBe(250);
  });

  it('same-day rows follow the running-balance-consistent order', () => {
    const first = {
      OrigDt: { Day: 4, Month: 4, Year: 2026 },
      TotalCurAmt: { Amt: { Value: '100' } },
      TxnType: { OthrSubTyp: 'OutPymntOrd' },
      StmtRunningBal: runningBal('900'),
    };
    const second = {
      OrigDt: { Day: 4, Month: 4, Year: 2026 },
      TotalCurAmt: { Amt: { Value: '300' } },
      TxnType: { OthrSubTyp: 'OutPymntOrd' },
      StmtRunningBal: runningBal('1200'),
    };
    const out = normalizeBancsRecords([first, second]);
    // Forward order matches second's step (1200 − 900 = +300) and scores
    // higher than reversed order, so second is +300; first falls back to debit.
    expect(out[1].bancsAmount).toBe(300);
    expect(out[0].bancsAmount).toBe(-100);
  });

  it('type/delta disagreement trusts the running-balance delta (credit)', () => {
    const older = {
      OrigDt: { Day: 1, Month: 1, Year: 2026 },
      TotalCurAmt: { Amt: { Value: '100' } },
      TxnType: { OthrSubTyp: 'OutPymntOrd' },
      StmtRunningBal: runningBal('1000'),
    };
    const newer = {
      OrigDt: { Day: 2, Month: 1, Year: 2026 },
      TotalCurAmt: { Amt: { Value: '200' } },
      TxnType: { OthrSubTyp: 'OutPymntOrd' },
      StmtRunningBal: runningBal('1200'),
    };
    const out = normalizeBancsRecords([older, newer]);
    expect(out[0].bancsAmount).toBe(-100);
    expect(out[1].bancsAmount).toBe(200);
  });

  it('keeps a non-numeric amount as NaN instead of a zero transaction', () => {
    const malformed = {
      OrigDt: { Day: 6, Month: 3, Year: 2026 },
      TotalCurAmt: { Amt: { Value: 'not-a-number' } },
      TxnType: { OthrSubTyp: 'OutPymntOrd' },
    };
    const out = normalizeBancsRecords([malformed]);
    expect(out[0].bancsAmount).toBeNaN();
  });

  it('keeps a blank amount value as NaN instead of a zero transaction', () => {
    const blank = {
      OrigDt: { Day: 6, Month: 3, Year: 2026 },
      TotalCurAmt: { Amt: { Value: '   ' } },
      TxnType: { OthrSubTyp: 'OutPymntOrd' },
    };
    const out = normalizeBancsRecords([blank]);
    expect(out[0].bancsAmount).toBeNaN();
  });

  it('non-numeric running balance falls back to the type-code direction', () => {
    const first = {
      OrigDt: { Day: 1, Month: 1, Year: 2026 },
      TotalCurAmt: { Amt: { Value: '100' } },
      TxnType: { OthrSubTyp: 'OutPymntOrd' },
      StmtRunningBal: runningBal('1000'),
    };
    const second = {
      OrigDt: { Day: 2, Month: 1, Year: 2026 },
      TotalCurAmt: { Amt: { Value: '200' } },
      TxnType: { OthrSubTyp: 'OutPymntOrd' },
      StmtRunningBal: runningBal('not-a-number'),
    };
    const out = normalizeBancsRecords([first, second]);
    expect(out[0].bancsAmount).toBe(-100);
    expect(out[1].bancsAmount).toBe(-200);
  });
});

describe('BaNCS normalizer — signs isolated from non-BaNCS rows', () => {
  it('a stray non-BaNCS row cannot perturb BaNCS running-balance signs', () => {
    const rowA = buildBancsRecord({
      id: 'FAKE-A',
      day: 10,
      amountValue: '200',
      runBal: '1000',
      typeCode: 'OutPymntOrd',
    });
    const rowC = buildBancsRecord({
      id: 'FAKE-C',
      day: 12,
      amountValue: '300',
      runBal: '1200',
      typeCode: 'OutPymntOrd',
    });
    // A date-bearing non-BaNCS record (no TotalCurAmt) that sorts BETWEEN
    // A and C and — if signed alongside them — would break C's delta.
    const stray = {
      OrigDt: { Day: 11, Month: 1, Year: 2026 },
      StmtRunningBal: runningBal('5000'),
      description: 'stray non-BaNCS row',
    };
    const out = normalizeBancsRecords([rowA, stray, rowC]);
    expect(out[0].bancsAmount).toBe(-200);
    expect('bancsAmount' in out[1]).toBe(false);
    // C's sign uses A's balance (delta +200), NOT the stray's 5000.
    expect(out[2].bancsAmount).toBe(300);
  });
});

describe('BaNCS normalizer — signed amounts and newest-first pages', () => {
  it('preserves explicit signed TotalCurAmt.Amt.Value on newest-first rows', () => {
    // Live Yahav pages arrive newest-first with signed TotalCurAmt.Amt.Value
    // and bidirectional OutPymntOrd (credits and debits).
    const newestDebit = buildBancsRecord({
      id: 'FAKE-SIGNED-1',
      day: 27,
      amountValue: '-100',
      runBal: '2400',
      typeCode: 'PDOUT',
    });
    const earlierSameDayDebit = buildBancsRecord({
      id: 'FAKE-SIGNED-2',
      day: 27,
      amountValue: '-500',
      runBal: '2500',
      typeCode: 'OutPymntOrd',
    });
    const priorCredit = buildBancsRecord({
      id: 'FAKE-SIGNED-3',
      day: 20,
      amountValue: '3000',
      runBal: '3000',
      typeCode: 'OutPymntOrd',
    });
    const out = normalizeBancsRecords([newestDebit, earlierSameDayDebit, priorCredit]);
    const newestAmount = amountById(out, 'FAKE-SIGNED-1');
    const earlierAmount = amountById(out, 'FAKE-SIGNED-2');
    const creditAmount = amountById(out, 'FAKE-SIGNED-3');
    expect(newestAmount).toBe(-100);
    expect(earlierAmount).toBe(-500);
    expect(creditAmount).toBe(3000);
  });

  it('reverses same-day ties on unsigned newest-first pages', () => {
    const newestDebit = buildBancsRecord({
      id: 'FAKE-DESC-1',
      day: 15,
      amountValue: '100',
      runBal: '800',
      typeCode: 'PDOUT',
    });
    const earlierSameDayDebit = buildBancsRecord({
      id: 'FAKE-DESC-2',
      day: 15,
      amountValue: '200',
      runBal: '900',
      typeCode: 'PDOUT',
    });
    const priorDayRow = buildBancsRecord({
      id: 'FAKE-DESC-3',
      day: 14,
      amountValue: '50',
      runBal: '1100',
      typeCode: 'OutPymntOrd',
    });
    const out = normalizeBancsRecords([newestDebit, earlierSameDayDebit, priorDayRow]);
    const newestAmount = amountById(out, 'FAKE-DESC-1');
    const earlierAmount = amountById(out, 'FAKE-DESC-2');
    const priorAmount = amountById(out, 'FAKE-DESC-3');
    expect(newestAmount).toBe(-100);
    expect(earlierAmount).toBe(-200);
    expect(priorAmount).toBe(-50);
  });

  it('reverses same-day ties on a single-date unsigned newest-first page', () => {
    const newestDebit = buildBancsRecord({
      id: 'FAKE-DAY-1',
      day: 15,
      amountValue: '100',
      runBal: '800',
      typeCode: 'PDOUT',
    });
    const earlierDebit = buildBancsRecord({
      id: 'FAKE-DAY-2',
      day: 15,
      amountValue: '200',
      runBal: '900',
      typeCode: 'PDOUT',
    });
    const out = normalizeBancsRecords([newestDebit, earlierDebit]);
    const newestAmount = amountById(out, 'FAKE-DAY-1');
    const earlierAmount = amountById(out, 'FAKE-DAY-2');
    expect(newestAmount).toBe(-100);
    expect(earlierAmount).toBe(-200);
  });

  it('preserves signed amounts on a single-date newest-first page', () => {
    const newestDebit = buildBancsRecord({
      id: 'FAKE-ONEDAY-1',
      day: 27,
      amountValue: '-100',
      runBal: '2400',
      typeCode: 'PDOUT',
    });
    const earlierDebit = buildBancsRecord({
      id: 'FAKE-ONEDAY-2',
      day: 27,
      amountValue: '-500',
      runBal: '2500',
      typeCode: 'OutPymntOrd',
    });
    const out = normalizeBancsRecords([newestDebit, earlierDebit]);
    const newestAmount = amountById(out, 'FAKE-ONEDAY-1');
    const earlierAmount = amountById(out, 'FAKE-ONEDAY-2');
    expect(newestAmount).toBe(-100);
    expect(earlierAmount).toBe(-500);
  });

  it('reverses equal-magnitude same-day ties on a single-date unsigned page', () => {
    const newestDebit = buildBancsRecord({
      id: 'FAKE-TIE-1',
      day: 15,
      amountValue: '100',
      runBal: '800',
      typeCode: 'PDOUT',
    });
    const earlierDebit = buildBancsRecord({
      id: 'FAKE-TIE-2',
      day: 15,
      amountValue: '100',
      runBal: '900',
      typeCode: 'PDOUT',
    });
    const out = normalizeBancsRecords([newestDebit, earlierDebit]);
    const newestAmount = amountById(out, 'FAKE-TIE-1');
    const earlierAmount = amountById(out, 'FAKE-TIE-2');
    expect(newestAmount).toBe(-100);
    expect(earlierAmount).toBe(-100);
  });

  it('reverses equal-magnitude same-day credit ties on a single-date page', () => {
    const newestCredit = buildBancsRecord({
      id: 'FAKE-TIE-CR-1',
      day: 15,
      amountValue: '100',
      runBal: '1100',
      typeCode: 'InPymntOrd',
    });
    const earlierCredit = buildBancsRecord({
      id: 'FAKE-TIE-CR-2',
      day: 15,
      amountValue: '100',
      runBal: '1000',
      typeCode: 'InPymntOrd',
    });
    const out = normalizeBancsRecords([newestCredit, earlierCredit]);
    const newestAmount = amountById(out, 'FAKE-TIE-CR-1');
    const earlierAmount = amountById(out, 'FAKE-TIE-CR-2');
    expect(newestAmount).toBe(100);
    expect(earlierAmount).toBe(100);
  });

  it('cross-date balance steps do not skew ascending same-day orientation', () => {
    const dayOneDebit = buildBancsRecord({
      id: 'FAKE-CROSS-1',
      day: 1,
      amountValue: '50',
      runBal: '1000',
      typeCode: 'OutPymntOrd',
    });
    const dayTwoCredit = buildBancsRecord({
      id: 'FAKE-CROSS-2',
      day: 2,
      amountValue: '100',
      runBal: '',
      typeCode: 'InPymntOrd',
    });
    const firstDebit = buildBancsRecord({
      id: 'FAKE-CROSS-3',
      day: 2,
      amountValue: '100',
      runBal: '1000',
      typeCode: 'OutPymntOrd',
    });
    const secondDebit = buildBancsRecord({
      id: 'FAKE-CROSS-4',
      day: 2,
      amountValue: '100',
      runBal: '900',
      typeCode: 'OutPymntOrd',
    });
    const out = normalizeBancsRecords([dayOneDebit, dayTwoCredit, firstDebit, secondDebit]);
    const dayOneAmount = amountById(out, 'FAKE-CROSS-1');
    const creditAmount = amountById(out, 'FAKE-CROSS-2');
    const firstAmount = amountById(out, 'FAKE-CROSS-3');
    const secondAmount = amountById(out, 'FAKE-CROSS-4');
    expect(dayOneAmount).toBe(-50);
    expect(creditAmount).toBe(100);
    expect(firstAmount).toBe(-100);
    expect(secondAmount).toBe(-100);
  });

  it('whitespace-only balance does not skew ascending orientation', () => {
    const dayOneDebit = buildBancsRecord({
      id: 'FAKE-WS-1',
      day: 1,
      amountValue: '50',
      runBal: '900',
      typeCode: 'OutPymntOrd',
    });
    const firstDebit = buildBancsRecord({
      id: 'FAKE-WS-2',
      day: 2,
      amountValue: '900',
      runBal: '900',
      typeCode: 'OutPymntOrd',
    });
    const blankBalanceDebit = buildBancsRecord({
      id: 'FAKE-WS-3',
      day: 2,
      amountValue: '100',
      runBal: '   ',
      typeCode: 'OutPymntOrd',
    });
    const out = normalizeBancsRecords([dayOneDebit, firstDebit, blankBalanceDebit]);
    const dayOneAmount = amountById(out, 'FAKE-WS-1');
    const firstAmount = amountById(out, 'FAKE-WS-2');
    const blankBalanceAmount = amountById(out, 'FAKE-WS-3');
    expect(dayOneAmount).toBe(-50);
    expect(firstAmount).toBe(-900);
    expect(blankBalanceAmount).toBe(-100);
  });

  it('malformed amount does not skew unsigned same-day orientation', () => {
    const dayOneDebit = buildBancsRecord({
      id: 'FAKE-MALFORMED-1',
      day: 1,
      amountValue: '50',
      runBal: '',
      typeCode: 'OutPymntOrd',
    });
    const validDebit = buildBancsRecord({
      id: 'FAKE-MALFORMED-2',
      day: 2,
      amountValue: '100',
      runBal: '900',
      typeCode: 'OutPymntOrd',
    });
    const blankDebit = buildBancsRecord({
      id: 'FAKE-MALFORMED-3',
      day: 2,
      amountValue: '   ',
      runBal: '800',
      typeCode: 'OutPymntOrd',
    });
    const out = normalizeBancsRecords([dayOneDebit, validDebit, blankDebit]);
    const dayOneAmount = amountById(out, 'FAKE-MALFORMED-1');
    const validAmount = amountById(out, 'FAKE-MALFORMED-2');
    const blankAmount = amountById(out, 'FAKE-MALFORMED-3');
    expect(dayOneAmount).toBe(-50);
    expect(validAmount).toBe(-100);
    expect(blankAmount).toBeNaN();
  });

  it('signs positive-only batches from the running-balance delta', () => {
    const priorCredit = buildBancsRecord({
      id: 'FAKE-POS-1',
      day: 9,
      amountValue: '1000',
      runBal: '1000',
      typeCode: 'InPymntOrd',
    });
    const newerCredit = buildBancsRecord({
      id: 'FAKE-POS-2',
      day: 10,
      amountValue: '200',
      runBal: '1200',
      typeCode: 'OutPymntOrd',
    });
    const out = normalizeBancsRecords([priorCredit, newerCredit]);
    const priorAmount = amountById(out, 'FAKE-POS-1');
    const newerAmount = amountById(out, 'FAKE-POS-2');
    expect(priorAmount).toBe(1000);
    expect(newerAmount).toBe(200);
  });
});
