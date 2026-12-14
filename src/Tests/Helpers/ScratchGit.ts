/**
 * ScratchGit — run git and scripts in a throwaway repository.
 *
 * <p>Husky runs the suites that use this from a git hook, which exports
 * `GIT_INDEX_FILE` and friends; left in place they would point a throwaway
 * repo's git at THIS repo's index. Every run here drops them, and git runs
 * with the user's hooks, signing and identity switched off.
 */

import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** The environment minus every inherited `GIT_*` variable. */
const INHERITED_ENV = Object.entries(process.env);
const NON_GIT_ENV = INHERITED_ENV.filter(([key]): boolean => !key.startsWith('GIT_'));
const CLEAN_ENV: NodeJS.ProcessEnv = Object.fromEntries(NON_GIT_ENV);

/** Git options that isolate a run from the user's hooks, signing and identity. */
const GIT_ISOLATION = [
  ...['-c', 'core.hooksPath=/dev/null', '-c', 'commit.gpgsign=false'],
  ...['-c', 'user.name=t', '-c', 'user.email=t@example.invalid'],
];

/** Where and how a checked command runs. */
interface ICheckedRun {
  readonly cwd: string;
  readonly env: NodeJS.ProcessEnv;
  /** Exit statuses that mean success; only 0 when omitted. */
  readonly okStatuses?: readonly number[];
}

/**
 * Run a command and fail on a spawn error or any other exit status, so a
 * crashed git or script cannot pass as an empty or partial result.
 *
 * @param command - Executable.
 * @param args - Its arguments.
 * @param run - Working directory, environment and accepted exit statuses.
 * @returns Trimmed stdout.
 */
function checkedRun(command: string, args: readonly string[], run: ICheckedRun): string {
  const { okStatuses = [0], ...options } = run;
  const result = spawnSync(command, args, { ...options, encoding: 'utf8' });
  if (result.error !== undefined) throw result.error;
  if (okStatuses.includes(result.status ?? -1)) return result.stdout.trim();
  const commandLine = [command, ...args].join(' ');
  throw new RangeError(`${commandLine} exited ${String(result.status)}: ${result.stderr}`);
}

/**
 * Run git in a throwaway repo, isolated from the user's hooks and signing.
 *
 * @param dir - Repository root.
 * @param args - Git arguments.
 * @returns Trimmed stdout; throws when git fails.
 */
function git(dir: string, ...args: string[]): string {
  return checkedRun('git', [...GIT_ISOLATION, ...args], { cwd: dir, env: CLEAN_ENV });
}

/**
 * Run a body in a fresh temp directory, removed afterwards.
 *
 * @param body - Work to do in the directory.
 * @returns What the body returns.
 */
function inTempDir<T>(body: (dir: string) => T): T {
  const tempRoot = tmpdir();
  const prefix = join(tempRoot, 'scratch-git-');
  const dir = mkdtempSync(prefix);
  try {
    return body(dir);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

export { checkedRun, CLEAN_ENV, git, inTempDir };
