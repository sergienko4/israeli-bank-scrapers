/**
 * Comment and label changes made for one issue event
 * (`scripts/issue-intake.mjs`).
 */

import {
  handleIssue,
  type IIssueInput,
  type IIssueIntakeApi,
  type IssueKind,
  MISSING_MARKER,
  NEEDS_INFO_LABEL,
  NOT_STALE_LABEL,
  renderMissingComment,
  renderResolvedComment,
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
    createComment: recordCall(calls, 'createComment'),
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
 * @returns Handler result.
 */
function handleFor(issue: IIssueInput, api: IIssueIntakeApi): Promise<IHandleResult> {
  return handleIssue({ issue: { number: issue.number }, repo: REPO, api });
}

const BOT = { login: 'github-actions[bot]' } as const;
const MAINTAINER = { login: 'maintainer' } as const;
const ADDED = { event: 'labeled', actor: BOT, label: { name: NEEDS_INFO_LABEL } } as const;
const REMOVED_BY_BOT = { ...ADDED, event: 'unlabeled' } as const;
const REMOVED_BY_HAND = { ...REMOVED_BY_BOT, actor: MAINTAINER } as const;
const OTHER_REMOVED_BY_HAND = { ...REMOVED_BY_HAND, label: { name: 'bug' } } as const;
const REOPENED = { event: 'reopened', actor: MAINTAINER } as const;
const ASSIGNED = { event: 'assigned', actor: MAINTAINER } as const;

describe.each([
  { guidance: 'no', body: undefined },
  { guidance: 'an open', body: renderMissingComment('bug', ['Account type']) },
  { guidance: 'a resolved', body: renderResolvedComment() },
])('incomplete issue without needs-info and with $guidance guidance comment', ({ body }) => {
  it.each([
    { history: 'never added', events: [], adds: true },
    { history: 'removed by a workflow', events: [ADDED, REMOVED_BY_BOT], adds: true },
    { history: 'removed by hand', events: [ADDED, REMOVED_BY_HAND], adds: false },
    {
      history: 'removed by hand, then unrelated changes',
      events: [ADDED, REMOVED_BY_HAND, OTHER_REMOVED_BY_HAND, ASSIGNED],
      adds: false,
    },
    {
      history: 'removed by hand, then reopened',
      events: [ADDED, REMOVED_BY_HAND, REOPENED],
      adds: true,
    },
    {
      history: 'reopened, then removed by hand',
      events: [ADDED, REOPENED, REMOVED_BY_HAND],
      adds: false,
    },
    {
      history: 'removed by a workflow, then another label removed by hand',
      events: [ADDED, REMOVED_BY_BOT, OTHER_REMOVED_BY_HAND],
      adds: true,
    },
  ])('follows the label history ($history, adds: $adds)', async ({ events, adds }) => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Library version': '' }),
      labels: ['bug'],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = body === undefined ? [] : [{ id: 77, user: BOT, body }];
    const { api, calls } = makeApi({ liveIssue: issue, comments, events });
    await handleFor(issue, api);
    const writes = calls.filter(({ name }) => name === 'createComment' || name === 'updateComment');
    const finalBody = String(writes.at(-1)?.params.body);
    const isLabelAdded = callNames(calls).includes('addLabels');
    const isClosureAnnounced = finalBody.includes('seven days');
    expect(writes[0].name).toBe(body === undefined ? 'createComment' : 'updateComment');
    expect(finalBody).toContain('- Library version');
    expect(isLabelAdded).toBe(adds);
    expect(isClosureAnnounced).toBe(adds);
  });
});

describe('issue intake triage flow', () => {
  it('comments once, then applies needs-info', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Library version': '' }),
      labels: ['bug'],
      user: { type: 'User', login: 'reporter' },
    };
    const { api, calls } = makeApi({ liveIssue: issue });
    const result = await handleFor(issue, api);
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: ['Library version'] });
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments', 'listEvents', 'createComment', 'addLabels']);
    expect(calls[3].params.body).toContain(MISSING_MARKER);
    expect(calls[4].params.labels).toEqual([NEEDS_INFO_LABEL]);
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
        body: renderMissingComment('bug', ['Library version']),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, api);
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments', 'updateComment']);
    expect(calls[2].params.comment_id).toBe(77);
    expect(calls[2].params.body).toContain('- Account type');
  });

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
        body: renderMissingComment('bug', ['Library version']),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    const result = await handleFor(issue, api);
    expect(result).toEqual({ skipped: false, kind: 'bug', missing: [] });
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments', 'removeLabel', 'updateComment']);
    expect(calls[2].params.name).toBe(NEEDS_INFO_LABEL);
    expect(calls[3].params.comment_id).toBe(77);
    expect(calls[3].params.body).toContain(RESOLVED_MARKER);
  });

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
        body: renderMissingComment('bug', ['Library version']),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments, removeLabelStatus: status });
    const pendingRun = handleFor(issue, api);
    const [run] = await Promise.allSettled([pendingRun]);
    expect(run.status).toBe(status === 404 ? 'fulfilled' : 'rejected');
    const finalCall = callNames(calls).at(-1);
    expect(finalCall).toBe(lastCall);
  });

  it('resolves the comment when an automatically closed issue is completed', async () => {
    const issue: IIssueInput = {
      number: 12,
      state: 'closed',
      body: bodyOf('bug'),
      labels: ['closed-no-response'],
      user: { type: 'User', login: 'reporter' },
    };
    const comments = [
      {
        id: 77,
        user: { login: 'github-actions[bot]' },
        body: renderMissingComment('bug', ['Library version']),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, api);
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments', 'updateComment']);
    const resolvedBody = renderResolvedComment();
    expect(calls[2].params.body).toBe(resolvedBody);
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
    const result = await handleFor(issue, api);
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
    const result = await handleFor(issue, api);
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
        body: renderMissingComment('bug', ['Library version']),
      },
    ];
    const { api, calls } = makeApi({ liveIssue, comments });
    await handleIssue({ issue: staleEventIssue, repo: REPO, api });
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments', 'removeLabel', 'updateComment']);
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
    await handleIssue({ issue: staleEventIssue, repo: REPO, api });
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments', 'listEvents', 'createComment', 'addLabels']);
  });

  it('retries a failed label write on the next edit', async () => {
    const issue: IIssueInput = {
      number: 12,
      body: bodyOf('bug', { 'Library version': '' }),
      labels: ['bug'],
      user: { type: 'User', login: 'reporter' },
    };
    const failed = makeApi({ liveIssue: issue, failAddLabels: true });
    const failedRun = handleFor(issue, failed.api);
    await expect(failedRun).rejects.toThrow('synthetic label failure');
    const postedBody = String(failed.calls[3].params.body);

    const comments = [{ id: 88, user: { login: 'github-actions[bot]' }, body: postedBody }];
    const retried = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, retried.api);
    const names = callNames(retried.calls);
    expect(names).toEqual(['getIssue', 'listComments', 'listEvents', 'addLabels']);
  });

  it('changes nothing when the comment and label are already right', async () => {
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
        body: renderMissingComment('bug', ['Library version']),
      },
    ];
    const { api, calls } = makeApi({ liveIssue: issue, comments });
    await handleFor(issue, api);
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments']);
  });

  it('leaves a closed issue alone while fields are missing', async () => {
    const issue: IIssueInput = {
      number: 12,
      state: 'closed',
      body: bodyOf('bug', { 'Library version': '' }),
      labels: ['closed-no-response'],
      user: { type: 'User', login: 'reporter' },
    };
    const { api, calls } = makeApi({ liveIssue: issue, events: [ADDED, REMOVED_BY_BOT] });
    await handleFor(issue, api);
    const names = callNames(calls);
    expect(names).toEqual(['getIssue', 'listComments']);
  });

  it('skips bot issues and not-stale issues without comment or label calls', async () => {
    const botIssue: IIssueInput = {
      number: 1,
      body: '',
      user: { type: 'Bot', login: 'github-actions[bot]' },
    };
    const bot = makeApi({ liveIssue: botIssue });
    const botResult = await handleFor(botIssue, bot.api);
    const optedOutIssue: IIssueInput = {
      number: 2,
      body: '',
      labels: [NOT_STALE_LABEL],
      user: { type: 'User', login: 'reporter' },
    };
    const optedOut = makeApi({ liveIssue: optedOutIssue });
    const optOutResult = await handleFor(optedOutIssue, optedOut.api);
    expect(botResult.skipped).toBe(true);
    expect(optOutResult.skipped).toBe(true);
    const botCalls = callNames(bot.calls);
    const optOutCalls = callNames(optedOut.calls);
    expect(botCalls).toEqual(['getIssue']);
    expect(optOutCalls).toEqual(['getIssue']);
  });
});
