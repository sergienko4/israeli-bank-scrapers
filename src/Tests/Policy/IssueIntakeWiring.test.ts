/**
 * Issue intake form and workflow wiring.
 *
 * <p>Issue forms enforce required fields in the GitHub UI, and
 * `blank_issues_enabled: false` removes the free-form option there. Issues
 * created through the API bypass both, so `issue-intake.yml` validates the
 * same required headings on every issue event. These assertions keep the two
 * templates and the validator schema aligned, and pin the workflow's trigger,
 * least-privilege permissions and SHA-pinned actions.
 *
 * Rules:
 *   IIW-1  the issue template config disables blank issues
 *   IIW-2  each form's rendered headings match the validator schema
 *   IIW-3  the workflow watches open/edit/reopen events
 *   IIW-4  the root grants nothing; the job reads contents and writes issues
 *   IIW-5  actions are pinned by commit and the script runs from default branch
 *   IIW-6  the workflow uses the intake module and has no shell step
 *   IIW-7  the workflow re-reads the live issue through the API
 *   IIW-8  runs for one issue never overlap, and a started run is not cancelled
 *   IIW-9  both forms offer exactly the institutions the library supports
 *   IIW-10 no form leaves a value blank, because GitHub rejects such a form
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'yaml';

import { formFields, type IssueKind, requiredFields } from '../../../scripts/issue-intake.mjs';
import { CompanyTypes } from '../../Definitions.js';

const ROOT = process.cwd();
const WORKFLOW_PATH = join(ROOT, '.github/workflows/issue-intake.yml');
const TEMPLATE_DIR = join(ROOT, '.github/ISSUE_TEMPLATE');

interface IFormCheckbox {
  readonly label?: string;
  readonly required?: boolean;
}

interface IFormField {
  readonly type?: string;
  readonly attributes?: {
    readonly label?: string;
    readonly options?: readonly (string | IFormCheckbox)[];
  };
  readonly validations?: { readonly required?: boolean };
}

interface IWorkflowStep {
  readonly uses?: string;
  readonly run?: string;
  readonly with?: Readonly<Record<string, unknown>>;
}

interface IWorkflowDoc {
  readonly on?: { readonly issues?: { readonly types?: readonly string[] } };
  readonly permissions?: object;
  readonly concurrency?: {
    readonly group?: string;
    readonly 'cancel-in-progress'?: boolean;
  };
  readonly jobs: Record<
    string,
    {
      readonly permissions?: object;
      readonly steps: readonly IWorkflowStep[];
    }
  >;
}

/**
 * Parse a YAML file from the repository.
 * @param path - Absolute path.
 * @returns Parsed document.
 */
function readYaml(path: string): unknown {
  const raw = readFileSync(path, 'utf8');
  return parse(raw);
}

/**
 * Parse one issue form.
 * @param kind - Issue form kind.
 * @returns Parsed form.
 */
function readForm(kind: IssueKind): { readonly body?: readonly IFormField[] } {
  const file = kind === 'feature' ? 'feature_request.yml' : 'bug_report.yml';
  const path = join(TEMPLATE_DIR, file);
  return readYaml(path) as { readonly body?: readonly IFormField[] };
}

/**
 * Entries of one issue form.
 * @param kind - Issue form kind.
 * @returns Form entries in template order.
 */
function formBody(kind: IssueKind): readonly IFormField[] {
  return readForm(kind).body ?? [];
}

/**
 * Keys that have no value, at any depth.
 * @param node - Parsed YAML mapping or list.
 * @returns Names of the blank keys.
 */
function blankKeys(node: object): readonly string[] {
  return Object.entries(node).flatMap(([key, value]: [string, unknown]) => {
    if (value === null) return [key];
    if (typeof value === 'object') {
      return Object.keys(value).length === 0 ? [key] : blankKeys(value);
    }
    return typeof value === 'string' && value.trim() === '' ? [key] : [];
  });
}

/**
 * Rendered field labels from one issue form.
 * @param kind - Issue form kind.
 * @returns All field labels in template order.
 */
function formLabels(kind: IssueKind): readonly string[] {
  return formBody(kind).flatMap(field => {
    const label = field.attributes?.label;
    return typeof label === 'string' ? [label] : [];
  });
}

/**
 * Required field labels from one issue form.
 * @param kind - Issue form kind.
 * @returns Required labels in template order.
 */
function requiredFormLabels(kind: IssueKind): readonly string[] {
  return formBody(kind).flatMap(field => {
    const label = field.attributes?.label;
    if (typeof label !== 'string') return [];
    const hasRequiredCheckbox = field.attributes?.options?.some(
      option => typeof option !== 'string' && option.required === true,
    );
    const isRequired = field.validations?.required === true || hasRequiredCheckbox === true;
    return isRequired ? [label] : [];
  });
}

/**
 * Institution ids offered by one issue form, such as `leumi` for
 * `Bank Leumi (leumi)`. General choices carry no id.
 * @param kind - Issue form kind.
 * @returns Offered ids in template order.
 */
function institutionIds(kind: IssueKind): readonly string[] {
  const dropdown = formBody(kind).find(field => field.attributes?.label === 'Institution or area');
  const options = dropdown?.attributes?.options ?? [];
  return options.flatMap(option => {
    const match = typeof option === 'string' ? /\((\w+)\)$/u.exec(option) : null;
    return match === null ? [] : [match[1]];
  });
}

const WORKFLOW = readYaml(WORKFLOW_PATH) as IWorkflowDoc;
const WORKFLOW_TEXT = readFileSync(WORKFLOW_PATH, 'utf8');
const JOB = WORKFLOW.jobs.validate;

describe('issue form wiring', () => {
  it('[IIW-1] disables blank issues and links security privately', () => {
    const configPath = join(TEMPLATE_DIR, 'config.yml');
    const config = readYaml(configPath) as {
      readonly blank_issues_enabled?: boolean;
      readonly contact_links?: readonly { readonly url?: string }[];
    };
    expect(config.blank_issues_enabled).toBe(false);
    const hasSecurityLink = config.contact_links?.some(link =>
      link.url?.includes('/security/advisories/new'),
    );
    expect(hasSecurityLink).toBe(true);
  });

  it('[IIW-2] keeps every form heading in the validator schema', () => {
    for (const kind of ['bug', 'feature'] as const) {
      const schema = formFields(kind).map(field => field.heading);
      const labels = formLabels(kind);
      expect(labels).toEqual(schema);
      const requiredSchema = requiredFields(kind).map(field => field.heading);
      const requiredLabels = requiredFormLabels(kind);
      expect(requiredLabels).toEqual(requiredSchema);
    }
  });

  it.each(['bug', 'feature'] as const)(
    '[IIW-9] offers every supported institution in the %s form',
    kind => {
      const offered = new Set(institutionIds(kind));
      const supported = new Set<string>(Object.values(CompanyTypes));
      expect(offered).toEqual(supported);
    },
  );

  it.each(['bug', 'feature'] as const)('[IIW-10] leaves nothing blank in the %s form', kind => {
    const form = readForm(kind);
    const blank = blankKeys(form);
    expect(blank).toEqual([]);
  });
});

describe('issue intake workflow', () => {
  it('[IIW-3] watches opened, edited and reopened issues', () => {
    const triggers = Object.keys(WORKFLOW.on ?? {});
    expect(triggers).toEqual(['issues']);
    expect(WORKFLOW.on?.issues?.types).toEqual(['opened', 'edited', 'reopened']);
  });

  it('[IIW-4] grants only contents read and issues write', () => {
    expect(WORKFLOW.permissions).toEqual({});
    expect(JOB.permissions).toEqual({ contents: 'read', issues: 'write' });
  });

  it('[IIW-5] pins actions by commit and checks out without credentials', () => {
    const steps = JOB.steps;
    expect(steps).toHaveLength(2);
    for (const step of steps) {
      expect(step.uses).toMatch(/^actions\/[a-z-]+@[0-9a-f]{40}\b/u);
    }
    expect(steps[0].uses).toMatch(/^actions\/checkout@/u);
    expect(steps[0].with).toEqual({ 'persist-credentials': false });
    expect(steps[1].uses).toMatch(/^actions\/github-script@/u);
  });

  it('[IIW-6] runs the shared intake module and no untrusted shell interpolation', () => {
    const script = JOB.steps[1].with?.script;
    expect(script).toContain('scripts/issue-intake.mjs');
    expect(script).toContain('handleIssue');
    expect(script).not.toContain('github.event.issue.body');
    expect(WORKFLOW_TEXT).not.toContain('github.event.issue.body');
    const hasRunStep = JOB.steps.some(step => step.run !== undefined);
    expect(hasRunStep).toBe(false);
  });

  it('[IIW-7] re-reads the live issue through the API', () => {
    const script = String(JOB.steps[1].with?.script);
    expect(script).toContain('issue: { number: context.payload.issue.number }');
    expect(script).toContain('getIssue');
    expect(script).toContain('github.rest.issues.get');
    expect(script).toContain('github.paginate(github.rest.issues.listEvents, params)');
    expect(script).not.toContain('issue: context.payload.issue,');
  });

  it('[IIW-8] never overlaps runs for one issue or cancels a started one', () => {
    expect(WORKFLOW.concurrency).toEqual({
      group: 'issue-intake-${{ github.event.issue.number }}',
      'cancel-in-progress': false,
    });
  });
});
