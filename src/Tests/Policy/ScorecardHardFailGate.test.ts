/**
 * The docs Scorecard gate scores each package through a reviewed repository,
 * and counts only a current result with a score from 0 to 10.
 *
 * <p>A package's project links on PyPI are whatever its uploader wrote, so
 * `scorecard-hardfail.sh` takes the repository from its own reviewed map. The
 * rows run the committed script under `/bin/bash` — bash 3.2 on macOS —
 * against a `curl` stub that serves canned API replies, so nothing reaches the
 * network. Rows that need a low-score exception run a copy with one added,
 * since the committed script has none.
 *
 * Rules:
 *   SHF-1  a package is scored through its reviewed repository alone: the
 *          gate asks the Scorecard API for that repository and nothing else,
 *          and a package with no reviewed repository fails without a request
 *   SHF-2  a result counts only when the request succeeds and the reply is
 *          one document with a score from 0 to 10, dated within the last
 *          year; anything else fails, unless the package is excused as
 *          unscored
 *   SHF-3  a score below the threshold fails, and an exception excuses its
 *          own kind only: a package excused as unscored still fails on a
 *          low score, one accepted at a low score still fails without a
 *          usable result, and either is told when its exception is not
 *          needed
 *   SHF-4  every package read is checked, and the run fails when any one
 *          fails or when none is read
 *   SHF-5  the reviewed repositories cover the docs lock exactly, and every
 *          exception names a locked package
 */

import { spawnSync } from 'node:child_process';
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { canRunPosixBash } from '../Helpers/HostCapabilities.js';
import { pinsOf } from '../Helpers/PipLock.js';

const THIS_FILE = fileURLToPath(import.meta.url);
const THIS_DIR = dirname(THIS_FILE);
const REPO_ROOT = join(THIS_DIR, '../../../');
const GATE = join(REPO_ROOT, '.github/workflows/scripts/scorecard-hardfail.sh');
const PORTABLE_MAP = join(REPO_ROOT, '.github/scripts/ci/portable-map.sh');
const LOCK = join(REPO_ROOT, 'requirements-docs.txt');

/** Where the gate asks for a repository's result. */
const API = 'https://api.scorecard.dev/projects/github.com';

/** The committed gate's low-score exceptions: none. */
const NO_ACCEPTED = "SCORECARD_ACCEPTED=''\n";

/**
 * A day some days back, as the API dates a result.
 * @param days - How many days back.
 * @returns The date, as `YYYY-MM-DD`.
 */
function daysAgo(days: number): string {
  const when = new Date(Date.now() - days * 86_400_000);
  return when.toISOString().slice(0, 10);
}

const TODAY = daysAgo(0);

/** Just under a year back: still current. */
const LAST_YEAR = daysAgo(360);

/** Just over a year back: stale. */
const STALE = daysAgo(370);

/** Two days ahead: still in the future when a run crosses midnight. */
const FUTURE = daysAgo(-2);

const JINJA = 'pallets/jinja';
const ZENSICAL = 'zensical/zensical';
const JINJA_LOCK = 'jinja2==3.1.6\n';
const ZENSICAL_LOCK = 'zensical==0.1.2\n';

/**
 * `curl` stub. Logs the URL, its last argument, then serves
 * `$STUB_REPLIES/<owner>_<repo>.json`; without that file it exits 22, as
 * `curl -f` does on a 404. With `<owner>_<repo>.fail` beside it, it exits 28
 * after the reply, as a request that times out once the reply is in does.
 */
const CURL_STUB = [
  '#!/bin/sh',
  'for arg in "$@"; do url="$arg"; done',
  'printf "%s\\n" "$url" >> "$STUB_CURL_LOG"',
  'name=$(printf "%s" "$url" | sed "s|.*/github.com/||; s|/|_|")',
  '[ -f "$STUB_REPLIES/$name.json" ] || exit 22',
  'cat "$STUB_REPLIES/$name.json"',
  '[ ! -f "$STUB_REPLIES/$name.fail" ] || exit 28',
].join('\n');

/** The API's reply for each repository; a repository without one is a 404. */
type Replies = Readonly<Record<string, string>>;

/** What the gate is given. No `requirements` means no file at all. */
interface IGateInput {
  readonly requirements?: string;
  readonly replies: Replies;
  /** Repositories whose request fails after their whole reply is served. */
  readonly failedRequests?: readonly string[];
  /** A package to accept at a low score; the committed gate accepts none. */
  readonly accepted?: string;
}

/** What the gate did. */
interface IGateRun {
  readonly status: number;
  readonly stdout: string;
  readonly urls: readonly string[];
}

/** What a run amounts to. */
interface IOutcome {
  readonly exitCode: number;
  readonly summary: string;
  readonly didWarn: boolean;
}

/** One row: the gate's input and the outcome it must produce. */
interface IScenario extends IGateInput {
  readonly label: string;
  readonly expected: IOutcome;
}

const PASSED: IOutcome = {
  exitCode: 0,
  summary: 'checked=1 ok=1 excused=0 failed=0',
  didWarn: false,
};
const EXCUSED: IOutcome = {
  exitCode: 0,
  summary: 'checked=1 ok=0 excused=1 failed=0',
  didWarn: false,
};
const FAILED: IOutcome = {
  exitCode: 1,
  summary: 'checked=1 ok=0 excused=0 failed=1',
  didWarn: false,
};
const EMPTY: IOutcome = {
  exitCode: 1,
  summary: 'checked=0 ok=0 excused=0 failed=0',
  didWarn: false,
};

/**
 * A Scorecard API result, shaped as the API returns one.
 * @param repo - Repository the result is for.
 * @param score - Its aggregate score.
 * @param date - The day it was computed.
 * @returns The reply body.
 */
function resultFor(repo: string, score: unknown, date: string): string {
  const scorecard = { version: 'v5.7.0' };
  const result = { date, repo: { name: `github.com/${repo}` }, scorecard, score, checks: [] };
  return JSON.stringify(result);
}

const SHF2_ROWS: readonly IScenario[] = [
  { label: 'no result', requirements: JINJA_LOCK, replies: {}, expected: FAILED },
  {
    label: 'a score that is not a number',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, '5.9', TODAY) },
    expected: FAILED,
  },
  {
    label: 'an inconclusive score of -1 for a package excused as unscored',
    requirements: ZENSICAL_LOCK,
    replies: { [ZENSICAL]: resultFor(ZENSICAL, -1, TODAY) },
    expected: EXCUSED,
  },
  {
    label: 'a top score of 10',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, 10, TODAY) },
    expected: PASSED,
  },
  {
    label: 'a score above 10',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, 10.1, TODAY) },
    expected: FAILED,
  },
  {
    label: 'a result just under a year old',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, 5.9, LAST_YEAR) },
    expected: PASSED,
  },
  {
    label: 'a result just over a year old',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, 5.9, STALE) },
    expected: FAILED,
  },
  {
    label: 'a result dated in the future',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, 5.9, FUTURE) },
    expected: FAILED,
  },
  {
    label: 'two results in one reply',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, 5.9, TODAY) + resultFor(JINJA, 1.2, TODAY) },
    expected: FAILED,
  },
  {
    label: 'a reply that is not JSON',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: '<html>Service Unavailable</html>' },
    expected: FAILED,
  },
  {
    label: 'a whole reply from a request that then fails',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, 5.9, TODAY) },
    failedRequests: [JINJA],
    expected: FAILED,
  },
  {
    label: 'no result for a package excused as unscored',
    requirements: ZENSICAL_LOCK,
    replies: {},
    expected: EXCUSED,
  },
];

const SHF3_ROWS: readonly IScenario[] = [
  {
    label: 'a low score',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, 2.9, TODAY) },
    expected: FAILED,
  },
  {
    label: 'a score at the threshold',
    requirements: JINJA_LOCK,
    replies: { [JINJA]: resultFor(JINJA, 3, TODAY) },
    expected: PASSED,
  },
  {
    label: 'a low score for a package excused as unscored',
    requirements: ZENSICAL_LOCK,
    replies: { [ZENSICAL]: resultFor(ZENSICAL, 2.9, TODAY) },
    expected: { ...FAILED, didWarn: true },
  },
  {
    label: 'a zero score for a package excused as unscored',
    requirements: ZENSICAL_LOCK,
    replies: { [ZENSICAL]: resultFor(ZENSICAL, 0, TODAY) },
    expected: { ...FAILED, didWarn: true },
  },
  {
    label: 'a good score for a package excused as unscored',
    requirements: ZENSICAL_LOCK,
    replies: { [ZENSICAL]: resultFor(ZENSICAL, 6.1, TODAY) },
    expected: { ...PASSED, didWarn: true },
  },
  {
    label: 'a low score for an accepted package',
    requirements: JINJA_LOCK,
    accepted: 'jinja2',
    replies: { [JINJA]: resultFor(JINJA, 2.9, TODAY) },
    expected: EXCUSED,
  },
  {
    label: 'no result for an accepted package',
    requirements: JINJA_LOCK,
    accepted: 'jinja2',
    replies: {},
    expected: FAILED,
  },
  {
    label: 'a good score for an accepted package',
    requirements: JINJA_LOCK,
    accepted: 'jinja2',
    replies: { [JINJA]: resultFor(JINJA, 6.1, TODAY) },
    expected: { ...PASSED, didWarn: true },
  },
];

const SHF4_ROWS: readonly IScenario[] = [
  {
    label: 'one failure among several packages',
    requirements: `requests==2.32.5\n${ZENSICAL_LOCK}${JINJA_LOCK}`,
    replies: { [JINJA]: resultFor(JINJA, 5.9, TODAY) },
    expected: { exitCode: 1, summary: 'checked=3 ok=1 excused=1 failed=1', didWarn: false },
  },
  { label: 'an empty requirements file', requirements: '', replies: {}, expected: EMPTY },
  { label: 'a missing requirements file', replies: {}, expected: EMPTY },
];

/**
 * Write the `curl` stub into a directory.
 * @param dir - Target directory.
 * @returns The stub's path.
 */
function installCurlStub(dir: string): string {
  const stub = join(dir, 'curl');
  writeFileSync(stub, `${CURL_STUB}\n`);
  chmodSync(stub, 0o755);
  return stub;
}

/**
 * Store each reply where the stub serves it from.
 * @param dir - The stub's directory.
 * @param replies - Each repository's reply.
 * @returns How many replies were stored.
 */
function storeReplies(dir: string, replies: Replies): number {
  const entries = Object.entries(replies);
  for (const [repo, body] of entries) {
    const file = join(dir, `${repo.replace('/', '_')}.json`);
    writeFileSync(file, body);
  }
  return entries.length;
}

/**
 * Make the stub fail each repository's request after serving its reply.
 * @param dir - The stub's directory.
 * @param repos - The repositories.
 * @returns How many were marked.
 */
function storeFailures(dir: string, repos: readonly string[]): number {
  for (const repo of repos) {
    const file = join(dir, `${repo.replace('/', '_')}.fail`);
    writeFileSync(file, '');
  }
  return repos.length;
}

/**
 * The environment a run sees: the stub first on `PATH`, plus the gate's input.
 * @param dir - Directory holding the stub and its replies.
 * @param requirements - Path the gate reads packages from.
 * @returns The environment.
 */
function gateEnv(dir: string, requirements: string): NodeJS.ProcessEnv {
  const path = `${dir}${delimiter}${process.env.PATH ?? ''}`;
  const stub = { PATH: path, STUB_CURL_LOG: join(dir, 'curl.log'), STUB_REPLIES: dir };
  const gate = { SCORECARD_THRESHOLD: '3.0', REQUIREMENTS_FILE: requirements };
  return { ...process.env, ...stub, ...gate };
}

/**
 * The URLs the stub was asked for.
 * @param dir - Directory holding the stub's log.
 * @returns Each URL, in order.
 */
function requestedUrls(dir: string): readonly string[] {
  const log = join(dir, 'curl.log');
  if (!existsSync(log)) return [];
  const lines = readFileSync(log, 'utf8').split('\n');
  return lines.filter((line): boolean => line !== '');
}

/**
 * Copy the map helper the gate sources to where a copy of the gate in a
 * directory finds it.
 * @param dir - Throwaway directory.
 * @returns Where the copy of the gate goes.
 */
function stageGateCopy(dir: string): string {
  const helperDir = join(dir, 'scripts/ci');
  const gateDir = join(dir, 'workflows/scripts');
  mkdirSync(helperDir, { recursive: true });
  mkdirSync(gateDir, { recursive: true });
  const helper = join(helperDir, 'portable-map.sh');
  copyFileSync(PORTABLE_MAP, helper);
  return join(gateDir, 'scorecard-hardfail.sh');
}

/**
 * The gate a run executes: the committed script, or a copy that accepts one
 * package at a low score.
 * @param dir - Throwaway directory.
 * @param accepted - The package to accept, if any.
 * @returns The script's path.
 */
function gateFor(dir: string, accepted?: string): string {
  if (accepted === undefined) return GATE;
  const source = readFileSync(GATE, 'utf8');
  const entry = `map_put SCORECARD_ACCEPTED '${accepted}' 'Accepted for a test.'\n`;
  const copy = source.replace(NO_ACCEPTED, `${NO_ACCEPTED}${entry}`);
  if (copy === source) throw new RangeError('scorecard-hardfail.sh: no SCORECARD_ACCEPTED anchor');
  const gate = stageGateCopy(dir);
  writeFileSync(gate, copy);
  return gate;
}

/**
 * Run the gate under `/bin/bash` in a prepared directory.
 * @param dir - Throwaway directory.
 * @param input - The requirements, the API's replies and any exception to add.
 * @returns What the run did.
 */
function runGateIn(dir: string, input: IGateInput): IGateRun {
  installCurlStub(dir);
  storeReplies(dir, input.replies);
  storeFailures(dir, input.failedRequests ?? []);
  const requirements = join(dir, 'requirements.txt');
  if (input.requirements !== undefined) writeFileSync(requirements, input.requirements);
  const gate = gateFor(dir, input.accepted);
  const env = gateEnv(dir, requirements);
  const result = spawnSync('/bin/bash', [gate], { cwd: dir, encoding: 'utf8', env });
  return { status: result.status ?? -1, stdout: result.stdout, urls: requestedUrls(dir) };
}

/**
 * Run the gate in a throwaway directory.
 * @param input - The requirements, the API's replies and any exception to add.
 * @returns What the run did.
 */
function runGate(input: IGateInput): IGateRun {
  const temp = tmpdir();
  const prefix = join(temp, 'shf-');
  const dir = mkdtempSync(prefix);
  try {
    return runGateIn(dir, input);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * What a run amounts to.
 * @param run - The run.
 * @returns Its exit code, its summary counts and whether it warned.
 */
function outcomeOf(run: IGateRun): IOutcome {
  const summary = /^Summary: (.*)$/m.exec(run.stdout)?.[1] ?? '';
  return { exitCode: run.status, summary, didWarn: run.stdout.includes('::warning::') };
}

/**
 * The keys one of the gate's maps binds, in order.
 * @param map - The map's variable name.
 * @returns The key of each `map_put <map> '<key>'` line.
 */
function mapKeys(map: string): readonly string[] {
  const raw = readFileSync(GATE, 'utf8');
  const pattern = new RegExp(`^map_put ${map} '([^']+)'`, 'gm');
  return [...raw.matchAll(pattern)].map((match): string => match[1]);
}

/**
 * The packages the docs lock pins.
 * @returns Lowercase package names, sorted.
 */
function lockedPackages(): readonly string[] {
  const raw = readFileSync(LOCK, 'utf8');
  return [...pinsOf(raw).keys()].sort();
}

describe('ScorecardHardFailGate', () => {
  it('[SHF-1] scores a package through its reviewed repository, and asks for nothing else', () => {
    if (canRunPosixBash(process.platform)) {
      const run = runGate({
        requirements: 'Jinja2==3.1.6\n',
        replies: { [JINJA]: resultFor(JINJA, 5.9, TODAY) },
      });
      const outcome = outcomeOf(run);
      expect(outcome).toEqual(PASSED);
      expect(run.urls).toEqual([`${API}/${JINJA}`]);
    }
  });

  it('[SHF-1] fails a package with no reviewed repository, without a request', () => {
    if (canRunPosixBash(process.platform)) {
      const run = runGate({ requirements: 'requests==2.32.5\n', replies: {} });
      const outcome = outcomeOf(run);
      expect(outcome).toEqual(FAILED);
      expect(run.urls).toEqual([]);
    }
  });

  it.each(SHF2_ROWS)('[SHF-2] $label', scenario => {
    if (canRunPosixBash(process.platform)) {
      const run = runGate(scenario);
      const outcome = outcomeOf(run);
      expect(outcome).toEqual(scenario.expected);
    }
  });

  it.each(SHF3_ROWS)('[SHF-3] $label', scenario => {
    if (canRunPosixBash(process.platform)) {
      const run = runGate(scenario);
      const outcome = outcomeOf(run);
      expect(outcome).toEqual(scenario.expected);
    }
  });

  it.each(SHF4_ROWS)('[SHF-4] $label', scenario => {
    if (canRunPosixBash(process.platform)) {
      const run = runGate(scenario);
      const outcome = outcomeOf(run);
      expect(outcome).toEqual(scenario.expected);
    }
  });

  it('[SHF-5] reviews a repository for every locked package, and for nothing else', () => {
    const reviewed = [...mapKeys('SCORECARD_REPO')].sort();
    const locked = lockedPackages();
    expect(reviewed).toEqual(locked);
  });

  it.each(['SCORECARD_UNSCORED', 'SCORECARD_ACCEPTED'])(
    '[SHF-5] %s names locked packages only',
    map => {
      const excused = mapKeys(map);
      const locked = lockedPackages();
      const unlocked = excused.filter((name): boolean => !locked.includes(name));
      expect(unlocked).toEqual([]);
    },
  );
});
