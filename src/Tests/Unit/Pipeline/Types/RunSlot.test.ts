/**
 * A run slot keeps one value per execution: a run reads only what it wrote,
 * every other run (overlapping or later) starts empty, and outside every run
 * the slot keeps nothing.
 */

import { runWithBankContext } from '../../../../Scrapers/Pipeline/Logging/BankContext.js';
import createRunSlot, { type IRunSlot } from '../../../../Scrapers/Pipeline/Types/RunSlot.js';

/** The widest value any slot can be typed to hold, read off the factory itself. */
type AnySlotValue = Parameters<ReturnType<typeof createRunSlot>['write']>[0];

/** Whether a slot can be typed to hold `TValue`, checked as a whole. */
type CanHold<TValue> = [TValue] extends [AnySlotValue] ? true : false;

/** Compile-time pin: no slot holds a value `read` would mistake for nothing kept. */
const MISTAKABLE_VERDICTS: [CanHold<null>, CanHold<undefined>, CanHold<false>] = [
  false,
  false,
  false,
];

/**
 * Write a run's value, yield to the other run, then read the slot back.
 * @param slot - The slot under test.
 * @param value - This run's value.
 * @returns What the run reads after the yield.
 */
async function writeYieldRead(slot: IRunSlot<string>, value: string): Promise<string | false> {
  slot.write(value);
  await Promise.resolve(true);
  return slot.read();
}

describe('createRunSlot', () => {
  it('keeps nothing outside a run', () => {
    const slot = createRunSlot<string>();
    const isKept = slot.write('outside');
    const outsideRun = slot.read();
    const insideRun = runWithBankContext('pepper', () => slot.read());
    expect(isKept).toBe(false);
    expect(outsideRun).toBe(false);
    expect(insideRun).toBe(false);
  });

  it('reads back the value its own run wrote', () => {
    const slot = createRunSlot<string>();
    const observed = runWithBankContext('pepper', () => {
      const isKept = slot.write('run-a');
      return { isKept, value: slot.read() };
    });
    expect(observed).toEqual({ isKept: true, value: 'run-a' });
  });

  it('starts a later run empty', () => {
    const slot = createRunSlot<string>();
    runWithBankContext('pepper', () => slot.write('run-a'));
    const later = runWithBankContext('pepper', () => slot.read());
    expect(later).toBe(false);
  });

  it('keeps overlapping runs apart across an await', async () => {
    const slot = createRunSlot<string>();
    const runA = runWithBankContext('pepper', () => writeYieldRead(slot, 'run-a'));
    const runB = runWithBankContext('pepper', () => writeYieldRead(slot, 'run-b'));
    const reads = await Promise.all([runA, runB]);
    expect(reads).toEqual(['run-a', 'run-b']);
  });

  it('cannot be typed to hold null, undefined or false', () => {
    expect(MISTAKABLE_VERDICTS).toEqual([false, false, false]);
  });
});
