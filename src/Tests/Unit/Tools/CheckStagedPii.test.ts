/**
 * The staged-PII guard scans the index in the hook and a pull request range
 * in CI.
 *
 * <p>The hook sees only what is staged, so a commit made with the hook
 * skipped reaches CI unchecked unless the same scan can read a range. These
 * cases pin both modes and the refusal of a base that is not a commit id,
 * which would otherwise be handed to `git` as an option.
 *
 * <p>A plain hash of a short value is reversed by hashing every candidate,
 * so the list holds keyed digests. The key cases pin that a digest matches
 * only under its own key, that a missing or wrong key cannot pass as a clean
 * scan, and where the key is read from.
 *
 * <p>A file's name can carry a value too, so the path cases pin that an
 * added path is checked by its digit runs and that a reported path never
 * shows a listed one.
 *
 * <p>A list line the parser skipped would silently shrink the list, so the
 * list cases pin that such a line, a list with no digest, or one without
 * exactly one key-check line, is refused.
 *
 * <p>An added line can itself open with `++`, so a detection case pins that
 * such a line is scanned as content and never taken for a file's header.
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { KeyVerdict } from '../../../../scripts/check-staged-pii.cjs';
import {
  diffArgs,
  findOffendingFiles,
  findOffendingPaths,
  keyCheckDigest,
  keyVerdict,
  listedDigest,
  listMatcher,
  loadKey,
  maskPath,
  parseDenylist,
} from '../../../../scripts/check-staged-pii.cjs';

/** A synthetic value standing in for a denylisted real one. */
const FAKE_SECRET = 'synthetic-denylisted-value-0000';

/** A fake card suffix, listed here to stand in for a real one in a path. */
const FAKE_RUN = '2222';

/** A synthetic key — never the real one. */
const TEST_KEY = 'ab'.repeat(32);

/** A second synthetic key, standing in for a wrong one. */
const OTHER_KEY = 'cd'.repeat(32);

/** The synthetic value's list entry under the test key. */
const FAKE_DIGEST = listedDigest(TEST_KEY, FAKE_SECRET);

/** The fake card suffix's list entry under the test key. */
const FAKE_RUN_DIGEST = listedDigest(TEST_KEY, FAKE_RUN);

/** Matches the synthetic value and the fake card suffix only. */
const IS_LISTED = listMatcher(TEST_KEY, new Set([FAKE_DIGEST, FAKE_RUN_DIGEST]));

/** The key-check digest a list made under the test key carries. */
const TEST_KEY_CHECK = keyCheckDigest(TEST_KEY);

/** The list's key-check line under the test key. */
const KEY_CHECK_LINE = `key-check: ${TEST_KEY_CHECK}`;

const TMP_BASE = tmpdir();
const KEY_DIR_PREFIX = join(TMP_BASE, 'pii-key-');

/** A key and a list's key-check line, and what a run does with them. */
interface IKeyCase {
  readonly name: string;
  readonly key: string;
  readonly keyCheck: string;
  readonly isRequired: boolean;
  readonly verdict: KeyVerdict;
}

const KEY_CASES: readonly IKeyCase[] = [
  {
    name: 'skips without a key',
    key: '',
    keyCheck: TEST_KEY_CHECK,
    isRequired: false,
    verdict: 'skip',
  },
  {
    name: 'fails without a key when one is required',
    key: '',
    keyCheck: TEST_KEY_CHECK,
    isRequired: true,
    verdict: 'missing',
  },
  {
    name: 'fails on a key the list was not made with',
    key: OTHER_KEY,
    keyCheck: TEST_KEY_CHECK,
    isRequired: false,
    verdict: 'mismatch',
  },
  {
    name: 'fails on a list without a key-check line',
    key: TEST_KEY,
    keyCheck: '',
    isRequired: false,
    verdict: 'mismatch',
  },
  {
    name: 'scans with the key the list was made with',
    key: TEST_KEY,
    keyCheck: TEST_KEY_CHECK,
    isRequired: true,
    verdict: 'scan',
  },
];

/**
 * A one-file unified diff that adds a single line.
 * @param file - Path shown in the `+++ b/` header.
 * @param added - The added line's text.
 * @returns The diff text.
 */
function oneLineDiff(file: string, added: string): string {
  return [`--- a/${file}`, `+++ b/${file}`, '@@ -0,0 +1 @@', `+${added}`].join('\n');
}

/** The `git diff` every scan runs, each output setting a user can change pinned. */
const PINNED_DIFF = [
  '-c',
  'core.quotePath=false',
  'diff',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];

describe('check-staged-pii — diff scope', () => {
  it('[PII-1] scans the staged index when no base is given', () => {
    const args = diffArgs('');
    expect(args).toEqual([...PINNED_DIFF, '--cached', '--unified=0']);
  });

  it('[PII-2] scans the pull request range when a base commit is given', () => {
    const args = diffArgs('84ec2ddd');
    expect(args).toEqual([...PINNED_DIFF, '--unified=0', '84ec2ddd...HEAD']);
  });

  it.each(['--output=/tmp/x', 'main', '84ec2ddd; rm -rf /'])(
    '[PII-3] refuses a base that is not a commit id: %s',
    base => {
      const args = diffArgs(base);
      expect(args).toBeNull();
    },
  );
});

describe('check-staged-pii — detection', () => {
  it('[PII-4] reports a file whose added line carries a denylisted value', () => {
    const diff = oneLineDiff('src/a.test.ts', `const card = '${FAKE_SECRET}';`);
    const offending = findOffendingFiles(IS_LISTED, diff);
    expect(offending).toEqual(['src/a.test.ts']);
  });

  it('[PII-5] ignores a removed line and an unrelated value', () => {
    const removed = `-const card = '${FAKE_SECRET}';`;
    const diff = `${oneLineDiff('src/b.test.ts', "const card = 'fake-value-1111';")}\n${removed}`;
    const offending = findOffendingFiles(IS_LISTED, diff);
    expect(offending).toEqual([]);
  });

  it('[PII-6] matches nothing under a key the list was not made with', () => {
    const diff = oneLineDiff('src/c.test.ts', `const card = '${FAKE_SECRET}';`);
    const isListedUnderOtherKey = listMatcher(OTHER_KEY, new Set([FAKE_DIGEST]));
    const offending = findOffendingFiles(isListedUnderOtherKey, diff);
    expect(offending).toEqual([]);
  });

  it('[PII-13] scans an added line that opens with ++, never reading it as a file name', () => {
    const header = ['diff --git a/src/d.ts b/src/d.ts', '--- a/src/d.ts', '+++ b/src/d.ts'];
    const added = ['+++ b/src/other.ts', `+++${FAKE_SECRET}`];
    const diff = [...header, '@@ -0,0 +1,2 @@', ...added].join('\n');
    const offending = findOffendingFiles(IS_LISTED, diff);
    expect(offending).toEqual(['src/d.ts']);
  });
});

describe('check-staged-pii — key', () => {
  it.each(KEY_CASES)('[PII-7] $name', ({ key, keyCheck, isRequired, verdict }) => {
    const actual = keyVerdict(key, keyCheck, isRequired);
    expect(actual).toBe(verdict);
  });

  it('[PII-8] reads the key from the environment, then from the key file', () => {
    const dir = mkdtempSync(KEY_DIR_PREFIX);
    const keyFile = join(dir, 'pii-denylist.key');
    const absentKeyFile = join(dir, 'absent.key');
    writeFileSync(keyFile, `${TEST_KEY}\n`);
    const keys = [
      loadKey({ PII_DENYLIST_KEY: ` ${OTHER_KEY}\n` }, keyFile),
      loadKey({ PII_DENYLIST_KEY: '' }, keyFile),
      loadKey({}, absentKeyFile),
    ];
    rmSync(dir, { recursive: true, force: true });
    expect(keys).toEqual([OTHER_KEY, TEST_KEY, '']);
  });

  it('[PII-9] reads the key-check line and the digests, not comments or labels', () => {
    const lines = ['# header', KEY_CHECK_LINE, `${FAKE_DIGEST}  # card-x`];
    const raw = [...lines, ''].join('\n');
    const list = parseDenylist(raw);
    expect(list).toEqual({ keyCheck: TEST_KEY_CHECK, digests: new Set([FAKE_DIGEST]) });
  });

  it.each([
    ['no digest', [KEY_CHECK_LINE, '# only a comment']],
    ['an upper-case digest', [KEY_CHECK_LINE, FAKE_DIGEST, FAKE_RUN_DIGEST.toUpperCase()]],
    ['a label with no comment mark', [KEY_CHECK_LINE, FAKE_DIGEST, `${FAKE_RUN_DIGEST}  card-x`]],
    ['no key-check line', [FAKE_DIGEST]],
    ['a second key-check line', [KEY_CHECK_LINE, FAKE_DIGEST, `key-check: ${FAKE_RUN_DIGEST}`]],
    ['a key-check that is not a digest', [KEY_CHECK_LINE.slice(0, -1), FAKE_DIGEST]],
  ])('[PII-12] refuses a list with %s, rather than scanning for less', (_label, lines) => {
    const raw = [...lines, ''].join('\n');
    const list = parseDenylist(raw);
    expect(list).toBeNull();
  });
});

describe('check-staged-pii — paths', () => {
  it('[PII-10] reports an added path with a listed run of 4+ digits, word-joined or not', () => {
    const listed = [`fixtures/card${FAKE_RUN}.json`, `dumps/${FAKE_RUN}/a.json`];
    const unlisted = ['fixtures/card1111.json', 'dumps/2024/a.json', 'src/a.test.ts'];
    const offending = findOffendingPaths(IS_LISTED, [...listed, ...unlisted]);
    expect(offending).toEqual(listed);
  });

  it('[PII-11] masks every listed digit run in a reported path, and only those', () => {
    const masked = maskPath(IS_LISTED, `2024/card${FAKE_RUN}_${FAKE_RUN}_1111.json`);
    expect(masked).toBe('2024/card****_****_1111.json');
  });
});
