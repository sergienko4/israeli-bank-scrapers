/**
 * Type declarations for `scripts/issue-intake.mjs`.
 */

/** Issue form kinds validated by the intake workflow. */
export type IssueKind = 'bug' | 'feature';

/** Label-application state stored in the guidance comment. */
export type LabelState = 'pending' | 'applied' | 'preserved';

/** Section definition shared by required and optional form fields. */
export interface IFormField {
  /** Exact heading rendered by the matching issue form. */
  readonly heading: string;
  /** Whether the section must carry a checked confirmation box. */
  readonly checkbox?: boolean;
  /** Whether the form accepts the section without an answer. */
  readonly optional?: boolean;
}

/** Issue payload fields the intake validator reads. */
export interface IIssueInput {
  readonly number: number;
  readonly body?: string;
  readonly labels?: readonly (string | { readonly name?: string })[];
  readonly user?: { readonly type?: string; readonly login?: string };
}

/** Validation result for one issue body. */
export interface IValidationResult {
  readonly kind: IssueKind;
  readonly missing: readonly string[];
}

/** Marker and label constants shared with the workflow and tests. */
export const MISSING_MARKER: string;
export const RESOLVED_MARKER: string;
export const RESOLVING_MARKER: string;
export const LABEL_PENDING_MARKER: string;
export const LABEL_APPLIED_MARKER: string;
export const NEEDS_INFO_LABEL: string;
export const NOT_STALE_LABEL: string;

/**
 * All sections rendered by one issue form, including optional inputs.
 * @param kind - Issue form kind.
 * @returns Field definitions in template order.
 */
export function formFields(kind: IssueKind): readonly IFormField[];

/**
 * Required sections for one issue form.
 * @param kind - Issue form kind.
 * @returns Required field definitions in display order.
 */
export function requiredFields(kind: IssueKind): readonly IFormField[];

/**
 * Whether an issue was authored by a bot account.
 * @param issue - Issue payload.
 * @returns True for GitHub App or `[bot]` accounts.
 */
export function isBotIssue(issue: Pick<IIssueInput, 'user'>): boolean;

/**
 * Validate required sections from the matching issue form.
 * @param input - Issue body and labels.
 * @returns Matched kind and missing field headings.
 */
export function validateIssue(input: {
  readonly body?: string;
  readonly labels?: readonly (string | { readonly name?: string })[];
}): IValidationResult;

/**
 * Build the comment listing missing form fields.
 * @param kind - Issue form kind.
 * @param missing - Missing field headings.
 * @param labelState - Whether `needs-info` is being applied, applied, or left
 * removed by a maintainer; `preserved` still records the applied marker.
 * @returns Guidance comment body.
 */
export function renderMissingComment(
  kind: IssueKind,
  missing: readonly string[],
  labelState?: LabelState,
): string;

/**
 * Build the comment shown once required fields are present.
 * @returns Resolved comment body.
 */
export function renderResolvedComment(): string;

/**
 * Build the intermediate comment persisted before removing `needs-info`.
 * @returns Resolution-in-progress comment body.
 */
export function renderResolvingComment(): string;

/** Minimal issue API adapter used by the workflow and tests. */
export interface IIssueIntakeApi {
  getIssue(params: { owner: string; repo: string; issue_number: number }): Promise<IIssueInput>;
  listComments(params: {
    owner: string;
    repo: string;
    issue_number: number;
    per_page: number;
  }): Promise<
    readonly {
      readonly id: number;
      readonly user?: { readonly login?: string };
      readonly body?: string;
      readonly updated_at?: string;
    }[]
  >;
  listEvents(params: {
    owner: string;
    repo: string;
    issue_number: number;
    per_page: number;
  }): Promise<
    readonly {
      readonly event: string;
      readonly label?: { readonly name?: string };
      readonly created_at: string;
    }[]
  >;
  createComment(params: {
    owner: string;
    repo: string;
    issue_number: number;
    body: string;
  }): Promise<{ readonly id: number }>;
  updateComment(params: {
    owner: string;
    repo: string;
    comment_id: number;
    body: string;
  }): Promise<unknown>;
  addLabels(params: {
    owner: string;
    repo: string;
    issue_number: number;
    labels: readonly string[];
  }): Promise<unknown>;
  removeLabel(params: {
    owner: string;
    repo: string;
    issue_number: number;
    name: string;
  }): Promise<unknown>;
}

/** Workflow inputs for one issue event. */
export interface IHandleIssueInput {
  readonly issue: { readonly number: number };
  readonly action?: string;
  readonly repo: { readonly owner: string; readonly repo: string };
  readonly api: IIssueIntakeApi;
}

/**
 * Validate one issue and apply the matching label and comment changes.
 * @param input - Workflow event inputs and API adapter.
 * @returns Validation outcome and whether the issue was skipped.
 */
export function handleIssue(input: IHandleIssueInput): Promise<{
  readonly skipped: boolean;
  readonly kind: IssueKind | null;
  readonly missing: readonly string[];
}>;
