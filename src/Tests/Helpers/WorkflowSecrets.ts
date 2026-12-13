/**
 * WorkflowSecrets — every job of every tracked workflow, and the secrets each
 * one reads.
 *
 * <p>A job sees its workflow's `env` under its own, so a secret named there
 * is read by every job. A secret is read where a `${{ … }}` expression uses
 * the `secrets` context. A use that names no single secret, such as an index
 * or `toJSON(secrets)`, can read any of them, so it counts as
 * {@link ANY_SECRET}, which no secret's name equals.
 */

import { basename } from 'node:path';

import { parse } from 'yaml';

import { readRepoFile, trackedFiles } from './RepoFiles.js';
import type { ICacheStep } from './WorkflowCacheSteps.js';

/** The parts of a job these helpers and their callers read. */
interface IWorkflowJob {
  readonly env?: Readonly<Record<string, unknown>>;
  readonly environment?: unknown;
  readonly steps?: readonly ICacheStep[];
}

/** A workflow, as far as these helpers read it. */
interface IWorkflow {
  /** Passed to every job, which may set the same name over it. */
  readonly env?: Readonly<Record<string, unknown>>;
  readonly jobs?: Readonly<Record<string, IWorkflowJob>>;
}

type JobRow = readonly [string, IWorkflowJob];

const WORKFLOW_PATH = /^\.github\/workflows\/[^/]+\.ya?ml$/u;
/**
 * The body of each `${{ … }}` expression. GitHub's runner ends one at the
 * first `}}` outside a quoted string, so a `}}` inside one is part of the body.
 * @see https://github.com/actions/runner/blob/main/src/Sdk/DTObjectTemplating/ObjectTemplating/TemplateReader.cs
 */
const EXPRESSION_RE = /\$\{\{((?:'[^']*'|[^'}]|\}(?!\}))*)\}\}/gu;
/**
 * Each use of the `secrets` context, in any case, as GitHub matches it.
 * Group 1 is the secret a `.NAME` reads.
 */
const SECRET_USE_RE = /\bsecrets\b(?:\.([\w-]+))?/giu;
/** The run's own token, which every job holds anyway. */
const RUN_TOKEN = 'GITHUB_TOKEN';
/** Stands for a use that names no single secret. */
const ANY_SECRET = '*';

/**
 * A workflow's jobs, each with the workflow's `env` under its own, as the
 * runner passes it: the job's value wins for a name both set.
 *
 * @param doc - The workflow.
 * @param file - Its file name.
 * @returns `[file#job, job]` rows.
 */
function jobsOf(doc: IWorkflow, file: string): readonly JobRow[] {
  const jobs = Object.entries(doc.jobs ?? {});
  return jobs.map(([key, job]): JobRow => {
    const env = { ...doc.env, ...job.env };
    return [`${file}#${key}`, { ...job, env }];
  });
}

/**
 * One tracked workflow's jobs.
 *
 * @param path - The workflow's repo-relative path.
 * @returns `[file#job, job]` rows.
 */
function jobRows(path: string): readonly JobRow[] {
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
function allJobs(): Readonly<Record<string, IWorkflowJob>> {
  const paths = trackedFiles().filter((path): boolean => WORKFLOW_PATH.test(path));
  const rows = paths.flatMap(jobRows);
  return Object.fromEntries(rows);
}

/**
 * Every tracked workflow's jobs, and the jobs of workflows no file holds.
 *
 * @param synthetic - The extra workflows, keyed by the file name to give them.
 * @returns The jobs, keyed `file#job`.
 */
function jobsWith(
  synthetic: Readonly<Record<string, IWorkflow>>,
): Readonly<Record<string, IWorkflowJob>> {
  const docs = Object.entries(synthetic);
  const rows = docs.flatMap(([file, doc]): readonly JobRow[] => jobsOf(doc, file));
  const real = allJobs();
  const extra = Object.fromEntries(rows);
  return { ...real, ...extra };
}

/**
 * Every string value under a parsed YAML node, read as written: escaping
 * the node as JSON would join a line break to the word after it.
 *
 * @param node - The node.
 * @returns Its strings.
 */
function stringsIn(node: unknown): readonly string[] {
  if (typeof node === 'string') return [node];
  if (typeof node !== 'object' || node === null) return [];
  return Object.values(node).flatMap(stringsIn);
}

/**
 * The secrets one expression reads.
 *
 * @param body - The expression, without its `${{ }}`.
 * @returns Each secret's name, or {@link ANY_SECRET} for a use naming none.
 */
function secretsIn(body: string): readonly string[] {
  const uses = [...body.matchAll(SECRET_USE_RE)];
  return uses.map(([, name = ANY_SECRET]): string => name);
}

/**
 * The secrets a job reads.
 *
 * @param job - The job, its workflow's `env` included.
 * @returns Each secret's name once, or {@link ANY_SECRET} for a use naming none.
 */
function secretsOf(job: IWorkflowJob): readonly string[] {
  const text = stringsIn(job).join('\n');
  const expressions = [...text.matchAll(EXPRESSION_RE)];
  const names = expressions.flatMap(([, body = '']): readonly string[] => secretsIn(body));
  return [...new Set(names)];
}

/**
 * Whether a job reads a secret other than the run's own token.
 *
 * @param job - The job.
 * @returns True when it does.
 */
function isSecretHolder(job: IWorkflowJob): boolean {
  return secretsOf(job).some((name): boolean => name !== RUN_TOKEN);
}

export type { IWorkflow, IWorkflowJob };
export { allJobs, isSecretHolder, jobsWith, secretsOf };
