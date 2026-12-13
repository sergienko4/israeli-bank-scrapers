/**
 * The dev-tooling probe's container (`scripts/dev-tooling/probe-in-container.sh`).
 *
 * <p>The probe installs lint-tooling releases no one here has reviewed and
 * runs them, so the launcher runs it in a throwaway container built from
 * `docker/Dockerfile.dev-tooling-probe`. These rules pin that image and the
 * container's isolation. The launcher itself is run for real under bash, in a
 * scratch git repository, against a `docker` that records its calls and plants
 * what a probe could leave behind.
 *
 * Rules:
 *   DPC-1  the Dockerfile is one `FROM` of an exact Node release in `.nvmrc`'s
 *          major, pinned by digest
 *   DPC-2  Dependabot bumps that image within its major, never across one
 *   DPC-3  the image is built from the Dockerfile alone, with no context
 *   DPC-4  the container gets the tracked files and nothing else: no ignored
 *          `.env`, no `node_modules`, no untracked file
 *   DPC-5  the container runs with every capability dropped, no new
 *          privileges, the caller's uid and gid, an init that signals the
 *          whole process group, nothing from the caller's environment (only
 *          HOME and the proxy variables, empty), the output directory as its
 *          one mount, and the probe command
 *   DPC-6  the launcher fails unless the probe leaves exactly `report.md` and
 *          `verdict.json`, as regular files, and passes a failed probe's
 *          status on
 *   DPC-7  the launcher refuses an output directory that is not empty, before
 *          docker runs
 */

import { spawnSync } from 'node:child_process';
import { chmodSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { parse } from 'yaml';

import { canRunPosixBash } from '../Helpers/HostCapabilities.js';
import { readRepoFile } from '../Helpers/RepoFiles.js';
import { createTempRepo, writeTempFile } from '../Helpers/TempRepoTree.js';

const LAUNCHER = 'scripts/dev-tooling/probe-in-container.sh';
const IMAGE_FILE = 'docker/Dockerfile.dev-tooling-probe';
const STUB_IMAGE = 'sha256:stub-image';

/** The one instruction: an exact Node release, its major captured, pinned by digest. */
const FROM_LINE = /^FROM node:(\d+)\.\d+\.\d+-[a-z][a-z0-9-]*@sha256:[0-9a-f]{64}$/u;

/** What the container runs, on the archive it reads from stdin. */
const PROBE_COMMAND = [
  '[[ -w /out ]] || { echo "probe-in-container: <out-dir> is not writable in the container" >&2; exit 2; }',
  'mkdir /tmp/work',
  'tar -C /tmp/work -xf -',
  'cd /tmp/work',
  'npm ci --ignore-scripts --no-audit --no-fund',
  'node scripts/dev-tooling-watch.mjs --out /out/report.md --verdict /out/verdict.json',
].join('\n');

/** The flags every probe container runs under, before the user and the mount. */
const ISOLATION = [
  '--rm',
  '--init',
  '--env',
  'TINI_KILL_PROCESS_GROUP=1',
  '--interactive',
  '--cap-drop=ALL',
  '--security-opt=no-new-privileges',
];

/** The proxy variables docker copies in from its client config unless a run sets them. */
const PROXY_VARIABLES = ['HTTP', 'HTTPS', 'FTP', 'NO', 'ALL'].flatMap(name => [
  `${name}_PROXY`,
  `${name.toLowerCase()}_proxy`,
]);

/** Text in the files the container must never get. */
const DOTENV_SECRET = 'DOTENV-SECRET';
const IGNORED_TEXT = 'IGNORED-MODULE';
const UNTRACKED_TEXT = 'UNTRACKED-FILE';

/**
 * What the archive must not hold: the untracked files' text, and what macOS's
 * tar adds unless told not to, an extended-attribute header and a `._` file.
 */
const NEVER_ARCHIVED = [
  DOTENV_SECRET,
  IGNORED_TEXT,
  UNTRACKED_TEXT,
  'LIBARCHIVE.xattr',
  '._tracked.txt',
];

/** The scratch repository's tracked files, the launcher and the Dockerfile verbatim. */
const TRACKED: readonly (readonly [string, string])[] = [
  ['.gitignore', '.env\nnode_modules/\n'],
  [IMAGE_FILE, readRepoFile(IMAGE_FILE)],
  [LAUNCHER, readRepoFile(LAUNCHER)],
  ['tracked.txt', 'tracked\n'],
];

/** Files beside them that git ignores or does not track. */
const UNTRACKED: readonly (readonly [string, string])[] = [
  ['.env', `TOKEN=${DOTENV_SECRET}\n`],
  ['node_modules/x.js', `${IGNORED_TEXT}\n`],
  ['untracked.txt', `${UNTRACKED_TEXT}\n`],
];

/** Shell that plants the probe's two files in the output directory, `$1`. */
const REPORT = ': > "$1/report.md"';
const VERDICT = ': > "$1/verdict.json"';
const BOTH = `${REPORT}; ${VERDICT}`;

/** What the launcher says when the output directory fails its check. */
const OUTPUT_REJECTED = 'must hold only report.md and verdict.json, as regular files';

/** What a probe leaves in the output directory, and how the launcher exits. */
interface IOutputCase {
  readonly label: string;
  /** Shell run with the output directory as `$1`. */
  readonly plant: string;
  /** The container's exit status. */
  readonly exit: number;
  /** The launcher's. */
  readonly status: number;
}

const OUTPUT_CASES: readonly IOutputCase[] = [
  { label: 'both files', plant: BOTH, exit: 0, status: 0 },
  {
    label: 'report.md a symlink',
    plant: `ln -s /etc/hosts "$1/report.md"; ${VERDICT}`,
    exit: 0,
    status: 1,
  },
  {
    label: 'verdict.json a symlink',
    plant: `${REPORT}; ln -s /etc/hosts "$1/verdict.json"`,
    exit: 0,
    status: 1,
  },
  { label: 'report.md a directory', plant: `mkdir "$1/report.md"; ${VERDICT}`, exit: 0, status: 1 },
  { label: 'report.md a FIFO', plant: `mkfifo "$1/report.md"; ${VERDICT}`, exit: 0, status: 1 },
  { label: 'no verdict.json', plant: REPORT, exit: 0, status: 1 },
  { label: 'an extra file', plant: `${BOTH}; : > "$1/extra"`, exit: 0, status: 1 },
  { label: 'a dotfile', plant: `${BOTH}; : > "$1/.hidden"`, exit: 0, status: 1 },
  { label: 'a failed probe', plant: BOTH, exit: 2, status: 2 },
];

/** Ends each argument, then each call, in the stub `docker`'s log. */
const ARG_END = '\u001f';
const CALL_END = '\u001e';

/**
 * A `docker` that logs each call's arguments, keeps what `build` and `run`
 * read from stdin, and on `run` plants `$STUB_PLANT` in the output directory
 * it was given, then exits `$STUB_EXIT`.
 */
const DOCKER_STUB = [
  '#!/bin/sh',
  'set -e',
  'printf \'%s\\037\' "$@" >> "$STUB_DIR/docker.log"',
  'printf \'\\036\' >> "$STUB_DIR/docker.log"',
  'case "$1" in',
  `  build) cat > "$STUB_DIR/build.stdin"; echo ${STUB_IMAGE} ;;`,
  '  run)',
  '    cat > "$STUB_DIR/run.tar"',
  '    for arg in "$@"; do case "$arg" in *:/out) out="${arg%:/out}" ;; esac; done',
  '    sh -c "$STUB_PLANT" plant "$out"',
  '    exit "$STUB_EXIT" ;;',
  'esac',
].join('\n');

/** One `docker` call's arguments. */
type DockerCall = readonly string[];

/** What the stub's container does. */
interface IScenario {
  /** Shell run with the output directory as `$1`. */
  readonly plant: string;
  /** The container's exit status. */
  readonly exit?: number;
  /** Whether the output directory holds a file before the launcher runs. */
  readonly hasStaleOutput?: boolean;
}

/** What one run of the launcher did. */
interface ILauncherRun {
  readonly status: number;
  readonly stderr: string;
  readonly calls: readonly DockerCall[];
  /** The fixture root: `repo/`, `out/`, and `stub/` with what docker read. */
  readonly root: string;
}

/** A Dependabot `ignore` entry. */
interface IIgnore {
  readonly 'dependency-name': string;
  readonly 'update-types'?: readonly string[];
}

/** The part of `.github/dependabot.yml` these rules read. */
interface IDependabot {
  readonly updates: readonly {
    readonly 'package-ecosystem': string;
    readonly directory?: string;
    readonly ignore?: readonly IIgnore[];
  }[];
}

/** Fixture roots to remove after each case. */
const TREES: string[] = [];

/**
 * The Dockerfile's instructions: every line but blanks and comments.
 *
 * @returns Its instruction lines.
 */
function imageInstructions(): readonly string[] {
  const text = readRepoFile(IMAGE_FILE);
  const lines = text.split(/\r?\n/u);
  return lines.filter(line => line.trim() !== '' && !line.startsWith('#'));
}

/**
 * The Node major `.nvmrc` names.
 *
 * @returns The major, as text.
 */
function nvmrcMajor(): string {
  const text = readRepoFile('.nvmrc');
  const version = text.trim().replace(/^v/u, '');
  return version.split('.')[0];
}

/**
 * What Dependabot skips for the `node` image.
 *
 * @returns The docker entry's `ignore` items for `node`.
 */
function nodeImageIgnores(): readonly IIgnore[] {
  const text = readRepoFile('.github/dependabot.yml');
  const config = parse(text) as IDependabot;
  const docker = config.updates.find(u => u['package-ecosystem'] === 'docker');
  const ignores = docker?.directory === '/docker' ? (docker.ignore ?? []) : [];
  return ignores.filter(item => item['dependency-name'] === 'node');
}

/**
 * The host's environment without git's: a `GIT_DIR` or `GIT_INDEX_FILE` set
 * by a hook would point the fixture's git at this repository instead.
 *
 * @returns The environment.
 */
function hostEnv(): NodeJS.ProcessEnv {
  const entries = Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_'));
  return Object.fromEntries(entries);
}

/**
 * Run git in the fixture; throws when it fails.
 *
 * @param repo - Fixture repository.
 * @param args - Git arguments.
 * @returns Its stdout.
 */
function git(repo: string, args: readonly string[]): string {
  const env = hostEnv();
  const result = spawnSync('git', ['-C', repo, ...args], { env, encoding: 'utf8' });
  if (result.status !== 0) throw new RangeError(`git ${args.join(' ')}: ${result.stderr}`);
  return result.stdout;
}

/**
 * A scratch repository: `TRACKED` added to git's index, `UNTRACKED` beside it.
 *
 * @param root - Fixture root.
 * @returns The repository's path.
 */
function makeRepo(root: string): string {
  const repo = join(root, 'repo');
  for (const [path, text] of TRACKED) writeTempFile(repo, path, text);
  git(repo, ['init', '-q']);
  const paths = TRACKED.map(([path]) => path);
  git(repo, ['add', '--', ...paths]);
  for (const [path, text] of UNTRACKED) writeTempFile(repo, path, text);
  return repo;
}

/**
 * The stub `docker` first on `PATH`, and what its container does.
 *
 * @param root - Fixture root.
 * @param scenario - What the container does.
 * @returns The launcher's environment.
 */
function stubEnv(root: string, scenario: IScenario): NodeJS.ProcessEnv {
  const docker = writeTempFile(root, 'bin/docker', DOCKER_STUB);
  chmodSync(docker, 0o755);
  writeTempFile(root, 'stub/docker.log', '');
  const path = `${join(root, 'bin')}:${process.env.PATH ?? ''}`;
  const exit = String(scenario.exit ?? 0);
  const stub = { STUB_DIR: join(root, 'stub'), STUB_PLANT: scenario.plant, STUB_EXIT: exit };
  return { ...hostEnv(), PATH: path, ...stub };
}

/**
 * The calls the stub `docker` logged.
 *
 * @param root - Fixture root.
 * @returns Each call's arguments, in order.
 */
function dockerCalls(root: string): readonly DockerCall[] {
  const logPath = join(root, 'stub/docker.log');
  const log = readFileSync(logPath, 'utf8');
  const records = log.split(CALL_END).slice(0, -1);
  return records.map(record => record.split(ARG_END).slice(0, -1));
}

/**
 * Run the launcher, as the workflow does, from a scratch repository.
 *
 * @param scenario - What the stub's container does.
 * @returns Its exit status, its stderr and the `docker` calls it made.
 */
function runLauncher(scenario: IScenario): ILauncherRun {
  const root = createTempRepo();
  TREES.push(root);
  const repo = makeRepo(root);
  if (scenario.hasStaleOutput === true) writeTempFile(root, 'out/stale.txt', 'stale\n');
  const env = stubEnv(root, scenario);
  const args = [join(repo, LAUNCHER), join(root, 'out')];
  const result = spawnSync('bash', args, { env, encoding: 'utf8', timeout: 30_000 });
  const calls = dockerCalls(root);
  return { status: result.status ?? -1, stderr: result.stderr, calls, root };
}

/**
 * The `docker run` the launcher must make.
 *
 * @param out - The output directory, absolute.
 * @returns Its arguments.
 */
function runCall(out: string): DockerCall {
  const uid = process.getuid?.();
  const gid = process.getgid?.();
  const proxies = PROXY_VARIABLES.flatMap(name => ['--env', `${name}=`]);
  const identity = ['--user', `${String(uid)}:${String(gid)}`, '--env', 'HOME=/tmp', ...proxies];
  const command = ['bash', '-euo', 'pipefail', '-c', PROBE_COMMAND];
  return ['run', ...ISOLATION, ...identity, '--volume', `${out}:/out`, STUB_IMAGE, ...command];
}

/**
 * The names in the archive the container read.
 *
 * @param root - Fixture root.
 * @returns Its entries, sorted.
 */
function archiveNames(root: string): readonly string[] {
  const archive = join(root, 'stub/run.tar');
  const list = spawnSync('tar', ['-tf', archive], { encoding: 'utf8' });
  if (list.status !== 0) throw new RangeError(`tar -tf ${archive}: ${list.stderr}`);
  const names = list.stdout.split('\n').filter(name => name !== '');
  return names.sort();
}

afterEach(() => {
  for (const root of TREES.splice(0)) rmSync(root, { recursive: true, force: true });
});

describe('DevToolingProbeContainer', () => {
  it("[DPC-1] the image is one exact Node release in .nvmrc's major, pinned by digest", () => {
    const instructions = imageInstructions();
    expect(instructions).toHaveLength(1);
    const from = FROM_LINE.exec(instructions[0]);
    const major = nvmrcMajor();
    expect(from?.[1]).toBe(major);
  });

  it('[DPC-2] Dependabot bumps the image within its major, never across one', () => {
    const ignores = nodeImageIgnores();
    const majorOnly = {
      'dependency-name': 'node',
      'update-types': ['version-update:semver-major'],
    };
    expect(ignores).toEqual([majorOnly]);
  });

  it('[DPC-3] builds the image from the Dockerfile alone, with no context', () => {
    if (canRunPosixBash(process.platform)) {
      const run = runLauncher({ plant: BOTH });
      expect(run.calls[0]).toEqual(['build', '--quiet', '-']);
      const stdinPath = join(run.root, 'stub/build.stdin');
      const stdin = readFileSync(stdinPath, 'utf8');
      const dockerfile = readRepoFile(IMAGE_FILE);
      expect(stdin).toBe(dockerfile);
    }
  });

  it('[DPC-4] gives the container the tracked files and nothing else', () => {
    if (canRunPosixBash(process.platform)) {
      const run = runLauncher({ plant: BOTH });
      const names = archiveNames(run.root);
      const tracked = TRACKED.map(([path]) => path).sort();
      expect(names).toEqual(tracked);
      const archivePath = join(run.root, 'stub/run.tar');
      const archive = readFileSync(archivePath, 'latin1');
      const leaked = NEVER_ARCHIVED.filter(marker => archive.includes(marker));
      expect(leaked).toEqual([]);
    }
  });

  it('[DPC-5] runs the probe isolated, with the output directory its one mount', () => {
    if (canRunPosixBash(process.platform)) {
      const run = runLauncher({ plant: BOTH });
      const outDir = join(run.root, 'out');
      const expected = runCall(outDir);
      expect(run.calls).toEqual([['build', '--quiet', '-'], expected]);
    }
  });

  it.each(OUTPUT_CASES)('[DPC-6] $label: the launcher exits $status', c => {
    if (canRunPosixBash(process.platform)) {
      const run = runLauncher({ plant: c.plant, exit: c.exit });
      expect(run.status).toBe(c.status);
      const isRejected = run.stderr.includes(OUTPUT_REJECTED);
      expect(isRejected).toBe(c.status === 1);
    }
  });

  it('[DPC-7] refuses an output directory that is not empty, before docker runs', () => {
    if (canRunPosixBash(process.platform)) {
      const run = runLauncher({ plant: BOTH, hasStaleOutput: true });
      expect(run.status).toBe(2);
      expect(run.stderr).toContain('is not empty');
      expect(run.calls).toEqual([]);
    }
  });
});
