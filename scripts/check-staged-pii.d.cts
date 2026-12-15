/**
 * Type declarations for `scripts/check-staged-pii.cjs`.
 *
 * The script is plain Node (`allowJs: false` in tsconfig), so the `.ts`
 * suite that drives its pure core needs this to type its assertions.
 */

/** What a run does with its key. */
export type KeyVerdict = 'scan' | 'skip' | 'missing' | 'mismatch';

/** The denylist file, parsed. */
export interface Denylist {
  /** The key-check line's digest, or `''` when the list has none. */
  readonly keyCheck: string;
  /** Keyed digests of the listed values. */
  readonly digests: ReadonlySet<string>;
}

/**
 * The `git` arguments for the additions to scan.
 *
 * Each `git diff` output setting a user can change is pinned, so none can
 * hide an added line or misname its file.
 *
 * @param baseSha - Pull request base commit, or `''` for the staged index.
 * @param options - `git diff` output options; the added lines by default.
 * @returns `diff --cached` arguments, a `<base>...HEAD` range, or `null` when
 *   the base is not a commit id.
 */
export function diffArgs(baseSha: string, options?: readonly string[]): readonly string[] | null;

/**
 * The digest a scan looks a value up by: HMAC-SHA256 under the key over the
 * value's sha256 hex. It checks no key, so a new list entry comes from
 * `newEntry`, which first checks the key against the list.
 *
 * @param key - The denylist key.
 * @param value - The value to look up.
 * @returns The hex digest.
 */
export function listedDigest(key: string, value: string): string;

/**
 * The digest the list's key-check line carries for a key.
 *
 * @param key - The denylist key.
 * @returns The hex digest.
 */
export function keyCheckDigest(key: string): string;

/**
 * Splits the denylist file into its key-check digest and its entries.
 *
 * @param raw - The file's text.
 * @returns The parsed list, comments, labels and blank lines dropped; `null`
 *   when any other line is neither a key-check line nor a lower-case hex
 *   digest, when no line is a digest, or when there is not exactly one
 *   key-check line, its value a digest.
 */
export function parseDenylist(raw: string): Denylist | null;

/**
 * The key from `PII_DENYLIST_KEY`, else from the key file.
 *
 * @param env - The environment to read.
 * @param keyFile - The key file; defaults to the one under `~/.config`.
 * @returns The trimmed key, or `''` when neither holds one.
 */
export function loadKey(
  env: Readonly<Record<string, string | undefined>>,
  keyFile?: string,
): string;

/**
 * What a run does with its key. A falsy key is `'missing'` if one is
 * required, else `'skip'`. Any other key that is not a string is a
 * `'mismatch'` without being hashed, as hashing it throws an error that
 * echoes it.
 *
 * @param key - The loaded key, or `''`.
 * @param keyCheck - The list's key-check digest.
 * @param required - Whether a missing key fails the run.
 * @returns `'scan'`, `'skip'`, or `'missing'` / `'mismatch'`, which fail.
 */
export function keyVerdict(key: string, keyCheck: string, required: boolean): KeyVerdict;

/**
 * A value's new list entry, made only under the key the list was made with.
 *
 * The value is checked before anything is read or hashed: hashing a
 * non-string throws an error that echoes it, and no scanned token is shorter
 * than 3 characters, so a shorter value never matches. The spaces around a
 * value do not count toward the 3, as spaces are not PII. Then the key must
 * match the list's key-check line: an entry made under no key, or under
 * another key, is a valid digest that no scan matches.
 *
 * @param key - The loaded key, or `''`.
 * @param value - The value to list: a string of 3 or more characters, not
 *   counting the spaces around it.
 * @param listFile - The list the key must match; defaults to the committed
 *   one.
 * @returns The entry's digest.
 * @throws When the value is not such a string, the list cannot be read, or
 *   the key is missing or does not match the key-check line; the message
 *   names neither the key nor the value.
 */
export function newEntry(key: string, value: string, listFile?: string): string;

/**
 * A predicate telling whether a token is on the list.
 *
 * @param key - The key the list was made with.
 * @param digests - The list's keyed digests.
 * @returns The predicate.
 */
export function listMatcher(key: string, digests: ReadonlySet<string>): (token: string) => boolean;

/**
 * Files whose added lines carry a listed value. A `+++ b/` line names the
 * file only in the header before a file's first hunk, so an added line that
 * itself opens with `++` is still scanned.
 *
 * @param isListed - Tells whether a token is on the list.
 * @param diff - Unified diff text, `--unified=0`.
 * @returns Offending file paths, each once.
 */
export function findOffendingFiles(isListed: (token: string) => boolean, diff: string): string[];

/**
 * Added paths with a listed value in a run of 4 or more digits.
 *
 * @param isListed - Tells whether a token is on the list.
 * @param paths - The paths the additions add, copy or rename.
 * @returns The offending paths, in their given order.
 */
export function findOffendingPaths(
  isListed: (token: string) => boolean,
  paths: readonly string[],
): string[];

/**
 * A path with every listed digit run masked, for a report.
 *
 * @param isListed - Tells whether a token is on the list.
 * @param file - The path to show.
 * @returns The path, each listed run of 4 or more digits replaced by `*`s.
 */
export function maskPath(isListed: (token: string) => boolean, file: string): string;
