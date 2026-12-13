/**
 * WorkflowCacheSteps — the steps a workflow job runs, local composites
 * expanded, and each way a step restores an Actions cache.
 *
 * <p>A restored cache is unpacked onto the runner before the steps after it
 * run, and any job that runs on `main` can save an entry. A job that must
 * not trust such an entry must restore none. A composite is expanded with
 * its inputs resolved, so a cache input it passes on is judged by the value
 * the inner action receives.
 */

import { join } from 'node:path';

import { parse } from 'yaml';

import type { IGhaStatus } from './GhaExpression.js';
import { evaluateValue } from './GhaExpression.js';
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

type Inputs = Readonly<Record<string, string>>;

/** `actions/cache` and its `restore` sub-action; `save` restores nothing. */
const RESTORE_ACTION_RE = /^actions\/cache(?:\/restore)?@/u;
/** A local action: `$/` is this repository's own path, `./` the checkout's. */
const LOCAL_ACTION_RE = /^[$.]\//u;
/** A `with:` value that reads the composite's own inputs. */
const READS_INPUTS_RE = /\$\{\{[\s\S]*\binputs\./u;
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
 * A composite's inputs for one call: its defaults, overlaid with the call's
 * `with:` values.
 *
 * @param action - The composite.
 * @param call - The step that calls it.
 * @returns Each input as the runner passes it: a string.
 */
function inputsOf(action: IAction, call: ICacheStep): Inputs {
  const specs = Object.entries(action.inputs ?? {});
  const defaults = specs.map(([key, spec]) => [key, String(spec.default ?? '')] as const);
  const given = Object.entries(call.with ?? {});
  const passed = given.map(([key, value]) => [key, String(value)] as const);
  return Object.fromEntries([...defaults, ...passed]);
}

/**
 * A composite step's `with:` value, resolved when it reads the composite's
 * inputs. A lookup the evaluator does not model throws.
 *
 * @param value - The raw value.
 * @param inputs - The composite's inputs for this call.
 * @returns The value the step receives; any other value unchanged.
 */
function resolveValue(value: unknown, inputs: Inputs): unknown {
  if (typeof value !== 'string' || !READS_INPUTS_RE.test(value)) return value;
  return evaluateValue(value, { needs: {}, status: RUNNING, inputs });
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
