#!/usr/bin/env bash
#
# Run the dev-tooling probe (scripts/dev-tooling-watch.mjs) in a container.
#
# Usage:
#   bash scripts/dev-tooling/probe-in-container.sh <out-dir>
#
# The probe installs lint-tooling releases no one here has reviewed and runs
# them, so they run in a throwaway container built from
# docker/Dockerfile.dev-tooling-probe, which:
#   - gets only the files git tracks, as an archive on stdin: no untracked or
#     ignored file (a local .env, node_modules) and no mount of the tree;
#   - runs as the caller's uid and gid, with every capability dropped and
#     no-new-privileges, in its own PID namespace; `--init`, told to signal
#     the whole process group, passes Ctrl-C and a cancelled job on to npm
#     and node, not just the shell that waits on them;
#   - gets no token and nothing from the caller's environment: only HOME, that
#     switch, and the proxy variables docker would otherwise copy in from its
#     client config, set empty;
#   - can write to one host directory only: <out-dir>, which must be empty
#     or absent beforehand, and which docker must mount writable: a daemon in
#     a VM (Colima, Lima) sees only the host directories the VM shares.
# The probe writes report.md and verdict.json there. Once the container has
# exited, <out-dir> must hold exactly those two names, as regular files: a
# symlink would make the upload or the job summary read a file of the
# probe's choosing.
#
# Exit codes: the probe's (0 verdict written, 2 its inputs unreadable);
# git's, tar's or docker's when they fail; 2 for a bad <out-dir>; 1 when
# <out-dir> holds anything else once the probe is done.

set -euo pipefail

# Runs in the container, on the archive it reads from stdin. The first line
# fails in seconds, not after the probe, when docker did not share <out-dir>.
PROBE='[[ -w /out ]] || { echo "probe-in-container: <out-dir> is not writable in the container" >&2; exit 2; }
mkdir /tmp/work
tar -C /tmp/work -xf -
cd /tmp/work
npm ci --ignore-scripts --no-audit --no-fund
node scripts/dev-tooling-watch.mjs --out /out/report.md --verdict /out/verdict.json'

# docker copies each of these in from its client config's `proxies` unless the
# run sets it, and an empty value counts as set.
CLEARED_PROXIES=(
  --env HTTP_PROXY= --env http_proxy=
  --env HTTPS_PROXY= --env https_proxy=
  --env FTP_PROXY= --env ftp_proxy=
  --env NO_PROXY= --env no_proxy=
  --env ALL_PROXY= --env all_proxy=
)

# True for a regular file; `-f` alone follows a symlink.
is_regular() {
  [[ -f $1 && ! -L $1 ]]
}

if [[ $# -ne 1 ]]; then
  echo "usage: $0 <out-dir>" >&2
  exit 2
fi

mkdir -p "$1"
OUT="$(cd "$1" && pwd)"
cd "$(dirname "${BASH_SOURCE[0]}")/../.."

shopt -s dotglob nullglob
entries=("$OUT"/*)
if [[ ${#entries[@]} -ne 0 ]]; then
  echo "probe-in-container: $OUT is not empty, and the probe can write to it" >&2
  exit 2
fi

ARCHIVE="$(mktemp)"
trap 'rm -f "$ARCHIVE"' EXIT
# COPYFILE_DISABLE and --no-xattrs keep macOS's bsdtar from adding a `._`
# metadata file per file, and extended-attribute headers, to the archive.
git ls-files -z | COPYFILE_DISABLE=1 tar --null --no-xattrs -T - -cf "$ARCHIVE"

IMAGE="$(docker build --quiet - < docker/Dockerfile.dev-tooling-probe)"
docker run --rm --init --env TINI_KILL_PROCESS_GROUP=1 --interactive \
  --cap-drop=ALL --security-opt=no-new-privileges \
  --user "$(id -u):$(id -g)" --env HOME=/tmp "${CLEARED_PROXIES[@]}" \
  --volume "$OUT:/out" \
  "$IMAGE" bash -euo pipefail -c "$PROBE" < "$ARCHIVE"

entries=("$OUT"/*)
if [[ ${#entries[@]} -ne 2 ]] || ! is_regular "$OUT/report.md" || ! is_regular "$OUT/verdict.json"; then
  echo "probe-in-container: $OUT must hold only report.md and verdict.json, as regular files" >&2
  exit 1
fi
