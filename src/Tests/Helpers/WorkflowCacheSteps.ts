/**
 * WorkflowCacheSteps — the steps a workflow job runs, local composites
 * expanded, and each way a step restores an Actions cache.
 *
 * <p>A restored cache is unpacked onto the runner before the steps after it
 * run, and any job that runs on `main` can save an entry. A job that must
 * not trust such an entry must restore none. A composite is expanded with
 * its inputs resolved, so a cache input it passes on is judged by the value
 * the inner action receives. A caller's `${{ … }}` is evaluated first. One
 * the evaluator cannot read, such as a `matrix` value, or one that calls a
 * status function such as `failure()`, whose result depends on the steps
 * before it, makes the input {@link UNKNOWN}, which every check counts as a
 * cache turned on.
 */

import { join } from 'node:path';

import { parse } from 'yaml';

import type { IGhaStatus } from './GhaExpression.js';
import { evaluateValue, namesStatusFunction } from './GhaExpression.js';
import { readRepoFile } from './RepoFiles.js';

/** The parts of a step these helpers read. */
interface ICacheStep {
  readonly name?: string;
  readonly uses?: string;
  readonly with?: Readonly<Record<string, unknown>>;
}

/** A composite action's `action.yml`, as far as these helpers read it. */
interface IAction {
  readonly inputs?: Readonly<Record<string, { readonly default?: string | number | boolean }>>;
  readonly runs?: { readonly steps?: readonly ICacheStep[] };
}

/**
 * Stands for an input whose value the evaluator cannot know. It is in no
 * list of values that turn a cache off.
 */
const UNKNOWN = Symbol('unknown input');

type Inputs = Readonly<Record<string, string | typeof UNKNOWN>>;

/** `actions/cache` and its `restore` sub-action; `save` restores nothing. */
const RESTORE_ACTION_RE = /^actions\/cache(?:\/restore)?@/u;
/** A local action: `$/` is this repository's own path, `./` the checkout's. */
const LOCAL_ACTION_RE = /^[$.]\//u;
/** A `with:` value that reads the composite's own inputs. */
const READS_INPUTS_RE = /\$\{\{[\s\S]*\binputs\./u;
/** Each input a value reads by name; group 1 is the name. */
const INPUT_NAME_RE = /\binputs\.([\w-]+)/gu;
const EXPRESSION_START = '${{';
const SETUP_NODE = 'actions/setup-node@';
/**
 * The `cache` values that restore nothing. setup-node fails on a `cache` of
 * `'false'` rather than restoring, so it counts as off.
 */
const CACHE_OFF: readonly unknown[] = ['', false, 'false'];
/** setup-node reads an empty `package-manager-cache` as `true`. */
const AUTO_CACHE_OFF: readonly unknown[] = [false, 'false'];
/** Status where nothing earlier has failed. */
const RUNNING: IGhaStatus = { success: true, failure: false, cancelled: false };

/**
 * A local composite's `action.yml`.
 *
 * @param uses - The `uses:` naming it.
 * @returns The parsed action.
 */
function loadAction(uses: string): IAction {
  const dir = uses.replace(LOCAL_ACTION_RE, '');
  const path = join(dir, 'action.yml');
  const raw = readRepoFile(path);
  return parse(raw) as IAction;
}

/**
 * A `${{ … }}` value as a step sees it where nothing earlier has failed. A
 * status function's result depends on the steps before it, so a value that
 * calls one is {@link UNKNOWN}.
 *
 * @param text - The value.
 * @param inputs - The composite inputs it can read.
 * @returns The string it evaluates to, or {@link UNKNOWN}.
 */
function evaluateRunning(
  text: string,
  inputs: Readonly<Record<string, string>>,
): string | typeof UNKNOWN {
  if (namesStatusFunction(text)) return UNKNOWN;
  return evaluateValue(text, { needs: {}, status: RUNNING, inputs });
}

/**
 * One input as the runner passes it: a string, with a `${{ … }}` in it
 * evaluated where the caller wrote it.
 *
 * @param value - The caller's `with:` value, or the input's default.
 * @returns The string, or {@link UNKNOWN} when the evaluator cannot read it
 *   or it reads the job's status.
 */
function inputValue(value: unknown): string | typeof UNKNOWN {
  if (value === UNKNOWN) return UNKNOWN;
  const text = String(value);
  if (!text.includes(EXPRESSION_START)) return text;
  try {
    return evaluateRunning(text, {});
  } catch {
    return UNKNOWN;
  }
}

/**
 * A composite's inputs for one call: its defaults, overlaid with the call's
 * `with:` values.
 *
 * @param action - The composite.
 * @param call - The step that calls it.
 * @returns Each input as the runner passes it.
 */
function inputsOf(action: IAction, call: ICacheStep): Inputs {
  const specs = Object.entries(action.inputs ?? {});
  const defaults = specs.map(([key, spec]) => [key, spec.default ?? ''] as const);
  const given = Object.entries(call.with ?? {});
  const values = [...defaults, ...given].map(([key, value]) => [key, inputValue(value)] as const);
  return Object.fromEntries(values);
}

/**
 * Whether a value reads an input whose value is {@link UNKNOWN}.
 *
 * @param value - The raw value.
 * @param inputs - The composite's inputs for this call.
 * @returns True when it reads one by name.
 */
function readsUnknown(value: string, inputs: Inputs): boolean {
  const reads = [...value.matchAll(INPUT_NAME_RE)];
  return reads.some(([, name = '']): boolean => inputs[name] === UNKNOWN);
}

/**
 * The inputs whose values are known, as the evaluator reads them.
 *
 * @param inputs - The composite's inputs for this call.
 * @returns Each input that is a string.
 */
function knownInputs(inputs: Inputs): Readonly<Record<string, string>> {
  const entries = Object.entries(inputs);
  const known = entries.filter((entry): entry is [string, string] => entry[1] !== UNKNOWN);
  return Object.fromEntries(known);
}

/**
 * A composite step's `with:` value, resolved when it reads the composite's
 * inputs. A lookup the evaluator does not model throws.
 *
 * @param value - The raw value.
 * @param inputs - The composite's inputs for this call.
 * @returns The value the step receives; {@link UNKNOWN} when it reads an
 *   input that is, or the job's status; any other value unchanged.
 */
function resolveValue(value: unknown, inputs: Inputs): unknown {
  if (typeof value !== 'string' || !READS_INPUTS_RE.test(value)) return value;
  if (readsUnknown(value, inputs)) return UNKNOWN;
  const known = knownInputs(inputs);
  return evaluateRunning(value, known);
}

/**
 * A composite's step with its `with:` values resolved.
 *
 * @param step - The step, as the composite declares it.
 * @param inputs - The composite's inputs for this call.
 * @returns The step as it runs.
 */
function resolveStep(step: ICacheStep, inputs: Inputs): ICacheStep {
  const entries = Object.entries(step.with ?? {});
  const resolved = entries.map(([key, value]) => [key, resolveValue(value, inputs)] as const);
  const values = Object.fromEntries(resolved);
  return { ...step, with: values };
}

/**
 * Steps with each local composite they call replaced by the steps it runs.
 * The call itself is dropped: its `with:` values are the composite's inputs,
 * judged where the composite passes them on.
 *
 * @param steps - A job's steps.
 * @returns The steps the job runs.
 */
function expandSteps(steps: readonly ICacheStep[]): readonly ICacheStep[] {
  return steps.flatMap((step): readonly ICacheStep[] => {
    const uses = step.uses ?? '';
    if (!LOCAL_ACTION_RE.test(uses)) return [step];
    const action = loadAction(uses);
    const inputs = inputsOf(action, step);
    const inner = action.runs?.steps ?? [];
    const resolved = inner.map((child): ICacheStep => resolveStep(child, inputs));
    return expandSteps(resolved);
  });
}

/**
 * Whether a step runs setup-node.
 *
 * @param step - The step.
 * @returns True for `actions/setup-node`.
 */
function isSetupNode(step: ICacheStep): boolean {
  return (step.uses ?? '').startsWith(SETUP_NODE);
}

/**
 * Each way one step restores an Actions cache.
 *
 * @param step - The step, composite inputs resolved.
 * @returns One line per way; empty when it restores none.
 */
function cacheRestores(step: ICacheStep): readonly string[] {
  const uses = step.uses ?? '';
  const inputs = step.with ?? {};
  const isCacheOn = Object.hasOwn(inputs, 'cache') && !CACHE_OFF.includes(inputs.cache);
  const isAutoCache =
    isSetupNode(step) && !AUTO_CACHE_OFF.includes(inputs['package-manager-cache']);
  const checks: readonly (readonly [boolean, string])[] = [
    [RESTORE_ACTION_RE.test(uses), 'restores with actions/cache'],
    [isCacheOn, 'sets with.cache'],
    [isAutoCache, 'leaves package-manager-cache on'],
  ];
  const hits = checks.filter(([isHit]): boolean => isHit);
  return hits.map(([, what]): string => `${step.name ?? uses}: ${what}`);
}

export type { ICacheStep };
export { cacheRestores, expandSteps, isSetupNode };
