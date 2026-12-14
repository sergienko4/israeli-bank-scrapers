/**
 * PipLock — read a `pip-compile --generate-hashes` lock and its `.in` input.
 *
 * <p>Shared by the pin policy suites, so every hash-pinned Python install is
 * parsed the same way and none re-implements the continuation handling.
 */

import ScraperError from '../../Scrapers/Base/ScraperError.js';

/**
 * Join continuation lines into one logical requirement per package.
 * @param raw - Requirements file text.
 * @returns Logical requirement lines, without comments or blank lines.
 */
function logicalRequirements(raw: string): readonly string[] {
  const lines = raw
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0 && !line.startsWith('#'));
  const logical: string[] = [];
  let current = '';
  for (const line of lines) {
    const isContinuation = line.endsWith('\\');
    const part = isContinuation ? line.slice(0, -1).trimEnd() : line;
    current = current.length > 0 ? `${current} ${part}` : part;
    if (!isContinuation) {
      logical.push(current);
      current = '';
    }
  }
  if (current.length > 0) logical.push(current);
  return logical;
}

/**
 * Read one exact `name==version` pin.
 * @param requirement - Logical requirement line.
 * @returns Lowercase package name and version.
 * @throws When the line is not an exact pin, so a range cannot hide a stale lock.
 */
function pinOf(requirement: string): readonly [string, string] {
  const match = /^([\w.-]+)==(\S+)/.exec(requirement);
  if (match === null) throw new ScraperError(`not an exact pin: ${requirement}`);
  const name = match[1];
  const version = match[2];
  const normalized = name.toLowerCase();
  return [normalized, version];
}

/**
 * Map every pinned package to its version.
 * @param raw - Requirements file text.
 * @returns Lowercase package name → pinned version.
 */
function pinsOf(raw: string): ReadonlyMap<string, string> {
  const pins = new Map<string, string>();
  for (const requirement of logicalRequirements(raw)) {
    const [name, version] = pinOf(requirement);
    pins.set(name, version);
  }
  return pins;
}

/**
 * Whether a lock block's `# via` notes name the input file.
 * @param block - One package's block of the lock.
 * @param input - Input file name as the lock writes it, e.g. `requirements.in`.
 * @returns True when the package is a direct input requirement.
 */
function isDirectBlock(block: string, input: string): boolean {
  const marker = `-r ${input}`;
  const notes = block.split(/\r?\n/).map(line => line.trim().replace(/^#\s*(?:via\s+)?/, ''));
  return notes.includes(marker);
}

/**
 * Direct packages the lock annotates with `-r <input>`.
 * Transitive-only packages are deliberately excluded.
 * @param raw - Generated lock text.
 * @param input - Input file name as the lock writes it.
 * @returns Lowercase direct package name → pinned version.
 */
function directLockPins(raw: string, input: string): ReadonlyMap<string, string> {
  const pins = new Map<string, string>();
  const blocks = raw.split(/\n(?=[\w.-]+==)/);
  for (const block of blocks) {
    if (!isDirectBlock(block, input)) continue;
    const header = block.split(/\r?\n/).find(line => /^[\w.-]+==/.test(line));
    if (header === undefined) continue;
    const [name, version] = pinOf(header);
    pins.set(name, version);
  }
  return pins;
}

export { directLockPins, logicalRequirements, pinsOf };
