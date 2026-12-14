/**
 * PR diff base gate.
 *
 * <p>On a pull request CI checks out GitHub's test merge commit, whose
 * parents are the base branch tip and the PR head. `pull_request.base.sha`
 * can lag that tip, and a gate that diffs from it also counts every commit
 * merged to main since as the PR's own change: a lockfile bump merged to
 * main failed the docs-staleness gate on an open PR until it was rebased.
 * `pr-diff-base.sh` resolves the merge commit's first parent instead, once
 * per workflow, and every PR diff gate reads what it resolved.
 *
 * <p>The suite runs the resolver in a throwaway repository, then pins its
 * wiring across every tracked workflow and composite action.
 *
 * Rules:
 *   PDB-1  on the PR's merge commit the resolver outputs its first parent,
 *          so a diff from it holds the PR's files and none merged since
 *   PDB-2  on any other checkout it warns and outputs the event base
 *   PDB-3  on a pull request with no full commit SHA to offer it fails and
 *          writes no output, so no gate diffs from a bad base and passes
 *   PDB-4  off a pull request it outputs an empty base, so each caller
 *          keeps its own fallback
 *   PDB-5  only the two resolver steps and the memory gate's merge-base
 *          checkout read `pull_request.base.sha`; nothing outside a step does
 *   PDB-6  a job that reads `needs.changes.outputs.base_sha` needs `changes`,
 *          and its workflow's `changes` job exports the resolver's output
 *   PDB-7  a job that reads `steps.base.outputs.base_sha` runs the pinned
 *          resolver step, once, before the first step that reads it
 *   PDB-8  each step that runs a staged scan hands it a resolved base: on
 *          an empty `BASE_SHA` it reads the index, empty in CI, and passes
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { parse } from 'yaml';

import { readRepoFile, trackedFiles } from '../Helpers/RepoFiles.js';
import { checkedRun, CLEAN_ENV, git, inTempDir } from '../Helpers/ScratchGit.js';

const THIS_FILE_PATH = fileURLToPath(import.meta.url);
const THIS_DIR = dirname(THIS_FILE_PATH);
const REPO_ROOT = join(THIS_DIR, '../../../');
const RESOLVER_PATH = '.github/scripts/ci/pr-diff-base.sh';
const RESOLVER = join(REPO_ROOT, RESOLVER_PATH);

/** The payload field that can lag the base branch tip. */
const EVENT_BASE = 'github.event.pull_request.base.sha';

/** How a job reads the base its workflow's `changes` job resolved. */
const NEEDS_BASE = 'needs.changes.outputs.base_sha';

/** How a step reads the base its own job resolved. */
const STEPS_BASE = 'steps.base.outputs.base_sha';

/** The resolver step, identical in every job that runs it. */
const RESOLVER_STEP = {
  name: 'Resolve the diff base',
  id: 'base',
  env: {
    PR_HEAD_SHA: '${{ github.event.pull_request.head.sha }}',
    EVENT_BASE_SHA: '${{ github.event.pull_request.base.sha }}',
  },
  run: `bash ${RESOLVER_PATH}`,
};

/** Every step allowed to read the event base, as `file#job/step`, in file order. */
const EVENT_BASE_READERS = [
  '.github/workflows/pr-body-check.yml#body-check/Resolve the diff base',
  '.github/workflows/pr.yml#changes/Resolve the diff base',
  // The one gate left on the event base: the memory gate's base tree.
  '.github/workflows/pr.yml#package-factory/Check out the merge base',
];

/** A step that runs a staged scan, by its npm script or its file. */
const STAGED_SCAN = /\blint:(?:pii-staged|plan-refs)\b|\bcheck-(?:staged-pii|plan-refs)\./u;

/** A step that runs a staged scan, as `file#job/step`, and the `BASE_SHA` it sets. */
type ScanBase = readonly [step: string, baseSha: string | undefined];

/** Every step that runs a staged scan, and the base it hands it, in file order. */
const STAGED_SCAN_BASES: readonly ScanBase[] = [
  [
    '.github/workflows/pr-body-check.yml#body-check/Added lines cite no local planning IDs',
    `\${{ ${STEPS_BASE} }}`,
  ],
  [
    '.github/workflows/pr.yml#pii-scan/Added lines carry no known real PII value',
    `\${{ ${NEEDS_BASE} }}`,
  ],
];

/** A tracked workflow, or a composite action's metadata. */
const ACTIONS_FILE = /^\.github\/(?:workflows\/[^/]+|actions\/[^/]+\/action)\.ya?ml$/u;

/** The parts of a step this suite reads. */
interface IStep {
  readonly id?: string;
  readonly name?: string;
  readonly run?: string;
  readonly env?: Readonly<Record<string, string>>;
}

/** The parts of a job this suite reads; a composite's `runs` has the same `steps`. */
interface IJob {
  readonly needs?: string | readonly string[];
  readonly outputs?: Readonly<Record<string, string>>;
  readonly steps?: readonly IStep[];
}

/** A workflow, or a composite action's metadata. */
interface IActionsFile {
  readonly jobs?: Readonly<Record<string, IJob>>;
  readonly runs?: IJob;
}

/** A scratch PR whose base branch gained a commit after the PR opened. */
interface IScratchPr {
  readonly dir: string;
  /** The base tip the PR opened against: what `pull_request.base.sha` can still say. */
  readonly staleBase: string;
  /** The base tip since: the merge commit's first parent. */
  readonly baseTip: string;
  /** The PR head: the merge commit's second parent. */
  readonly head: string;
}

/** The pull request a resolver run sees. */
interface IPrEvent {
  readonly prHead: string;
  readonly eventBase: string;
}

/** What one resolver run printed and wrote. */
interface IResolverRun {
  readonly stdout: string;
  /** `$GITHUB_OUTPUT`'s text; empty when the run wrote nothing. */
  readonly output: string;
}

/**
 * Parse a workflow or composite action.
 *
 * @param path - Repo-relative path.
 * @returns The parsed file.
 */
function loadActionsFile(path: string): IActionsFile {
  const text = readRepoFile(path);
  return parse(text) as IActionsFile;
}

/**
 * A file's jobs, with a composite's `runs` standing in as its one job.
 *
 * @param path - Repo-relative path.
 * @returns `[job id, job]` pairs in file order.
 */
function jobsOf(path: string): readonly (readonly [string, IJob])[] {
  const file = loadActionsFile(path);
  const jobs = file.jobs ?? { runs: file.runs ?? {} };
  return Object.entries(jobs);
}

/**
 * How this suite names a step.
 *
 * @param path - Repo-relative path.
 * @param jobId - The step's job.
 * @param step - The step.
 * @returns The step as `file#job/step`.
 */
function stepLabel(path: string, jobId: string, step: IStep): string {
  return `${path}#${jobId}/${step.name ?? step.id ?? ''}`;
}

/**
 * Every step of a file that mentions an expression.
 *
 * @param path - Repo-relative path.
 * @param expression - Text the step's parsed form must contain.
 * @returns Each reader as `file#job/step`, in file order.
 */
function stepsReading(path: string, expression: string): readonly string[] {
  return jobsOf(path).flatMap(([jobId, job]): string[] => {
    const steps = job.steps ?? [];
    const readers = steps.filter((step): boolean => JSON.stringify(step).includes(expression));
    return readers.map((step): string => stepLabel(path, jobId, step));
  });
}

/**
 * Every step of a file that runs a staged scan, with the base it hands it.
 *
 * @param path - Repo-relative path.
 * @returns Each scan's step and `BASE_SHA`, in file order.
 */
function stagedScanBases(path: string): readonly ScanBase[] {
  return jobsOf(path).flatMap(([jobId, job]): ScanBase[] => {
    const steps = job.steps ?? [];
    const scans = steps.filter((step): boolean => STAGED_SCAN.test(step.run ?? ''));
    return scans.map((step): ScanBase => [stepLabel(path, jobId, step), step.env?.BASE_SHA]);
  });
}

/**
 * A `JSON.stringify` replacer that leaves out every `steps` list.
 *
 * @param key - The property's name.
 * @param value - The property's value.
 * @returns The value, or undefined for a `steps` list.
 */
function dropSteps(key: string, value: unknown): unknown {
  return key === 'steps' ? undefined : value;
}

/**
 * Whether anything but a step mentions an expression: a job's `if`, `env`
 * or outputs, or the workflow's own `env`.
 *
 * @param path - Repo-relative path.
 * @param expression - Text to look for.
 * @returns True when the file with every `steps` list dropped contains it.
 */
function readsOutsideSteps(path: string, expression: string): boolean {
  const file = loadActionsFile(path);
  const text = JSON.stringify(file, dropSteps);
  return text.includes(expression);
}

/**
 * Every job of a file that mentions an expression anywhere: a step, its
 * `if`, its `env` or its outputs.
 *
 * @param path - Repo-relative path.
 * @param expression - Text the job's parsed form must contain.
 * @returns `[job id, job]` pairs in file order.
 */
function jobsReading(path: string, expression: string): readonly (readonly [string, IJob])[] {
  return jobsOf(path).filter(([, job]): boolean => JSON.stringify(job).includes(expression));
}

/**
 * The jobs a job needs, whether it names one or a list.
 *
 * @param job - A workflow job.
 * @returns The job ids.
 */
function needsOf(job: IJob): readonly string[] {
  return [job.needs ?? []].flat();
}

/**
 * Jobs that read the base `changes` resolves without the wiring that
 * delivers it. GitHub reads an output of a job not in `needs`, or one its
 * job does not export, as empty, and a gate handed an empty base passes.
 *
 * @param path - Repo-relative path.
 * @returns Each unwired reader as `file#job`.
 */
function unwiredBaseReaders(path: string): readonly string[] {
  const changes = jobsOf(path).find(([jobId]): boolean => jobId === 'changes');
  const isExported = changes?.[1].outputs?.base_sha === `\${{ ${STEPS_BASE} }}`;
  const readers = jobsReading(path, NEEDS_BASE);
  const unwired = readers.filter(
    ([, job]): boolean => !isExported || !needsOf(job).includes('changes'),
  );
  return unwired.map(([jobId]): string => `${path}#${jobId}`);
}

/** A job that reads its own resolver's output. */
interface IResolverJob {
  readonly label: string;
  readonly steps: readonly IStep[];
}

/**
 * Jobs that read the base a step of their own resolved.
 *
 * @param path - Repo-relative path.
 * @returns Each such job and its steps.
 */
function resolverJobs(path: string): readonly IResolverJob[] {
  const readers = jobsReading(path, STEPS_BASE);
  return readers.map(([jobId, job]): IResolverJob => ({
    label: `${path}#${jobId}`,
    steps: job.steps ?? [],
  }));
}

/**
 * Indexes of the steps a predicate picks.
 *
 * @param steps - A job's steps.
 * @param pick - Which steps to keep.
 * @returns Their indexes, ascending.
 */
function indexesWhere(steps: readonly IStep[], pick: (step: IStep) => boolean): readonly number[] {
  return steps.flatMap((step, at): number[] => (pick(step) ? [at] : []));
}

/** Every tracked workflow and composite action. */
const ACTIONS_FILES = trackedFiles().filter((path): boolean => ACTIONS_FILE.test(path));

/** The jobs whose steps read their own resolver's output. */
const RESOLVER_JOBS = ACTIONS_FILES.flatMap(resolverJobs);

/**
 * Commit one new file.
 *
 * @param dir - Repository root.
 * @param name - File to add; its content is its name.
 * @returns The new commit's SHA.
 */
function commitFile(dir: string, name: string): string {
  const path = join(dir, name);
  writeFileSync(path, `${name}\n`);
  git(dir, 'add', '--', name);
  git(dir, 'commit', '-q', '-m', name);
  return git(dir, 'rev-parse', 'HEAD');
}

/**
 * Build a PR that adds `pr.txt` while its base gains `main.txt`, and check
 * out the merge commit GitHub would test: parents [base tip, PR head].
 *
 * @param dir - Empty directory to initialise.
 * @returns The PR's commits.
 */
function seedScratchPr(dir: string): IScratchPr {
  git(dir, 'init', '-q');
  const staleBase = commitFile(dir, 'base.txt');
  git(dir, 'checkout', '-q', '-b', 'pr');
  const head = commitFile(dir, 'pr.txt');
  git(dir, 'checkout', '-q', '--detach', staleBase);
  const baseTip = commitFile(dir, 'main.txt');
  git(dir, 'merge', '-q', '--no-ff', '-m', 'merge', head);
  return { dir, staleBase, baseTip, head };
}

/**
 * Push to the PR after GitHub built its merge commit, which stays checked out.
 *
 * @param pr - A seeded scratch PR.
 * @returns The event a run on the old merge commit sees.
 */
function pushAfterMerge(pr: IScratchPr): IPrEvent {
  const merge = git(pr.dir, 'rev-parse', 'HEAD');
  git(pr.dir, 'checkout', '-q', 'pr');
  const newHead = commitFile(pr.dir, 'pr-2.txt');
  git(pr.dir, 'checkout', '-q', '--detach', merge);
  return { prHead: newHead, eventBase: pr.staleBase };
}

/**
 * Check out the PR head itself, which has no second parent.
 *
 * @param pr - A seeded scratch PR.
 * @returns The event a run on the PR head sees.
 */
function checkOutHead(pr: IScratchPr): IPrEvent {
  git(pr.dir, 'checkout', '-q', '--detach', pr.head);
  return { prHead: pr.head, eventBase: pr.staleBase };
}

/**
 * Run the resolver in a scratch repo.
 *
 * @param dir - Repository root.
 * @param event - The PR head and event base it sees.
 * @param status - The exit status the run must end with.
 * @returns What it printed and wrote to `$GITHUB_OUTPUT`.
 */
function runResolver(dir: string, event: IPrEvent, status = 0): IResolverRun {
  const outputFile = join(dir, '.git', 'github-output');
  writeFileSync(outputFile, '');
  const shas = { PR_HEAD_SHA: event.prHead, EVENT_BASE_SHA: event.eventBase };
  const env = { ...CLEAN_ENV, ...shas, GITHUB_OUTPUT: outputFile };
  const stdout = checkedRun('bash', [RESOLVER], { cwd: dir, env, okStatuses: [status] });
  const output = readFileSync(outputFile, 'utf8');
  return { stdout, output };
}

/**
 * The `$GITHUB_OUTPUT` text that hands callers a base.
 *
 * @param sha - The base; empty off a pull request.
 * @returns The output line.
 */
function baseOutput(sha: string): string {
  return `base_sha=${sha}\n`;
}

/** What the merge-commit run observed. */
interface IFirstParentProof {
  readonly run: IResolverRun;
  readonly baseTip: string;
  readonly resolvedDiff: string;
  readonly staleDiff: string;
}

/**
 * Resolve the base on a PR's merge commit, then diff from it and from the
 * stale event base.
 *
 * @param dir - Empty directory for the scratch PR.
 * @returns The run and both diffs' file lists.
 */
function proveFirstParent(dir: string): IFirstParentProof {
  const pr = seedScratchPr(dir);
  const run = runResolver(dir, { prHead: pr.head, eventBase: pr.staleBase });
  const resolved = run.output.replace(/^base_sha=|\n$/gu, '');
  const resolvedDiff = git(dir, 'diff', '--name-only', `${resolved}...HEAD`);
  const staleDiff = git(dir, 'diff', '--name-only', `${pr.staleBase}...HEAD`);
  return { run, baseTip: pr.baseTip, resolvedDiff, staleDiff };
}

/** A checkout other than the PR's merge commit. */
interface IOtherCheckout {
  readonly label: string;
  readonly arrange: (pr: IScratchPr) => IPrEvent;
}

const OTHER_CHECKOUTS: readonly IOtherCheckout[] = [
  { label: 'the PR moved after its merge commit was built', arrange: pushAfterMerge },
  { label: 'the checkout is not a merge commit', arrange: checkOutHead },
];

/** A well-formed SHA; the resolver judges an event base by its form alone. */
const WELL_FORMED_SHA = 'f'.repeat(40);

/** Event bases no gate can diff from. */
const UNUSABLE_BASES = [
  { label: 'empty', eventBase: '' },
  { label: 'a branch name', eventBase: 'main' },
  { label: 'an abbreviated SHA', eventBase: WELL_FORMED_SHA.slice(0, 7) },
  { label: 'a SHA with a second output line', eventBase: `${WELL_FORMED_SHA}\nsrc=false` },
] as const;

describe('PrDiffBaseGate', () => {
  it('[PDB-1] Resolver_OnThePrMergeCommit_ShouldOutputItsFirstParent', () => {
    const proof = inTempDir(proveFirstParent);
    const expected = baseOutput(proof.baseTip);
    expect(proof.run.output).toBe(expected);
    expect(proof.run.stdout).not.toContain('::warning::');
    expect(proof.resolvedDiff).toBe('pr.txt');
    expect(proof.staleDiff).toBe('main.txt\npr.txt');
  });

  it.each(OTHER_CHECKOUTS)(
    '[PDB-2] Resolver_OtherCheckout_ShouldWarnAndUseTheEventBase ($label)',
    ({ arrange }) => {
      const proof = inTempDir((dir): readonly [IResolverRun, string] => {
        const pr = seedScratchPr(dir);
        const event = arrange(pr);
        return [runResolver(dir, event), event.eventBase];
      });
      const [run, eventBase] = proof;
      const expected = baseOutput(eventBase);
      expect(run.output).toBe(expected);
      expect(run.stdout).toContain('::warning::');
    },
  );

  it.each(UNUSABLE_BASES)(
    '[PDB-3] Resolver_UnusableEventBase_ShouldFailWithoutOutput ($label)',
    ({ eventBase }) => {
      const run = inTempDir((dir): IResolverRun => {
        const pr = seedScratchPr(dir);
        const event = checkOutHead(pr);
        return runResolver(dir, { ...event, eventBase }, 1);
      });
      expect(run.output).toBe('');
      expect(run.stdout).toContain('::error::');
    },
  );

  it('[PDB-4] Resolver_OffAPullRequest_ShouldOutputAnEmptyBase', () => {
    const run = inTempDir((dir): IResolverRun => {
      seedScratchPr(dir);
      return runResolver(dir, { prHead: '', eventBase: '' });
    });
    const expected = baseOutput('');
    expect(run.output).toBe(expected);
    expect(run.stdout).not.toMatch(/::(?:warning|error)::/u);
  });

  it('[PDB-5] EventBase_ShouldBeReadOnlyByTheAllowlistedSteps', () => {
    const readers = ACTIONS_FILES.flatMap((path): readonly string[] =>
      stepsReading(path, EVENT_BASE),
    );
    const outside = ACTIONS_FILES.filter((path): boolean => readsOutsideSteps(path, EVENT_BASE));
    expect(readers).toStrictEqual(EVENT_BASE_READERS);
    expect(outside).toStrictEqual([]);
  });

  it('[PDB-6] ResolvedBase_ShouldReachEveryReaderThroughChanges', () => {
    const readers = ACTIONS_FILES.flatMap((path): readonly (readonly [string, IJob])[] =>
      jobsReading(path, NEEDS_BASE),
    );
    const unwired = ACTIONS_FILES.flatMap(unwiredBaseReaders);
    expect(readers.length).toBeGreaterThan(0);
    expect(unwired).toStrictEqual([]);
  });

  it.each(RESOLVER_JOBS)(
    '[PDB-7] ResolverJob_ShouldRunThePinnedResolverFirst ($label)',
    ({ steps }) => {
      const resolverAts = indexesWhere(steps, (step): boolean => step.id === RESOLVER_STEP.id);
      const readerAts = indexesWhere(steps, (step): boolean =>
        JSON.stringify(step).includes(STEPS_BASE),
      );
      const [resolverAt] = resolverAts;
      const firstReaderAt = Math.min(...readerAts);
      expect(resolverAts).toHaveLength(1);
      expect(steps[resolverAt]).toStrictEqual(RESOLVER_STEP);
      expect(resolverAt).toBeLessThan(firstReaderAt);
    },
  );

  it('[PDB-8] StagedScan_ShouldGetAResolvedBase', () => {
    const scans = ACTIONS_FILES.flatMap(stagedScanBases);
    expect(scans).toStrictEqual(STAGED_SCAN_BASES);
  });
});
