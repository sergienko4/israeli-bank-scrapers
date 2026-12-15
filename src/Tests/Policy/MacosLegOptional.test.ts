/**
 * `Validate` treats the bash 3.2 leg as optional, never as vacuous.
 *
 * <p>macOS runners are scarce. The leg can wait in the queue until GitHub
 * gives up, and `needs` then reports it `abandoned` or `cancelled` though no
 * runner ever picked it up. `Validate` excuses exactly that, and only once
 * the run's job records confirm it; a leg that ran must pass, in any attempt.
 * The rows run the committed step under the workflow's own shell, against a
 * `gh` stub that serves the job list.
 *
 * Rules:
 *   MLO-1  `success` and `skipped` pass and `failure` fails without reading
 *          the job list; a `needs` context without the leg reads as skipped
 *   MLO-2  any other result passes, with a warning, only when this attempt
 *          holds one record of the leg, ended `cancelled` with no runner and
 *          no steps, and every attempt that gave the leg a runner shows that
 *          it passed; any sign that it ran now, a record that did not end
 *          `cancelled`, a missing or repeated record, or a list that cannot
 *          be read in full fails
 *   MLO-3  the excuse covers the leg alone: another job that reports any
 *          result but `success` or `skipped` still fails, and the failure
 *          line names it, beside the leg when the leg is not excused
 *   MLO-4  the step reads every attempt's jobs, names the leg as the
 *          workflow does, `Validate` needs the leg, and the job may read
 *          Actions data but write nothing
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { canRunPosixBash } from '../Helpers/HostCapabilities.js';

const THIS_FILE_URL = import.meta.url;
const THIS_FILE_PATH = fileURLToPath(THIS_FILE_URL);
const THIS_DIR = dirname(THIS_FILE_PATH);
const REPO_ROOT = join(THIS_DIR, '../../../');
const WORKFLOW = join(REPO_ROOT, '.github/workflows/pr.yml');

const LEG_KEY = 'portability-macos';
const VALIDATE_KEY = 'validate';
const OTHER_KEY = 'unit-tests';

/** The attempt the step runs in; an earlier one is `ATTEMPT - 1`. */
const ATTEMPT = 3;

/** The run the step is told it belongs to. */
const RUN_ENV = {
  GITHUB_REPOSITORY: 'owner/repo',
  GITHUB_RUN_ID: '42',
  GITHUB_RUN_ATTEMPT: String(ATTEMPT),
};

/** The run's job list, every attempt and every page of it, for {@link RUN_ENV}. */
const JOBS_CALL = [
  'api',
  '--paginate',
  'repos/owner/repo/actions/runs/42/jobs?filter=all&per_page=100',
];

/**
 * `gh` stub. Logs its arguments, then serves `GH_STUB_PAGES` one JSON
 * document per page, as `gh api --paginate` does; without `--paginate` it
 * serves the first page only. A `fail` page exits 1 there, after the pages
 * before it, as a failed request does.
 */
const GH_STUB = `#!/usr/bin/env node
const fs = require('node:fs');
const args = process.argv.slice(2);
fs.appendFileSync(process.env.GH_STUB_LOG, JSON.stringify(args) + '\\n');
if (args[0] !== 'api') process.exit(99);
const pages = JSON.parse(process.env.GH_STUB_PAGES);
const served = args.includes('--paginate') ? pages : pages.slice(0, 1);
for (const page of served) {
  if (page === 'fail') process.exit(1);
  process.stdout.write(JSON.stringify(page) + '\\n');
}
`;

/** The fields that show whether a job ever got a runner. */
interface IRunnerFields {
  readonly runner_id: number | null;
  readonly runner_name: string | null;
  readonly steps: readonly { readonly name: string }[];
}

/** One job as the jobs API lists it, reduced to the fields the step reads. */
interface IJobRecord extends IRunnerFields {
  readonly name: string;
  readonly run_attempt: number;
  readonly conclusion: string | null;
}

/** A record's fields but its name. */
type RecordFields = Omit<IJobRecord, 'name'>;

/** One page of the jobs API's answer. */
interface IJobsPage {
  readonly jobs: readonly IJobRecord[];
}

/** A kind of record a page can hold. */
type RecordKind =
  | 'idle'
  | 'idleNull'
  | 'ran'
  | 'runnerIdOnly'
  | 'runnerNameOnly'
  | 'stepsOnly'
  | 'queued'
  | 'timedOut'
  | 'idleBefore'
  | 'passedBefore'
  | 'failedBefore'
  | 'cancelledBefore'
  | 'other';

const SET_UP_STEP = { name: 'Set up job' };
const NO_RUNNER: IRunnerFields = { runner_id: 0, runner_name: '', steps: [] };
const A_RUNNER: IRunnerFields = { runner_id: 7, runner_name: 'Runner 7', steps: [SET_UP_STEP] };

/** This attempt, and the conclusion of a leg that GitHub gave up on. */
const CANCELLED_NOW = { run_attempt: ATTEMPT, conclusion: 'cancelled' };
const BEFORE = ATTEMPT - 1;

/** Each record kind's fields. */
const RECORD_FIELDS: Readonly<Record<RecordKind, RecordFields>> = {
  idle: { ...NO_RUNNER, ...CANCELLED_NOW },
  idleNull: { runner_id: null, runner_name: null, steps: [], ...CANCELLED_NOW },
  ran: { ...A_RUNNER, ...CANCELLED_NOW },
  runnerIdOnly: { ...NO_RUNNER, runner_id: 7, ...CANCELLED_NOW },
  runnerNameOnly: { ...NO_RUNNER, runner_name: 'Runner 7', ...CANCELLED_NOW },
  stepsOnly: { ...NO_RUNNER, steps: [SET_UP_STEP], ...CANCELLED_NOW },
  queued: { ...NO_RUNNER, run_attempt: ATTEMPT, conclusion: null },
  timedOut: { ...NO_RUNNER, run_attempt: ATTEMPT, conclusion: 'timed_out' },
  idleBefore: { ...NO_RUNNER, run_attempt: BEFORE, conclusion: 'cancelled' },
  passedBefore: { ...A_RUNNER, run_attempt: BEFORE, conclusion: 'success' },
  failedBefore: { ...A_RUNNER, run_attempt: BEFORE, conclusion: 'failure' },
  cancelledBefore: { ...A_RUNNER, run_attempt: BEFORE, conclusion: 'cancelled' },
  other: {
    runner_id: 9,
    runner_name: 'Runner 9',
    steps: [SET_UP_STEP],
    run_attempt: ATTEMPT,
    conclusion: null,
  },
};

/** The job an `other` record names: one that ran beside the leg. */
const OTHER_JOB = 'Validate';

/** One page of record kinds, or a request that fails at that page. */
type Page = readonly RecordKind[] | 'fail';

/** What the stub serves, page by page. */
type Served = readonly Page[];

/** What a run of the step did. */
interface IOutcome {
  readonly exitCode: number;
  readonly didWarn: boolean;
  readonly didError: boolean;
  readonly didReadJobs: boolean;
}

/** What the step is given: each needed job's result, and the job list. */
interface IStepInput {
  readonly results: Readonly<Record<string, string>>;
  readonly served: Served;
}

/** One row: the step's input and the outcome it must produce. */
interface IScenario extends IStepInput {
  readonly label: string;
  readonly expected: IOutcome;
}

/** What one run left behind. */
interface IStepRun {
  readonly status: number;
  readonly stdout: string;
  readonly calls: readonly (readonly string[])[];
}

const PASSED: IOutcome = { exitCode: 0, didWarn: false, didError: false, didReadJobs: false };
const FAILED: IOutcome = { exitCode: 1, didWarn: false, didError: true, didReadJobs: false };
const EXCUSED: IOutcome = { exitCode: 0, didWarn: true, didError: false, didReadJobs: true };
const REFUSED: IOutcome = { exitCode: 1, didWarn: false, didError: true, didReadJobs: true };
const EXCUSED_YET_FAILED: IOutcome = { ...REFUSED, didWarn: true };

const IDLE_PAGES: Served = [['other', 'idle']];
const UNREADABLE: Served = ['fail'];

const MLO1_ROWS: readonly IScenario[] = [
  {
    label: 'success passes without reading the job list',
    results: { changes: 'success', [LEG_KEY]: 'success' },
    served: UNREADABLE,
    expected: PASSED,
  },
  {
    label: 'skipped passes without reading the job list',
    results: { changes: 'success', [LEG_KEY]: 'skipped' },
    served: UNREADABLE,
    expected: PASSED,
  },
  {
    label: 'failure fails, even when a record shows no runner',
    results: { changes: 'success', [LEG_KEY]: 'failure' },
    served: IDLE_PAGES,
    expected: FAILED,
  },
  {
    label: 'a needs context without the leg reads as skipped',
    results: { changes: 'success' },
    served: UNREADABLE,
    expected: PASSED,
  },
];

const MLO2_ROWS: readonly IScenario[] = [
  {
    label: 'abandoned with no runner passes with a warning',
    results: { [LEG_KEY]: 'abandoned' },
    served: IDLE_PAGES,
    expected: EXCUSED,
  },
  {
    label: 'cancelled with null runner fields passes with a warning',
    results: { [LEG_KEY]: 'cancelled' },
    served: [['idleNull']],
    expected: EXCUSED,
  },
  {
    label: 'a record on a later page is found',
    results: { [LEG_KEY]: 'abandoned' },
    served: [['other'], ['idle']],
    expected: EXCUSED,
  },
  {
    label: 'cancelled after a runner picked it up fails',
    results: { [LEG_KEY]: 'cancelled' },
    served: [['ran']],
    expected: REFUSED,
  },
  {
    label: 'a runner id alone shows it ran',
    results: { [LEG_KEY]: 'abandoned' },
    served: [['runnerIdOnly']],
    expected: REFUSED,
  },
  {
    label: 'a runner name alone shows it ran',
    results: { [LEG_KEY]: 'abandoned' },
    served: [['runnerNameOnly']],
    expected: REFUSED,
  },
  {
    label: 'steps alone show it ran',
    results: { [LEG_KEY]: 'abandoned' },
    served: [['stepsOnly']],
    expected: REFUSED,
  },
  {
    label: 'no record of the leg fails',
    results: { [LEG_KEY]: 'abandoned' },
    served: [['other']],
    expected: REFUSED,
  },
  {
    label: 'two records of the leg in this attempt fail',
    results: { [LEG_KEY]: 'abandoned' },
    served: [['idle'], ['idle']],
    expected: REFUSED,
  },
  {
    label: 'a record that has not ended fails',
    results: { [LEG_KEY]: 'cancelled' },
    served: [['queued']],
    expected: REFUSED,
  },
  {
    label: 'a record that ended other than cancelled fails',
    results: { [LEG_KEY]: 'cancelled' },
    served: [['timedOut']],
    expected: REFUSED,
  },
  {
    label: 'no runner in an earlier attempt either passes with a warning',
    results: { [LEG_KEY]: 'cancelled' },
    served: [['idleBefore'], ['idle']],
    expected: EXCUSED,
  },
  {
    label: 'a pass in an earlier attempt passes with a warning',
    results: { [LEG_KEY]: 'cancelled' },
    served: [['passedBefore', 'idle']],
    expected: EXCUSED,
  },
  {
    label: 'a failure in an earlier attempt fails',
    results: { [LEG_KEY]: 'cancelled' },
    served: [['failedBefore', 'idle']],
    expected: REFUSED,
  },
  {
    label: 'a timeout or cancel in an earlier attempt, after a runner took it, fails',
    results: { [LEG_KEY]: 'cancelled' },
    served: [['cancelledBefore', 'idle']],
    expected: REFUSED,
  },
  {
    label: 'records of earlier attempts alone fail',
    results: { [LEG_KEY]: 'cancelled' },
    served: [['idleBefore']],
    expected: REFUSED,
  },
  {
    label: 'an unreadable job list fails',
    results: { [LEG_KEY]: 'abandoned' },
    served: UNREADABLE,
    expected: REFUSED,
  },
  {
    label: 'a list that fails after a page showing no runner fails',
    results: { [LEG_KEY]: 'abandoned' },
    served: [['idle'], 'fail'],
    expected: REFUSED,
  },
];

/** An MLO-3 row: also the jobs the failure line names, as the step joins them. */
interface INamingScenario extends IScenario {
  readonly named: string;
}

/** Another failed job, beside a leg that no record excuses. */
const LEG_AND_OTHER = `${LEG_KEY},${OTHER_KEY}`;

const MLO3_ROWS: readonly INamingScenario[] = [
  {
    label: 'excusing an abandoned leg still fails a failed job, named alone',
    results: { [LEG_KEY]: 'abandoned', [OTHER_KEY]: 'failure', changes: 'success' },
    served: IDLE_PAGES,
    expected: EXCUSED_YET_FAILED,
    named: OTHER_KEY,
  },
  {
    label: 'excusing a cancelled leg still fails a cancelled job, named alone',
    results: { [LEG_KEY]: 'cancelled', [OTHER_KEY]: 'cancelled', changes: 'success' },
    served: IDLE_PAGES,
    expected: EXCUSED_YET_FAILED,
    named: OTHER_KEY,
  },
  {
    label: 'excusing an abandoned leg still fails an abandoned job, named alone',
    results: { [LEG_KEY]: 'abandoned', [OTHER_KEY]: 'abandoned', changes: 'success' },
    served: IDLE_PAGES,
    expected: EXCUSED_YET_FAILED,
    named: OTHER_KEY,
  },
  {
    label: 'a leg that ran is named beside a failed job',
    results: { [LEG_KEY]: 'cancelled', [OTHER_KEY]: 'failure', changes: 'success' },
    served: [['ran']],
    expected: REFUSED,
    named: LEG_AND_OTHER,
  },
  {
    label: 'a leg whose job list cannot be read is named beside a failed job',
    results: { [LEG_KEY]: 'cancelled', [OTHER_KEY]: 'failure', changes: 'success' },
    served: UNREADABLE,
    expected: REFUSED,
    named: LEG_AND_OTHER,
  },
];

/** Workflow fields this suite reads. */
interface IWorkflowDoc {
  readonly defaults?: { readonly run?: { readonly shell?: string } };
  readonly jobs: Readonly<Record<string, IJobDoc>>;
}

/** Job fields this suite reads. */
interface IJobDoc {
  readonly name?: string;
  readonly needs?: readonly string[] | string;
  readonly permissions?: Readonly<Record<string, string>>;
  readonly steps?: readonly IStepDoc[];
}

/** Step fields this suite reads. */
interface IStepDoc {
  readonly env?: Readonly<Record<string, string>>;
  readonly run?: string;
}

/**
 * Parse the workflow.
 * @returns The parsed document.
 */
function loadWorkflow(): IWorkflowDoc {
  const text = readFileSync(WORKFLOW, 'utf8');
  return parse(text) as IWorkflowDoc;
}

/**
 * A job by key.
 * @param doc - Parsed workflow.
 * @param key - Job key.
 * @returns The job, or an empty one when the workflow has no job by that key.
 */
function jobOf(doc: IWorkflowDoc, key: string): IJobDoc {
  return doc.jobs[key] ?? {};
}

/**
 * The aggregator's step.
 * @param doc - Parsed workflow.
 * @returns Validate's only step; throws unless there is exactly one.
 */
function validateStep(doc: IWorkflowDoc): IStepDoc {
  const steps = jobOf(doc, VALIDATE_KEY).steps ?? [];
  if (steps.length !== 1) throw new RangeError(`expected one step, found ${String(steps.length)}`);
  return steps[0];
}

/**
 * The leg's name as the step looks it up.
 * @param doc - Parsed workflow.
 * @returns The step's `MACOS_JOB`.
 */
function legName(doc: IWorkflowDoc): string {
  return validateStep(doc).env?.MACOS_JOB ?? '';
}

/**
 * A `needs` context made of each job's result.
 * @param results - Each needed job's result, by job key.
 * @returns The context as JSON.
 */
function needsJson(results: Readonly<Record<string, string>>): string {
  const entries = Object.entries(results).map(([job, result]): [string, object] => [
    job,
    { result, outputs: {} },
  ]);
  const context = Object.fromEntries(entries);
  return JSON.stringify(context);
}

/**
 * A record of one kind.
 * @param kind - The record kind.
 * @param name - The leg's name, which every kind but `other` carries.
 * @returns The record.
 */
function recordOf(kind: RecordKind, name: string): IJobRecord {
  const jobName = kind === 'other' ? OTHER_JOB : name;
  return { name: jobName, ...RECORD_FIELDS[kind] };
}

/**
 * One page of the job list.
 * @param kinds - The records the page holds, in order.
 * @param name - The leg's name.
 * @returns The page.
 */
function pageOf(kinds: readonly RecordKind[], name: string): IJobsPage {
  const jobs = kinds.map((kind): IJobRecord => recordOf(kind, name));
  return { jobs };
}

/**
 * What the stub serves, as its `GH_STUB_PAGES`.
 * @param served - Pages of record kinds, each of which may fail instead.
 * @param name - The leg's name.
 * @returns The pages as JSON.
 */
function pagesJson(served: Served, name: string): string {
  const pages = served.map((page): IJobsPage | 'fail' =>
    page === 'fail' ? page : pageOf(page, name),
  );
  return JSON.stringify(pages);
}

/**
 * The environment a run sees: the stub first on `PATH`, plus the step's input.
 * @param dir - Directory holding the stub.
 * @param doc - Parsed workflow.
 * @param input - Each needed job's result, and the job list.
 * @returns The environment.
 */
function stepEnv(dir: string, doc: IWorkflowDoc, input: IStepInput): NodeJS.ProcessEnv {
  const name = legName(doc);
  const stub = {
    PATH: `${dir}${delimiter}${process.env.PATH ?? ''}`,
    GH_STUB_LOG: join(dir, 'gh.log'),
    GH_STUB_PAGES: pagesJson(input.served, name),
  };
  const step = { NEEDS_JSON: needsJson(input.results), GH_TOKEN: 'token', MACOS_JOB: name };
  return { ...process.env, ...RUN_ENV, ...stub, ...step };
}

/**
 * Write the `gh` stub into a directory.
 * @param dir - Target directory.
 * @returns The stub's path.
 */
function installStub(dir: string): string {
  const stub = join(dir, 'gh');
  writeFileSync(stub, GH_STUB);
  chmodSync(stub, 0o755);
  return stub;
}

/**
 * The argv Actions runs a step file under: the workflow's `defaults.run.shell`.
 * @param doc - Parsed workflow.
 * @param file - The step's script file.
 * @returns The command and its arguments.
 */
function shellArgv(doc: IWorkflowDoc, file: string): readonly string[] {
  const tokens = (doc.defaults?.run?.shell ?? '').split(' ').filter(token => token !== '');
  return tokens.map(token => (token === '{0}' ? file : token));
}

/**
 * The `gh` calls the stub logged.
 * @param dir - Directory holding the stub's log.
 * @returns Each call's arguments, in order.
 */
function loggedCalls(dir: string): readonly (readonly string[])[] {
  const log = join(dir, 'gh.log');
  if (!existsSync(log)) return [];
  const lines = readFileSync(log, 'utf8').split('\n');
  return lines.filter(line => line !== '').map(line => JSON.parse(line) as string[]);
}

/**
 * Run the committed step the way Actions does: from a file, under the
 * workflow's shell, with the stub `gh` first on `PATH`.
 * @param dir - Throwaway directory.
 * @param input - Each needed job's result, and the job list.
 * @returns What the run did.
 */
function runStepIn(dir: string, input: IStepInput): IStepRun {
  const doc = loadWorkflow();
  installStub(dir);
  const file = join(dir, 'step.sh');
  const script = validateStep(doc).run ?? 'exit 99';
  writeFileSync(file, script);
  const [command, ...rest] = shellArgv(doc, file);
  const env = stepEnv(dir, doc, input);
  const result = spawnSync(command, rest, { cwd: dir, encoding: 'utf8', env });
  return { status: result.status ?? -1, stdout: result.stdout, calls: loggedCalls(dir) };
}

/**
 * Run the step in a throwaway directory.
 * @param input - Each needed job's result, and the job list.
 * @returns What the run did.
 */
function runStep(input: IStepInput): IStepRun {
  const temp = tmpdir();
  const prefix = join(temp, 'mlo-');
  const dir = mkdtempSync(prefix);
  try {
    return runStepIn(dir, input);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * What a run amounts to.
 * @param run - The run.
 * @returns Its exit code, annotations and whether it read the job list.
 */
function outcomeOf(run: IStepRun): IOutcome {
  return {
    exitCode: run.status,
    didWarn: run.stdout.includes('::warning::'),
    didError: run.stdout.includes('::error::'),
    didReadJobs: run.calls.length > 0,
  };
}

/**
 * The jobs the aggregator's failure line names.
 * @param stdout - The step's output.
 * @returns The comma-separated job keys, or empty when no line names any.
 */
function namedFailures(stdout: string): string {
  const match = /^::error::Validate gate FAILED[^:]*: (.*)$/m.exec(stdout);
  return match?.[1] ?? '';
}

describe('MacosLegOptional', () => {
  it.each(MLO1_ROWS)('[MLO-1] $label', scenario => {
    if (canRunPosixBash(process.platform)) {
      const run = runStep(scenario);
      const outcome = outcomeOf(run);
      expect(outcome).toEqual(scenario.expected);
    }
  });

  it.each(MLO2_ROWS)('[MLO-2] $label', scenario => {
    if (canRunPosixBash(process.platform)) {
      const run = runStep(scenario);
      const outcome = outcomeOf(run);
      expect(outcome).toEqual(scenario.expected);
    }
  });

  it.each(MLO3_ROWS)('[MLO-3] $label', scenario => {
    if (canRunPosixBash(process.platform)) {
      const run = runStep(scenario);
      const outcome = outcomeOf(run);
      const failed = namedFailures(run.stdout);
      expect(outcome).toEqual(scenario.expected);
      expect(failed).toBe(scenario.named);
    }
  });

  it("[MLO-4] reads every page of every attempt's jobs, once", () => {
    if (canRunPosixBash(process.platform)) {
      const run = runStep({ results: { [LEG_KEY]: 'abandoned' }, served: IDLE_PAGES });
      expect(run.calls).toEqual([JOBS_CALL]);
    }
  });

  it('[MLO-4] Validate needs the leg, so its result is never missing', () => {
    const doc = loadWorkflow();
    const needs = [jobOf(doc, VALIDATE_KEY).needs ?? []].flat();
    expect(needs).toContain(LEG_KEY);
  });

  it('[MLO-4] the step names the leg as the workflow does, and no other job shares it', () => {
    const doc = loadWorkflow();
    const name = legName(doc);
    const leg = jobOf(doc, LEG_KEY);
    const sharing = Object.values(doc.jobs).filter((job): boolean => job.name === name);
    expect(name).toBe(leg.name);
    expect(sharing).toHaveLength(1);
  });

  it('[MLO-4] Validate may read Actions data but write nothing', () => {
    const doc = loadWorkflow();
    const validate = jobOf(doc, VALIDATE_KEY);
    expect(validate.permissions).toEqual({ contents: 'read', actions: 'read' });
  });
});
