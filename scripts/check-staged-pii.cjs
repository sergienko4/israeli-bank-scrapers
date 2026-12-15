#!/usr/bin/env node
/* eslint-disable */
/**
 * Pre-commit guard — blocks staged content that re-introduces known real
 * account / card / API-key values that were scrubbed from git history
 * (PR #404 follow-up). The values are never committed in plaintext:
 * scripts/pii-denylist.hmac-sha256 holds only keyed digests of them.
 *
 * Complements scripts/audit-fixtures-pii.cjs (which scans committed HTML/JSON
 * fixtures with regex patterns). This guard closes the gap that let real card
 * and account values into *.test.ts files: it scans the STAGED diff across
 * ALL file types and matches exact known values by digest.
 *
 * Token extraction is deliberately narrow to avoid false positives on
 * coincidental numbers:
 *   - quoted strings ('x' / "x") with inner length >= 3  (how PII appears
 *     in test files, e.g. cardSuffix: 'XXXX')
 *   - bare digit runs of length >= 6                      (account numbers)
 *   - long alphanumeric tokens of length >= 20            (API keys)
 * A bare 4-digit number is NOT checked, so ordinary constants never trip it.
 *
 * The path of every added, copied or renamed file is checked as well: each
 * run of 4 or more digits in it, word-joined or not (card1234.json), since a
 * fixture's name can carry the card it was captured from.
 *
 * The digests are keyed because a plain hash of a short value, such as a
 * 4-digit card suffix, is reversed by hashing every candidate. Each entry is
 * HMAC-SHA256 under the secret PII_DENYLIST_KEY over the value's sha256 hex
 * digest. The key is read from that variable, else from
 * ~/.config/israeli-bank-scrapers/pii-denylist.key. Without one the scan is
 * skipped with a warning, unless PII_DENYLIST_KEY_REQUIRED=true (CI on a
 * same-repo pull request), which fails instead. The list's key-check line
 * makes a wrong key fail rather than pass every scan.
 *
 * Exit 1 (blocks the commit) when any staged addition matches; exit 2 when
 * the scan cannot run as asked. Prints the offending file(s) only, with every
 * listed digit run in a path masked — never a value or the key.
 *
 * With `BASE_SHA` set it scans the pull request's additions instead
 * (`git diff BASE_SHA...HEAD`), which is how CI runs it: the hook only sees
 * what is staged, so a commit made with the hook skipped needs this second
 * look before it can merge.
 *
 * Neither a git setting nor a bad list can make it scan for less: `git diff`
 * runs with each output setting a user can change pinned, and a list line it
 * cannot read, a list with no digest, or one without exactly one key-check
 * line stops it with exit 2.
 */
const { execFileSync } = require('node:child_process');
const { createHash, createHmac } = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const DENYLIST_NAME = 'pii-denylist.hmac-sha256';
const DENYLIST_FILE = path.join(__dirname, DENYLIST_NAME);
const KEY_FILE = path.join(os.homedir(), '.config', 'israeli-bank-scrapers', 'pii-denylist.key');
/** The key file as messages show it, without the user's home path. */
const KEY_FILE_SHOWN = '~/.config/israeli-bank-scrapers/pii-denylist.key';
const KEY_CHECK_PREFIX = 'key-check:';
/** The fixed phrase whose digest, on the key-check line, proves the key. */
const KEY_CHECK_PHRASE = 'pii-denylist key check';
const DIGEST = /^[0-9a-f]{64}$/;

const sha256 = (value) => createHash('sha256').update(value).digest('hex');

/**
 * The digest a scan looks a value up by: HMAC-SHA256 under the key over its
 * sha256 hex. It checks no key, so a new list entry comes from newEntry.
 */
function listedDigest(key, value) {
  return createHmac('sha256', key).update(sha256(value)).digest('hex');
}

/** The digest the key-check line carries for a key. */
const keyCheckDigest = (key) => listedDigest(key, KEY_CHECK_PHRASE);

/** What a key-check line carries after its prefix. */
const keyCheckOf = (line) => line.slice(KEY_CHECK_PREFIX.length).trim();

/** The line that proves the key: the prefix, then a digest. */
const isKeyCheck = (line) => line.startsWith(KEY_CHECK_PREFIX) && DIGEST.test(keyCheckOf(line));

/** A list line once its comment is cut: blank, the key-check line, or a digest. */
const isListLine = (line) => line === '' || isKeyCheck(line) || DIGEST.test(line);

/**
 * The list's key-check digest and entries, comments and labels dropped. Null
 * when any other line is left, no line is a digest, or there is not exactly
 * one key-check line: a list the scan cannot read in full would quietly scan
 * for less.
 */
function parseDenylist(raw) {
  const lines = raw.split('\n').map((line) => line.split('#')[0].trim());
  const digests = lines.filter((line) => DIGEST.test(line));
  const checks = lines.filter(isKeyCheck);
  if (digests.length === 0 || checks.length !== 1 || !lines.every(isListLine)) return null;
  return { keyCheck: keyCheckOf(checks[0]), digests: new Set(digests) };
}

/** The key from PII_DENYLIST_KEY, else from the key file, else ''. */
function loadKey(env, keyFile = KEY_FILE) {
  const fromEnv = (env.PII_DENYLIST_KEY ?? '').trim();
  if (fromEnv || !fs.existsSync(keyFile)) return fromEnv;
  return fs.readFileSync(keyFile, 'utf8').trim();
}

/**
 * What a run does with its key: 'scan', 'skip', 'missing' or 'mismatch'. A
 * falsy key is 'missing' if one is required, else 'skip'. Any other key that
 * is not a string is a 'mismatch' without being hashed, as hashing it throws
 * an error that echoes it.
 */
function keyVerdict(key, keyCheck, required) {
  if (!key) return required ? 'missing' : 'skip';
  return typeof key === 'string' && keyCheckDigest(key) === keyCheck ? 'scan' : 'mismatch';
}

const NO_KEY = `no key in PII_DENYLIST_KEY or ${KEY_FILE_SHOWN}`;
const KEY_MISMATCH = `the key does not match the key-check line of ${DENYLIST_NAME}`;
const LIST_UNREADABLE =
  `${DENYLIST_NAME} needs a digest, a single key-check line, and only comments besides`;

const VALUE_UNLISTABLE =
  'the value must be a string of three or more characters, not counting the spaces around it';

/** Why no entry is made, by what the value, the list and the key showed. */
const NO_ENTRY = {
  unlistable: VALUE_UNLISTABLE,
  unreadable: LIST_UNREADABLE,
  missing: NO_KEY,
  mismatch: KEY_MISMATCH,
};

/** The fewest characters a scanned token has: a quoted string's inside (`QUOTED`). */
const MIN_TOKEN_CHARS = 3;

/** Whether a value is a string as long as the shortest token, the spaces around it aside. */
const isListable = (value) => typeof value === 'string' && value.trim().length >= MIN_TOKEN_CHARS;

/** What the list says of a key: 'scan', 'unreadable', 'missing' or 'mismatch'. */
function listVerdict(key, listFile) {
  const list = parseDenylist(fs.readFileSync(listFile, 'utf8'));
  return list === null ? 'unreadable' : keyVerdict(key, list.keyCheck, true);
}

/**
 * A value's new list entry. The value is checked before anything is read or
 * hashed: hashing a non-string throws an error that echoes it, and no scanned
 * token is shorter than 3 characters, so a shorter value never matches. The
 * spaces around a value do not count toward the 3, as spaces are not PII.
 * Then the key must match the list's key-check line: an entry made under no
 * key, or under a key the list was not made with, is a valid digest that no
 * scan matches. A refusal names neither the key nor the value.
 */
function newEntry(key, value, listFile = DENYLIST_FILE) {
  const verdict = isListable(value) ? listVerdict(key, listFile) : 'unlistable';
  if (verdict !== 'scan') throw new Error(`pii-denylist: no entry made — ${NO_ENTRY[verdict]}.`);
  return listedDigest(key, value);
}

/**
 * Whether a token is on the list, under the key the list was made with. Each
 * lookup costs an HMAC and a diff repeats most of its tokens, so the answers
 * are kept for the run.
 */
function listMatcher(key, digests) {
  const seen = new Map();
  return (token) => {
    if (!seen.has(token)) seen.set(token, digests.has(listedDigest(key, token)));
    return seen.get(token);
  };
}

const QUOTED = /'([^']{3,})'|"([^"]{3,})"/g;
const BARE_NUMBER = /\b(\d{6,})\b/g;
const LONG_ALNUM = /\b([A-Za-z0-9_.-]{20,})\b/g;

/** Extract candidate PII tokens from a single added line. */
function candidateTokens(line) {
  const tokens = [];
  for (const re of [QUOTED, BARE_NUMBER, LONG_ALNUM]) {
    re.lastIndex = 0;
    let match;
    while ((match = re.exec(line)) !== null) tokens.push(match[1] ?? match[2]);
  }
  return tokens;
}

/** A full or abbreviated commit id; anything else is refused, never passed to git. */
const COMMIT_ID = /^[0-9a-f]{7,40}$/i;

/** `git diff` options listing the paths the additions add, copy or rename. */
const PATH_OPTIONS = ['--name-only', '-z', '--diff-filter=ACR'];

/**
 * `git diff` with each output setting a user can change pinned: colour, an
 * external diff or a textconv driver would hide the added lines, and path
 * quoting, `diff.noprefix` or `diff.mnemonicPrefix` would misname the file.
 */
const GIT_DIFF = [
  '-c',
  'core.quotePath=false',
  'diff',
  '--no-color',
  '--no-ext-diff',
  '--no-textconv',
  '--src-prefix=a/',
  '--dst-prefix=b/',
];

/**
 * The `git` arguments for the additions to scan: the staged index, or the
 * pull request range when a base commit is given. The options pick the
 * output: the added lines by default, or PATH_OPTIONS for the added paths.
 */
function diffArgs(baseSha, options = ['--unified=0']) {
  if (!baseSha) return [...GIT_DIFF, '--cached', ...options];
  if (!COMMIT_ID.test(baseSha)) return null;
  return [...GIT_DIFF, ...options, `${baseSha}...HEAD`];
}

/** Adds the file to the report when its added line carries a listed value. */
function scanAdded(state, line) {
  if (candidateTokens(line.slice(1)).some(state.isListed)) state.offending.add(state.file);
}

/**
 * The diff line kinds that matter, tried in order. A `+++ b/` line names the
 * file only inside a header, so an added line that itself opens with `++` is
 * still scanned as content.
 */
const LINE_KINDS = [
  {
    matches: (_state, line) => line.startsWith('diff --git '),
    apply: (state) => Object.assign(state, { inHeader: true }),
  },
  {
    matches: (state, line) => state.inHeader && line.startsWith('+++ b/'),
    apply: (state, line) => Object.assign(state, { file: line.slice(6) }),
  },
  {
    matches: (_state, line) => line.startsWith('@@'),
    apply: (state) => Object.assign(state, { inHeader: false }),
  },
  { matches: (state, line) => !state.inHeader && line.startsWith('+'), apply: scanAdded },
];

/**
 * Return the set of file paths whose added lines carry a listed value. The
 * scan opens inside a header, as git's own output does.
 */
function findOffendingFiles(isListed, diff) {
  const state = { isListed, file: '', inHeader: true, offending: new Set() };
  for (const line of diff.split('\n')) {
    LINE_KINDS.find((kind) => kind.matches(state, line))?.apply(state, line);
  }
  return [...state.offending];
}

const PATH_DIGITS = /\d{4,}/g;

/** The added paths with a listed value in a run of 4 or more digits. */
function findOffendingPaths(isListed, paths) {
  return paths.filter((file) => (file.match(PATH_DIGITS) ?? []).some(isListed));
}

/** A path with every listed digit run masked, so a report never shows one. */
function maskPath(isListed, file) {
  return file.replace(PATH_DIGITS, (run) => (isListed(run) ? '*'.repeat(run.length) : run));
}

function git(args) {
  return execFileSync('git', args, { encoding: 'utf8', maxBuffer: 128 * 1024 * 1024 });
}

/** The files whose added lines, or whose own added path, carry a listed value. */
function findOffending(isListed, baseSha) {
  const inLines = findOffendingFiles(isListed, git(diffArgs(baseSha)));
  const paths = git(diffArgs(baseSha, PATH_OPTIONS)).split('\0').filter(Boolean);
  return [...new Set([...inLines, ...findOffendingPaths(isListed, paths)])];
}

/** Stop with exit 2: the scan cannot run as asked. Never prints the key. */
function refuse(reason) {
  console.error(`🛑 PII guard: ${reason}`);
  process.exit(2);
}

/** A warning that CI shows as an annotation on the run. */
function warn(message) {
  const prefix = process.env.GITHUB_ACTIONS === 'true' ? '::warning::' : '⚠️  ';
  console.log(`${prefix}${message}`);
}

/** What each key verdict does before the scan; 'scan' carries on. */
const BEFORE_SCAN = {
  scan: () => {},
  skip: () => {
    warn(`pii-denylist: skipped — ${NO_KEY}.`);
    process.exit(0);
  },
  missing: () => refuse('PII_DENYLIST_KEY is not set, and this run requires it.'),
  mismatch: () => refuse(`${KEY_MISMATCH}.`),
};

/** Name the offending files, their paths already masked, and stop with exit 1. */
function report(scope, files) {
  console.error(
    `\n🛑 PII guard: ${scope} re-introduce a known real ` +
      'account / card / API-key value, in the content or the name of:',
  );
  for (const file of files) console.error(`   ${file}`);
  console.error(
    '\nUse the normalized fake values (accounts 1000xx, cards 1111/2222/…,\n' +
      'API keys AIzaSy.EXAMPLE.REDACTED.FIXTURE). The real values were scrubbed\n' +
      `from history in PR #404 — see scripts/${DENYLIST_NAME}.\n`,
  );
  process.exit(1);
}

function main() {
  const baseSha = process.env.BASE_SHA ?? '';
  if (diffArgs(baseSha) === null) refuse('BASE_SHA is not a commit id.');
  const list = parseDenylist(fs.readFileSync(DENYLIST_FILE, 'utf8'));
  if (list === null) refuse(`${LIST_UNREADABLE}.`);
  const key = loadKey(process.env);
  BEFORE_SCAN[keyVerdict(key, list.keyCheck, process.env.PII_DENYLIST_KEY_REQUIRED === 'true')]();
  const isListed = listMatcher(key, list.digests);
  const offending = findOffending(isListed, baseSha);
  const scope = baseSha ? `changes since ${baseSha}` : 'staged changes';
  if (offending.length > 0) report(scope, offending.map((file) => maskPath(isListed, file)));
  console.log(`✅ pii-denylist: no known real values in ${scope}.`);
}

module.exports = {
  diffArgs,
  findOffendingFiles,
  findOffendingPaths,
  keyCheckDigest,
  keyVerdict,
  listedDigest,
  listMatcher,
  loadKey,
  maskPath,
  newEntry,
  parseDenylist,
};

if (require.main === module) main();
