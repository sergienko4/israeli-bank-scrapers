/**
 * Issue intake validation and triage actions (`scripts/issue-intake.mjs`).
 */

import {
  formFields,
  handleIssue,
  type IIssueInput,
  type IIssueIntakeApi,
  isBotIssue,
  type IssueKind,
  LABEL_APPLIED_MARKER,
  LABEL_PENDING_MARKER,
  MISSING_MARKER,
  NEEDS_INFO_LABEL,
  NOT_STALE_LABEL,
  renderMissingComment,
  renderResolvedComment,
  renderResolvingComment,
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

interface IFakeApiOptions {
  readonly liveIssue: IIssueInput;
  readonly comments?: readonly IMarkerComment[];
  readonly failAddLabels?: boolean;
}

/**
 * Renders a complete form-shaped body for one issue kind.
 * @param kind - Issue form kind.
 * @param overrides - Optional section replacements.
 * @returns Markdown body with rendered `###` sections.
 */
function bodyOf(kind: IssueKind, overrides: Readonly<Record<string, string>> = {}): string {
  const sections = formFields(kind).map(field => {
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
 * Creates a recording `getIssue` stub returning a fixed live issue.
 * @param calls - Shared recorded call list.
 * @param liveIssue - Issue returned for every lookup.
 * @returns A function that records its params and resolves the live issue.
 */
function recordGetIssue(
  calls: IRecordedCall[],
  liveIssue: IIssueInput,
): IIssueIntakeApi['getIssue'] {
  return (params): Promise<IIssueInput> => {
    calls.push({ name: 'getIssue', params: { ...params } });
    return Promise.resolve(liveIssue);
  };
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

/**
 * Creates a `createComment` stub that resolves a fixed comment id.
 * @param calls - Shared recorded call list.
 * @returns A function that records its params and resolves the created comment.
 */
function recordCreateComment(calls: IRecordedCall[]): IIssueIntakeApi['createComment'] {
  return (params): Promise<{ readonly id: number }> => {
    calls.push({ name: 'createComment', params: { ...params } });
    return Promise.resolve({ id: 88 });
  };
}

/**
 * Creates an `addLabels` stub that optionally fails.
 * @param calls - Shared recorded call list.
 * @param fail - Whether to reject like an interrupted label write.
 * @returns A function that records its params and resolves or rejects.
 */
function recordAddLabels(calls: IRecordedCall[], fail: boolean): IIssueIntakeApi['addLabels'] {
  return (params): Promise<unknown> => {
    calls.push({ name: 'addLabels', params: { ...params } });
    if (fail) return Promise.reject(new Error('synthetic label failure'));
    return Promise.resolve({});
  };
}

/**
 * Builds a recording fake of the issue API.
 * @param options - Live issue fixture and optional comment/failure controls.
 * @returns API adapter and recorded calls.
 */
function makeApi(options: IFakeApiOptions): {
  api: IIssueIntakeApi;
  calls: IRecordedCall[];
} {
  const calls: IRecordedCall[] = [];
  const comments = options.comments ?? [];
  const api: IIssueIntakeApi = {
    getIssue: recordGetIssue(calls, options.liveIssue),
    listComments: recordListComments(calls, comments),
    createComment: recordCreateComment(calls),
    updateComment: recordCall(calls, 'updateComment'),
    addLabels: recordAddLabels(calls, options.failAddLabels === true),
    removeLabel: recordCall(calls, 'removeLabel'),
  };
  return { api, calls };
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

interface IHandleResult {
  readonly skipped: boolean;
  readonly kind: IssueKind | null;
  readonly missing: readonly string[];
}

/**
 * Sends one issue event to the intake handler.
 * @param issue - Issue payload used to locate the live issue.
 * @param api - Fake issue API.
 * @param action - Issue event action.
 * @returns Handler result.
 */
function handleFor(
  issue: IIssueInput,
  api: IIssueIntakeApi,
  action: string,
): Promise<IHandleResult> {
  return handleIssue({ issue: { number: issue.number }, action, repo: REPO, api });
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

  it('infers a complete unlabeled bug report despite a user feature subheading', () => {
    const body = bodyOf('bug', {
      'What happened?': '### Proposed solution\n\nThe scraper logs in and then fails.',
    });
    const result = validateIssue({ body });
    expect(result).toEqual({ kind: 'bug', missing: [] });
  });

  it('ignores headings inside fenced code blocks', () => {
    const fencedBody = `${bodyOf('bug')}\n\n\`\`\`text\n### Redaction confirmation\n\`\`\``;
    const fenced = validateIssue({ body: fencedBody, labels: ['bug'] });
    expect(fenced.missing).toEqual([]);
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
    const preserved = renderMissingComment('bug', ['Library version'], 'preserved');
    const resolved = renderResolvedComment();
    expect(missing).toContain(MISSING_MARKER);
    expect(missing).toContain(LABEL_PENDING_MARKER);
    expect(missing).toContain('bug report form');
    expect(missing).toContain('- Library version');
    expect(missing).toContain('- Relevant trace logs');
    expect(missing).toContain('The `needs-info` label has been added');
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

describe('issue intake triage flow', () => {
  it('comments once, applies needs-info and marks the comment applied', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Library version': '' }),
      labels: ['bug'],
      user: { type: 'User', login: 'reporter' },
    };
    const { api, calls } = makeApi({ liveIssue: issue });
    const result = await handleFor(issue, api, 'opened');
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: ['Library version'] });
    const names = callNames(calls);
    expect(names).toEqual([
      'getIssue',
      'listComments',
      'createComment',
      'addLabels',
      'updateComment',
    ]);
    expect(calls[2].params.body).toContain(MISSING_MARKER);
    expect(calls[2].params.body).toContain(LABEL_PENDING_MARKER);
    expect(calls[3].params.labels).toEqual([NEEDS_INFO_LABEL]);
    expect(calls[4].params.comment_id).toBe(88);
    expect(calls[4].params.body).toContain(LABEL_APPLIED_MARKER);
  });

  it('updates the existing guidance comment without duplicating it or re-labelling', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Account type': '' }),
      labels: [NEEDS_INFO_LABEL],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderMissingComment('bug', ['Library version'], 'applied'),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, api, 'edited');
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments', 'updateComment']);
    expect(calls[2].params.comment_id).toBe(77);
    const updatedBody = String(calls[2].params.body);
    expect(updatedBody).toContain('Account type');
    expect(updatedBody).toContain(LABEL_APPLIED_MARKER);
  });

  it('respects a maintainer who removed needs-info on an edited flagged issue', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Account type': '' }),
      labels: [],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderMissingComment('bug', ['Library version'], 'applied'),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, api, 'edited');
    const names = callNames(calls);
    expect(names).not.toContain('addLabels');
    const updatedBody = String(calls[2].params.body);
    expect(updatedBody).toContain(LABEL_APPLIED_MARKER);
    expect(updatedBody).toContain('- Account type');
    expect(updatedBody).not.toContain('The `needs-info` label has been added');
    expect(updatedBody).not.toContain('seven days');
  });

  // Queued runs are not strictly ordered, so an edit may reach the comment
  // before the reopen does and leave it `preserved`.
  it.each(['applied', 'preserved'] as const)(
    're-applies needs-info on reopen when fields are still missing (%s comment)',
    async labelState => {
      const issue: IIssueInput = {
        number: 12,
        body: bodyOf('bug', { 'Account type': '' }),
        labels: [],
        user: { type: 'User', login: 'reporter' },
      };
      const comments = [
        {
          id: 77,
          user: { login: 'github-actions[bot]' },
          body: renderMissingComment('bug', ['Account type'], labelState),
        },
      ];
      const { api, calls } = makeApi({ liveIssue: issue, comments });
      await handleFor(issue, api, 'reopened');
      const names = callNames(calls);
      expect(names).toEqual([
        'getIssue',
        'listComments',
        'updateComment',
        'addLabels',
        'updateComment',
      ]);
      expect(calls[2].params.body).toContain(LABEL_PENDING_MARKER);
      expect(calls[4].params.body).toContain(LABEL_APPLIED_MARKER);
      expect(calls[4].params.body).toContain('The `needs-info` label has been added');
    },
  );

  it('removes needs-info and resolves the comment once the issue is complete', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug'),
      labels: [NEEDS_INFO_LABEL],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderMissingComment('bug', ['Library version'], 'applied'),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    const result = await handleFor(issue, api, 'edited');
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: [] });
    const names = callNames(calls);
    expect(names).toEqual([
      'getIssue',
      'listComments',
      'updateComment',
      'removeLabel',
      'updateComment',
    ]);
    expect(calls[2].params.comment_id).toBe(77);
    const resolvingBody = renderResolvingComment();
    expect(calls[2].params.body).toBe(resolvingBody);
    expect(calls[3].params.name).toBe(NEEDS_INFO_LABEL);
    expect(calls[4].params.body).toContain(RESOLVED_MARKER);
  });

  it('recovers an interrupted resolution on a later incomplete edit', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Library version': '' }),
      labels: [],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderResolvingComment(),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, api, 'edited');
    const names = callNames(calls);
    expect(names).toEqual([
      'getIssue',
      'listComments',
      'updateComment',
      'addLabels',
      'updateComment',
    ]);
    expect(calls[2].params.comment_id).toBe(77);
    expect(calls[3].params.labels).toEqual([NEEDS_INFO_LABEL]);
    expect(calls[4].params.body).toContain(LABEL_APPLIED_MARKER);
  });

  it('resolves a persisted resolving comment without re-removing the label', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug'),
      labels: [],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderResolvingComment(),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, api, 'edited');
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments', 'updateComment']);
    const resolvedBody = renderResolvedComment();
    expect(calls[2].params.body).toBe(resolvedBody);
  });

  it('reuses a resolved guidance comment when a later edit makes the issue incomplete', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Library version': '' }),
      labels: [],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderResolvedComment(),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, api, 'edited');
    const names = callNames(calls);
    expect(names).toEqual([
      'getIssue',
      'listComments',
      'updateComment',
      'addLabels',
      'updateComment',
    ]);
    expect(calls[2].params.comment_id).toBe(77);
    const pendingBody = String(calls[2].params.body);
    expect(pendingBody).toContain(MISSING_MARKER);
    expect(pendingBody).toContain(LABEL_PENDING_MARKER);
    expect(calls[4].params.body).toContain(LABEL_APPLIED_MARKER);
  });

  it('leaves a resolved guidance comment untouched while the issue stays complete', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug'),
      labels: [],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderResolvedComment(),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    const result = await handleFor(issue, api, 'edited');
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: [] });
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments']);
  });

  it('leaves a complete issue without guidance marker untouched', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug'),
      labels: ['bug'],
      user: { type: 'User', login: 'reporter' },
    };
    const { api, calls } = makeApi({ liveIssue: issue });
    const result = await handleFor(issue, api, 'opened');
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: [] });
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments']);
  });

  it('reads live labels before deciding to clear needs-info', async () => {
    const staleEventIssue: IIssueInput = {
      number: 12,
      body: bodyOf('bug'),
      labels: [],
      user: { type: 'User', login: 'reporter' },
    };
    const liveIssue: IIssueInput = {
      ...staleEventIssue,
      labels: [NEEDS_INFO_LABEL],
    };
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderMissingComment('bug', ['Library version'], 'applied'),
      },
    ];
    const { api, calls } = makeApi({ liveIssue, comments });
    await handleIssue({ issue: staleEventIssue, action: 'edited', repo: REPO, api });
    const names = callNames(calls);
    expect(names).toEqual([
      'getIssue',
      'listComments',
      'updateComment',
      'removeLabel',
      'updateComment',
    ]);
    const resolvingBody = renderResolvingComment();
    expect(calls[2].params.body).toBe(resolvingBody);
    expect(calls[3].params.name).toBe(NEEDS_INFO_LABEL);
  });

  it('uses live issue body instead of a stale event body', async () => {
    const staleEventIssue: IIssueInput = {
      number: 12,
      body: bodyOf('bug'),
      labels: ['bug'],
      user: { type: 'User', login: 'reporter' },
    };
    const liveIssue: IIssueInput = {
      ...staleEventIssue,
      body: bodyOf('bug', { 'Library version': '' }),
    };
    const { api, calls } = makeApi({ liveIssue });
    await handleIssue({ issue: staleEventIssue, action: 'edited', repo: REPO, api });
    const names = callNames(calls);
    expect(names).toEqual([
      'getIssue',
      'listComments',
      'createComment',
      'addLabels',
      'updateComment',
    ]);
  });

  it('keeps a pending marker and retries after a failed label application', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Library version': '' }),
      labels: ['bug'],
      user: { type: 'User', login: 'reporter' },
    };
    const failed = makeApi({ liveIssue: issue, failAddLabels: true });
    const failedRun = handleFor(issue, failed.api, 'opened');
    await expect(failedRun).rejects.toThrow('synthetic label failure');
    const failedNames = callNames(failed.calls);
    expect(failedNames).toEqual(['getIssue', 'listComments', 'createComment', 'addLabels']);
    const pendingBody = String(failed.calls[2].params.body);
    expect(pendingBody).toContain(LABEL_PENDING_MARKER);
    expect(pendingBody).not.toContain(LABEL_APPLIED_MARKER);

    const pendingComments = [{ id: 88, user: { login: 'github-actions[bot]' }, body: pendingBody }];
    const retried = makeApi({ liveIssue: issue, comments: pendingComments });
    await handleFor(issue, retried.api, 'edited');
    const retriedNames = callNames(retried.calls);
    expect(retriedNames).toEqual(['getIssue', 'listComments', 'addLabels', 'updateComment']);
    expect(retried.calls[3].params.comment_id).toBe(88);
    expect(retried.calls[3].params.body).toContain(LABEL_APPLIED_MARKER);
  });

  it('finalizes a pending comment when the label is already present', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Library version': '' }),
      labels: ['bug', NEEDS_INFO_LABEL],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = [
      {
        id: 88,
        user: { login: 'github-actions[bot]' },
        body: renderMissingComment('bug', ['Library version'], 'pending'),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, api, 'edited');
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments', 'updateComment']);
    expect(calls[2].params.comment_id).toBe(88);
    expect(calls[2].params.body).toContain(LABEL_APPLIED_MARKER);
  });

  it('skips bot issues and not-stale issues without comment or label calls', async () => {
    const botIssue: IIssueInput = {
      number: 1,
      body: '',
      user: { type: 'Bot', login: 'github-actions[bot]' },
    };
    const bot = makeApi({ liveIssue: botIssue });
    const botResult = await handleFor(botIssue, bot.api, 'opened');
    const optedOutIssue: IIssueInput = {
      number: 2,
      body: '',
      labels: [NOT_STALE_LABEL],
      user: { type: 'User', login: 'reporter' },
    };
    const optedOut = makeApi({ liveIssue: optedOutIssue });
    const optOutResult = await handleFor(optedOutIssue, optedOut.api, 'opened');
    expect(botResult.skipped).toBe(true);
    expect(optOutResult.skipped).toBe(true);
    const botCalls = callNames(bot.calls);
    const optOutCalls = callNames(optedOut.calls);
    expect(botCalls).toEqual(['getIssue']);
    expect(optOutCalls).toEqual(['getIssue']);
  });
});
