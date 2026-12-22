/**
 * Issue intake validation and triage actions (`scripts/issue-intake.mjs`).
 */

import {
  handleIssue,
  type IIssueIntakeApi,
  isBotIssue,
  type IssueKind,
  MISSING_MARKER,
  NEEDS_INFO_LABEL,
  NOT_STALE_LABEL,
  renderMissingComment,
  renderResolvedComment,
  requiredFields,
  RESOLVED_MARKER,
  validateIssue,
} from '../../../../scripts/issue-intake.mjs';

interface IRecordedCall {
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
}

interface IMarkerComment {
  readonly id: number;
  readonly user?: { readonly login?: string };
  readonly body?: string;
}

/**
 * Renders a complete form-shaped body for one issue kind.
 * @param kind - Issue form kind.
 * @param overrides - Optional section replacements.
 * @returns Markdown body with rendered `###` sections.
 */
function bodyOf(kind: IssueKind, overrides: Readonly<Record<string, string>> = {}): string {
  const sections = requiredFields(kind).map(field => {
    const fallback =
      field.checkbox === true ? '- [X] I removed sensitive data.' : 'synthetic-value';
    const value = overrides[field.heading] ?? fallback;
    return `### ${field.heading}\n\n${value}`;
  });
  return sections.join('\n\n');
}

/**
 * Creates a recorder for one API method.
 * @param calls - Shared recorded call list.
 * @param name - Method name.
 * @returns A function that records its params and resolves.
 */
function recordCall(calls: IRecordedCall[], name: string): (params: object) => Promise<unknown> {
  return (params: object): Promise<unknown> => {
    calls.push({ name, params: { ...params } });
    return Promise.resolve({});
  };
}

/**
 * Builds a recording fake of the issue API.
 * @param comments - Existing comments.
 * @returns API adapter and recorded calls.
 */
function makeApi(comments: readonly IMarkerComment[] = []): {
  api: IIssueIntakeApi;
  calls: IRecordedCall[];
} {
  const calls: IRecordedCall[] = [];
  const api: IIssueIntakeApi = {
    listComments: recordListComments(calls, comments),
    createComment: recordCall(calls, 'createComment'),
    updateComment: recordCall(calls, 'updateComment'),
    addLabels: recordCall(calls, 'addLabels'),
    removeLabel: recordCall(calls, 'removeLabel'),
  };
  return { api, calls };
}

/**
 * Creates a `listComments` stub returning fixed comments.
 * @param calls - Shared recorded call list.
 * @param comments - Existing comments to return.
 * @returns A function that records its params and resolves the comments.
 */
function recordListComments(
  calls: IRecordedCall[],
  comments: readonly IMarkerComment[],
): IIssueIntakeApi['listComments'] {
  return (params): Promise<readonly IMarkerComment[]> => {
    calls.push({ name: 'listComments', params: { ...params } });
    return Promise.resolve(comments);
  };
}

const REPO = { owner: 'synthetic-owner', repo: 'synthetic-repo' } as const;

/**
 * Names of the recorded calls.
 * @param calls - Recorded calls.
 * @returns Call names in order.
 */
function callNames(calls: readonly IRecordedCall[]): readonly string[] {
  return calls.map(call => call.name);
}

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

  it('defaults an unlabeled free-form issue to the bug form', () => {
    const result = validateIssue({ body: 'The scraper fails with login error.' });
    expect(result.kind).toBe('bug');
    expect(result.missing).toContain('Library version');
    expect(result.missing).toContain('Relevant trace logs');
  });

  it('renders guidance comments from static field names only', () => {
    const missing = renderMissingComment('bug', ['Library version', 'Relevant trace logs']);
    const resolved = renderResolvedComment();
    expect(missing).toContain(MISSING_MARKER);
    expect(missing).toContain('bug report form');
    expect(missing).toContain('- Library version');
    expect(missing).toContain('- Relevant trace logs');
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

describe('issue intake triage flow', () => {
  it('comments once and applies needs-info when fields are missing', async () => {
    const { api, calls } = makeApi();
    const result = await handleIssue({
      issue: {
        number: 12,
        body: bodyOf('bug', { 'Library version': '' }),
        labels: ['bug'],
        user: { type: 'User', login: 'reporter' },
      },
      action: 'opened',
      repo: REPO,
      api,
    });
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: ['Library version'] });
    const names = callNames(calls);
    expect(names).toEqual(['listComments', 'createComment', 'addLabels']);
    expect(calls[1].params.body).toContain(MISSING_MARKER);
    expect(calls[2].params.labels).toEqual([NEEDS_INFO_LABEL]);
  });

  it('updates the existing guidance comment without duplicating it or re-labelling', async () => {
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: `${MISSING_MARKER}\nold list`,
      },
    ];
    const { api, calls } = makeApi(comments);
    await handleIssue({
      issue: {
        number: 12,
        body: bodyOf('bug', { 'Account type': '' }),
        labels: [NEEDS_INFO_LABEL],
        user: { type: 'User', login: 'reporter' },
      },
      action: 'edited',
      repo: REPO,
      api,
    });
    const names = callNames(calls);
    expect(names).toEqual(['listComments', 'updateComment']);
    expect(calls[1].params.comment_id).toBe(77);
    const updatedBody = String(calls[1].params.body);
    expect(updatedBody).toContain('Account type');
  });

  it('respects a maintainer who removed needs-info on an edited flagged issue', async () => {
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: `${MISSING_MARKER}\nold list`,
      },
    ];
    const { api, calls } = makeApi(comments);
    await handleIssue({
      issue: {
        number: 12,
        body: bodyOf('bug', { 'Account type': '' }),
        labels: [],
        user: { type: 'User', login: 'reporter' },
      },
      action: 'edited',
      repo: REPO,
      api,
    });
    const names = callNames(calls);
    expect(names).not.toContain('addLabels');
  });

  it('re-applies needs-info on reopen when fields are still missing', async () => {
    const comments = [
      { id: 77, user: { login: 'github-actions[bot]' }, body: `${MISSING_MARKER}\nold list` },
    ];
    const { api, calls } = makeApi(comments);
    await handleIssue({
      issue: {
        number: 12,
        body: bodyOf('bug', { 'Account type': '' }),
        labels: [],
        user: { type: 'User', login: 'reporter' },
      },
      action: 'reopened',
      repo: REPO,
      api,
    });
    const names = callNames(calls);
    expect(names).toEqual(['listComments', 'updateComment', 'addLabels']);
  });

  it('removes needs-info and resolves the comment once the issue is complete', async () => {
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: `${MISSING_MARKER}\nold list`,
      },
    ];
    const { api, calls } = makeApi(comments);
    const result = await handleIssue({
      issue: {
        number: 12,
        body: bodyOf('bug'),
        labels: [NEEDS_INFO_LABEL],
        user: { type: 'User', login: 'reporter' },
      },
      action: 'edited',
      repo: REPO,
      api,
    });
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: [] });
    const names = callNames(calls);
    expect(names).toEqual(['listComments', 'removeLabel', 'updateComment']);
    expect(calls[2].params.body).toContain(RESOLVED_MARKER);
  });

  it('reuses a resolved guidance comment when a later edit makes the issue incomplete', async () => {
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderResolvedComment(),
      },
    ];
    const { api, calls } = makeApi(comments);
    await handleIssue({
      issue: {
        number: 12,
        body: bodyOf('bug', { 'Library version': '' }),
        labels: [],
        user: { type: 'User', login: 'reporter' },
      },
      action: 'edited',
      repo: REPO,
      api,
    });
    const names = callNames(calls);
    expect(names).toEqual(['listComments', 'updateComment', 'addLabels']);
    expect(calls[1].params.comment_id).toBe(77);
    const updatedBody = String(calls[1].params.body);
    expect(updatedBody).toContain(MISSING_MARKER);
  });

  it('leaves a resolved guidance comment untouched while the issue stays complete', async () => {
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderResolvedComment(),
      },
    ];
    const { api, calls } = makeApi(comments);
    const result = await handleIssue({
      issue: {
        number: 12,
        body: bodyOf('bug'),
        labels: [],
        user: { type: 'User', login: 'reporter' },
      },
      action: 'edited',
      repo: REPO,
      api,
    });
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: [] });
    const names = callNames(calls);
    expect(names).toEqual(['listComments']);
  });

  it('leaves a complete issue without guidance marker untouched', async () => {
    const { api, calls } = makeApi();
    const result = await handleIssue({
      issue: {
        number: 12,
        body: bodyOf('bug'),
        labels: ['bug'],
        user: { type: 'User', login: 'reporter' },
      },
      action: 'opened',
      repo: REPO,
      api,
    });
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: [] });
    const names = callNames(calls);
    expect(names).toEqual(['listComments']);
  });

  it('skips bot issues and not-stale issues without API calls', async () => {
    const bot = makeApi();
    const botResult = await handleIssue({
      issue: { number: 1, body: '', user: { type: 'Bot', login: 'github-actions[bot]' } },
      action: 'opened',
      repo: REPO,
      api: bot.api,
    });
    const optedOut = makeApi();
    const optOutResult = await handleIssue({
      issue: {
        number: 2,
        body: '',
        labels: [NOT_STALE_LABEL],
        user: { type: 'User', login: 'reporter' },
      },
      action: 'opened',
      repo: REPO,
      api: optedOut.api,
    });
    expect(botResult.skipped).toBe(true);
    expect(optOutResult.skipped).toBe(true);
    expect(bot.calls).toEqual([]);
    expect(optedOut.calls).toEqual([]);
  });
});
