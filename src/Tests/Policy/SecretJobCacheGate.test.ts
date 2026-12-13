/**
 * Secret job cache gate.
 *
 * <p>A restored Actions cache is unpacked onto the runner as the runner's
 * user, so an entry can replace any file that user can write, the checked
 * out scripts and installed packages included, before the job's next step
 * runs. Any job that runs on `main` can save an entry, one that runs a
 * dependency's install script included, and a pull-request run restores
 * `main`'s entries. A job that reads a repository secret therefore restores
 * no cache: it installs without the npm cache, and the warm bank tokens
 * reach the E2E-real legs as an artifact from a job that holds no secret,
 * decrypted only when the ciphertext authenticates.
 *
 * Rules:
 *   SJC-1  no job that reads a secret other than `GITHUB_TOKEN` restores an
 *          Actions cache, composites included
 *   SJC-2  the checks see a secret where a job reads one, its workflow's
 *          `env` included, and a restore where a job, or a composite it
 *          calls, makes one
 */

import { basename } from 'node:path';

import { parse } from 'yaml';

import { readRepoFile, trackedFiles } from '../Helpers/RepoFiles.js';
import type { ICacheStep } from '../Helpers/WorkflowCacheSteps.js';
import { cacheRestores, expandSteps } from '../Helpers/WorkflowCacheSteps.js';

const WORKFLOW_PATH = /^\.github\/workflows\/[^/]+\.ya?ml$/u;
/** The body of each `${{ … }}` expression. */
const EXPRESSION_RE = /\$\{\{([\s\S]*?)\}\}/gu;
/** The `secrets` context, bar the run's own `GITHUB_TOKEN`. */
const SECRET_RE = /\bsecrets\b(?!\.GITHUB_TOKEN\b)/u;

type Env = Readonly<Record<string, unknown>>;

/** The parts of a job this suite reads. */
interface IJob {
  readonly env?: Env;
  readonly steps?: readonly ICacheStep[];
}

/** A workflow, as far as this suite reads it. */
interface IWorkflow {
  /** Passed to every job, which may set the same name over it. */
  readonly env?: Env;
  readonly jobs?: Readonly<Record<string, IJob>>;
}

/** One job the checks must read correctly. */
interface IControl {
  readonly label: string;
  readonly job: string;
  readonly isSecretHolder: boolean;
  readonly isRestoring: boolean;
}

const CONTROLS: readonly IControl[] = [
  {
    label: 'E2E-real group C reads secrets and saves the token cache, restoring none',
    job: 'pr.yml#e2e-real-group-c',
    isSecretHolder: true,
    isRestoring: false,
  },
  {
    label: 'unit-tests restores the npm cache through two composites',
    job: 'pr.yml#unit-tests',
    isSecretHolder: false,
    isRestoring: true,
  },
  {
    label: 'the token hand-off restores the token cache and reads no secret',
    job: 'pr.yml#e2e-real-group-c-tokens',
    isSecretHolder: false,
    isRestoring: true,
  },
  {
    label: 'a job reads the secret its workflow-level env names',
    job: 'synthetic.yml#install',
    isSecretHolder: true,
    isRestoring: true,
  },
];

/** A workflow whose only secret is in its workflow-level `env`. */
const WORKFLOW_ENV_SECRET: IWorkflow = {
  env: { NPM_TOKEN: '${{ secrets.NPM_TOKEN }}' },
  jobs: { install: { steps: [{ uses: 'actions/setup-node@v6', with: { cache: 'npm' } }] } },
};

/**
 * A workflow's jobs, each with the workflow's `env` under its own, as the
 * runner passes it: the job's value wins for a name both set.
 *
 * @param doc - The workflow.
 * @param file - Its file name.
 * @returns `[file#job, job]` rows.
 */
function jobsOf(doc: IWorkflow, file: string): readonly (readonly [string, IJob])[] {
  const jobs = Object.entries(doc.jobs ?? {});
  return jobs.map(([key, job]) => {
    const env = { ...doc.env, ...job.env };
    return [`${file}#${key}`, { ...job, env }] as const;
  });
}

/**
 * One tracked workflow's jobs.
 *
 * @param path - The workflow's repo-relative path.
 * @returns `[file#job, job]` rows.
 */
function jobRows(path: string): readonly (readonly [string, IJob])[] {
  const raw = readRepoFile(path);
  const doc = parse(raw) as IWorkflow;
  const file = basename(path);
  return jobsOf(doc, file);
}

/**
 * Every job of every tracked workflow.
 *
 * @returns The jobs, keyed `file#job`.
 */
function allJobs(): Readonly<Record<string, IJob>> {
  const paths = trackedFiles().filter(path => WORKFLOW_PATH.test(path));
  const rows = paths.flatMap(jobRows);
  return Object.fromEntries(rows);
}

/**
 * The jobs the controls name: every tracked workflow's, and the synthetic
 * workflow's.
 *
 * @returns The jobs, keyed `file#job`.
 */
function controlJobs(): Readonly<Record<string, IJob>> {
  const real = allJobs();
  const rows = jobsOf(WORKFLOW_ENV_SECRET, 'synthetic.yml');
  const synthetic = Object.fromEntries(rows);
  return { ...real, ...synthetic };
}

/**
 * Whether a job reads a repository secret: one of its `${{ … }}`
 * expressions names the `secrets` context for more than `GITHUB_TOKEN`.
 *
 * @param job - The job.
 * @returns True when it does.
 */
function isSecretHolder(job: IJob): boolean {
  const text = JSON.stringify(job);
  const expressions = [...text.matchAll(EXPRESSION_RE)];
  return expressions.some(([, body = '']) => SECRET_RE.test(body));
}

/**
 * Each way a job restores an Actions cache, composites included.
 *
 * @param row - The job's `file#job` key, and the job.
 * @returns One `file#job: step: how` line per restore.
 */
function restoresOf(row: readonly [string, IJob]): readonly string[] {
  const [key, job] = row;
  const steps = expandSteps(job.steps ?? []);
  const restores = steps.flatMap(cacheRestores);
  return restores.map(what => `${key}: ${what}`);
}

describe('SecretJobCacheGate', () => {
  it('[SJC-1] SecretJobs_ShouldRestoreNoActionsCache', () => {
    const jobs = allJobs();
    const rows = Object.entries(jobs);
    const holders = rows.filter(([, job]) => isSecretHolder(job));
    const restores = holders.flatMap(restoresOf);
    expect(restores).toEqual([]);
  });

  it.each(CONTROLS)('[SJC-2] $label', control => {
    const job = controlJobs()[control.job] ?? {};
    const isHolder = isSecretHolder(job);
    const restores = restoresOf([control.job, job]);
    expect({ isSecretHolder: isHolder, isRestoring: restores.length > 0 }).toEqual({
      isSecretHolder: control.isSecretHolder,
      isRestoring: control.isRestoring,
    });
  });
});
