/**
 * Secret job cache gate.
 *
 * <p>A restored Actions cache is unpacked onto the runner as the runner's
 * user, so an entry can replace any file that user can write, the checked
 * out scripts and installed packages included, before the job's next step
 * runs. Any job that runs on `main` can save an entry, one that runs a
 * dependency's install script included, and a pull-request run restores
 * `main`'s entries. A job that reads a secret therefore restores no cache:
 * it installs without the npm cache, and the warm bank tokens reach the
 * E2E-real legs as an artifact from a job that holds no secret, decrypted
 * only when the ciphertext authenticates.
 *
 * Rules:
 *   SJC-1  no job that reads a secret other than `GITHUB_TOKEN` restores an
 *          Actions cache, composites included
 *   SJC-2  the checks see a secret wherever a job reads one, its workflow's
 *          `env` included, and a restore wherever a job, or a composite it
 *          calls, makes one; a composite input they cannot evaluate, or
 *          one that reads the job's status, counts as a cache turned on
 */

import { cacheRestores, expandSteps } from '../Helpers/WorkflowCacheSteps.js';
import type { IWorkflow, IWorkflowJob } from '../Helpers/WorkflowSecrets.js';
import { allJobs, isSecretHolder, jobsWith } from '../Helpers/WorkflowSecrets.js';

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
  {
    label: "a job that reads only the run's own token holds no secret",
    job: 'run-token.yml#install',
    isSecretHolder: false,
    isRestoring: true,
  },
  {
    label: 'setup-node restores when package-manager-cache is empty, which it reads as true',
    job: 'empty-auto-cache.yml#install',
    isSecretHolder: false,
    isRestoring: true,
  },
  {
    label: "a secret read after a '}}' inside a quoted string is still read",
    job: 'quoted-braces.yml#install',
    isSecretHolder: true,
    isRestoring: true,
  },
  {
    label: "a composite restores when its caller's expression turns the cache on",
    job: 'expression-cache.yml#install',
    isSecretHolder: false,
    isRestoring: true,
  },
  {
    label: 'a composite cache input the checks cannot evaluate counts as a restore',
    job: 'matrix-cache.yml#install',
    isSecretHolder: false,
    isRestoring: true,
  },
  {
    label: "a composite cache input that reads the job's status counts as a restore",
    job: 'status-cache.yml#install',
    isSecretHolder: false,
    isRestoring: true,
  },
];

/** The composite that installs with the npm cache unless told otherwise. */
const SETUP_NODE_DEPS = '$/.github/actions/setup-node-deps';

/** A workflow whose only secret is in its workflow-level `env`. */
const WORKFLOW_ENV_SECRET: IWorkflow = {
  env: { NPM_TOKEN: '${{ secrets.NPM_TOKEN }}' },
  jobs: { install: { steps: [{ uses: 'actions/setup-node@v6', with: { cache: 'npm' } }] } },
};

/** A workflow whose only secret is the run's own token. */
const RUN_TOKEN_ONLY: IWorkflow = {
  env: { GH_TOKEN: '${{ secrets.GITHUB_TOKEN }}' },
  jobs: { install: { steps: [{ uses: 'actions/setup-node@v6', with: { cache: 'npm' } }] } },
};

/** A workflow whose setup-node leaves `package-manager-cache` empty. */
const EMPTY_AUTO_CACHE: IWorkflow = {
  jobs: {
    install: { steps: [{ uses: 'actions/setup-node@v6', with: { 'package-manager-cache': '' } }] },
  },
};

/**
 * A workflow whose secret is read after a `}}` inside a quoted string, which
 * does not end the expression on GitHub's runner.
 */
const QUOTED_BRACES: IWorkflow = {
  env: { NPM_TOKEN: "${{ format('}}{0}', secrets.NPM_TOKEN) }}" },
  jobs: { install: { steps: [{ uses: 'actions/setup-node@v6', with: { cache: 'npm' } }] } },
};

/** A workflow that turns a composite's cache on with an expression. */
const EXPRESSION_CACHE: IWorkflow = {
  jobs: { install: { steps: [{ uses: SETUP_NODE_DEPS, with: { cache: "${{ 'true' }}" } }] } },
};

/** A workflow that sets a composite's cache from a matrix value. */
const MATRIX_CACHE: IWorkflow = {
  jobs: { install: { steps: [{ uses: SETUP_NODE_DEPS, with: { cache: '${{ matrix.cache }}' } }] } },
};

/**
 * A workflow that sets a composite's cache from the job's status, which
 * depends on the steps before the call.
 */
const STATUS_CACHE: IWorkflow = {
  jobs: { install: { steps: [{ uses: SETUP_NODE_DEPS, with: { cache: '${{ failure() }}' } }] } },
};

/** The workflows the controls name beside the tracked ones. */
const SYNTHETIC: Readonly<Record<string, IWorkflow>> = {
  'synthetic.yml': WORKFLOW_ENV_SECRET,
  'run-token.yml': RUN_TOKEN_ONLY,
  'empty-auto-cache.yml': EMPTY_AUTO_CACHE,
  'quoted-braces.yml': QUOTED_BRACES,
  'expression-cache.yml': EXPRESSION_CACHE,
  'matrix-cache.yml': MATRIX_CACHE,
  'status-cache.yml': STATUS_CACHE,
};

/**
 * Each way a job restores an Actions cache, composites included.
 *
 * @param row - The job's `file#job` key, and the job.
 * @returns One `file#job: step: how` line per restore.
 */
function restoresOf(row: readonly [string, IWorkflowJob]): readonly string[] {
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
    const job = jobsWith(SYNTHETIC)[control.job] ?? {};
    const isHolder = isSecretHolder(job);
    const restores = restoresOf([control.job, job]);
    expect({ isSecretHolder: isHolder, isRestoring: restores.length > 0 }).toEqual({
      isSecretHolder: control.isSecretHolder,
      isRestoring: control.isRestoring,
    });
  });
});
