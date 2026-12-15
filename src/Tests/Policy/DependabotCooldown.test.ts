/**
 * Dependabot cooldown floor test.
 *
 * <p>Every update entry in `.github/dependabot.yml` makes a version update
 * wait at least 7 days after a release (GitHub's default is 3), which gives a
 * registry time to pull a compromised or broken release. Security updates do
 * not wait.
 *
 * <p>This suite is the guard, not zizmor: zizmor 1.30.0's
 * `dependabot-cooldown` audit stops at the first entry that passes, so a
 * later entry can drop below the floor while the scan stays green.
 *
 * <p>An entry falls short when its cooldown:
 *
 * <ul>
 *   <li>is missing, or sets `default-days` under 7 or not at all;</li>
 *   <li>sets a `semver-*-days` rule under 7, which overrides the default for
 *       one update type;</li>
 *   <li>sets `include` or `exclude`, which leaves the packages outside the
 *       cooldown without the floor.</li>
 * </ul>
 */

import type { IDependabotCooldown, IDependabotUpdate } from '../Helpers/DependabotConfig.js';
import { dependabotUpdates } from '../Helpers/DependabotConfig.js';

/** Fewest days a version update waits after a release. */
const MIN_COOLDOWN_DAYS = 7;

/** The wait every update type gets unless a `semver-*-days` rule overrides it. */
const DEFAULT_DAYS = 'default-days';

/** Per-update-type waits, for majors, minors and patches. */
const SEMVER_DAY_KEYS = ['semver-major-days', 'semver-minor-days', 'semver-patch-days'] as const;

/** Keys that limit which packages the cooldown holds back. */
const NARROWING_KEYS = ['include', 'exclude'] as const;

/** A dependency name for the narrowing cases; any name narrows the cooldown. */
const PACKAGE_NAME = 'typescript';

/** Turns an entry into the one under test. */
type EntryEdit = (update: IDependabotUpdate) => IDependabotUpdate;

interface IEditCase {
  readonly name: string;
  readonly edit: EntryEdit;
  readonly isWeak: boolean;
}

/**
 * An edit that deletes an entry's cooldown.
 *
 * @param update - Entry to edit.
 * @returns The entry without a cooldown.
 */
function dropCooldown(update: IDependabotUpdate): IDependabotUpdate {
  return { ...update, cooldown: undefined };
}

/**
 * An edit that sets keys on an entry's cooldown and keeps the others.
 *
 * @param keys - Cooldown keys to set.
 * @returns The edit.
 */
function setCooldownKeys(keys: IDependabotCooldown): EntryEdit {
  return (update): IDependabotUpdate => ({ ...update, cooldown: { ...update.cooldown, ...keys } });
}

/** Each way an edit can let a release through sooner, then one that cannot. */
const EDIT_CASES: readonly IEditCase[] = [
  { name: 'removed', edit: dropCooldown, isWeak: true },
  {
    name: 'cut below 7 days',
    edit: setCooldownKeys({ [DEFAULT_DAYS]: MIN_COOLDOWN_DAYS - 1 }),
    isWeak: true,
  },
  {
    name: 'undercut by a patch rule',
    edit: setCooldownKeys({ 'semver-patch-days': MIN_COOLDOWN_DAYS - 1 }),
    isWeak: true,
  },
  { name: 'narrowed by include', edit: setCooldownKeys({ include: [PACKAGE_NAME] }), isWeak: true },
  { name: 'narrowed by exclude', edit: setCooldownKeys({ exclude: [PACKAGE_NAME] }), isWeak: true },
  {
    name: 'given a major rule of exactly 7 days',
    edit: setCooldownKeys({ 'semver-major-days': MIN_COOLDOWN_DAYS }),
    isWeak: false,
  },
];

/**
 * Whether one wait meets the floor.
 *
 * @param days - A `*-days` value as parsed.
 * @returns True for a number of at least 7.
 */
function meetsFloor(days: unknown): boolean {
  return typeof days === 'number' && days >= MIN_COOLDOWN_DAYS;
}

/**
 * Whether an entry's cooldown lets some version update through before the floor.
 *
 * @param update - Entry to check; YAML parses a bare `cooldown:` as null.
 * @returns True when its cooldown is missing, short, or narrowed.
 */
function fallsShort(update: IDependabotUpdate): boolean {
  const rules = update.cooldown ?? {};
  const isDefaultShort = !meetsFloor(rules[DEFAULT_DAYS]);
  const isUndercut = SEMVER_DAY_KEYS.some(
    (key): boolean => rules[key] !== undefined && !meetsFloor(rules[key]),
  );
  const isNarrowed = NARROWING_KEYS.some((key): boolean => rules[key] !== undefined);
  return isDefaultShort || isUndercut || isNarrowed;
}

/**
 * Name an entry by its ecosystem and directory.
 *
 * @param update - Entry to name.
 * @returns A label such as `pip /.github/zizmor`.
 */
function entryLabel(update: IDependabotUpdate): string {
  return `${update['package-ecosystem']} ${update.directory}`;
}

/**
 * The entries whose cooldown falls short.
 *
 * @param updates - Entries to check.
 * @returns The label of each entry that falls short, in file order.
 */
function weakEntries(updates: readonly IDependabotUpdate[]): readonly string[] {
  const weak = updates.filter((update): boolean => fallsShort(update));
  return weak.map((update): string => entryLabel(update));
}

/** Every update entry, read once. */
const UPDATES = dependabotUpdates();

/** Each entry's label, which an edit to that entry alone should flag. */
const LABELS = UPDATES.map((update): string => entryLabel(update));

/**
 * The entries that fall short once one entry is edited.
 *
 * @param index - Position of the entry to edit; the rest stay as read.
 * @param edit - Edit to apply to it.
 * @returns The label of each entry that falls short after the edit.
 */
function weakAfterEdit(index: number, edit: EntryEdit): readonly string[] {
  const edited = UPDATES.map((update, at): IDependabotUpdate =>
    at === index ? edit(update) : update,
  );
  return weakEntries(edited);
}

describe('Dependabot cooldown floor', () => {
  it('[DCD-1] reads the update entries', () => {
    expect(UPDATES.length).toBeGreaterThan(0);
  });

  it('[DCD-2] holds every entry to at least 7 days, for every package', () => {
    const weak = weakEntries(UPDATES);
    expect(weak).toEqual([]);
  });

  it.each(EDIT_CASES)('[DCD-3] a cooldown $name on any entry is flagged: $isWeak', row => {
    const indexes = [...UPDATES.keys()];
    const flagged = indexes.map((index): readonly string[] => weakAfterEdit(index, row.edit));
    const expected = LABELS.map((label): readonly string[] => (row.isWeak ? [label] : []));
    expect(flagged).toEqual(expected);
  });
});
