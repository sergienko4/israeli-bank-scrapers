/**
 * How issue bodies are read and checked, and the comments rendered from the
 * result (`scripts/issue-intake.mjs`).
 */

import {
  formFields,
  isBotIssue,
  LABEL_APPLIED_MARKER,
  LABEL_PENDING_MARKER,
  MISSING_MARKER,
  renderMissingComment,
  renderResolvedComment,
  requiredFields,
  RESOLVED_MARKER,
  validateIssue,
} from '../../../../scripts/issue-intake.mjs';
import bodyOf from '../../Helpers/IssueFormBody.js';

/** Close to GitHub's limit of 65,536 characters for an issue body. */
const LONG_RUN = 65_000;
/** Far above the cost of a linear scan, far below that of a backtracking one. */
const PARSE_BUDGET_MS = 1_000;

describe('issue intake validation', () => {
  it('accepts a complete bug report', () => {
    const result = validateIssue({ body: bodyOf('bug'), labels: ['bug'] });
    expect(result).toEqual({ kind: 'bug', missing: [] });
  });

  it('reports missing and no-response bug sections', () => {
    const body = bodyOf('bug', {
      'Library version': '_No response_',
      'Relevant trace logs': '',
    });
    const result = validateIssue({ body, labels: ['bug'] });
    expect(result.missing).toEqual(['Library version', 'Relevant trace logs']);
  });

  it('requires the redaction checkbox but accepts either case', () => {
    const uncheckedBody = bodyOf('bug', { 'Redaction confirmation': '- [ ] I removed it.' });
    const checkedBody = bodyOf('bug', { 'Redaction confirmation': '- [x] I removed it.' });
    const unchecked = validateIssue({ body: uncheckedBody });
    const checked = validateIssue({ body: checkedBody });
    expect(unchecked.missing).toContain('Redaction confirmation');
    expect(checked.missing).toEqual([]);
  });

  it('validates feature requests and infers the kind from headings', () => {
    const body = bodyOf('feature', { 'Proposed solution': '' });
    const labeled = validateIssue({ body, labels: ['enhancement'] });
    const inferred = validateIssue({ body });
    expect(labeled).toEqual({ kind: 'feature', missing: ['Proposed solution'] });
    expect(inferred.kind).toBe('feature');
  });

  it('keeps optional feature sections out of required checks', () => {
    const optional = formFields('feature').find(
      field => field.heading === 'Alternatives considered',
    );
    expect(optional?.optional).toBe(true);
    const requiredHeadings = requiredFields('feature').map(field => field.heading);
    expect(requiredHeadings).not.toContain('Alternatives considered');
    const body = bodyOf('feature', { 'Alternatives considered': '_No response_' });
    const result = validateIssue({ body, labels: ['enhancement'] });
    expect(result.missing).toEqual([]);
  });

  it('keeps user-written subheadings inside a filled section', () => {
    const body = bodyOf('bug', {
      'What happened?': '### Actual behavior\n\nThe scraper logs in and then fails.',
    });
    const result = validateIssue({ body, labels: ['bug'] });
    expect(result.missing).toEqual([]);
  });

  it('accepts an answer added above or below the empty section it replaces', () => {
    const answer = '### Library version\n\n10.1.3';
    const unanswered = bodyOf('bug', { 'Library version': '_No response_' });
    const above = validateIssue({ body: `${answer}\n\n${unanswered}`, labels: ['bug'] });
    const below = validateIssue({ body: `${unanswered}\n\n${answer}`, labels: ['bug'] });
    expect(above.missing).toEqual([]);
    expect(below.missing).toEqual([]);
  });

  it('reports a repeated section when every copy is empty', () => {
    const unanswered = bodyOf('bug', { 'Library version': '_No response_' });
    const body = `### Library version\n\n_No response_\n\n${unanswered}`;
    const result = validateIssue({ body, labels: ['bug'] });
    expect(result.missing).toEqual(['Library version']);
  });

  it('infers a complete unlabeled bug report despite a user feature subheading', () => {
    const body = bodyOf('bug', {
      'What happened?': '### Proposed solution\n\nThe scraper logs in and then fails.',
    });
    const result = validateIssue({ body });
    expect(result).toEqual({ kind: 'bug', missing: [] });
  });

  it('ignores headings inside fenced code blocks', () => {
    const quoted = '```text\n### Library version\n10.1.3\n```';
    const fencedBody = bodyOf('bug', { 'Library version': '', 'Relevant trace logs': quoted });
    const fenced = validateIssue({ body: fencedBody, labels: ['bug'] });
    expect(fenced.missing).toEqual(['Library version']);
    const inferred = validateIssue({
      body: '```text\n### Proposed solution\n```\nThe scraper fails.',
    });
    expect(inferred.kind).toBe('bug');
  });

  it('keeps a four-space-indented fence inside logs as literal content', () => {
    const logs = ['```text', '[runStep] START', '    ```', '[runStep] END', '```'].join('\n');
    const body = bodyOf('bug', { 'Relevant trace logs': logs });
    const result = validateIssue({ body, labels: ['bug'] });
    expect(result.missing).toEqual([]);
  });

  it('does not open a fence on a four-space-indented line', () => {
    const body = bodyOf('bug', { 'What happened?': 'Output:\n\n    ```\n    [runStep] START' });
    const result = validateIssue({ body, labels: ['bug'] });
    expect(result.missing).toEqual([]);
  });

  // Anyone can open an issue, so a crafted body must not stall the run. Each
  // shape once made a regex backtrack. The second was cubic, so it stays short
  // enough for a regression to fail instead of hanging.
  it.each([
    { shape: 'spaces inside a heading', body: `### a${' '.repeat(LONG_RUN)}b` },
    { shape: 'a line separator in a padded heading', body: `### ${' '.repeat(2_000)}a\u2028b` },
    { shape: 'a line separator after a fence', body: `${'`'.repeat(LONG_RUN)}\u2028` },
    {
      shape: 'blank lines in the checkbox section',
      body: `### Redaction confirmation\n\nx${'\n'.repeat(LONG_RUN)}y`,
    },
  ])('parses $shape in linear time', ({ body }) => {
    const start = performance.now();
    validateIssue({ body });
    const elapsed = performance.now() - start;
    expect(elapsed).toBeLessThan(PARSE_BUDGET_MS);
  });

  it('treats fenced empty and no-response sections as missing', () => {
    const placeholder = validateIssue({
      body: bodyOf('bug', { 'Relevant trace logs': '```text\n_No response_\n```' }),
      labels: ['bug'],
    });
    const emptyFence = validateIssue({
      body: bodyOf('bug', { 'Relevant trace logs': '```text\n```' }),
      labels: ['bug'],
    });
    const realLog = validateIssue({
      body: bodyOf('bug', { 'Relevant trace logs': '```text\n[runStep] START\n```' }),
      labels: ['bug'],
    });
    expect(placeholder.missing).toEqual(['Relevant trace logs']);
    expect(emptyFence.missing).toEqual(['Relevant trace logs']);
    expect(realLog.missing).toEqual([]);
  });

  it('defaults an unlabeled free-form issue to the bug form', () => {
    const result = validateIssue({ body: 'The scraper fails with login error.' });
    expect(result.kind).toBe('bug');
    expect(result.missing).toContain('Library version');
    expect(result.missing).toContain('Relevant trace logs');
  });

  it('renders guidance comments from static field names only', () => {
    const missing = renderMissingComment('bug', ['Library version', 'Relevant trace logs']);
    const applied = renderMissingComment('bug', ['Library version'], 'applied');
    const preserved = renderMissingComment('bug', ['Library version'], 'preserved');
    const resolved = renderResolvedComment();
    expect(missing).toContain(MISSING_MARKER);
    expect(missing).toContain(LABEL_PENDING_MARKER);
    expect(missing).toContain('bug report form');
    expect(missing).toContain('- Library version');
    expect(missing).toContain('- Relevant trace logs');
    expect(missing).not.toContain('The `needs-info` label has been added');
    expect(missing).toContain('Issues labelled `needs-info` are closed automatically');
    expect(applied).toContain('The `needs-info` label has been added');
    expect(preserved).toContain(LABEL_APPLIED_MARKER);
    expect(preserved).toContain('- Library version');
    expect(preserved).not.toContain('The `needs-info` label has been added');
    expect(preserved).not.toContain('seven days');
    expect(resolved).toContain(RESOLVED_MARKER);
  });

  it('recognizes bot accounts', () => {
    const isBotByType = isBotIssue({ user: { type: 'Bot', login: 'synthetic' } });
    const isBotByLogin = isBotIssue({ user: { type: 'User', login: 'rename-me[bot]' } });
    const isHuman = isBotIssue({ user: { type: 'User', login: 'human-reporter' } });
    expect(isBotByType).toBe(true);
    expect(isBotByLogin).toBe(true);
    expect(isHuman).toBe(false);
  });
});
