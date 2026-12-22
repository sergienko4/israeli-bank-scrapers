/**
 * Comment and label changes made for one issue event
 * (`scripts/issue-intake.mjs`).
 */

import {
  handleIssue,
  type IIssueInput,
  type IIssueIntakeApi,
  type IssueKind,
  LABEL_APPLIED_MARKER,
  LABEL_PENDING_MARKER,
  MISSING_MARKER,
  NEEDS_INFO_LABEL,
  NOT_STALE_LABEL,
  renderMissingComment,
  renderResolvedComment,
  renderResolvingComment,
  RESOLVED_MARKER,
} from '../../../../scripts/issue-intake.mjs';
import bodyOf from '../../Helpers/IssueFormBody.js';

interface IRecordedCall {
  readonly name: string;
  readonly params: Readonly<Record<string, unknown>>;
}

interface IMarkerComment {
  readonly id: number;
  readonly user?: { readonly login?: string };
  readonly body?: string;
  readonly updated_at?: string;
}

type LabelEvents = Awaited<ReturnType<IIssueIntakeApi['listEvents']>>;

interface IFakeApiOptions {
  readonly liveIssue: IIssueInput;
  readonly comments?: readonly IMarkerComment[];
  readonly events?: LabelEvents;
  readonly failAddLabels?: boolean;
  readonly removeLabelStatus?: number;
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
 * Creates a `listEvents` stub returning fixed label history.
 * @param calls - Shared recorded call list.
 * @param events - Issue events to return.
 * @returns A function that records its params and resolves the events.
 */
function recordListEvents(
  calls: IRecordedCall[],
  events: LabelEvents,
): IIssueIntakeApi['listEvents'] {
  return (params): Promise<LabelEvents> => {
    calls.push({ name: 'listEvents', params: { ...params } });
    return Promise.resolve(events);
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
 * Creates a `removeLabel` stub that optionally fails with an HTTP status.
 * @param calls - Shared recorded call list.
 * @param status - Status to reject with; omit it to succeed.
 * @returns A function that records its params and resolves or rejects.
 */
function recordRemoveLabel(
  calls: IRecordedCall[],
  status?: number,
): IIssueIntakeApi['removeLabel'] {
  return (params): Promise<unknown> => {
    calls.push({ name: 'removeLabel', params: { ...params } });
    if (status === undefined) return Promise.resolve({});
    const failure = Object.assign(new Error('synthetic removal failure'), { status });
    return Promise.reject(failure);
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
    listEvents: recordListEvents(calls, options.events ?? []),
    createComment: recordCreateComment(calls),
    updateComment: recordCall(calls, 'updateComment'),
    addLabels: recordAddLabels(calls, options.failAddLabels === true),
    removeLabel: recordRemoveLabel(calls, options.removeLabelStatus),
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

  // With a `preserved` comment, a maintainer took the label off and then added
  // it back by hand. Completing the form still clears it.
  it.each(['applied', 'preserved'] as const)(
    'removes needs-info and resolves the comment once the issue is complete (%s comment)',
    async labelState => {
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
          body: renderMissingComment('bug', ['Library version'], labelState),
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
    },
  );

  // 404: a maintainer removed the label after this run had read it.
  it.each([
    { status: 404, outcome: 'finishes', lastCall: 'updateComment' },
    { status: 500, outcome: 'fails', lastCall: 'removeLabel' },
  ])('$outcome when removing needs-info returns $status', async ({ status, lastCall }) => {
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
    const { api, calls } = makeApi({ liveIssue: issue, comments, removeLabelStatus: status });
    const pendingRun = handleFor(issue, api, 'edited');
    const [run] = await Promise.allSettled([pendingRun]);
    expect(run.status).toBe(status === 404 ? 'fulfilled' : 'rejected');
    const finalCall = callNames(calls).at(-1);
    expect(finalCall).toBe(lastCall);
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

  it('keeps a needs-info label added by hand after the guidance was resolved', async () => {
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
        body: renderResolvedComment(),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    const result = await handleFor(issue, api, 'edited');
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: [] });
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments']);
  });

  it('keeps a needs-info label added by hand to an issue it never flagged', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug'),
      labels: ['bug', NEEDS_INFO_LABEL],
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
    expect(retriedNames).toEqual([
      'getIssue',
      'listComments',
      'listEvents',
      'addLabels',
      'updateComment',
    ]);
    expect(retried.calls[4].params.comment_id).toBe(88);
    expect(retried.calls[4].params.body).toContain(LABEL_APPLIED_MARKER);
  });

  // The comment was saved as pending at 10:00:00. A label added since then means
  // only the last comment update failed, so a missing label was removed by hand,
  // unless the issue was reopened afterwards and the label is due again.
  it.each([
    { history: 'labelled since', labelledAt: '2026-01-05T10:00:00Z', later: [], adds: false },
    { history: 'labelled before', labelledAt: '2026-01-05T09:59:59Z', later: [], adds: true },
    {
      history: 'reopened since',
      labelledAt: '2026-01-05T10:00:00Z',
      later: [{ event: 'reopened', created_at: '2026-01-13T10:00:00Z' }],
      adds: true,
    },
  ])(
    'settles a pending comment without its label from history ($history, adds: $adds)',
    async ({ labelledAt, later, adds }) => {
      const issue: IIssueInput = {
        number: 12,
        body: bodyOf('bug', { 'Library version': '' }),
        labels: ['bug'],
        user: { type: 'User', login: 'reporter' },
      };
      const comments = [
        {
          id: 88,
          user: { login: 'github-actions[bot]' },
          body: renderMissingComment('bug', ['Library version'], 'pending'),
          updated_at: '2026-01-05T10:00:00Z',
        },
      ];
      const events = [
        { event: 'labeled', label: { name: NEEDS_INFO_LABEL }, created_at: labelledAt },
        { event: 'unlabeled', label: { name: NEEDS_INFO_LABEL }, created_at: labelledAt },
        ...later,
      ];
      const { api, calls } = makeApi({ liveIssue: issue, comments, events });
      await handleFor(issue, api, 'edited');
      const isLabelAdded = callNames(calls).includes('addLabels');
      const finalBody = String(calls.at(-1)?.params.body);
      const isLabelAnnounced = finalBody.includes('The `needs-info` label has been added');
      expect(isLabelAdded).toBe(adds);
      expect(isLabelAnnounced).toBe(adds);
      expect(finalBody).toContain(LABEL_APPLIED_MARKER);
    },
  );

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
