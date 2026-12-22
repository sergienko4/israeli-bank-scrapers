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
  { heading: 'Alternatives considered', optional: true },
  { heading: 'Redaction confirmation', checkbox: true },
];

/**
 * All sections rendered by one issue form, including optional inputs.
 * @param {'bug' | 'feature'} kind - Issue form kind.
 * @returns Field definitions in template order.
 */
export function formFields(kind) {
  return kind === 'feature' ? FEATURE_FIELDS : BUG_FIELDS;
}

/**
 * Required sections for one issue form.
 * @param {'bug' | 'feature'} kind - Issue form kind.
 * @returns Required field definitions in display order.
 */
export function requiredFields(kind) {
  return formFields(kind).filter(field => field.optional !== true);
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
 * Parse the opening fence of a Markdown code block.
 * @param {string} line - One body line.
 * @returns Fence character and length, or null when the line is not a fence.
 */
function fenceOpen(line) {
  // CommonMark allows at most three leading spaces on a fence; four spaces
  // make the backticks literal content, such as inside an indented log.
  const match = /^ {0,3}(`{3,}|~{3,})/u.exec(line);
  if (match === null) return null;
  const info = line.slice(match[0].length);
  // CommonMark treats a backtick sequence with a backtick in its info string
  // as inline code, not as a fenced block opener.
  if (match[1][0] === '`' && info.includes('`')) return null;
  return { char: match[1][0], length: match[1].length };
}

/**
 * Whether a line closes an open Markdown fence.
 * @param {string} line - One body line.
 * @param {{ char: string, length: number }} fence - Open fence.
 * @returns True when the line closes the fence.
 */
function fenceClose(line, fence) {
  const match = /^ {0,3}(`{3,}|~{3,})\s*$/u.exec(line);
  return match !== null && match[1][0] === fence.char && match[1].length >= fence.length;
}

/**
 * Read the text of a `###` heading.
 *
 * Trims instead of matching the padding with a regex: anyone can open an issue,
 * and a long run of spaces would make `(.+?)\s*$` backtrack quadratically.
 * @param {string} line - One body line.
 * @returns Heading text, or an empty string when the line is not a heading.
 */
function headingOf(line) {
  return /^###\s/u.test(line) ? line.slice(3).trim() : '';
}

/**
 * Collect `###` headings rendered outside fenced code blocks.
 * @param {string} body - Issue body text.
 * @returns Heading texts in document order.
 */
function headingsIn(body) {
  const headings = [];
  let fence = null;
  for (const line of body.split(/\r?\n/u)) {
    if (fence !== null) {
      if (fenceClose(line, fence)) fence = null;
      continue;
    }
    const open = fenceOpen(line);
    if (open !== null) {
      fence = open;
      continue;
    }
    const heading = headingOf(line);
    if (heading !== '') headings.push(heading);
  }
  return headings;
}

/**
 * Split a rendered issue-form body into recognized form sections.
 *
 * Only headings from the matching form act as boundaries, and headings inside
 * fenced code blocks stay part of their section content. User-written `###`
 * subheadings inside an answer therefore cannot truncate that answer. Every
 * copy of a repeated heading is kept, because a reporter may add an answer
 * without deleting the empty section it replaces.
 * @param {string} body - Issue body text.
 * @param {ReadonlySet<string>} recognized - Form headings for the matched kind.
 * @returns Sections in document order, with trimmed content.
 */
function sectionsOf(body, recognized) {
  const sections = [];
  let active = null;
  let fence = null;
  for (const line of body.split(/\r?\n/u)) {
    if (fence !== null) {
      if (fenceClose(line, fence)) fence = null;
      if (active !== null) active.lines.push(line);
      continue;
    }
    const open = fenceOpen(line);
    if (open !== null) {
      fence = open;
      if (active !== null) active.lines.push(line);
      continue;
    }
    const heading = headingOf(line);
    if (recognized.has(heading)) {
      active = { heading, lines: [] };
      sections.push(active);
      continue;
    }
    if (active !== null) active.lines.push(line);
  }
  return sections.map(({ heading, lines }) => ({ heading, content: lines.join('\n').trim() }));
}

/**
 * Strip a single code fence enclosing an entire section value.
 * @param {string} text - Trimmed section content.
 * @returns Content inside the enclosing fence, or the original text.
 */
function stripEnclosingFence(text) {
  const lines = text.split('\n');
  let start = 0;
  while (start < lines.length && lines[start].trim() === '') start++;
  let end = lines.length - 1;
  while (end > start && lines[end].trim() === '') end--;
  if (start >= end) return text.trim();
  const open = fenceOpen(lines[start]);
  if (open === null || !fenceClose(lines[end], open)) return text;
  return lines
    .slice(start + 1, end)
    .join('\n')
    .trim();
}

/**
 * Whether a rendered section supplies a value.
 * @param {string} content - Trimmed section content.
 * @param {{ checkbox?: boolean }} field - Field rules.
 * @returns True when the section is filled and required confirmation checked.
 */
function fieldPresent(content, field) {
  const text = stripEnclosingFence(content);
  if (text === '' || text.toLowerCase() === NO_RESPONSE) return false;
  if (field.checkbox === true) return /^[ \t]*-\s*\[[xX]\]\s*\S/mu.test(text);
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
  const headings = new Set(headingsIn(body));
  const countMatches = kind => formFields(kind).filter(field => headings.has(field.heading)).length;
  const bugMatches = countMatches('bug');
  const featureMatches = countMatches('feature');
  // Compare the full form signature so one user-written subheading, such as
  // `### Proposed solution` inside a complete bug report, cannot flip the kind.
  return featureMatches > bugMatches ? 'feature' : 'bug';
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
  const recognized = new Set(formFields(kind).map(field => field.heading));
  const sections = sectionsOf(body, recognized);
  const isFilled = field =>
    sections.some(
      ({ heading, content }) => heading === field.heading && fieldPresent(content, field),
    );
  const missing = requiredFields(kind)
    .filter(field => !isFilled(field))
    .map(field => field.heading);
  return { kind, missing };
}

// The comment is posted before the label is added, so this must stay true even
// if that write fails.
const CLOSURE_NOTICE =
  ' Issues labelled `needs-info` are closed automatically after seven days without an update, though they can be reopened after the details are added.';

/**
 * Build the comment listing missing form fields.
 * @param {'bug' | 'feature'} kind - Issue form kind.
 * @param {readonly string[]} missing - Missing field headings.
 * @param {boolean} [isExempt] - Whether a maintainer removed `needs-info`, so no closure is announced.
 * @returns Guidance comment body.
 */
export function renderMissingComment(kind, missing, isExempt = false) {
  const formName = kind === 'feature' ? 'feature request' : 'bug report';
  const fields = missing.map(heading => `- ${heading}`).join('\n');
  return [
    MISSING_MARKER,
    `Thanks for opening this issue. Some required information from the ${formName} form is missing:`,
    '',
    fields,
    '',
    `Please edit the issue body to add the missing information using the matching \`### <Field name>\` sections, then save.${isExempt ? '' : CLOSURE_NOTICE}`,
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
 * Whether a maintainer took `needs-info` off since the issue was last reopened.
 *
 * Removals by the bot do not count: it clears the label once an issue is
 * complete, and the no-response lane does so when it closes one.
 * @param {{ listEvents: Function }} api - Issue API.
 * @param {{ owner: string, repo: string, issue_number: number }} target - Issue location.
 * @returns True when the label should stay off.
 */
async function removedByMaintainer(api, target) {
  const events = await api.listEvents({ ...target, per_page: 100 });
  const latest = events.findLast(
    ({ event, label }) => event === 'reopened' || label?.name === NEEDS_INFO_LABEL,
  );
  return latest?.event === 'unlabeled' && latest.actor?.login !== BOT_LOGIN;
}

/**
 * Remove `needs-info`, or carry on if a maintainer removed it during this run.
 * @param {{ removeLabel: Function }} api - Issue API.
 * @param {{ owner: string, repo: string, issue_number: number }} target - Issue location.
 */
async function clearNeedsInfo(api, target) {
  try {
    await api.removeLabel({ ...target, name: NEEDS_INFO_LABEL });
  } catch (error) {
    if (error.status !== 404) throw error;
  }
}

/**
 * Validate one issue and apply the matching label and comment changes.
 *
 * The event only locates the issue. Body, labels and history are read from the
 * API on every run, so a late, replaced or interrupted run cannot leave a wrong
 * decision behind: the next run starts from the current state.
 * @param {{ issue: { number: number }, repo: { owner: string, repo: string }, api: { getIssue: Function, listComments: Function, listEvents: Function, createComment: Function, updateComment: Function, addLabels: Function, removeLabel: Function } }} input - Issue location and API adapter.
 * @returns Validation outcome and whether the issue was skipped.
 */
export async function handleIssue(input) {
  const { issue: eventIssue, repo, api } = input;
  const issue = await api.getIssue({ ...repo, issue_number: eventIssue.number });
  const labels = labelNames(issue.labels ?? []);
  if (isBotIssue(issue) || labels.includes(NOT_STALE_LABEL)) {
    return { skipped: true, kind: null, missing: [] };
  }
  const { kind, missing } = validateIssue({ body: issue.body ?? '', labels });
  const comment = await findGuidanceComment(api, repo, issue.number);
  const target = { ...repo, issue_number: issue.number };
  const hasNeedsInfo = labels.includes(NEEDS_INFO_LABEL);
  if (missing.length > 0) {
    // A closed issue is not waiting for anyone, and reopening it runs this again.
    if (issue.state === 'closed') return { skipped: false, kind, missing };
    const isExempt = !hasNeedsInfo && (await removedByMaintainer(api, target));
    const body = renderMissingComment(kind, missing, isExempt);
    if (comment === undefined) {
      await api.createComment({ ...target, body });
    } else if (comment.body !== body) {
      await api.updateComment({ ...repo, comment_id: comment.id, body });
    }
    if (!hasNeedsInfo && !isExempt) {
      await api.addLabels({ ...target, labels: [NEEDS_INFO_LABEL] });
    }
    return { skipped: false, kind, missing };
  }
  if (comment?.body.includes(MISSING_MARKER)) {
    if (hasNeedsInfo) await clearNeedsInfo(api, target);
    await api.updateComment({ ...repo, comment_id: comment.id, body: renderResolvedComment() });
  }
  return { skipped: false, kind, missing: [] };
}
