---
source-files:
  - .github/workflows/pr.yml
  - .github/workflows/pr-title.yml
  - .github/workflows/pr-body-check.yml
  - .github/workflows/codeql.yml
  - .github/workflows/cache-cleanup.yml
  - .github/workflows/dev-tooling-watch.yml
  - .github/scripts/ci/detect-changes.sh
  - .github/scripts/ci/pr-diff-base.sh
  - .github/actions/setup-consumer-runtime/action.yml
  - .github/scripts/ci/consumer-install.sh
  - .github/scripts/ci/consumer-smoke.cjs
  - .github/scripts/ci/consumer-smoke.mjs
  - .github/actions/setup-node-deps/action.yml
  - .github/scripts/ci/decrypt-token-cache.sh
  - scripts/check-node-support.mjs
---

# CI gates

GitHub Actions runs these gates on every PR, except for the heavier jobs that
are skipped when the changed files cannot affect them —
`.github/scripts/ci/detect-changes.sh` classifies the diff and each job's `if:`
in `pr.yml` states its own condition. The matrix below is the source of truth.

`full_suite` means `src` or `critical_deps`. A changed declared range or
resolved version of any production dependency (`@babel/parser`,
`moment`, `moment-timezone`, `parse5`, `pino`) sets `critical_deps`, even
without a source edit. Dependency-only changes also select the unit, mocked
E2E and package jobs. A change under `scripts/` sets `ci_scripts`, which
selects the unit job that tests those scripts.
`CriticalDepsFullSuiteGate.test.ts` pins that routing.
The browser-stack gate and browser integration harness are removed.

Post-merge is a different pipeline: one `Main Pipeline` run per merge — scans
and release together — covered in
[Main pipeline (post-merge CI)](main-pipeline.md).

## Gate matrix

| Gate                          | npm script                                                                                  | Failure mode                                                                                                                                                                                                                                                                                                           | Where to look                                                                                             |
| ----------------------------- | ------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------- |
| **Format**                    | `format:check`                                                                              | Prettier reports unformatted files                                                                                                                                                                                                                                                                                     | Run `npm run format` locally                                                                              |
| **Type check**                | `type-check`                                                                                | `tsc --noEmit` errors                                                                                                                                                                                                                                                                                                  | `tsconfig.json` — strict mode is on, no `any`, no unused                                                  |
| **ESLint**                    | `lint` (also runs architecture + canaries + format:check)                                   | Any rule violation; `--max-warnings 0`                                                                                                                                                                                                                                                                                 | `eslint.config.mjs` (composition) and `eslint/` (rules + clusters)                                        |
| **Biome**                     | `lint:biome`                                                                                | Biome rule violation                                                                                                                                                                                                                                                                                                   | `biome.json`                                                                                              |
| **Architecture**              | `lint:architecture src/Scrapers/Pipeline`                                                   | Cross-layer import violation                                                                                                                                                                                                                                                                                           | Lives under `src/Tests/Tools/lint-and-validate.ts`                                                        |
| **Canaries**                  | `lint:canaries`                                                                             | An enabled canary did not trigger its expected error                                                                                                                                                                                                                                                                   | `src/Scrapers/Pipeline/EslintCanaries/verify.sh`                                                          |
| **Dead code**                 | `lint:dead-code`                                                                            | Unreachable files or unused exports; the shrink-only baseline fails on new items                                                                                                                                                                                                                                       | `src/Tests/Tools/detect-dead-code.ts`                                                                     |
| **Dead-code baseline guard**  | `detect-dead-code.ts --guard-against`                                                       | A PR adds frozen keys relative to the base branch (initial baseline PR only)                                                                                                                                                                                                                                           | `src/Tests/Tools/dead-code.baseline.json`                                                                 |
| **Unit tests**                | `test:unit`                                                                                 | A selected unit suite fails                                                                                                                                                                                                                                                                                            | `jest.unit.config.js`                                                                                     |
| **Policy tests**              | `test:policy`                                                                               | A CI-policy gate fails: a workflow, CI script, release or dependency-update invariant drifted                                                                                                                                                                                                                          | `jest.policy.config.cjs`; `src/Tests/Policy/`                                                             |
| **Pipeline + coverage**       | `test:pipeline`                                                                             | Coverage drops below 97/95/97/98                                                                                                                                                                                                                                                                                       | `src/coverage/lcov-report/`                                                                               |
| **SonarCloud**                | n/a (job `SonarCloud Scan`)                                                                 | On a PR touching `src/**`: the quality gate fails, the PR adds any new issue, SonarCloud's new-issue count cannot be read in 5 tries of at most 30 s each, or `Detect changes` / `Unit tests` did not succeed                                                                                                          | `sonar-project.properties`; [SonarCloud query protocol](code-review-tooling.md#sonarcloud-query-protocol) |
| **Mock E2E**                  | `test:e2e:mock`                                                                             | An API-direct flow fails against its synthetic HTTP gateway                                                                                                                                                                                                                                                            | `src/Tests/E2eMocked/`; no live bank or browser                                                           |
| **Mock suite (orchestrated)** | `test:mock`                                                                                 | `scripts/run-mock-suite.ts` driving all configured banks                                                                                                                                                                                                                                                               | Same fixtures                                                                                             |
| **Bank tests**                | `test:e2e-factory-tests`                                                                    | The scraper/error-handling contract fails                                                                                                                                                                                                                                                                              | `src/Tests/E2e.test.ts`                                                                                   |
| **Build**                     | `build`                                                                                     | `tsup` ESM + CJS bundle                                                                                                                                                                                                                                                                                                | `lib/index.{mjs,cjs,d.ts,d.cts}` produced                                                                 |
| **Memory**                    | `test:memory`                                                                               | Peak memory grows more than 10% against the merge base                                                                                                                                                                                                                                                                 | `.github/scripts/ci/memory-measure.sh` + [`memory-compare.sh`](#memory-regression-gate)                   |
| **Decoupling**                | n/a (`scripts/decoupling-metrics/measure.mjs`)                                              | A new import cycle, a new `any`, a deleted canary or ESLint rule, or fan-out growing more than 10%                                                                                                                                                                                                                     | [`decoupling-compare.sh`](#decoupling-regression-gate)                                                    |
| **Dependency review**         | n/a (job `Dependency Review` in `pr.yml`)                                                   | The PR adds a dependency with a moderate or higher advisory or a license outside the allowlist, or a `requirements-docs.txt` package has no reviewed repository, no OpenSSF Scorecard result under a year old, or a score below 3.0, and is not a documented exception. Runs on every PR, including manifest-only ones | `.github/workflows/scripts/scorecard-hardfail.sh`                                                         |
| **PR body compliance**        | n/a (server-side `actions/github-script`)                                                   | PR body missing one of the 3 mandatory sections (`## Why`, `## What`, `## Guideline compliance`)                                                                                                                                                                                                                       | `.github/workflows/pr-body-check.yml` — mirrored locally by [`npm run lint:pr-body`](pre-push.md)         |
| **Cited paths**               | `lint:doc-paths`                                                                            | An agent doc or PR body cites a repo path that does not exist                                                                                                                                                                                                                                                          | `scripts/check-doc-paths.mjs` — see [Doc path gate](doc-paths.md)                                         |
| **Plan refs**                 | `lint:plan-refs`                                                                            | An added line cites an ID from a local, uncommitted plan (item number, decision ID, task number or section mark); fixtures, captured pages, lockfiles and the generated changelog are skipped                                                                                                                          | `scripts/check-plan-refs.mjs` — runs in the pre-commit hook and in `pr-body-check.yml`                    |
| **Docs staleness**            | n/a (`Docs staleness canary` step of the [`Static checks`](#static-checks) job in `pr.yml`) | A file listed in a docs page's `source-files:` front matter changed, but no page that lists it changed. Runs on every PR that `is-bot-pr.cjs` does not exempt: bot PRs and same-repository `dependabot/…` or `release-please--…` branches skip it — see [Code scanning](code-scanning.md)                              | `.github/scripts/ci/docs-staleness.sh`                                                                    |
| **Compatibility versions**    | `compat:versions`                                                                           | An entry names a version with no `v<version>` tag and is not `unreleased`, the version release-please proposed in `package.json`, or an untagged version already on the base branch; or numeric entries are out of order. The release run also uses `--strict`, which rejects sentinel and newer-than-released entries | `scripts/check-compatibility-versions.mjs`                                                                |
| **Links**                     | n/a (Lychee step in `pr.yml`)                                                               | A link in `README.md` or `docs/**/*.md` is broken; runs when a PR touches Markdown, and on every manual run                                                                                                                                                                                                            | [Link checking](#link-checking)                                                                           |
| **Fork PRs**                  | n/a (server-side `gh`)                                                                      | A pull request opened from a fork is commented on and closed automatically — see [Pull requests come from this repository only](#pull-requests-come-from-this-repository-only)                                                                                                                                         | `.github/workflows/no-fork-prs.yml`                                                                       |

## Pull requests come from this repository only

Pull requests are accepted **only from branches in this repository**. A PR
opened from a fork is commented on and closed automatically by
`.github/workflows/no-fork-prs.yml`.

The reason is that a fork PR cannot clear this matrix. GitHub passes no
secret other than `GITHUB_TOKEN` to a cross-repository PR, so every gate
that needs one — the real-bank E2E matrices above all — is skipped or
fails. A fork PR can therefore never produce the evidence this project
merges on.
`.github/scripts/ci/compute-gate-booleans.sh` already encodes that split as
`trusted_event`; closing on arrival simply stops the dead end from being
opened in the first place.

Two notes on the mechanism:

- It runs on `pull_request_target`, not `pull_request`. A fork PR running
  under `pull_request` gets a read-only token and cannot close itself. The
  job never checks out, installs, or builds the head commit — it calls the
  GitHub API and nothing else — so the usual `pull_request_target` hazard of
  running untrusted code with a writable token does not apply.
- It fires on `opened` and `reopened` only. `synchronize` is deliberately
  excluded so the policy can never close a PR a maintainer is mid-review on.

Contributors without write access should open an issue instead; the
[Contributing overview](../contributing/index.md) says the same thing.

## Superseded runs are cancelled

A new push to a PR cancels the runs of the head it replaces. `pr.yml`,
`pr-title.yml`, `pr-body-check.yml` and `codeql.yml` each declare a
workflow-level `concurrency` group with `cancel-in-progress: true`, keyed
`<workflow>-<event>-<PR number>`:

- **PR number, not branch name.** A fork PR can reuse any branch name; keyed
  on `head_ref`, opening one would cancel this repository's PR runs before
  the fork policy above closes it.
- **Event name included.** Runs with no PR — a manual dispatch, the weekly
  CodeQL schedule, or `main-pipeline.yml` calling `codeql.yml` — key on their
  own `run_id` instead, and the event name stops that id from matching a PR
  number.

`WorkflowConcurrencyGate.test.ts` pins these keys. It also checks that no
workflow calls any of the four twice, because both calls would share the
caller's `run_id` and the second would cancel the first.

`Validate` and `SonarCloud Scan` run under a job-level `always()`, which a
cancellation does not stop. Their steps still stop: GitHub re-checks each
unfinished step's `if`, and a step that names no status function means
`success()`. `SonarPrScanGate.test.ts` SPS-4 keeps the Sonar steps that way.

`Validate` passes only when each job it needs reports `success` or
`skipped`, and fails naming any other, bar a bash 3.2 leg that never ran
(see "The bash 3.2 leg is optional"). GitHub reports more than `failure` and
`cancelled`: a job that never got a runner once reported `abandoned`, which
passed as green. Such a PR waits until that job is re-run.
`DocsStalenessGate.test.ts` runs the step over these results.

## A push stays under the job limit

BLUF: one push to a PR needs at most 15 runners at once before `Validate`
(16 on an open event) and 17 after it. The account runs at most 20 jobs at
once. After `Validate`, the count also rests on measured timing (below).
`PushConcurrencyBound.test.ts` pins the count, so a PR that adds a job, a
matrix leg or a PR-triggered workflow has to update it.

- **`pr.yml`.** Once `Detect changes` ends, it starts 9 runners: Static
  checks, the PII denylist scan, the bash 3.2 (macOS) check, 3 Unit tests
  legs, Package & E2E factory, E2E mocked and Dependency Review.
  `SonarCloud Scan` waits for all 3 Unit tests legs, so it never adds to the
  peak.
- **Other workflows.** A push also starts CodeQL, Validate PR Title, PR Body
  Compliance and the Workflow Security Scan, one runner each. CodeQL runs one
  analysis job. GitHub adds 2 runs of its own: Copilot Code Review and GitHub
  Advanced Security's Code scanning AI findings. 9 + 4 + 2 = 15.
- **Open events.** Dependabot Auto-Merge (`opened`) or Block Fork PRs
  (`opened`, `reopened`) adds 1 job; Dependabot's PRs never come from a
  fork, so both never run on one PR. `cache-cleanup.yml` runs only on
  `closed`.
- **After Validate.** Once `Validate` passes and a reviewer approves a
  group's gate and then
  [its legs](#real-bank-secrets-live-in-approval-environments), the legs
  start: 13 across the 5 groups (4, 2, 3, 1 and 3).
  Group A's Discount, VisaCal, Isracard and Max legs, Group B's
  Hapoalim and Beinleumi legs, Group D's Amex leg and Group E's Yahav
  and Mizrahi legs log in over the bank's API. All groups use HTTP and
  install no browser. The Hapoalim leg may receive
  `HAPOALIM_DEVICE_SIGNATURE` (raw `rmDeviceID` JSON, optional): with it the
  leg reuses a pre-enrolled identity; without it the pipeline derives a
  per-user identity from the seed carried in `otpLongTermToken` and the first
  run spends the two device OTPs. A
  group holds its approval gate's runner or its legs', never both. Group C's
  legs also wait for its one-runner
  [token hand-off](#jobs-that-read-secrets-restore-no-cache), which ends
  before they start; `PushConcurrencyBound.test.ts` counts it as a fourth
  group C leg, so its model reaches 18, its bound. Only
  `SonarCloud Scan` and CodeQL may still be running beside them, plus
  GitHub's 2 runs: 13 + 2 + 2 = 17. Dependency Review, Validate PR Title, PR
  Body Compliance and the Workflow Security Scan are not counted: on 31
  full-suite runs (12 with the scan), each ended at least 180 s before
  `Validate` did. Timing, not `needs:`, keeps them apart, so any other run is
  counted. If they did overlap the legs, the peak would be 21 (20 without
  the scan), and GitHub would queue the jobs over 20.
- **One run per PR.** Every workflow a push or an edit starts cancels the
  run it supersedes (above), except the Workflow Security Scan, which runs
  for about a minute and only when workflow or action files change. Overlap
  between two pushes or two PRs is left to GitHub, which queues jobs over the
  limit.

## Closed PRs' caches are deleted

A PR's Actions caches live on `refs/pull/<N>/merge`. Nothing reads them once
the PR closes, but they still count against the repository's 10 GB cache
quota and push `main`'s caches out. `.github/workflows/cache-cleanup.yml`
deletes them in two ways:

- **On `closed`** it deletes that PR's caches straight away.
- **Daily**, and on manual dispatch, a sweep reads every page of the
  repository's cache list and deletes the caches on `refs/pull/<N>/merge` of
  PRs that are no longer open. It exists because some closes never start the
  `closed` run: a PR closed or merged with `GITHUB_TOKEN` (the fork policy
  above, Dependabot auto-merge), or one closed with a merge conflict. It
  also covers a fork PR that someone closes first: GitHub gives that
  `closed` run a read-only token, which cannot delete caches, so the job
  skips it.

Both read the PR's state right before deleting and skip an open PR, so a PR
reopened before that read keeps its caches. The read and the delete are not
atomic: a PR reopened between them loses all its caches, so its next run
starts cold. Only `refs/pull/<N>/merge` with a
numeric `N` is ever deleted, so `main`'s caches are out of reach. A failed
delete is re-checked: if another run already removed the caches, the job
still passes; if any are left, it fails. `CacheCleanupGate.test.ts` runs the
committed script against a stubbed `gh` to pin all of this.

## Jobs that read secrets restore no cache

BLUF: a job that reads a secret restores no Actions cache, so a planted
cache entry never runs beside a secret. `SecretJobCacheGate.test.ts`
checks every workflow job, counting the secrets its workflow-level `env`
passes it and the local composites it calls.

- **Why.** A restored entry is unpacked onto the runner, as the runner's user,
  before the job's next step, so it can replace the checked-out scripts or
  the installed packages. Any job that runs on `main` can save an entry, one
  that runs a dependency's install script included, and a PR run restores
  `main`'s entries.
- **npm cache.** SonarCloud (in `pr.yml` and `sonarcloud.yml`) and the five
  E2E-real groups call `setup-node-deps` with `cache: 'false'`, so `npm ci`
  runs without the npm cache there. Jobs without secrets keep it.
- **No install.** The `PII denylist scan` reads `PII_DENYLIST_KEY` and
  installs nothing: it checks out, sets up Node without a cache and runs one
  dependency-free script.
- **Warm tokens.** Group C (OneZero, Pepper, PayBox) keeps each bank's
  long-term OTP token as GPG ciphertext in a `tokens-<Bank>-` cache, so most
  runs skip the SMS OTP. The `E2E Real C — token hand-off` job restores the
  three entries with no checkout, no secret and no `GITHUB_TOKEN`
  permissions, and passes only the `.gpg` files on, as an artifact kept for
  one day. That is the same ciphertext any PR job can already restore.
- **Authenticated decrypt.** `decrypt-token-cache.sh` takes a file only when
  gpg decrypts it under `TOKEN_CACHE_KEY` and its integrity check passes. A
  zero exit alone is not enough: gpg also "decrypts" a message that was never
  encrypted. The three banks share the key, so the file must also carry its
  own bank's name, which `encrypt-token-cache.sh` seals inside the encrypted
  packet: one bank's token cannot reach another bank's leg. The plaintext is
  capped at 64 KiB. A rejected file fails the leg and is not saved again; a
  bank with no file starts cold.
- **Rotating `TOKEN_CACHE_KEY`.** Entries saved under the old key no longer
  decrypt, so delete them when rotating it: `gh cache list --key tokens-`
  lists them and `gh cache delete <id>` removes one.
- **Re-runs.** Re-running failed jobs reuses the first attempt's artifact. A
  token refreshed since then is not used, and the leg may log in cold.

## Real-bank secrets live in approval environments

BLUF: each E2E-real leg names its group's approval environment, so the
group's secrets can live there rather than in the repository, where any job
a branch of this repository runs can read them.
`SecretJobEnvironmentGate.test.ts` checks that every job that reads a secret
other than a CI token names an environment, and `PrYamlGateHardening.test.ts`
pins each leg to its gate's environment.

- **Two approvals per group.** The gate asks first and holds no secret. Its
  legs then ask again, because they name the same environment: one approval
  releases every leg waiting at that moment, and a leg that reaches the wait
  later, queued on its bank or re-run, asks again.
- **Approve or reject promptly.** A leg waiting for approval can hold its
  bank's `concurrency` group, so other runs' legs for that bank wait behind
  it.
- **No deployments.** The legs set `deployment: false`. They still get the
  environment's secrets, wait timer and required reviewers, but record no
  deployment. A custom deployment protection rule app on the environment
  would fail them.
- **Group C's token hand-off** names no environment: it reads no secret. Its
  artifact is kept for one day, so legs approved later than that start cold.
- **CI tokens stay in the repository.** `GITHUB_TOKEN`, SonarCloud's
  `SONAR_*`, read on every PR, and release-please's `RELEASE_TOKEN`, read on
  `main`, need no approval by design.
- **The PII denylist key** lives in `pii-denylist`, whose required reviewer
  is the maintainer: only a job that names the environment can read
  `PII_DENYLIST_KEY`, and only once the maintainer approves the run. The
  `PII denylist scan` runs on every PR from a branch of this repository
  that Dependabot did not open, release-please's included, so each such
  run's `Validate` waits for that approval.
- **Owner setup.** In each of `e2e-real-group-a` … `e2e-real-group-e`, add
  required reviewers and store the group's secrets: its banks' credentials,
  `TOKEN_CACHE_KEY` in C, and a copy of each shared one — `OCI_DIAG_PAR_URL`
  in all five, `TELEGRAM_BOT_TOKEN` and `TELEGRAM_CHAT_ID` in B and C. Then
  delete the repository-level copies. Until then the legs read those, and an
  environment secret overrides a repository secret of the same name. An
  environment GitHub creates on first use has no reviewers, so its jobs run
  unapproved.

## The lint tooling is probed daily

`.github/workflows/dev-tooling-watch.yml` is not a gate either. Every day at
03:17 UTC it installs, in a container, the newest same-major release of each
`lint-tooling` package and runs the static gates on them, so a rule that
breaks the next lint-tooling update normally shows up before that update
opens. The report is on the run's summary. One issue labelled
`dev-tooling-watch` follows the last verdict written: open, with a link to
that run, after `fail` or `error`, and closed after `pass` or `no-candidate`.
See [Dependency updates](dependency-updates.md#the-dev-tooling-watch).

## Which base a PR is compared against

BLUF: a gate that diffs a pull request compares it with the first parent of
the merge commit CI checks out, not with `pull_request.base.sha`.
`PrDiffBaseGate.test.ts` pins this.

- **Why.** CI checks out GitHub's test merge commit, whose parents are the
  base branch tip and the PR head. `pull_request.base.sha` can lag that tip,
  and a diff from it counts every commit merged to main since as the PR's own
  change. That is how a lockfile bump merged in #921 failed docs staleness
  on #923 until #923 was rebased.
- **Resolved once per workflow.** `.github/scripts/ci/pr-diff-base.sh` runs
  in `Detect changes`, which exports the result as `base_sha` to the Static
  checks gates, decoupling included, and to the PII denylist scan.
  `pr-body-check.yml` runs it again for its own gates.
- **Only on the PR's merge commit.** The script takes the first parent only
  when the checkout's second parent is the PR head. On any other checkout it
  warns and uses `pull_request.base.sha`.
- **Fails closed.** On a pull request with no full commit SHA to offer, it
  fails: a gate handed an empty base diffs nothing and passes. Off a pull
  request it outputs an empty base, and each gate keeps its own fallback.
- **Staged scans get it as `BASE_SHA`.** With it empty, the PII and
  plan-refs scans read the index instead, which is empty in CI, and pass.
  Each CI step that runs one sets it to the resolved base.
- **The memory gate** still checks out `pull_request.base.sha`.

## Static checks

BLUF: one job, `Static checks`, runs the lint and type steps plus short
repository gates — Scorecard npm pins, decoupling
and docs staleness — that used to be jobs of their own. Fewer jobs keep a
push inside the account's concurrent-job limit.

- **Background steps.** These gates are `background` steps that run beside
  the lint steps. The job's last step, `wait-all`, fails the job when any of
  them failed. It always runs, even after a lint step fails, so no gate's
  failure is lost.
- **Keep going after a failure.** A `Setup complete` step (`id: ready`) closes
  setup. Every foreground gate after it runs under
  `!cancelled() && steps.ready.outcome == 'success' && (<trigger>)` instead
  of the implicit `success()`. One failing gate therefore no longer skips the
  rest: a dependency bump that breaks ESLint still reports the type checks,
  audits and docs gates in the same run. When setup itself failed, the gates
  stay skipped rather than failing on an empty tree. A gate that consumes
  another step's output, such as Lychee or the mkdocs build, also requires
  that step's `outcome` to be `success`. `StaticChecksJob.test.ts` runs every
  gate's condition through the `if:` evaluator, so a gate added without the
  guard fails the suite.
- **Conditions.** Each step keeps the `if:` its old job had, joined with its
  own. The job has no `if:` of its own, because Scorecard npm pins runs on
  every run. The job waits for `Detect changes`, so Scorecard npm pins and
  docs staleness start a few seconds later than they did as separate jobs.
  `Validate` needs `Detect changes` too, so a failed change detection fails
  the merge rather than silently skipping them.
- **Gates that used to run only in the hook.** Biome, dead code, guideline
  coverage, test duplication, fixture PII, CodeRabbit filters and Jest scopes
  ran nowhere but the pre-commit hook, which a fresh clone does not install
  and `--no-verify` skips. They are foreground steps here now, each triggered
  at least as widely as what can break it; fixture PII and CodeRabbit filters
  are dependency-free and run on every run. The staged-PII guard runs in its
  own `PII denylist scan` job over the pull request's additions, diffed from
  the base in
  [Which base a PR is compared against](#which-base-a-pr-is-compared-against).
  Fork and Dependabot PRs get no `PII_DENYLIST_KEY`, so the job is skipped
  there, and a commit the maintainer pushes onto one is scanned only by the
  hook. The pre-commit hook keeps only fast, change-scoped and
  leak-preventing gates, and `HookGatesInCi.test.ts` fails if a gate left in
  the hook has no step in `pr.yml`. See [Pre-commit hook](pre-commit.md).
- **Baseline tamper guards.** The cycle and layer-direction ratchets trust
  the working-tree baseline, so a PR could add a violation and its baseline
  entry together. Their guard steps fetch the PR base baseline and fail when
  any entry was added; an absent base baseline allows the establishment PR,
  while an unresolvable base commit fails closed. Both run when the PR touches
  source or CI scripts.
  The layer matrix itself is documented in
  [Layer separation](../architecture/layers.md#import-direction-enforcement).
- **Compatibility versions.** `Compatibility versions are released or unreleased`
  runs on every PR, not only docs changes. It accepts the `unreleased` sentinel,
  a version with a `v<version>` tag, the version release-please proposed in
  `package.json`, and an untagged version already present on the base branch
  (the four grandfathered `10.1.0` notes). Any other number fails and tells the
  author to write `unreleased`. The release run repeats the check in `--strict`
  mode after the tag exists, so a sentinel cannot survive a release.

- **Docs dependency lock.** The docs build installs `requirements-docs.txt`
  with `pip install --require-hashes --only-binary=:all:`; the lock is
  generated from `requirements-docs.in`. Both files set `docs` and
  `ci_scripts`, so a lock or input change builds the docs and runs the policy
  suite. `DocsDependencyPins.test.ts` fails if a requirement loses its hash,
  the lock drifts from the input, or an active workflow step drops a flag.
- **No shared writes.** Background steps share the working tree with the
  foreground ones, so none may write a file another step reads. Scorecard
  scans a `git archive` copy in a temporary directory. Decoupling writes its
  git-ignored snapshots and a sibling `../base` worktree. Docs staleness
  only reads. `StaticChecksJob.test.ts` pins the background
  set, so adding a step there means repeating this check. Decoupling never
  shares a job with the build, whose guardrails hash `lib/`, or with the
  memory gate, which adds the same `../base` worktree.

## The bash 3.2 leg is optional

BLUF: `Gate scripts on bash 3.2 (macOS)` must pass when it runs, but a
scarce macOS runner never blocks a merge: when no runner ever picks the leg
up, `Validate` warns and passes.

- **Never ran.** A leg left in the queue until GitHub gives up is reported
  `abandoned` or `cancelled`. `Validate` then reads the run's job records,
  every attempt's, with `actions: read`. An attempt lists every job, re-run
  or carried over, so it holds one record of the leg. `Validate` excuses the
  leg only when that record ended `cancelled` with no runner and no steps.
  The excuse covers that leg alone.
- **Ran.** A leg that got a runner must pass: a failure, a timeout or a
  cancel after it started fails `Validate`, and `failure` is never excused.
  A re-run that gives the leg no runner does not clear an earlier attempt
  in which it ran and did not pass.
- **Fails closed.** A job list that cannot be read in full, or that holds no
  record of the leg for this attempt or more than one, fails `Validate`. The
  failure line then names the leg beside any other job that failed.

`MacosLegOptional.test.ts` runs the committed step against a stubbed `gh` to
pin all of this.

## Package & E2E factory

BLUF: one job, `Package & E2E factory`, runs four gates that used to be jobs
of their own — the build and dry-run publish, the consumer install, the E2E
factory tests and the memory regression gate. Fewer jobs keep a push inside
the account's concurrent-job limit.

- **Order.** The E2E factory tests are the only `background` step. They
  import `src/`, not `lib/`, so the build beside them cannot change what they
  test. The package chain runs in the foreground, in order: build,
  `npm pack --dry-run`, the `build-output` upload, then the consumer install.
  The consumer install packs the package, and `npm pack` runs `prepare`,
  which rebuilds `lib/`; beside the upload it would rewrite `lib/` while it
  is uploaded.
- **Memory runs alone.** A `wait-all` step follows the consumer install and
  fails the job if the E2E factory tests failed. The memory steps run after
  it, with nothing beside them, so the PR and its merge base are measured
  under the same load.
- **Conditions.** Each step keeps the `if:` its old job had, joined with its
  own. The job's `if:` is the OR of the four. Setup installs Node dependencies,
  not a browser.
- **Full history.** Checkout keeps `fetch-depth: 0`. With a shallow clone
  the memory gate cannot check out the merge base, reports "not measured"
  and passes.
- **Consumer install.** The smoke runs two scenarios, each under CJS and ESM,
  with and without `NODE_ENV=production`; the scenario is the program's first
  argument. Both replace `fetch` outright and never call the original, so a
  request they do not recognise fails closed and cannot reach a network.
  Before the first request, both entry points assert the packed package still
  exports `ScraperErrorTypes`, `TransactionTypes`, `TransactionStatuses` and
  `ScraperProgressTypes` with their exact member values. A missing or renamed
  public enum fails the gate before any scenario runs.
  - `leumi-503` uses native Leumi and a synthetic 503 response, so the expected
    failure is `prime HTTP 503`. The synthetic handler accepts only
    `https://hb2.bankleumi.co.il/H/Login.html`; a wrong host or path fails
    before the synthetic-request marker is printed.
  - `pepper-graphql` gives Pepper a synthetic warm token whose expiry is far
    in the future, so no login request is made. The packed library then has to
    resolve its registered queries and send them to the one expected GraphQL
    endpoint, with that token, and map the synthetic responses into a typed
    result. The stub answers like a GraphQL server: only the fields a query
    selects, so a query that drops one the mapping reads leaves it out of the
    response and the typed result shows it. The values are distinct, because the
    mapping falls back when a field is missing (the account number to the account
    id, a missing balance to 0, the date to the effective date, the currency to
    ILS) and identical values would hide that; the posted row's currency is
    therefore not ILS. Posted and pending transactions are checked field by
    field, and amounts are compared as numbers, so one served as a string fails.
    A query is rejected when it names no registered operation, uses syntax the
    stub does not understand (aliases, fragments), or sends an account-scoped
    query without the account id from the first response. Its variables must also
    line up the way a GraphQL server requires: each one the query uses is declared
    and each one it declares is used, and every variable the library sends for an
    account-scoped query is bound to the argument of the same name on the field
    that resolves it (`accounts.balance`, `accounts.oshTransactionsNew`), so a
    dropped, undeclared, crossed or relocated binding is caught. Anything rejected is
    counted and named by origin and path only. The smoke prints the operations it
    served, the unexpected-request count and its own verdict on the result; the
    gate requires all three, plus `"success":true`. This is the only scenario that
    fails when the query registry or the response mapping breaks in the packed
    artifact, because the 503 scenario fails before either runs.

  No request is sent to a bank. Each scenario's output is checked against that
  scenario's own expectations, so one scenario's output is never accepted as the
  other's, and the check requires the expected outcome rather than accepting any
  settled result. The install also runs an offline layout
  probe against the graph the packed package resolved: pino inside the range the
  packed manifest declares, the supported `thread-stream` major, the same
  shared-state offsets, and a live stream that still carries the private `kImpl`
  record that worker retirement writes into. A moved layout fails the install
  instead of surfacing as a hung or lossy log shutdown.

- **Time limits.** Each step keeps its old job's limit: 10 minutes for each
  build step, 15 for the E2E factory tests, 20 for the consumer install and
  30 for each memory step. The job limit is the longest chain,
  10 + 20 + 30 = 60 minutes. A timed-out job is cancelled, and `Validate`
  fails on `cancelled`.
- **First failure ends the job.** A failed build step skips the consumer
  install and memory; failed E2E factory tests skip memory. The job is red
  and `Validate` fails either way, and the skipped gates report on the re-run
  after the fix.

`PackageFactoryJob.test.ts` pins each step whole, the order, the job's
condition and limit, and that `Validate` needs the job.

## Link checking

BLUF: Lychee checks every link in `README.md` and `docs/**/*.md`, but it
checks links into this repository on `main` or the branch placeholder
against the files tracked in the checked-out commit, not against github.com.

The step runs in the [`Static checks`](#static-checks) job. On a pull
request it runs when the PR touches a Markdown file and checks the PR's
merge commit. On a manual
`workflow_dispatch` run, change detection has no base to compare with, so it
always runs and checks the selected branch. Files under `tasks/` are not
checked. Links are handled in four ways:

| Link                                                                                        | How it is checked                                                                                                                                                                         |
| ------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| A `blob/` or `tree/` link into this repository, on the branch placeholder or on `main`      | Mapped onto a `git archive` export of the checked-out commit; the path must be a tracked file or directory                                                                                |
| Any other `blob/` link on github.com, including this repository on another branch or commit | Mapped onto `raw.githubusercontent.com`, which answers 404 for a missing file                                                                                                             |
| A relative link                                                                             | Resolved against the files in the checkout                                                                                                                                                |
| Any other web link                                                                          | Fetched directly: at most 4 requests in flight per host, at least 200 ms apart. A timeout, 429 or 5xx answer is retried up to 3 times, waiting at least 2, 4 and 8 s; a 404 fails at once |

Why not just fetch github.com: under Lychee's burst of requests, github.com
intermittently answers `/blob/` pages with an HTML 503 page — no 429, no
`Retry-After` — while the REST API and `raw.githubusercontent.com` return 200
for the same file. Every one of the 194 errors across four attempts of one
failing run was such a 503, and 192 of them were links into this repository.
Accepting 503 would also hide a real outage. Checking the tracked tree is
faster and stricter: a link to a gitignored file such as `lib/index.mjs` now
fails, because the export holds tracked files only.

Limits worth knowing:

- Anchors (`#section`) and query strings on links into this repository are
  not validated.
- A link into this repository whose path contains a percent-encoded
  character is not mapped onto the export, so it cannot escape it with an
  encoded `../`. It is fetched from GitHub instead.
- A file marked `export-ignore` in `.gitattributes` is missing from the
  export, so links to it fail. No file is marked today.
- Symlinks are deleted from the export, so a link to or through a tracked
  symlink fails. This stops a symlink that points outside the export from
  passing a link GitHub cannot serve. No symlink is tracked today.
- A link to a directory in another repository must use `/tree/`, not `/blob/`.
  `raw.githubusercontent.com` has no directory listing and answers 404.
- Links to the published docs site and to npm package pages are excluded.
  The docs-site links are checked by `.github/scripts/ci/check-docs-links.sh`
  instead.

To reproduce locally, start from an empty `<dir>/lychee-tree` so stale files
cannot satisfy a link:

1. `rm -rf <dir>/lychee-tree && mkdir -p <dir>/lychee-tree`
2. `git archive HEAD | tar -xf - -C <dir>/lychee-tree`
3. `find <dir>/lychee-tree -type l -delete`
4. Run Lychee with the arguments from `pr.yml`, replacing
   `${{ runner.temp }}` with `<dir>`.

## Memory regression gate

BLUF: the gate compares this PR against its own merge base, not against a
fixed ceiling.

Peak memory depends on the runner's CPU count, kernel and Node build, so an
absolute megabyte limit drifts and eventually fails for reasons that have
nothing to do with the change under review. The gate instead measures
**both** sides in the same job on the same runner, which cancels the machine
out, and fails only when the PR's peak grows by more than `THRESHOLD_PCT`
(default 10%). Its steps run last in the
`Package & E2E factory` job, after every other step there has finished.

The gate runs when a PR touches source, dependencies, the test configuration or
the CI scripts themselves (`full_suite`, `deps`, `test_config`, `ci_scripts`).
A docs-only PR cannot move memory, so it is skipped rather than measured twice
to prove nothing.

| Knob              | Default       | Meaning                                     |
| ----------------- | ------------- | ------------------------------------------- |
| `MEMORY_WORKLOAD` | `test:memory` | The npm script that gets measured           |
| `MEMORY_SAMPLES`  | `3`           | Runs per side; the **lowest** is kept       |
| `THRESHOLD_PCT`   | `10`          | Growth above this percentage fails the gate |

Two details worth knowing when reading a result:

- **Peak resident set size**, read from `/usr/bin/time -v`, is the largest
  resident set reached by any _single_ process in the tree — the parent or any
  Jest worker — not the sum of the concurrent ones. That catches a process
  that grows, which is what a leak looks like, but not memory spent purely by
  running more workers side by side. `process.memoryUsage()` inside Node would
  miss the workers entirely.
- **The lowest sample wins.** Peak memory is noisy upward (GC timing, page
  cache pressure, a slow worker start) and never downward, so the minimum is
  the most stable estimate of what the code actually needs. On `ubuntu-24.04`
  the first sample runs about 30% above the rest on both sides — a cold-start
  effect that the minimum discards.

If either side cannot be measured, the gate reports "not measured" and
passes. A measurement that never happened must not masquerade as a 0 MB win,
and must never block a PR for a reason its author cannot act on.

Reproduce a comparison locally:

```bash
BASE_MB=512 HEAD_MB=600 THRESHOLD_PCT=10 \
GITHUB_STEP_SUMMARY=/dev/stdout bash .github/scripts/ci/memory-compare.sh
```

## Decoupling regression gate

BLUF: guardrails are ratchets. They may get stronger on any PR; they may
never get weaker.

The decoupling gate, a background step of the [`Static checks`](#static-checks)
job, measures the architecture of the PR **and** of its merge
base, using HEAD's copy of the measuring tool for both sides so a change to
the tool cannot masquerade as a change in the code. `measure.mjs` parses
TypeScript, so HEAD's dependencies are installed before it runs. The base
worktree needs no install of its own: it is only ever read by HEAD's tool.

Comparison is against the merge base rather than the committed
`snapshots/baseline.json`. That baseline is a rolling reference refreshed by
hand, so it drifts behind `main`; diffing against a stale one measures
everything merged since it was taken instead of what this PR did.

| Metric                | Kind      | Fails when                                                                                     |
| --------------------- | --------- | ---------------------------------------------------------------------------------------------- |
| Runtime import cycles | ratchet   | increases                                                                                      |
| `any` usages          | ratchet   | increases                                                                                      |
| ESLint canaries       | ratchet   | decreases beyond exact approved browser-only retirements, or an unapproved filename disappears |
| ESLint rules          | ratchet   | decreases                                                                                      |
| Avg runtime fan-out   | tolerance | grows more than `THRESHOLD_PCT` (default 10%)                                                  |
| Files, runtime edges  | context   | never — reported to explain the rows above                                                     |

The split is deliberate. A guardrail has no legitimate "slightly weaker"
state, so those four have no tolerance band at all: deleting a canary or an
ESLint rule fails the PR outright, which is the
[never-weaken-a-rule guideline](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/CLEAN_CODE.md)
made executable. Coupling is different — files and edges grow whenever a
feature lands, so only the _average_ fan-out is bounded, and only against a
generous band that catches new code being markedly more coupled than the code
already there.

Browser removal has an explicit, hash-pinned list of 18 retired canaries
in `scripts/decoupling-metrics/lib/canary-retirements.mjs`. Credit applies
only when the exact filename and SHA-256 existed in the base and are
absent from the head. Raw live counts and every credited filename are
shown in the summary. Removing any other canary fails even if a replacement
hides the count. Once a retired fixture is absent from the base, it
provides no further credit. Legacy snapshots without inventories retain
the strict count ratchet. Rules, numeric caps, cycles, `any` and fan-out
are not relaxed.

Exit codes distinguish two situations that must not be collapsed:

- **A snapshot is missing** (exit 0). The base tree could not be materialised —
  for instance on a PR that is not cleanly mergeable. Reported, never blocking.
- **A snapshot is present but unparseable** (exit 2). The measuring tool
  produced garbage; failing loudly is what stops a broken tool from silently
  disabling the gate.

The gate also appends the full cluster-level matrix from `diff.mjs` to the run
summary, so per-cluster LoC, cohesion and fan-out shifts are visible without
running anything locally.

Reproduce a comparison locally:

```bash
node scripts/decoupling-metrics/measure.mjs . head head.json
git worktree add ../base "$(git merge-base origin/main HEAD)"
node scripts/decoupling-metrics/measure.mjs ../base base base.json
BASE_SNAPSHOT=scripts/decoupling-metrics/snapshots/base.json \
HEAD_SNAPSHOT=scripts/decoupling-metrics/snapshots/head.json \
GITHUB_STEP_SUMMARY=/dev/stdout bash .github/scripts/ci/decoupling-compare.sh
```

## Coverage thresholds

| Metric     | Threshold | Source                     |
| ---------- | --------- | -------------------------- |
| Statements | ≥ 97%     | `jest.pipeline.config.cjs` |
| Branches   | ≥ 95%     | same                       |
| Functions  | ≥ 97%     | same                       |
| Lines      | ≥ 98%     | same                       |

A PR that drops any threshold fails `test:pipeline`. The post-Commit-1 numbers (v8.4.0) are **97.20% / 95.23% / 97.19% / 98.45%**.

In CI, only the build-pin leg of `Unit tests (Node …)` collects coverage and
enforces these thresholds. It is the leg matching `.nvmrc`, and it uploads
`coverage-report`. The other legs run the same suite with `--coverage=false`.
`SonarCloud Scan` downloads that artifact rather than running the suite again.
Changing `.nvmrc` sets the `deps` flag, so even a PR that changes nothing else
runs these legs and the support check. `.nvmrc` pins build tooling independently
of `engines.node`, which retains the consumer minimum. The package job derives
that exact minimum from the manifest, captures its Node binary, then restores
the build runtime. The packed CJS/ESM consumer smoke runs with the captured
binary and without devDependencies. Docker reads the same `.nvmrc` build pin.

## Where to find logs

| Where it ran                 | Log location                                                                        |
| ---------------------------- | ----------------------------------------------------------------------------------- |
| Local `npm run <script>`     | stdout                                                                              |
| Pre-commit hook              | `.pre-commit-output.log` at repo root (overwritten each run)                        |
| GitHub Actions (PR)          | The PR's "Checks" tab → workflow logs                                               |
| GitHub Actions (after merge) | The [`Main Pipeline`](main-pipeline.md) run → summary table names the failing stage |

## Forensic diagnostics artifacts

BLUF: CI diagnostics never leave the access-controlled private store.
`FORENSIC_TRACE=true` enables one per-run folder from
`TraceConfig.getRunFolder` containing `pipeline.log` and `network/*.json`.
There are no browser screenshots or DOM captures.
On a failed real-E2E job that whole folder uploads only to the
private OCI diagnostics store — nothing goes to a public GitHub artifact,
because HTTP payloads and logs can still contain sensitive data.

On failed real-E2E jobs, `.github/scripts/ci/upload-private-diagnostics.sh`
uploads the full run folder to the access-controlled OCI diagnostics store
when `OCI_DIAG_PAR_URL` is available. The step is best-effort and keeps
forked PRs green when the private upload secret is absent.

Object keys are laid out `<bank>/<run_id>-<run_attempt>/forensic-<bank>-<tag>.zip`,
so each CI run groups under its own `<run_id>-<run_attempt>` segment.

### Retention

BLUF: a one-time bucket **Lifecycle Policy** deletes diagnostics older than
**7 days** server-side; CI never deletes, because the PAR cannot.

OCI Pre-Authenticated Requests grant only `GET` (read) and `PUT`
(write/overwrite) — **no PAR access type can issue an HTTP `DELETE`**. The CI
job therefore only ever uploads; it cannot prune the bucket with
`OCI_DIAG_PAR_URL`. Retention is enforced outside the upload step:

- **Age — active.** A server-side **Object Lifecycle Policy** on the
  diagnostics bucket deletes objects 7 days after creation. Set once in the
  OCI Console (Bucket → _Lifecycle Policy Rules_ → _Create Rule_ → Action
  **Delete**, Target **Objects**, **7** days) or via
  `oci os object-lifecycle-policy put`. No CI code, no extra secret, runs
  daily server-side.
- **Count — keep newest 5 runs — deferred.** Count-based pruning needs a real
  `DeleteObject` call, which a PAR cannot make. It is deferred until an OCI
  API-key secret is added to CI; the prune would then list + delete via
  `oci os object`, grouping by the `<run_id>-<run_attempt>` key segment and
  keeping the 5 newest run tags.

## Historical v8.4 changes

The standalone browser-era balance phase and the three canaries named below
were subsequently retired. This is release history, not the current gate list.

- 3 new ESLint canaries for BALANCE-RESOLVE boundary enforcement: `balance-resolve-isolation`, `no-balance-in-scrape`, `balance-fetch-only-in-balance-resolve`.
- 12 new tests in `BalanceResolveActionsCoverage.test.ts` + `BalanceResolvePhase.test.ts` + `ScrapePostDetectionBranches.test.ts` pushing branch coverage from 94.59% → 95.23%.
- TypeDoc output relocated from `docs/` to `typedoc-build/` so `docs/` can host mkdocs sources.
