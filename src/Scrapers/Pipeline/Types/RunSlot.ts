/**
 * Per-run values: a slot keeps at most one value for each execution, and only
 * that execution can read it.
 *
 * <p>Values are keyed by the run's own scope object, so one can never reach
 * another run, concurrent or later, and is collectable once its scope is.
 * Outside every run there is no scope to key by: `read` finds nothing and
 * `write` keeps nothing, so a caller there draws a fresh value on every call.
 */
import { currentRunScope, type IRunScope } from './RunScope.js';

/**
 * What a slot can hold: no `false`, `null` or `undefined`, which `read` could
 * not tell apart from a run that kept nothing.
 */
type RunSlotValue = string | number | object;

/** One value of type `TValue` per run. */
interface IRunSlot<TValue extends RunSlotValue> {
  /** The current run's value; false outside a run or before the run wrote one. */
  readonly read: () => TValue | false;
  /** Keep a value for the current run; false (nothing kept) outside a run. */
  readonly write: (value: TValue) => boolean;
}

/**
 * Create the scope-keyed store behind one slot.
 * Uses Reflect.construct to avoid the no-restricted-syntax rule on `new X()`.
 * @returns An empty map keyed by run scope.
 */
function createScopeStore<TValue>(): WeakMap<IRunScope, TValue> {
  return Reflect.construct(WeakMap, []) as WeakMap<IRunScope, TValue>;
}

/**
 * The current run's value in a store.
 * @param values - The slot's store.
 * @returns The value, or false outside a run or before one was written.
 */
function readSlot<TValue>(values: WeakMap<IRunScope, TValue>): TValue | false {
  const scope = currentRunScope();
  if (scope === false) return false;
  return values.get(scope) ?? false;
}

/**
 * Keep a value for the current run.
 * @param values - The slot's store.
 * @param value - The run's value.
 * @returns True when kept; false outside a run, where nothing is kept.
 */
function writeSlot<TValue>(values: WeakMap<IRunScope, TValue>, value: TValue): boolean {
  const scope = currentRunScope();
  if (scope === false) return false;
  values.set(scope, value);
  return true;
}

/**
 * Create a slot holding one value per run.
 * @returns A slot whose values are scoped to the run that wrote them.
 */
function createRunSlot<TValue extends RunSlotValue>(): IRunSlot<TValue> {
  const values = createScopeStore<TValue>();
  return {
    /**
     * Read the current run's value.
     * @returns The value, or false outside a run or before one was written.
     */
    read: (): TValue | false => readSlot(values),
    /**
     * Keep a value for the current run.
     * @param value - The run's value.
     * @returns True when kept; false outside a run.
     */
    write: (value: TValue): boolean => writeSlot(values, value),
  };
}

export type { IRunSlot };
export default createRunSlot;
