/**
 * Secret job environment gate.
 *
 * <p>Any job a branch of this repository runs can read a repository secret.
 * An environment secret reaches only a job that names its environment, and
 * only once the environment's reviewers approve it. So every job that reads
 * a secret other than a CI token names an environment, where that secret can
 * live instead of at repository level.
 *
 * Rules:
 *   SJE-1  every job that reads a secret other than a CI token names an
 *          environment
 *   SJE-2  the check sees each secret a job reads, its workflow's `env` and
 *          uses that name no single secret included, and both ways a job
 *          names an environment
 *   SJE-3  the PII scan runs only on a PR from a branch of this repository
 *          that Dependabot did not open, and there requires its key: a
 *          fork's or Dependabot's PR gets no secret, so an approval there
 *          would release nothing
 */

import { parse } from 'yaml';

import { readRepoFile } from '../Helpers/RepoFiles.js';
import type { IWorkflow, IWorkflowJob } from '../Helpers/WorkflowSecrets.js';
import { allJobs, jobsWith, secretsOf } from '../Helpers/WorkflowSecrets.js';

/**
 * Secrets read with no approval, by design: the run's own token,
 * SonarCloud's on every PR, and release-please's on `main`.
 */
const CI_TOKENS: ReadonlySet<string> = new Set([
  'GITHUB_TOKEN',
  'SONAR_TOKEN',
  'SONAR_ORG',
  'SONAR_PROJECT_KEY',
  'RELEASE_TOKEN',
]);

/** One job the check must read correctly. */
interface IControl {
  readonly label: string;
  readonly job: string;
  readonly isEnvironmentNeeded: boolean;
  readonly environment: string;
}

const CONTROLS: readonly IControl[] = [
  {
    label: 'an E2E-real leg reads bank secrets and names its group',
    job: 'pr.yml#e2e-real-group-b',
    isEnvironmentNeeded: true,
    environment: 'e2e-real-group-b',
  },
  {
    label: 'an approval gate reads no secret and names its group',
    job: 'pr.yml#e2e-real-group-b-gate',
    isEnvironmentNeeded: false,
    environment: 'e2e-real-group-b',
  },
  {
    label: 'SonarCloud reads CI tokens only',
    job: 'pr.yml#sonarcloud',
    isEnvironmentNeeded: false,
    environment: '',
  },
  {
    label: 'a secret its workflow-level env names',
    job: 'workflow-env.yml#scrape',
    isEnvironmentNeeded: true,
    environment: '',
  },
  {
    label: 'an index names no single secret',
    job: 'reads.yml#indexed',
    isEnvironmentNeeded: true,
    environment: '',
  },
  {
    label: 'the context name in capitals',
    job: 'reads.yml#capitals',
    isEnvironmentNeeded: true,
    environment: '',
  },
  {
    label: 'a line break before the context',
    job: 'reads.yml#multiline',
    isEnvironmentNeeded: true,
    environment: '',
  },
  {
    label: 'an environment object without a name names none',
    job: 'reads.yml#nameless',
    isEnvironmentNeeded: true,
    environment: '',
  },
];

const BANK_SECRET = '${{ secrets.BANK_PASSWORD }}';

/** A workflow whose only secret is in its workflow-level `env`. */
const WORKFLOW_ENV_SECRET: IWorkflow = { env: { PASSWORD: BANK_SECRET }, jobs: { scrape: {} } };

/** Jobs that read a secret in ways no tracked workflow does yet. */
const UNUSUAL_READS: IWorkflow = {
  jobs: {
    indexed: { env: { PASSWORD: "${{ secrets[format('{0}_PASSWORD', matrix.bank)] }}" } },
    capitals: { env: { PASSWORD: '${{ SECRETS.BANK_PASSWORD }}' } },
    multiline: { env: { PASSWORD: '${{\nsecrets.BANK_PASSWORD }}' } },
    nameless: { environment: { deployment: false }, env: { PASSWORD: BANK_SECRET } },
  },
};

/** The workflows the controls name beside the tracked ones. */
const SYNTHETIC: Readonly<Record<string, IWorkflow>> = {
  'workflow-env.yml': WORKFLOW_ENV_SECRET,
  'reads.yml': UNUSUAL_READS,
};

const PR_WORKFLOW = '.github/workflows/pr.yml';

/** The PII scan's job-level `if:`, as its folded lines join. */
const PII_SCAN_IF = [
  "github.event_name == 'pull_request'",
  'github.event.pull_request.head.repo.full_name == github.repository',
  "github.event.pull_request.user.login != 'dependabot[bot]'",
].join(' && ');

/** A job's condition and its steps' `env`, as SJE-3 reads them. */
interface IConditionedJob {
  readonly if?: unknown;
  readonly steps?: readonly { readonly env?: Readonly<Record<string, unknown>> }[];
}

/**
 * The PII scan job, as `pr.yml` declares it.
 *
 * @returns The job, or an empty one when `pr.yml` has none.
 */
function piiScanJob(): IConditionedJob {
  const raw = readRepoFile(PR_WORKFLOW);
  const doc = parse(raw) as { readonly jobs?: Readonly<Record<string, IConditionedJob>> };
  return doc.jobs?.['pii-scan'] ?? {};
}

/**
 * Whether a job reads a secret that must live in an environment.
 *
 * @param job - The job, its workflow's `env` included.
 * @returns True when it reads one other than a CI token.
 */
function isEnvironmentNeeded(job: IWorkflowJob): boolean {
  return secretsOf(job).some((name): boolean => !CI_TOKENS.has(name));
}

/**
 * The environment a job names, in either form GitHub accepts.
 *
 * @param job - The job.
 * @returns The name, or empty when it names none.
 */
function environmentOf(job: IWorkflowJob): string {
  const { environment } = job;
  if (typeof environment === 'string') return environment;
  const object = (environment ?? {}) as { readonly name?: unknown };
  return typeof object.name === 'string' ? object.name : '';
}

describe('SecretJobEnvironmentGate', () => {
  it('[SJE-1] SecretJobs_ShouldNameAnEnvironment', () => {
    const jobs = allJobs();
    const rows = Object.entries(jobs);
    const holders = rows.filter(([, job]) => isEnvironmentNeeded(job));
    const unnamed = holders.filter(([, job]) => environmentOf(job) === '');
    const keys = unnamed.map(([key]) => key);
    expect(keys).toEqual([]);
  });

  it.each(CONTROLS)('[SJE-2] $label', control => {
    const job = jobsWith(SYNTHETIC)[control.job] ?? {};
    const isNeeded = isEnvironmentNeeded(job);
    const environment = environmentOf(job);
    expect({ isEnvironmentNeeded: isNeeded, environment }).toEqual({
      isEnvironmentNeeded: control.isEnvironmentNeeded,
      environment: control.environment,
    });
  });

  it('[SJE-3] PiiScan_ShouldRunOnlyWhereItsKeyIsRequired', () => {
    const job = piiScanJob();
    const steps = job.steps ?? [];
    const readers = steps.filter(step => step.env?.PII_DENYLIST_KEY !== undefined);
    const required = readers.map(step => step.env?.PII_DENYLIST_KEY_REQUIRED);
    expect({ if: job.if, required }).toEqual({ if: PII_SCAN_IF, required: ['true'] });
  });
});
