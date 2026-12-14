#!/usr/bin/env bash
# PR diff base
# ============
# Resolves the commit a pull request's gates compare the checkout with.
#
# On a pull request, CI checks out GitHub's test merge commit, whose parents
# are [base branch tip, PR head]. A diff from the first parent holds exactly
# what merging the PR changes. `pull_request.base.sha` can lag that tip: once
# main moves on, a diff from it also counts every commit merged since as
# this PR's change. That is how a lockfile bump merged to main (#921) failed
# the docs-staleness gate on #923 until it was rebased.
#
# Inputs (env):
#   PR_HEAD_SHA    - `pull_request.head.sha`; empty off a pull request.
#   EVENT_BASE_SHA - `pull_request.base.sha`, the fallback.
#
# Output ($GITHUB_OUTPUT):
#   base_sha - the first parent, taken only when HEAD's second parent is the
#              PR head, so a checkout that is not the PR's merge commit is
#              never compared against the wrong tree. Otherwise the event
#              base, with a warning. Empty off a pull request, so each
#              caller keeps its own fallback.
#
# Fails closed: on a pull request with no full commit SHA to offer, it exits
# 1, because a gate handed an empty base diffs nothing and passes.

set -euo pipefail

FULL_SHA='^[0-9a-f]{40}$'
base=''

if [ -n "${PR_HEAD_SHA:-}" ]; then
  second_parent="$(git rev-parse --verify --quiet 'HEAD^2' || true)"
  if [ "${second_parent}" = "${PR_HEAD_SHA}" ]; then
    base="$(git rev-parse --verify 'HEAD^1')"
  else
    echo "::warning::The checkout is not this pull request's merge commit; diffing from pull_request.base.sha instead."
    base="${EVENT_BASE_SHA:-}"
  fi
  if ! [[ "${base}" =~ ${FULL_SHA} ]]; then
    echo "::error::No full commit SHA to diff this pull request from; failing rather than let its gates diff nothing."
    exit 1
  fi
fi

echo "[pr-diff-base] base_sha=${base:-none (not a pull request)}"
echo "base_sha=${base}" >> "${GITHUB_OUTPUT}"
