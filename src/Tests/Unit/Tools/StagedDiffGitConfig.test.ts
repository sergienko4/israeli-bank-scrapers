/**
 * Both staged scans parse `git diff` text, so no git setting may change what
 * they find in it.
 *
 * <p>Each scan takes the file from the `+++ b/<path>` header and an addition
 * from each `+` line. A user's git config can rewrite that text:
 * `color.diff=always` wraps every line in escape codes, `diff.external` or a
 * textconv driver replaces the diff, and path quoting, `diff.noprefix` or
 * `diff.mnemonicPrefix` changes the header. Under any of them a scan could
 * pass without reading the additions, or name a file that does not exist.
 * Each case stages one non-ASCII file under one setting in a scratch
 * repository and requires each scan to name it.
 *
 * <p>The planning ID below is assembled at runtime. Written out whole, it
 * would fail the plan-refs gate this suite drives.
 *
 * Rules:
 *   SDG-1  under each setting, each staged scan finds the staged addition
 *          and names its file
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import {
  diffArgs,
  findOffendingFiles,
  listedDigest,
  listMatcher,
} from '../../../../scripts/check-staged-pii.cjs';
import { git, inTempDir } from '../../Helpers/ScratchGit.js';

/** The parts of `scripts/check-plan-refs.mjs` this suite drives. */
interface IPlanRefDiff {
  diffArgs: (baseSha: string) => readonly string[];
  findPlanRefs: (diff: string) => readonly { readonly file: string }[];
}

const REPO_ROOT = process.cwd();
const PLAN_REFS_PATH = join(REPO_ROOT, 'scripts', 'check-plan-refs.mjs');
const PLAN_REFS_URL = pathToFileURL(PLAN_REFS_PATH);
const PLAN_REFS = (await import(PLAN_REFS_URL.href)) as IPlanRefDiff;

/** A synthetic key — never the real one. */
const TEST_KEY = 'ab'.repeat(32);

/** A synthetic value standing in for a denylisted real one. */
const FAKE_SECRET = 'synthetic-denylisted-value-0000';

/** Matches the synthetic value only. */
const IS_LISTED = listMatcher(TEST_KEY, new Set([listedDigest(TEST_KEY, FAKE_SECRET)]));

/** A plan task number, its halves joined at runtime. */
const PLAN_ID = ['T9', '99'].join('.');

/** The staged file: a non-ASCII name, which git quotes by default. */
const STAGED_FILE = 'כרטיס.ts';

/** The staged text: one line for each scan to flag. */
const STAGED_TEXT = `const card = '${FAKE_SECRET}';\n// see ${PLAN_ID}\n`;

/** A git setting that rewrites `git diff` text: config pairs, and attributes if any. */
interface ISetting {
  readonly name: string;
  readonly config: readonly (readonly [key: string, value: string])[];
  readonly attributes?: string;
}

const SETTINGS: readonly ISetting[] = [
  { name: 'core.quotePath=true, the default', config: [['core.quotePath', 'true']] },
  { name: 'color.diff=always', config: [['color.diff', 'always']] },
  { name: 'diff.external', config: [['diff.external', 'true']] },
  {
    name: 'a textconv driver',
    config: [['diff.hide.textconv', 'true']],
    attributes: '* diff=hide\n',
  },
  { name: 'diff.noprefix', config: [['diff.noprefix', 'true']] },
  { name: 'diff.mnemonicPrefix', config: [['diff.mnemonicPrefix', 'true']] },
];

/** A staged scan: the `git` arguments it reads the diff with, and the files it flags. */
interface IScan {
  readonly name: string;
  readonly args: readonly string[];
  readonly flagged: (diff: string) => readonly string[];
}

/**
 * Lists the files whose additions carry the listed value.
 * @param diff - The staged diff.
 * @returns The files the PII scan flags.
 */
function piiFlagged(diff: string): readonly string[] {
  return findOffendingFiles(IS_LISTED, diff);
}

/**
 * Lists the files whose additions cite a planning ID.
 * @param diff - The staged diff.
 * @returns The files the plan-refs scan flags.
 */
function planRefsFlagged(diff: string): readonly string[] {
  const found = PLAN_REFS.findPlanRefs(diff);
  return found.map((finding): string => finding.file);
}

const SCANS: readonly IScan[] = [
  { name: 'pii-staged', args: diffArgs('') ?? [], flagged: piiFlagged },
  { name: 'plan-refs', args: PLAN_REFS.diffArgs(''), flagged: planRefsFlagged },
];

/**
 * Routes every file through a diff driver.
 * @param dir - The scratch repository.
 * @param attributes - The `.git/info/attributes` text.
 * @returns The written path.
 */
function writeAttributes(dir: string, attributes: string): string {
  const infoDir = join(dir, '.git', 'info');
  const file = join(infoDir, 'attributes');
  mkdirSync(infoDir, { recursive: true });
  writeFileSync(file, attributes);
  return file;
}

/**
 * Stages the file under a setting in a fresh repository, then reads the
 * staged diff as a scan does.
 * @param dir - An empty scratch directory.
 * @param setting - The git setting to apply first.
 * @param args - The scan's `git` arguments.
 * @returns The diff text the scan parses.
 */
function stagedDiff(dir: string, setting: ISetting, args: readonly string[]): string {
  const file = join(dir, STAGED_FILE);
  git(dir, 'init', '-q');
  for (const [key, value] of setting.config) git(dir, 'config', key, value);
  if (setting.attributes !== undefined) writeAttributes(dir, setting.attributes);
  writeFileSync(file, STAGED_TEXT);
  git(dir, 'add', STAGED_FILE);
  return git(dir, ...args);
}

describe.each(SCANS)('$name reads the staged diff whatever the git config', scan => {
  it.each(SETTINGS)('[SDG-1] names the staged file under $name', setting => {
    const diff = inTempDir((dir): string => stagedDiff(dir, setting, scan.args));
    const flagged = scan.flagged(diff);
    expect(flagged).toEqual([STAGED_FILE]);
  });
});
