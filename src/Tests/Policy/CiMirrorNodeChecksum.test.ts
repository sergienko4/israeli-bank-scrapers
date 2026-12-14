/**
 * CI-mirror Node checksum gate.
 *
 * <p>`docker/Dockerfile.ci-mirror` installs Node from the nodejs.org tarball,
 * and the image then runs real-bank scrapes with live credentials. The
 * download used to stream straight into `tar`, so a substituted archive was
 * unpacked and run with nothing but TLS between it and the image.
 *
 * <p>The tarball is now checked against a line copied from the release's
 * signed `SHASUMS256.txt` before it is unpacked. This suite pins what an edit
 * could quietly lose: the check uses that line, runs first and has no
 * fallback, the download no longer streams into `tar`, and the line names
 * the version `.nvmrc` selects. CI never builds this image, so without that
 * last check a `.nvmrc` bump would merge green and break only the next local
 * build, and without `ci_scripts` a Dockerfile-only edit would skip this
 * suite.
 */

import { readRepoFile } from '../Helpers/RepoFiles.js';

const DOCKERFILE = 'docker/Dockerfile.ci-mirror';
const DETECTOR = '.github/scripts/ci/detect-changes.sh';

/** `ARG NODE_TARBALL_SHA256="<sha256>  node-v<version>-linux-x64.tar.xz"`. */
const PIN_LINE = /^ARG NODE_TARBALL_SHA256="[0-9a-f]{64} {2}node-v(\S+)-linux-x64\.tar\.xz"$/m;

/**
 * The Node install instruction, comments dropped and continuations joined.
 *
 * @returns The `RUN` that downloads the tarball, or an empty string.
 */
function installInstruction(): string {
  const raw = readRepoFile(DOCKERFILE);
  const lines = raw.split(/\r?\n/).filter(line => !line.trim().startsWith('#'));
  const instructions = lines.join('\n').replace(/\\\n/g, ' ').split('\n');
  const install = instructions.find(line => line.includes('nodejs.org/dist'));
  return install ?? '';
}

describe('CI-mirror Node checksum', () => {
  it('[CMN-1] checks the tarball against the pinned line before unpacking it', () => {
    const run = installInstruction();
    const checkAt = run.indexOf('sha256sum -c');
    const extractAt = run.indexOf('tar -x');
    expect(run).toContain('NODE_TARBALL_SHA256');
    expect(checkAt).toBeGreaterThan(-1);
    expect(extractAt).toBeGreaterThan(checkAt);
    expect(run).not.toContain('||');
  });

  it('[CMN-2] does not stream the download into tar', () => {
    const run = installInstruction();
    expect(run).not.toMatch(/\|\s*tar\b/);
  });

  it('[CMN-3] the pinned line names the Node version .nvmrc selects', () => {
    const dockerfile = readRepoFile(DOCKERFILE);
    const pinned = PIN_LINE.exec(dockerfile)?.[1];
    const nvmrc = readRepoFile('.nvmrc').trim().replace(/^v/, '');
    expect(pinned).toBe(nvmrc);
  });

  it('[CMN-4] a Dockerfile-only edit runs this suite', () => {
    const lines = readRepoFile(DETECTOR).split(/\r?\n/);
    const ciScripts = lines.find(line => line.includes('then ci_scripts=true'));
    expect(ciScripts).toContain('^docker/Dockerfile\\.ci-mirror$');
  });
});
