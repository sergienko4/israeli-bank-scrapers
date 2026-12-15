#!/usr/bin/env bash
# OpenSSF Scorecard hard-fail gate
# ================================
# Reads SCORECARD_THRESHOLD and REQUIREMENTS_FILE from env.
# Every package in $REQUIREMENTS_FILE must have a reviewed GitHub
# repository in SCORECARD_REPO below. The gate never asks PyPI for one:
# a package's project links are whatever its uploader wrote, so they can
# point at any well-scored repository. For each repository it reads the
# OpenSSF Scorecard API and fails the build (exit 1) when:
#   - a package has no reviewed repository;
#   - the request fails, or its reply is not one result with a score
#     from 0 to 10 dated within the last MAX_AGE_DAYS (the API can serve
#     years-old results), unless the package is in SCORECARD_UNSCORED;
#   - its score is below the threshold, unless the package is in
#     SCORECARD_ACCEPTED;
#   - the requirements file yields no package at all.
# An exception excuses only its own kind of failure, and one that is no
# longer needed raises a warning so it can be removed.
#
# `--list-packages` prints the parsed package names and exits without
# network access; the docs-pin policy test uses it to prove the hash
# continuation lines are not mistaken for packages.
#
# Why this exists: `actions/dependency-review-action` only warns on
# Scorecard regressions (it has no fail-on-scorecard input). For
# production code we want hard failures so a new low-scoring
# dependency blocks merge.

set -euo pipefail

THRESHOLD="${SCORECARD_THRESHOLD:-3.0}"
REQ_FILE="${REQUIREMENTS_FILE:-requirements-docs.txt}"
SCORECARD_API='https://api.scorecard.dev/projects/github.com'
MAX_AGE_DAYS=365

# Only requirement headers are packages. A generated hash lock puts
# `    --hash=sha256:...` continuation lines under each header; those are
# not package names and must never reach the Scorecard lookup.
list_packages() {
  grep -E '^[A-Za-z0-9_.-]+[[:space:]]*([<>=!~]|$)' "$REQ_FILE" \
    | sed -E 's/[[:space:]]*([<>=!~].*)?$//' \
    | tr -d '\r'
}

if [ "${1:-}" = "--list-packages" ]; then
  list_packages
  exit 0
fi

# macOS runs bash 3.2, which has no `declare -A`.
# shellcheck source=.github/scripts/ci/portable-map.sh
. "$(dirname "${BASH_SOURCE[0]}")/../../scripts/ci/portable-map.sh"

# Reviewed source repository of each package: lowercase name → GitHub's
# canonical owner/repo. The API keys results by exact case, and another
# spelling can return an old result. Check a new package's repository by
# hand before adding it.
SCORECARD_REPO=''
map_put SCORECARD_REPO 'click' 'pallets/click'
map_put SCORECARD_REPO 'jinja2' 'pallets/jinja'
map_put SCORECARD_REPO 'markdown' 'Python-Markdown/markdown'
map_put SCORECARD_REPO 'markupsafe' 'pallets/markupsafe'
map_put SCORECARD_REPO 'pathspec' 'cpburnz/python-pathspec'
map_put SCORECARD_REPO 'pygments' 'pygments/pygments'
map_put SCORECARD_REPO 'pymdown-extensions' 'facelessuser/pymdown-extensions'
map_put SCORECARD_REPO 'pyyaml' 'yaml/pyyaml'
map_put SCORECARD_REPO 'tomli' 'hukkin/tomli'
map_put SCORECARD_REPO 'zensical' 'zensical/zensical'
map_put SCORECARD_REPO 'zensical-ui' 'zensical/ui'

# Packages allowed to have no usable result. Format: lowercase name →
# why, and the date it was last reviewed. Never excuses a low score.
SCORECARD_UNSCORED=''
map_put SCORECARD_UNSCORED 'click' \
  'Reviewed 2026-12-15: the API stopped returning a result for pallets/click (404 under every spelling) hours after serving a 7.3 score. Remove this entry once a current score returns.'
map_put SCORECARD_UNSCORED 'pathspec' \
  'Reviewed 2026-12-15: the API has no result for cpburnz/python-pathspec (404). zensical requires it (pathspec>=1.0.4), so it cannot be replaced on its own.'
map_put SCORECARD_UNSCORED 'zensical' \
  'Reviewed 2026-12-15: the API has no result for zensical/zensical (404). It is the docs site engine; replacing it means replacing the docs toolchain.'
map_put SCORECARD_UNSCORED 'zensical-ui' \
  'Reviewed 2026-12-15: the API has no result for zensical/ui (404). zensical pins it (zensical-ui==0.0.42), so it cannot be replaced on its own.'

# Packages allowed to score below the threshold. Format: lowercase name →
# why no maintained alternative exists, and the date it was last
# reviewed. Needs explicit reviewer sign-off. Never excuses a missing or
# stale result.
SCORECARD_ACCEPTED=''

checked=0
ok=0
excused=0
failed=0

fail() {
  echo "::error::$1"
  failed=$((failed + 1))
}

excuse() {
  echo "::notice::$1"
  excused=$((excused + 1))
}

# usable_score <owner/repo>
# Prints the score when the request succeeds and its reply is one result
# with a score from 0 to 10 (Scorecard reports -1 when no check is
# conclusive), dated neither in the future nor more than MAX_AGE_DAYS
# ago. Prints nothing for anything else.
usable_score() {
  local reply
  reply=$(curl -fsS --max-time 30 "${SCORECARD_API}/$1" 2>/dev/null) || return 0
  printf '%s' "$reply" \
    | jq -rs --argjson max "$MAX_AGE_DAYS" '
        select(length == 1) | .[0]
        | select((.score | type) == "number" and .score >= 0 and .score <= 10)
        | select((.date | type) == "string")
        | ((now - (.date[0:10] + "T00:00:00Z" | fromdateiso8601)) / 86400) as $age
        | select($age >= 0 and $age <= $max)
        | .score' 2>/dev/null \
    || true
}

# check_unscored <package> <owner/repo>
check_unscored() {
  if map_has SCORECARD_UNSCORED "$1"; then
    excuse "UNSCORED '$1' (github.com/$2) has no usable Scorecard result. Reason: $(map_get SCORECARD_UNSCORED "$1")"
  else
    fail "Package '$1' (github.com/$2) has no usable OpenSSF Scorecard result: a failed request, no result, no score from 0 to 10, or a date outside the last ${MAX_AGE_DAYS} days. Find a scored alternative, or add an entry to SCORECARD_UNSCORED in scorecard-hardfail.sh with a documented rationale."
  fi
}

# check_score <package> <owner/repo> <score>
check_score() {
  if awk -v s="$3" -v t="$THRESHOLD" 'BEGIN { exit !(s < t) }'; then
    if map_has SCORECARD_ACCEPTED "$1"; then
      excuse "ACCEPTED '$1' score=$3 (threshold=${THRESHOLD}). Reason: $(map_get SCORECARD_ACCEPTED "$1")"
    else
      fail "Package '$1' has OpenSSF Scorecard $3 < ${THRESHOLD} (github.com/$2). Add an entry to SCORECARD_ACCEPTED in scorecard-hardfail.sh with a documented rationale, or find a higher-scoring alternative."
    fi
    return 0
  fi
  if map_has SCORECARD_ACCEPTED "$1"; then
    echo "::warning::'$1' scores $3 and no longer needs its SCORECARD_ACCEPTED entry; remove it."
  fi
  echo "  ok: $1 score=$3 (>= ${THRESHOLD})"
  ok=$((ok + 1))
}

# check_package <package>
check_package() {
  local repo score
  repo="$(map_get SCORECARD_REPO "$1")"
  if [ -z "$repo" ]; then
    fail "Package '$1' has no reviewed repository. Check its source repository by hand and add it to SCORECARD_REPO in scorecard-hardfail.sh."
    return 0
  fi
  score="$(usable_score "$repo")"
  if [ -z "$score" ]; then
    check_unscored "$1" "$repo"
    return 0
  fi
  if map_has SCORECARD_UNSCORED "$1"; then
    echo "::warning::'$1' has a usable Scorecard result and no longer needs its SCORECARD_UNSCORED entry; remove it."
  fi
  check_score "$1" "$repo" "$score"
}

while IFS= read -r raw_pkg <&3; do
  pkg="$(printf '%s' "$raw_pkg" | tr '[:upper:]' '[:lower:]')"
  [ -n "$pkg" ] || continue
  checked=$((checked + 1))
  check_package "$pkg"
done 3< <(list_packages)

echo ""
echo "Summary: checked=${checked} ok=${ok} excused=${excused} failed=${failed}"

if [ "$checked" -eq 0 ]; then
  echo "::error::No package was read from ${REQ_FILE}, so nothing was checked."
  exit 1
fi
if [ "$failed" -gt 0 ]; then
  echo "::error::Scorecard hard-fail gate FAILED. See entries above."
  exit 1
fi
