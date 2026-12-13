---
source-files:
  - .github/workflows/pr.yml
  - .github/workflows/sonarcloud.yml
---

# Main pipeline (post-merge CI)

BLUF: every merge to `main` starts **exactly one workflow run** — `Main Pipeline`
— that calls every scan *and* the release, and ends with a single summary
answering "did this merge land cleanly, and did it ship anything?".

## The problem this solves

A merge used to start six unrelated workflow runs:

| Workflow | Why it ran post-merge |
|---|---|
| PR Validation | `push: main` re-ran the whole PR suite |
| CodeQL | `push: main` |
| SonarCloud | `push: main` |
| Workflow Security | `push: main` (path-filtered) |
| Publish Docs | `push: main` (path-filtered) |
| Release & Publish | `push: main` |

Nothing tied them together. Answering "is main healthy?" meant opening six
runs and reading each separately, and **PR Validation re-ran ~22 jobs that had
already passed on the PR minutes earlier** — including the slow ones. That
duplication was both the biggest waste of runner minutes and the main reason a
merge produced a wall of unreadable check runs.

## The shape now

```mermaid
flowchart LR
  merge([merge to main]) --> changes[Detect changes]
  changes --> docs[Docs]
  changes --> codeql[CodeQL]
  changes --> sonar[SonarCloud]
  changes --> wfsec[Workflow security]
  merge --> release[Release]
  codeql --> summary[Summary]
  sonar --> summary
  wfsec --> summary
  docs --> summary
  release --> summary
```

`Detect changes` reproduces the path filter that `docs.yml` used to carry on
its own trigger — a reusable workflow call cannot take a `paths:` filter, so
the decision moves into a gate job. The other scans run on every merge.

The `Docs` job installs the hash-pinned Python docs lock with
`pip install --require-hashes`; `DocsDependencyPins.test.ts` pins the lock and
both workflow commands.

`SonarCloud` reads `SONAR_TOKEN`, so it installs without the npm cache, like
every job that reads a secret; see
[Jobs that read secrets restore no cache](ci.md#jobs-that-read-secrets-restore-no-cache).

`Release` is **not** gated on the scans. That preserves the behaviour release
had as a standalone workflow, where a flaky Sonar run could never block cutting
a release. The DAG reports both branches; it does not couple them.

`Summary` runs with `if: always()` and renders a Mermaid DAG plus a result
table into the run summary, so the outcome is readable without opening any
job. It **fails when any stage failed**, so a green summary can never sit next
to a red scan — or, now, a failed release.

## Reading the release row

On an ordinary merge, release-please only opens or refreshes the Release PR.
The npm publish happens later, on the merge of *that* PR. The summary spells
out which one happened rather than leaving `success` to be misread as
"shipped":

| Row | Meaning |
|---|---|
| `✅ success — no new version (Release PR updated)` | Ordinary merge. Nothing published. |
| `✅ success — published v8.6.7` | The Release PR was merged; that version is on npm. |
| `❌ failure` | Release or publish broke. Open the `Release` job. |

## Triggers after the change

| Workflow | `push: main` | Other triggers |
|---|---|---|
| `main-pipeline.yml` | **yes** | `workflow_dispatch` (with `force_publish`) |
| `release.yml` | no | `workflow_call` |
| `codeql.yml` | no | `workflow_call`, `pull_request`, `schedule` |
| `sonarcloud.yml` | no | `workflow_call`, `workflow_dispatch` |
| `workflow-security.yml` | no | `workflow_call`, `pull_request`, `workflow_dispatch` |
| `docs.yml` | no | `workflow_call`, `workflow_dispatch` |
| `pr.yml` | no | `pull_request`, `workflow_dispatch` |

Six post-merge workflows became one.

## npm Trusted Publishing — the one external prerequisite

`release.yml` publishes with **npm Trusted Publishing**, which authenticates
over OIDC. npm validates the token's **caller** claim — the workflow that
*starts* the run, not the file that contains the publish step. npm's own
[troubleshooting guide](https://docs.npmjs.com/trusted-publishers/) is explicit:

> Some GitHub Actions workflows use `workflow_call` to invoke other workflows
> that run `npm publish` […] validation checks the calling workflow's name
> instead of the workflow that actually contains the publish command […] The
> `id-token: write` permission must also be given to both parent and child
> workflows.

So calling `release.yml` from here moves the publisher identity to the caller:

> The trusted publisher configured on npmjs.com must name
> **`main-pipeline.yml`**, not `release.yml`.

### What the workflows must keep satisfying

| Requirement | Where it is met |
|---|---|
| `id-token: write` on the **parent** | the `release` job in `main-pipeline.yml` |
| `id-token: write` on the **child** | the `publish` job in `release.yml` |
| GitHub-hosted runner (self-hosted unsupported) | `runs-on: ubuntu-latest` |
| npm ≥ 11.5.1 for the OIDC exchange | `node-version: '24'` with `check-latest: true` in the `publish` job — Node 24.5+ bundles it, no Node 22 does — plus a step that fails the job on an older npm |
| Node from a single source of truth | `node-version-file: .nvmrc`, except the `publish` job, which needs Node 24 for the row above |
| `repository.url` matching the GitHub repo exactly | `package.json` |

Dropping any row breaks publishing with `ENEEDAUTH`. The parent/child
`id-token` pair is the easy one to lose, because the parent grant looks
redundant until you remember the token is minted for the *caller*.

Consequences to keep in mind:

- Renaming `main-pipeline.yml`, or moving the `release` job into a different
  workflow file, breaks publishing until that setting is repointed.
- Giving `release.yml` a `push:` trigger again would publish under a claim npm
  now rejects.
- A misconfiguration surfaces as a failed `publish` step, never as a silent
  bad publish.

### Publishing only from `main`

A run dispatched on another branch builds that branch's code, so nothing it
builds is published:

- The `publish` job in `release.yml` and the `deploy` job in `docs.yml` run
  only when `github.ref` is `refs/heads/main`. release-please releases `main`
  even from such a run; that release is left unpublished, `Release completed`
  fails, and [Recovering a missed publish](#recovering-a-missed-publish)
  publishes it.
- `Append upgrade notes` checks out the release's tag, not the run's ref, so
  the notes it adds to a release of `main` are `main`'s.
- The `publish` job and the docs `build` job restore no Actions cache. Any
  job that runs on `main` can save cache entries, and a restored entry is
  unpacked before the build starts, so both build on a clean runner.

These checks live in the workflow files, and a branch that edits them can
remove them. What binds publishing to `main` is configuration outside the
repository:

| Setting | Where |
|---|---|
| The trusted publisher names the `npm-publish` environment | npmjs.com → package settings → Trusted publishing |
| `npm-publish` and `github-pages` deploy from `main` only | GitHub → Settings → Environments → Deployment branches and tags |

## Known trade-offs

**Releases are never cancelled, so verification is not superseded either.**
Concurrency is a workflow-level setting, so folding release in means one
policy for both. It is `cancel-in-progress: false`, because a cancelled
publish is worse than a queued verification. Two merges landing close together
now queue rather than supersede.

**`workflow-security.yml` (zizmor) runs on every merge.** It used to be
path-filtered post-merge so it only ran when workflow files changed. A reusable
call cannot carry `paths:`, so it now runs every time. That is deliberate: it
is a roughly one-minute security scan, and continuously verifying workflow
hardening on `main` is worth more than the saved minute. Its PR trigger keeps
the path filter. The scan **fails the job on findings** — it previously ended
in `|| true`, which made every finding advisory. Gating takes two invocations,
because `--format sarif` suppresses zizmor's exit codes; see
[Code scanning triage](code-scanning.md) for the mechanism, and for why zizmor,
not Scorecard, is the authority on GitHub Actions hardening here.

## Effect on branch protection

**None.** The required status contexts are `Validate` and `SonarCloud Scan`.
Both are produced by `pull_request` triggers, which this change does not
touch. No check was renamed, so no protection rule needed editing.
`SonarCloud Scan` has since moved from `sonarcloud.yml` into `pr.yml`, under
the same name, so it can reuse the unit tests' coverage. `sonarcloud.yml` no
longer runs on pull requests; it keeps the post-merge scan and manual
`workflow_dispatch` runs.

Removing `push: main` from `pr.yml` does not affect the `Validate` context: it
is a PR context, and PR runs are unchanged.

## Reading a failed run

1. Open the `Main Pipeline` run for the merge commit.
2. Read the summary table at the top — it names the failing stage.
3. Open only that job.

`skipped` is a normal result for `Docs` (it only publishes when docs-relevant
files change) and does not count as a failure.

## Recovering a missed publish

If release-please tagged a release but the publish did not run, re-run the
pipeline manually rather than hand-publishing:

**Actions → Main Pipeline → Run workflow → branch `main` → `force_publish: true`.**

The input is passed straight through to `release.yml`, which then publishes
without requiring a fresh release, and checks npm for the version in `main`'s
`package.json`. It is honoured on `main` only: dispatched on any other branch,
the `Release Please` job fails with the reason instead.

## Rollback

Reverting is mechanical, but **step 4 is not optional** — skipping it leaves
publishing broken.

1. Restore `push: { branches: [main] }` in `codeql.yml`, `sonarcloud.yml`,
   `workflow-security.yml`, `docs.yml` and `pr.yml`, restoring the `paths:`
   filters on `workflow-security.yml` and `docs.yml`.
2. Remove the `workflow_call:` trigger from those four scan workflows.
3. Restore `push: { branches: [main] }` and `workflow_dispatch:` on
   `release.yml`, and remove its `workflow_call:` trigger.
4. **Repoint the npm trusted publisher on npmjs.com back to `release.yml`.**
5. Delete `.github/workflows/main-pipeline.yml` and
   `.github/scripts/ci/pipeline-summary.sh`.

Branch protection needs no edit either way, because no check was renamed.
