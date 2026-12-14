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
 */

import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { KeyVerdict } from '../../../../scripts/check-staged-pii.cjs';
import {
  diffArgs,
  findOffendingFiles,
  keyCheckDigest,
  keyVerdict,
  listedDigest,
  listMatcher,
  loadKey,
  parseDenylist,
} from '../../../../scripts/check-staged-pii.cjs';

/** A synthetic value standing in for a denylisted real one. */
const FAKE_SECRET = 'synthetic-denylisted-value-0000';

/** A synthetic key — never the real one. */
const TEST_KEY = 'ab'.repeat(32);

/** A second synthetic key, standing in for a wrong one. */
const OTHER_KEY = 'cd'.repeat(32);

/** The synthetic value's list entry under the test key. */
const FAKE_DIGEST = listedDigest(TEST_KEY, FAKE_SECRET);

/** Matches the synthetic value only. */
const IS_LISTED = listMatcher(TEST_KEY, new Set([FAKE_DIGEST]));

/** The key-check digest a list made under the test key carries. */
const TEST_KEY_CHECK = keyCheckDigest(TEST_KEY);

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

describe('check-staged-pii — diff scope', () => {
  it('[PII-1] scans the staged index when no base is given', () => {
    const args = diffArgs('');
    expect(args).toEqual(['diff', '--cached', '--unified=0']);
  });

  it('[PII-2] scans the pull request range when a base commit is given', () => {
    const args = diffArgs('84ec2ddd');
    expect(args).toEqual(['diff', '--unified=0', '84ec2ddd...HEAD']);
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
    const lines = ['# header', `key-check: ${TEST_KEY_CHECK}`, `${FAKE_DIGEST}  # card-x`];
    const raw = [...lines, 'not-a-digest  # label', ''].join('\n');
    const list = parseDenylist(raw);
    expect(list).toEqual({ keyCheck: TEST_KEY_CHECK, digests: new Set([FAKE_DIGEST]) });
  });
});
