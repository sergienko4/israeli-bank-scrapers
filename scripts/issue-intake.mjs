/**
 * Required-field checks and triage actions for incoming GitHub issues.
 *
 * GitHub issue forms enforce required fields in the web UI, but issues
 * created through the API bypass the form. This module is the single source
 * of truth for the required headings: it validates the issue body, renders
 * value-free guidance comments, and coordinates the `needs-info` label so
 * the existing seven-day no-response lane can close issues that stay
 * incomplete.
 */

export const MISSING_MARKER = '<!-- issue-intake-missing -->';
export const RESOLVED_MARKER = '<!-- issue-intake-resolved -->';
export const NEEDS_INFO_LABEL = 'needs-info';
export const NOT_STALE_LABEL = 'not-stale';

const BOT_LOGIN = 'github-actions[bot]';
const NO_RESPONSE = '_no response_';

const BUG_FIELDS = [
  { heading: 'Institution or area' },
  { heading: 'Library version' },
  { heading: 'Node.js version and OS' },
  { heading: 'Account type' },
  { heading: 'What happened?' },
  { heading: 'Steps to reproduce' },
  { heading: 'Relevant trace logs' },
  { heading: 'Redaction confirmation', checkbox: true },
];

const FEATURE_FIELDS = [
  { heading: 'Institution or area' },
  { heading: 'Library version' },
  { heading: 'Problem or use case' },
  { heading: 'Proposed solution' },
  { heading: 'Redaction confirmation', checkbox: true },
];

/**
 * Required sections for one issue form.
 * @param {'bug' | 'feature'} kind - Issue form kind.
 * @returns Required field definitions in display order.
 */
export function requiredFields(kind) {
  return kind === 'feature' ? FEATURE_FIELDS : BUG_FIELDS;
}

/**
 * Normalize issue label entries to names.
 * @param {readonly (string | { name?: string })[]} labels - Issue labels.
 * @returns Label names.
 */
function labelNames(labels) {
  return labels.map(label => (typeof label === 'string' ? label : label.name)).filter(Boolean);
}

/**
 * Whether an issue was authored by a bot account.
 * @param {{ user?: { type?: string, login?: string } }} issue - Issue payload.
 * @returns True for GitHub App or `[bot]` accounts.
 */
export function isBotIssue(issue) {
  const user = issue.user ?? {};
  return user.type === 'Bot' || /\[bot\]$/u.test(user.login ?? '');
}

/**
 * Split a rendered issue-form body into heading sections.
 * @param {string} body - Issue body text.
 * @returns Map from heading text to trimmed section content.
 */
function sectionsOf(body) {
  const sections = new Map();
  let active = null;
  for (const line of body.split(/\r?\n/u)) {
    const heading = /^###\s+(.+?)\s*$/u.exec(line);
    if (heading) {
      active = heading[1];
      sections.set(active, []);
      continue;
    }
    if (active !== null) sections.get(active).push(line);
  }
  const trimmed = [...sections].map(([heading, lines]) => [heading, lines.join('\n').trim()]);
  return new Map(trimmed);
}

/**
 * Whether a rendered section supplies a value.
 * @param {string | undefined} content - Section body.
 * @param {{ checkbox?: boolean }} field - Field rules.
 * @returns True when the section is filled and required confirmation checked.
 */
function fieldPresent(content, field) {
  if (typeof content !== 'string') return false;
  const text = content.trim();
  if (text === '' || text.toLowerCase() === NO_RESPONSE) return false;
  if (field.checkbox === true) return /(?:^|\n)\s*-\s*\[[xX]\]\s*\S/u.test(text);
  return true;
}

/**
 * Pick the issue form expected for a body and labels.
 * @param {string} body - Issue body text.
 * @param {readonly string[]} labels - Normalized label names.
 * @returns {'bug' | 'feature'} Issue form kind.
 */
function issueKind(body, labels) {
  if (labels.includes('enhancement')) return 'feature';
  if (labels.includes('bug')) return 'bug';
  const featureHeading = /^###\s+(?:Problem or use case|Proposed solution)\s*$/mu.test(body);
  return featureHeading ? 'feature' : 'bug';
}

/**
 * Validate required sections from the matching issue form.
 * @param {{ body?: string, labels?: readonly (string | { name?: string })[] }} input - Issue body and labels.
 * @returns Matched kind and missing field headings.
 */
export function validateIssue(input) {
  const body = typeof input.body === 'string' ? input.body : '';
  const labels = labelNames(input.labels ?? []);
  const kind = issueKind(body, labels);
  const sections = sectionsOf(body);
  const missing = requiredFields(kind)
    .filter(field => !fieldPresent(sections.get(field.heading), field))
    .map(field => field.heading);
  return { kind, missing };
}

/**
 * Build the comment listing missing form fields.
 * @param {'bug' | 'feature'} kind - Issue form kind.
 * @param {readonly string[]} missing - Missing field headings.
 * @returns Guidance comment body.
 */
export function renderMissingComment(kind, missing) {
  const formName = kind === 'feature' ? 'feature request' : 'bug report';
  const fields = missing.map(heading => `- ${heading}`).join('\n');
  return [
    MISSING_MARKER,
    `Thanks for opening this issue. Some required information from the ${formName} form is missing:`,
    '',
    fields,
    '',
    'Please edit the issue body to add the missing information using the matching `### <Field name>` sections, then save. The `needs-info` label has been added; issues waiting on the reporter for seven days are closed automatically, though they can be reopened after the details are added.',
    '',
    'For security vulnerabilities, do not post details in a public issue — see `SECURITY.md`.',
  ].join('\n');
}

/**
 * Build the comment shown once required fields are present.
 * @returns Resolved comment body.
 */
export function renderResolvedComment() {
  return [RESOLVED_MARKER, 'The required issue fields are now present.'].join('\n');
}

/**
 * Find the intake guidance comment (missing or resolved) owned by this workflow.
 * @param {{ listComments: (params: object) => Promise<readonly { id: number, user?: { login?: string }, body?: string }[]> }} api - Issue API.
 * @param {{ owner: string, repo: string }} repo - Repository identity.
 * @param {number} issueNumber - Issue number.
 * @returns The marker comment, or undefined.
 */
async function findGuidanceComment(api, repo, issueNumber) {
  const comments = await api.listComments({
    ...repo,
    issue_number: issueNumber,
    per_page: 100,
  });
  return comments.find(
    comment =>
      comment.user?.login === BOT_LOGIN &&
      typeof comment.body === 'string' &&
      (comment.body.includes(MISSING_MARKER) || comment.body.includes(RESOLVED_MARKER)),
  );
}

/**
 * Validate one issue and apply the matching label and comment changes.
 * @param {{ issue: { number: number, body?: string, labels?: readonly (string | { name?: string })[], user?: { type?: string, login?: string } }, action?: string, repo: { owner: string, repo: string }, api: { listComments: Function, createComment: Function, updateComment: Function, addLabels: Function, removeLabel: Function } }} input - Workflow event inputs and API adapter.
 * @returns Validation outcome and whether the issue was skipped.
 */
export async function handleIssue(input) {
  const { issue, action, repo, api } = input;
  const labels = labelNames(issue.labels ?? []);
  if (isBotIssue(issue) || labels.includes(NOT_STALE_LABEL)) {
    return { skipped: true, kind: null, missing: [] };
  }
  const { kind, missing } = validateIssue({ body: issue.body ?? '', labels });
  const markerComment = await findGuidanceComment(api, repo, issue.number);
  const isMissingGuidance =
    markerComment !== undefined && markerComment.body?.includes(MISSING_MARKER) === true;
  const isResolvedGuidance =
    markerComment !== undefined && markerComment.body?.includes(RESOLVED_MARKER) === true;
  const target = { ...repo, issue_number: issue.number };
  if (missing.length > 0) {
    const body = renderMissingComment(kind, missing);
    if (markerComment === undefined) {
      await api.createComment({ ...target, body });
    } else if (markerComment.body !== body) {
      await api.updateComment({ ...repo, comment_id: markerComment.id, body });
    }
    const shouldLabel =
      !labels.includes(NEEDS_INFO_LABEL) &&
      (markerComment === undefined || isResolvedGuidance || action === 'reopened');
    if (shouldLabel) await api.addLabels({ ...target, labels: [NEEDS_INFO_LABEL] });
    return { skipped: false, kind, missing };
  }
  if (isMissingGuidance) {
    if (labels.includes(NEEDS_INFO_LABEL)) {
      await api.removeLabel({ ...target, name: NEEDS_INFO_LABEL });
    }
    await api.updateComment({
      ...repo,
      comment_id: markerComment.id,
      body: renderResolvedComment(),
    });
  }
  return { skipped: false, kind, missing: [] };
}
