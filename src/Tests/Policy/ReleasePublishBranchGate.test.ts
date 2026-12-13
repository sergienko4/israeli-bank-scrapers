/**
 * Release publish branch gate.
 *
 * <p>`main-pipeline.yml` calls the release workflow on every push to `main`,
 * and a maintainer can also dispatch it on any branch or tag; `docs.yml` can
 * be dispatched on its own. In a called workflow `github.ref` is the caller's
 * ref, and every job checks that ref out. release-please, though, always
 * releases `main`: it reads the repository's default branch, never the ref
 * the run started on.
 *
 * <p>Unguarded, a run on a feature branch would publish that branch to npm,
 * with provenance, under a release cut from `main`, and add that branch's
 * upgrade notes to it; `force_publish` would publish a branch with no release
 * at all; and a dispatched docs run would deploy a branch's site. A run on
 * another ref also uses that ref's copy of these files, so the guards stop a
 * mistaken dispatch, not a hostile branch: the environments' deployment-branch
 * rules are the binding control, so the jobs that ship must name them. The
 * guards keep the workflow from trying, and keep a refused attempt red.
 *
 * <p>The jobs that publish also build on a clean runner. A restored Actions
 * cache is unpacked before `npm ci` or `pip install` runs, and any job on
 * `main` can save entries these jobs would restore.
 *
 * <p>Conditions run through the GitHub expression evaluator and gate scripts
 * run under bash, so an edit that changes what they decide fails here
 * whatever its wording.
 *
 * Rules:
 *   RPB-1  only a run on `main` publishes: the refusal step, `release_created`
 *          and `publish` decide each way a run can start as the table says
 *   RPB-2  a refused `force_publish` fails the run before release-please runs
 *   RPB-3  a release that is created but not published fails the run
 *   RPB-4  the docs site deploys from `main` only
 *   RPB-5  neither workflow restores an Actions cache, composites included
 *   RPB-6  `publish` and `deploy` run in the environments whose
 *          deployment-branch rules bind them
 *   RPB-7  the upgrade notes come from the release's tag, whatever ref the
 *          run started on
 *   RPB-8  `publish` checks the registry for the version it shipped: the one
 *          release-please reports, else, on a `force_publish` run that cut no
 *          release, the checked-out `package.json`'s; the check runs, and a
 *          failed one fails the run
 */

import { spawnSync } from 'node:child_process';
import { readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'yaml';

import type { IGhaContext, IGhaStatus, INeed, IStepState } from '../Helpers/GhaExpression.js';
import { evaluateIf, evaluateValue, jobStatus } from '../Helpers/GhaExpression.js';
import { canRunPosixBash } from '../Helpers/HostCapabilities.js';
import { readRepoFile } from '../Helpers/RepoFiles.js';
import { createTempRepo, writeTempFile } from '../Helpers/TempRepoTree.js';
import type { ICacheStep } from '../Helpers/WorkflowCacheSteps.js';
import { cacheRestores, expandSteps, isSetupNode } from '../Helpers/WorkflowCacheSteps.js';

const RELEASE_FILE = 'release.yml';
const DOCS_FILE = 'docs.yml';

const MAIN = 'refs/heads/main';
const BRANCH = 'refs/heads/feature';
/** The tag release-please names when it cuts a release. */
const RELEASE_TAG = 'v9.9.9';
const TAG = `refs/tags/${RELEASE_TAG}`;

/** The `if:` fragment that marks the step refusing a forced publish. */
const FORCE_INPUT = 'inputs.force_publish';
const RELEASE_ACTION = 'googleapis/release-please-action@';
const CHECKOUT_ACTION = 'actions/checkout@';
/** The step in `release-complete` that fails unless `publish` succeeded. */
const PUBLISH_RESULT_VAR = 'PUBLISH_RESULT';
/** The registry check `publish` runs, from the checkout's root. */
const VERIFIER = '.github/scripts/ci/verify-npm-publish.sh';
/** Where the stand-in registry check records the version it was asked for. */
const CHECKED_FILE = 'checked-version';
/** A stand-in registry check that records the version it was asked for. */
const RECORD_VERSION = `printf %s "$2" > ${CHECKED_FILE}\n`;
/** The version the scratch checkout's `package.json` declares. */
const PACKAGE_VERSION = '9.9.10';

/** Scratch checkouts this suite made; removed after each test. */
const TREES: string[] = [];

/** Each job that ships, and the environment whose branch rules bind it. */
const SHIPPING_JOBS = [
  [RELEASE_FILE, 'publish', 'npm-publish'],
  [DOCS_FILE, 'deploy', 'github-pages'],
] as const;

/** Status where nothing earlier has failed. */
const RUNNING: IGhaStatus = { success: true, failure: false, cancelled: false };

/** The parts of a step this suite reads. */
interface IStep {
  readonly name?: string;
  readonly if?: string;
  readonly uses?: string;
  readonly run?: string;
  readonly env?: Readonly<Record<string, string>>;
  readonly with?: Readonly<Record<string, unknown>>;
  readonly 'continue-on-error'?: unknown;
}

/** The parts of a job this suite reads. */
interface IJob {
  readonly if?: string;
  readonly environment?: string | { readonly name?: string };
  readonly outputs?: Readonly<Record<string, string>>;
  readonly steps?: readonly IStep[];
  readonly 'continue-on-error'?: unknown;
}

/** A workflow, as far as this suite reads it. */
interface IWorkflow {
  readonly jobs?: Readonly<Record<string, IJob>>;
}

/** What the release workflow decides for one way a run can start. */
interface IVerdict {
  readonly isRefused: boolean;
  readonly isCreated: boolean;
  readonly isPublished: boolean;
}

/** How `publish`'s registry-check step ended, and the version it checked. */
interface IRegistryCheck {
  readonly status: number;
  readonly version: string;
}

/** One way a release run can start. */
interface IScenario {
  readonly label: string;
  readonly ref: string;
  /** Whether release-please cuts a release when it runs. */
  readonly isReleased: boolean;
  readonly isForced: boolean;
  readonly expected: IVerdict;
}

const SCENARIOS: readonly IScenario[] = [
  {
    label: 'a merged release PR on main is published',
    ref: MAIN,
    isReleased: true,
    isForced: false,
    expected: { isRefused: false, isCreated: true, isPublished: true },
  },
  {
    label: 'an ordinary push to main publishes nothing',
    ref: MAIN,
    isReleased: false,
    isForced: false,
    expected: { isRefused: false, isCreated: false, isPublished: false },
  },
  {
    label: 'force_publish on main publishes',
    ref: MAIN,
    isReleased: false,
    isForced: true,
    expected: { isRefused: false, isCreated: true, isPublished: true },
  },
  {
    label: 'force_publish on a branch is refused',
    ref: BRANCH,
    isReleased: false,
    isForced: true,
    expected: { isRefused: true, isCreated: false, isPublished: false },
  },
  {
    label: 'force_publish on a tag is refused',
    ref: TAG,
    isReleased: false,
    isForced: true,
    expected: { isRefused: true, isCreated: false, isPublished: false },
  },
  {
    label: 'a release cut during a branch run is not published',
    ref: BRANCH,
    isReleased: true,
    isForced: false,
    expected: { isRefused: false, isCreated: true, isPublished: false },
  },
];

/**
 * Parse a workflow.
 *
 * @param file - Its file name under `.github/workflows`.
 * @returns The workflow.
 */
function loadWorkflow(file: string): IWorkflow {
  const raw = readRepoFile(`.github/workflows/${file}`);
  return parse(raw) as IWorkflow;
}

/**
 * One job of a workflow.
 *
 * @param file - The workflow's file name.
 * @param key - The job's key.
 * @returns The job, or an empty job when it no longer exists.
 */
function jobOf(file: string, key: string): IJob {
  const doc = loadWorkflow(file);
  return doc.jobs?.[key] ?? {};
}

/**
 * Whether a job or step runs; GitHub reads a missing `if:` as `success()`.
 *
 * @param entry - The job or step.
 * @param context - What its condition can read.
 * @returns True when it runs.
 */
function runsUnder(entry: Pick<IJob, 'if'>, context: IGhaContext): boolean {
  const condition = entry.if ?? 'success()';
  return evaluateIf(condition, context);
}

/**
 * Whether a step is the one refusing a forced publish.
 *
 * @param step - The step.
 * @returns True when its condition reads `force_publish`.
 */
function isRefusal(step: IStep): boolean {
  return (step.if ?? '').includes(FORCE_INPUT);
}

/**
 * Whether a step runs release-please.
 *
 * @param step - The step.
 * @returns True for the release-please action.
 */
function isReleaseAction(step: IStep): boolean {
  return (step.uses ?? '').startsWith(RELEASE_ACTION);
}

/**
 * The `github` and `inputs` contexts of one run.
 *
 * @param scenario - How the run started.
 * @returns The contexts.
 */
function runOf(scenario: IScenario): Pick<IGhaContext, 'github' | 'inputs'> {
  const inputs = { force_publish: String(scenario.isForced) };
  return { github: { ref: scenario.ref }, inputs };
}

/**
 * Whether the refusal step runs, and so fails the job.
 *
 * @param scenario - How the run started.
 * @returns True when it runs; false when no step refuses.
 */
function refuses(scenario: IScenario): boolean {
  const refusal = jobOf(RELEASE_FILE, 'release-please').steps?.find(isRefusal);
  if (refusal === undefined) return false;
  const context: IGhaContext = { needs: {}, status: RUNNING, ...runOf(scenario) };
  return runsUnder(refusal, context);
}

/**
 * The `release_created` output. A refusal comes before release-please (see
 * RPB-2), so after one the release step is skipped and reports nothing.
 *
 * @param scenario - How the run started.
 * @param isRefused - Whether the refusal step ran.
 * @returns The output, as the string GitHub stores.
 */
function createdOf(scenario: IScenario, isRefused: boolean): string {
  const reported = isRefused ? '' : String(scenario.isReleased);
  const outcome = isRefused ? 'skipped' : 'success';
  const release: IStepState = { outcome, outputs: { release_created: reported } };
  const context: IGhaContext = {
    needs: {},
    status: RUNNING,
    steps: { release },
    ...runOf(scenario),
  };
  const output = jobOf(RELEASE_FILE, 'release-please').outputs?.release_created ?? '';
  return evaluateValue(output, context);
}

/**
 * Whether `publish` runs.
 *
 * @param scenario - How the run started.
 * @param releasePlease - What the `release-please` job hands on.
 * @returns True when it runs.
 */
function publishRuns(scenario: IScenario, releasePlease: INeed): boolean {
  const needs = { 'release-please': releasePlease };
  const status = jobStatus(needs, false);
  const context: IGhaContext = { needs, status, ...runOf(scenario) };
  const publish = jobOf(RELEASE_FILE, 'publish');
  return runsUnder(publish, context);
}

/**
 * Play one way a run can start through the workflow's own conditions.
 *
 * @param scenario - How the run started.
 * @returns What the workflow decides.
 */
function verdictOf(scenario: IScenario): IVerdict {
  const isRefused = refuses(scenario);
  const created = createdOf(scenario, isRefused);
  const result = isRefused ? 'failure' : 'success';
  const isPublished = publishRuns(scenario, { result, outputs: { release_created: created } });
  return { isRefused, isCreated: created === 'true', isPublished };
}

/**
 * Run a step's script as Actions does when no `shell:` is set.
 *
 * @param step - The step.
 * @param env - Its `env:`, evaluated.
 * @param cwd - The checkout it runs in; the repository when omitted.
 * @returns The exit status.
 */
function runStep(step: IStep, env: Readonly<Record<string, string>>, cwd?: string): number {
  const script = step.run ?? 'exit 99';
  const options = { cwd, env: { ...process.env, ...env }, encoding: 'utf8' } as const;
  const result = spawnSync('bash', ['-e', '-c', script], options);
  return result.status ?? -1;
}

/**
 * A step's `env:`, each value evaluated.
 *
 * @param step - The step.
 * @param context - What the values can read.
 * @returns The environment.
 */
function envOf(step: IStep, context: IGhaContext): Readonly<Record<string, string>> {
  const entries = Object.entries(step.env ?? {});
  const values = entries.map(([name, value]): [string, string] => [
    name,
    evaluateValue(value, context),
  ]);
  return Object.fromEntries(values);
}

/**
 * What `release-complete` reads once a release was created.
 *
 * @param publishResult - How `publish` ended.
 * @returns The job-level context.
 */
function completeContext(publishResult: string): IGhaContext {
  const outputs = { release_created: 'true', version: '9.9.9' };
  const needs = {
    'release-please': { result: 'success', outputs },
    publish: { result: publishResult, outputs: {} },
  };
  return { needs, status: jobStatus(needs, false) };
}

/**
 * Whether a step is `release-complete`'s publish check.
 *
 * @param step - The step.
 * @returns True when its script reads the publish result.
 */
function isPublishCheck(step: IStep): boolean {
  return (step.run ?? '').includes(PUBLISH_RESULT_VAR);
}

/**
 * Every step a workflow runs, composites expanded.
 *
 * @param file - The workflow's file name.
 * @returns The steps of every job.
 */
function workflowSteps(file: string): readonly ICacheStep[] {
  const jobs = Object.values(loadWorkflow(file).jobs ?? {});
  return jobs.flatMap((job): readonly ICacheStep[] => expandSteps(job.steps ?? []));
}

/**
 * The environment a job runs in; GitHub takes a bare name or a `name:`.
 *
 * @param job - The job.
 * @returns The environment's name; empty when the job names none.
 */
function environmentOf(job: IJob): string {
  const environment = job.environment;
  if (typeof environment === 'string') return environment;
  return environment?.name ?? '';
}

/**
 * Whether a step checks the repository out.
 *
 * @param step - The step.
 * @returns True for `actions/checkout`.
 */
function isCheckout(step: IStep): boolean {
  return (step.uses ?? '').startsWith(CHECKOUT_ACTION);
}

/**
 * The ref a checkout step takes.
 *
 * @param step - The checkout step.
 * @param context - What its `with:` can read.
 * @returns The ref; empty when the step takes the run's own.
 */
function refOf(step: IStep, context: IGhaContext): string {
  const ref = step.with?.ref;
  return typeof ref === 'string' ? evaluateValue(ref, context) : '';
}

/**
 * What `upgrade-notes` reads on a branch run during which release-please cut
 * a release of `main`.
 *
 * @returns The job-level context.
 */
function branchReleaseContext(): IGhaContext {
  const outputs = { release_created: 'true', tag_name: RELEASE_TAG, version: '9.9.9' };
  const needs = { 'release-please': { result: 'success', outputs } };
  return { needs, status: jobStatus(needs, false), github: { ref: BRANCH } };
}

/**
 * Whether a step is `publish`'s registry check.
 *
 * @param step - The step.
 * @returns True when its script runs the verifier.
 */
function isRegistryCheck(step: IStep): boolean {
  return (step.run ?? '').includes(VERIFIER);
}

/**
 * What `publish` reads on `main` once release-please reports a version.
 *
 * @param version - The version it reports; empty when it cut no release.
 * @returns The job-level context.
 */
function publishContext(version: string): IGhaContext {
  const outputs = { release_created: 'true', version };
  const needs = { 'release-please': { result: 'success', outputs } };
  return { needs, status: jobStatus(needs, false), github: { ref: MAIN } };
}

/**
 * A scratch checkout of a package at {@link PACKAGE_VERSION} whose registry
 * check only records the version it was asked for.
 *
 * @returns The checkout's root.
 */
function scratchCheckout(): string {
  const root = createTempRepo();
  TREES.push(root);
  const manifest = JSON.stringify({ name: '@scope/package', version: PACKAGE_VERSION });
  writeTempFile(root, 'package.json', manifest);
  writeTempFile(root, VERIFIER, RECORD_VERSION);
  writeTempFile(root, CHECKED_FILE, '');
  return root;
}

/**
 * Run `publish`'s registry-check step in a scratch checkout.
 *
 * @param step - The step.
 * @param context - What `publish` reads.
 * @returns How the step ended and the version it checked.
 */
function registryCheck(step: IStep, context: IGhaContext): IRegistryCheck {
  const root = scratchCheckout();
  const env = envOf(step, context);
  const status = runStep(step, env, root);
  const checkedPath = join(root, CHECKED_FILE);
  const version = readFileSync(checkedPath, 'utf8');
  return { status, version };
}

afterEach(() => {
  for (const root of TREES.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('ReleasePublishBranchGate', () => {
  it.each(SCENARIOS)('[RPB-1] $label', scenario => {
    const verdict = verdictOf(scenario);
    expect(verdict).toEqual(scenario.expected);
  });

  it('[RPB-2] RefusedForcePublish_ShouldFailBeforeReleasePleaseRuns', () => {
    const job = jobOf(RELEASE_FILE, 'release-please');
    const steps = job.steps ?? [];
    const refusalAt = steps.findIndex(isRefusal);
    const releaseAt = steps.findIndex(isReleaseAction);
    const refusal = steps.find(isRefusal) ?? {};
    expect(refusalAt).toBeGreaterThanOrEqual(0);
    expect(releaseAt).toBeGreaterThan(refusalAt);
    expect([job['continue-on-error'], refusal['continue-on-error']]).toEqual([
      undefined,
      undefined,
    ]);
    if (canRunPosixBash(process.platform)) {
      const status = runStep(refusal, {});
      expect(status).not.toBe(0);
    }
  });

  it.each([
    ['skipped', false],
    ['failure', false],
    ['success', true],
  ])('[RPB-3] ReleaseComplete_WhenPublishIs_%s_ShouldPass_%s', (publishResult, shouldPass) => {
    const job = jobOf(RELEASE_FILE, 'release-complete');
    const context = completeContext(publishResult);
    const check = job.steps?.find(isPublishCheck) ?? {};
    const hasCheck = check.run !== undefined;
    const isJobRun = runsUnder(job, context);
    const isCheckRun = runsUnder(check, { ...context, status: RUNNING });
    expect([hasCheck, isJobRun, isCheckRun]).toEqual([true, true, true]);
    expect([job['continue-on-error'], check['continue-on-error']]).toEqual([undefined, undefined]);
    if (canRunPosixBash(process.platform)) {
      const env = envOf(check, context);
      const status = runStep(check, env);
      expect(status === 0).toBe(shouldPass);
    }
  });

  it.each([
    [MAIN, true],
    [BRANCH, false],
    [TAG, false],
  ])('[RPB-4] DocsDeploy_On_%s_ShouldRun_%s', (ref, shouldRun) => {
    const needs = { build: { result: 'success', outputs: {} } };
    const status = jobStatus(needs, false);
    const deploy = jobOf(DOCS_FILE, 'deploy');
    const isRun = runsUnder(deploy, { needs, status, github: { ref } });
    expect(isRun).toBe(shouldRun);
  });

  it.each([RELEASE_FILE, DOCS_FILE])('[RPB-5] %s_ShouldRestoreNoActionsCache', file => {
    const steps = workflowSteps(file);
    const problems = steps.flatMap(cacheRestores);
    expect(problems).toEqual([]);
    expect(steps.filter(isSetupNode).length).toBeGreaterThan(0);
  });

  it.each(SHIPPING_JOBS)('[RPB-6] %s#%s_ShouldRunInEnvironment_%s', (file, key, environment) => {
    const job = jobOf(file, key);
    const named = environmentOf(job);
    expect(named).toBe(environment);
  });

  it('[RPB-7] UpgradeNotes_OnABranchRunThatCutARelease_ShouldRenderFromTheTag', () => {
    const context = branchReleaseContext();
    const job = jobOf(RELEASE_FILE, 'upgrade-notes');
    const checkouts = (job.steps ?? []).filter(isCheckout);
    const refs = checkouts.map(step => refOf(step, context));
    const isRun = runsUnder(job, context);
    expect({ isRun, refs }).toEqual({ isRun: true, refs: [RELEASE_TAG] });
  });

  it.each([
    ['NoVersion', PACKAGE_VERSION, ''],
    ['ItsVersion', '9.9.9', '9.9.9'],
  ])('[RPB-8] RegistryCheck_WhenReleasePleaseReports_%s_ShouldCheck_%s', (_, version, reported) => {
    const job = jobOf(RELEASE_FILE, 'publish');
    const step = job.steps?.find(isRegistryCheck) ?? {};
    const context = publishContext(reported);
    const isJobRun = runsUnder(job, context);
    const isCheckRun = runsUnder(step, { ...context, status: RUNNING });
    expect(step.run).toContain(VERIFIER);
    expect([isJobRun, isCheckRun]).toEqual([true, true]);
    expect([job['continue-on-error'], step['continue-on-error']]).toEqual([undefined, undefined]);
    if (canRunPosixBash(process.platform)) {
      const check = registryCheck(step, context);
      expect(check).toEqual({ status: 0, version });
    }
  });
});
