---
source-files:
  - osv-scanner.toml
  - .github/workflows/scorecard.yml
  - .github/workflows/workflow-security.yml
  - .github/scripts/ci/scorecard-npm-pins.sh
  - .github/scripts/ci/check-scorecard-npm-pins.mjs
  - scripts/filter-scorecard-sarif.mjs
  - scripts/npm-audit-watch.mjs
  - scripts/npm-audit/input.mjs
  - scripts/npm-audit/report.mjs
  - scripts/npm-audit/scan.mjs
  - scripts/npm-audit/issue.mjs
  - package.json
  - package-lock.json
  - .github/dependabot.yml
  - renovate.json
  - .nvmrc
  - release-please-config.json
  - .github/scripts/ci/is-bot-pr.cjs
  - .github/scripts/ci/compute-gate-booleans.sh
  - .github/scripts/ci/detect-changes.sh
  - docker/Dockerfile.ci-mirror
  - .github/workflows/pr-body-check.yml
  - src/Tests/Policy/DependabotSecurityGrouping.test.ts
  - src/Tests/Policy/RenovateLockfileMaintenancePolicy.test.ts
  - .github/scripts/ci/docs-staleness-bot-skip.cjs
  - src/Tests/Policy/DocsStalenessGate.test.ts
  - .github/workflows/pr.yml
---

# Code scanning: two scanners, one authority

> **Who this is for:** maintainers triaging GitHub **Security → Code scanning**
> alerts, who need to know which scanner to believe when they disagree.

This repository uploads SARIF from three tools: **CodeQL**, **zizmor**, and
**OpenSSF Scorecard**. For anything concerning GitHub Actions, **zizmor is the
authority and Scorecard is advisory**. This page explains why, and records the
four standing findings that should not be "fixed" the obvious way.

The package manifests, dependency update rules and runner image remain inputs
to supply-chain scanning for the HTTP-only pipeline. Retired browser-stack
checks and browser-install actions are not validation dependencies.
Removing the browser runtime does not relax vulnerability thresholds,
dependency license controls or the full-suite policy for critical updates.

The local real-bank CI mirror pins an Ubuntu 26.04 x64 base by digest and
reads Node from `.nvmrc`. This matches the OS family observed in hosted
real-bank jobs, not their kernel, installed runner tools or Azure egress.
The Node tarball is checked against a `SHASUMS256.txt` line pinned in the
Dockerfile before it is unpacked. A `.nvmrc` bump must replace that line,
copied from the new release once its `SHASUMS256.txt.asc` verifies against
the [Node release keys](https://github.com/nodejs/release-keys);
`src/Tests/Policy/CiMirrorNodeChecksum.test.ts` fails a pull request that
moves one without the other. CI never builds this image, so a Dockerfile
edit sets `ci_scripts` to run that suite.
Build it without sending `.env` or private captures in the context:
`tar -cf - .nvmrc package.json package-lock.json docker/Dockerfile.ci-mirror | docker build -f docker/Dockerfile.ci-mirror -t isbs-ci:latest -`.
Run one bank with `bash docker/run-banks.sh Beinleumi`. Its exit code and
summary use the container exit status, not historical pipeline log markers.
Its trace logs under `docker/logs/` are private to the caller: the runner
works under `umask 077` and closes that directory to mode 700, since `.env`
may switch PII redaction off for real-bank runs.
`bash docker/test-run-banks.sh` checks both outcomes and the private logs
offline using a Docker stub and the same Bash 4+ required by the runner.
When `.env` opts in with `FORENSIC_TRACE=true`, per-run diagnostics survive
container removal under `docker/logs/<Bank>.runs/` in a private host directory.

The root `license` fields in `package.json` and `package-lock.json` identify
this fork's own grant: `PolyForm-Noncommercial-1.0.0` (with a separate paid
commercial license option) starting with 10.0.0. The only root license file
listed in `package.json` `files` is `LICENSE`. The license fields do not
relicense third-party packages or relax the dependency-review license
allowlist, and unused runtime/dev packages (`lodash`, `@types/lodash`,
`fast-check`, `tmp`, `@types/tmp`, `@json2csv/plainjs`) have been removed from
the manifests. Non-root lockfile license entries and vulnerability thresholds
remain unchanged. See the
[project license](https://github.com/sergienko4/israeli-bank-scrapers/blob/main/README.md#license)
for the terms and commercial licensing details.

## Why zizmor decides

|                  | zizmor                                                                                            | Scorecard                        |
| ---------------- | ------------------------------------------------------------------------------------------------- | -------------------------------- |
| Scope            | purpose-built GitHub Actions auditor                                                              | whole-project supply-chain score |
| Runs             | PRs touching `.github/{workflows,actions,zizmor}/**` or `.github/dependabot.yml`, and every merge | weekly cron + on demand          |
| Blocking         | **yes** — `workflow-security.yml` fails on findings                                               | no, SARIF only                   |
| Understands `$/` | yes                                                                                               | **no**                           |

`workflow-security.yml` installs zizmor from a hash-pinned lock and fails the
job on findings.
That takes **two** invocations, which is worth understanding before editing the
workflow:

- `zizmor --format sarif … > zizmor.sarif` produces the file uploaded to code
  scanning. It **cannot** gate: zizmor documents that `--format sarif`
  disables its finding exit codes (11+), so this step returns 0 no matter what
  it finds. Verified against 1.30.0 on this tree — SARIF mode exited 0 while
  plain mode exited 12 on the same finding.
- `zizmor --format plain …`, after the upload, is the gate. Its exit code
  stands.

The job previously ran the SARIF invocation with `|| true`. Removing `|| true`
alone would have looked like a fix and changed nothing.

The version pin is deliberate too:

- **`>= 1.20.0`** — from that release, `unpinned-uses` requires hash-pinning on
  _every_ action by default, not only third-party ones.
- **`1.30.0`** — adds the `self-repository` audit, which is what validates our
  `$/` usage.

The pin lives in `.github/zizmor/requirements.txt`, compiled with hashes from
`requirements.in` and installed with
`pip install --require-hashes --only-binary=:all:`, so a substituted archive
fails the install instead of running. Dependabot's `pip` entry for
`/.github/zizmor` proposes the bumps. The workflow's `pull_request` paths
include `.github/zizmor/**`, so a bump runs the scan on the new version before
it can merge, instead of first failing on main; it also sets `ci_scripts`, so
the suite below runs too. To bump by hand, edit `requirements.in` and run
`pip-compile --generate-hashes --output-file=requirements.txt requirements.in`
inside `.github/zizmor/`.

The scan also reads `.github/dependabot.yml`, and the `pull_request` paths
include the file, so a Dependabot config edit meets zizmor's Dependabot audits
before it merges. The 7-day cooldown floor does not rest on them: 1.30.0's
`dependabot-cooldown` audit stops at the first entry that passes, so
`DependabotCooldown.test.ts` checks every entry (see
[Dependency updates](dependency-updates.md#cooldown)).

The `WSG-*` cases in `WorkflowSecurityGate.test.ts` pin all of this, because
every part can be removed by a well-meaning edit without anything else going
red — including the ones that live outside the `run:` block, like
`continue-on-error`, which GitHub Actions accepts at job level as well as step
level.

## Scorecard action pin

`ossf/scorecard-action` is pinned by full commit SHA. v2.6.0 (`23f22cd`)
currently publishes an OCI index whose `linux/amd64` manifest
(`sha256:7a62770a…`) is missing from `ghcr.io`. Every run therefore fails while
pulling the image, and code scanning reports a configuration error. The workflow
is temporarily on v2.5.0 (`fa7117d`), the last release whose image pulls.
Re-bump after upstream republishes the amd64 manifest; the pin gate reads this
value dynamically, so only the action line changes.

## Suppressing a zizmor finding

Because the gate has no `--min-severity` floor, _every_ finding blocks. Silence
one in the file it belongs to, with a reason, using the repository's existing
convention:

```yaml
on:
  # zizmor: ignore[dangerous-triggers] — no checkout of head code; see note above.
  pull_request_target:
```

Prefer this over raising a global threshold: the exemption stays next to the
code it excuses, and the next finding of the same class still blocks.

## npm installs: what Scorecard counts as pinned

Scorecard's `PinnedDependenciesID` reads every workflow `run:` block, shell
script and Dockerfile. It treats `npm install`, `npm i`, `npm install-test` and
`npm update` as unpinned downloads, **exact version or not** — `npm@11.11.0`
is still flagged. It accepts only two forms
([`shell_download_validate.go`][scorecard-npm]):

- `npm ci`, which installs what `package-lock.json` records and checks every
  tarball against its committed hash;
- a git URL (`github:`, `git+https:`, …) ending in `#<full commit hash>`.

Alerts #35 and #131 were both this rule; a comment in `release.yml` had
declared #35 closed on the strength of that exact pin. #35 was the publish job
upgrading npm for Trusted Publishing: the job now runs the latest Node 24
(`check-latest`, not whatever 24.x the runner has cached) — 24.5 and later
bundle npm 11.5.1+ — and fails closed on an older npm. #131 was the
consumer-install gate installing the packed tarball: it now installs the locked
production graph with `npm ci` and unpacks the tarball in place.

### The pull-request gate

The `npm commands are pinned as Scorecard reads them` step of the
`Static checks` job in `pr.yml` runs **the same engine** on every pull
request, so an unpinned npm command blocks the merge instead of surfacing as
an alert after the next scheduled scan. It does not re-implement Scorecard's
shell parser, so it sees exactly what the scan sees. The job checks out the
merge commit with no credentials, and the step runs
`.github/scripts/ci/scorecard-npm-pins.sh`, which:

1. takes the engine from `scorecard.yml`: reads the `ossf/scorecard-action`
   commit it pins (every mention outside a comment line must be a plain
   `uses:` line, and together they must name one full commit SHA), fetches
   that commit's `go.mod`, and runs the one tagged
   `github.com/ossf/scorecard/v5` release it requires — a `replace` or
   `exclude` of the module, a pseudo-version or anything but exactly one
   `require` stops it. It reads only a narrow form of `go.mod`: outside `//`
   comments, a quote (even on an unrelated line) or a parenthesis anywhere
   but a bare `verb (` or `)` line stops it too, since Go reads `"…"` as an
   escaped path and `replace(` as a block.
   The script names no version, so the gate always runs the scan's engine.
   That check reads lines, so it cannot tell a step from text inside a
   `run: |` block; `ScorecardNpmPinGate.test.ts` parses the workflow as YAML
   and requires the fetched commit to be the one its action step runs. The
   action runs that engine from an image it names by tag, not by digest; an
   upstream rebuild of that tag is beyond what the gate can check;
2. asks the Go module proxy, which never changes what it serves for a
   version, for the commit that release was tagged on, then downloads the
   release's CLI and its `multiple.intoto.jsonl` and, **before** unpacking
   it, verifies the asset's SLSA provenance with `gh attestation verify`:
   signed by the SLSA generator's `generator_generic_slsa3.yml` on a
   GitHub-hosted runner, building `ossf/scorecard` at that tag and that
   commit;
3. scans a one-line `npm install` canary and requires the verdict to fail, so
   a gate that has gone blind cannot pass;
4. scans `git archive HEAD` — tracked files only, minus the symlinks and empty
   files Scorecard's archive mode skips — with `--checks=Pinned-Dependencies`;
5. passes the JSON to `check-scorecard-npm-pins.mjs`, which fails on any
   `npmCommand` warning, on `Possibly incomplete results`, on an inconclusive
   score, on a summary that counts no npm commands, and on any output shape it
   does not recognise.

Run it locally with `bash .github/scripts/ci/scorecard-npm-pins.sh`. It needs
`curl`, `tar`, `git`, `node` and GitHub CLI (`gh`) 2.102.0 or newer, whose
`attestation verify` has `--source-digest` and matches `--source-ref` exactly
(2.68.0–2.101.0 ignore its case, GHSA-4mq3-hpgx-9cx8), runs on Linux or
macOS (amd64 or arm64), uses no token, and scans the committed `HEAD`, not
the working tree.
`ScorecardNpmPinGate.test.ts` pins the wiring: the step can block a merge,
cannot swallow its own failure, verifies the download's provenance with the
full policy before unpacking it, refuses an engine it cannot tie to a tagged
release, and runs the canary before the real scan.

**Bumping the engine.** Nothing to edit: when Dependabot moves
`ossf/scorecard-action` to a commit that requires another Scorecard release,
the gate runs that release in the same pull request. It still needs a person
when:

- the action moves to another engine major (`github.com/ossf/scorecard/v6`)
  — the gate fails with `does not require exactly one … release`; move
  `ENGINE_MODULE` in the script;
- Scorecard changes how it signs releases (another signer workflow or
  provenance type) — the gate fails with `failed provenance verification`;
  check the change upstream before moving `SIGNER_WORKFLOW` or
  `PROVENANCE_TYPE`;
- the new engine changes its JSON — `check-scorecard-npm-pins.mjs` fails
  closed on a shape it does not recognise; regenerate the fixtures under
  `src/Tests/Unit/Tools/Fixtures/ScorecardNpmPins/` from real output.

**What neither the gate nor the scan can see.** These limits belong to the
engine, so they apply to the scheduled scan too:

- **Steps on a shell Scorecard skips.** It parses a `run:` only when the
  step's `shell:` — or failing that, the job's `defaults.run.shell` — is a
  single word naming `bash`, `sh` or `mksh` (`/bin/bash` and `BASH` count).
  With arguments (`bash -e {0}`), `pwsh`, or no shell on a Windows runner or
  under a Windows-only `if:`, it skips the step without a word. It ignores workflow-level `defaults` and goes
  by the runner instead. `WorkflowShellPolicy.test.ts` keeps every workflow
  step scannable, and is deliberately stricter: a step or job shell must be
  exactly `bash` or `sh`, a workflow-level default must start with one, and a
  step with no shell needs a literal, non-Windows `runs-on` and an `if:` that
  does not mention Windows.
- **Composite actions.** Scorecard does not scan the `action.yml` files under
  `.github/actions/`, at any depth. The same test holds their steps to
  `bash`/`sh`, but review npm commands there by hand (today they use only
  `npm ci`, `npm run` and `npx`).
- **Parser errors Scorecard does not report.** A script it fails to parse
  without emitting `Possibly incomplete results` passes silently.
- **Commands assembled at runtime** (`eval`, variables).

## Python installs: what Scorecard counts as pinned

Scorecard applies `PinnedDependenciesID` to pip commands too. A
`pip install -r requirements-docs.txt` is unpinned unless every requirement
carries a hash. The docs lock is generated from `requirements-docs.in` and
installed with `pip install --require-hashes` in both `docs.yml` and `pr.yml`;
`DocsDependencyPins.test.ts` fails if a requirement loses its hash or either
workflow drops the flag. Regenerate the lock with `pip-compile --generate-hashes`;
the docs build is its integration check. The zizmor lock under
`.github/zizmor/` is installed the same way; see
[Why zizmor decides](#why-zizmor-decides).

## Standing finding 1: 28 Scorecard `PinnedDependenciesID` alerts — filtered from the SARIF

**Do not "fix" these by changing `uses:` syntax.**

Scorecard v2.4.4 does not understand GitHub's
[`$/` self-repository syntax][self-repo-blog] (shipped July 2026) and reports
each use as a third-party action lacking a hash pin. Every genuine third-party
action in this repository _is_ pinned to a 40-character SHA, and none of those
is flagged.

The alerts were caused by adopting the syntax, not by a regression:

| date                       | event                                 | alerts raised             |
| -------------------------- | ------------------------------------- | ------------------------- |
| 2026-08-17 / 08-24 / 08-31 | scans while still on `./`             | 0                         |
| 2026-09-01                 | `f8a48d1` (#548) migrates `./` → `$/` | —                         |
| 2026-09-07                 | first scan afterwards                 | **all 28, one timestamp** |

The flagged syntax is the _more_ secure one. Per zizmor's `self-repository`
audit, `$/` "is not subject to runtime filesystem state, meaning that it can't
load an action that was cloned at runtime in a previous step", and "is treated
as a form of pinning" by GitHub — which `./` is not.

No single _syntax_ satisfies both scanners at once:

| form               | GitHub            | zizmor                          | Scorecard          |
| ------------------ | ----------------- | ------------------------------- | ------------------ |
| `$/…` (current)    | treated as pinned | **required**                    | 28 false positives |
| `./…`              | not pinned        | `self-repository` finding, High | silent             |
| `owner/repo/…@sha` | pinned            | passes (no `self-repository`)   | silent             |

The `owner/repo/…@sha` row was verified empirically against zizmor 1.30.0
(exit 0, no `self-repository` finding), correcting an earlier claim here that
zizmor objected to it. It is still rejected on other grounds: it hard-codes
`sergienko4`, so it breaks on forks (the reason `$/` was adopted), and pinning
a self-reference by SHA means every edit to a composite action needs the pin
bumped at every call site. Reverting `$/` therefore buys a quiet scanner for a
real regression, whichever alternative form is chosen.

**What we do instead — satisfy both scanners without touching `$/`.** The
false positives only exist in the SARIF that `scorecard.yml` uploads to code
scanning; `publish_results` (the public scorecard.dev score) is a separate
channel. So the workflow runs
[`scripts/filter-scorecard-sarif.mjs`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/scripts/filter-scorecard-sarif.mjs)
between `ossf/scorecard-action` and `github/codeql-action/upload-sarif`. It
drops only the `PinnedDependenciesID` results whose flagged source line is a
`uses: $/…` self-repository reference. A genuinely unpinned third-party action
never matches `$/`, so it survives the filter and is still reported — the
security property is preserved. zizmor stays green because `$/` is untouched,
and code scanning stays clean because the false positives never arrive.

The filter runs in its own `analysis` job, never in the `scorecard` job.
With `publish_results: true`, the scorecard.dev API rejects any run whose
Scorecard job holds a step other than an
[approved `uses:` action][scorecard-restrictions]. The first version of this
filter ran as a `run:` step inside the Scorecard job and failed every scheduled
scan from 2026-09-14 on. No SARIF reached code scanning, so alert 63 stayed open
on advisories that `main` had already fixed. `scorecard` now only produces the
SARIF and hands it over as an artifact. `analysis` downloads it, filters
it and uploads it. The downloaded copy belongs to the runner user, while the
original is written as root by the Scorecard container and cannot be
rewritten in place.

The upload job keeps the key `analysis` on purpose.
`github/codeql-action/upload-sarif` files every
upload under `<workflow path>:<job key>`, and the existing Scorecard alerts
belong to `.github/workflows/scorecard.yml:analysis`. An upload under a new key
starts a new configuration. The old one goes stale, and its alerts stay open
until it is [deleted by hand][stale-config]. For the same reason,
`codeql.yml` and `workflow-security.yml` — both called via `workflow_call` from
`main-pipeline.yml` as well as directly on pull requests — pin
`CODEQL_ACTION_ANALYSIS_KEY` in job `env:` alongside `category`, so
`workflow_call` runs do not register a second
`.github/workflows/main-pipeline.yml:<job>` configuration.

### Retired review-agent analysis

The legacy in-repo reviewer had a scoped CodeQL analysis with the category
`.github/workflows/codeql.yml:analyze-review-agent`. The cleanup removed the
job and its config and deleted the 116 historical analyses, so `main` no longer
advertises the stale configuration. The required `CodeQL Security Scan` remains
the main `analyze` job; no ruleset references the retired category.

The wiring and the surgical scope are pinned by tests in
`WorkflowSecurityGate.test.ts`. `SCF-*` assert the filter runs in
`analysis` after the download and before the upload, and that `scorecard`
never uploads the unfiltered SARIF. `SCI-1` asserts the upload keeps the
`scorecard.yml:analysis` key. `SCP-*` assert `scorecard` keeps to the
approved actions and is the only holder of `id-token: write`, the workflow
root included, and that the root grants no write permission at all. `FSS-*` in
`FilterScorecardSarif.test.ts` assert a real unpinned third-party action is
kept while `$/` hits are dropped.

**Action:** the 28 open alerts clear as _fixed_ on the next Scorecard run on
`main` after this ships (the filtered SARIF no longer references those lines).
Trigger one on demand with `gh workflow run scorecard.yml`. Re-evaluate — and
remove the filter — if Scorecard adds `$/` support: upstream tracking issue
[ossf/scorecard#5191][scorecard-5191] is still open.

## Retired finding: browser archive extraction

The former adm-zip advisory arrived through the browser dependency tree.
That tree, its installer and its obsolete root override are removed;
adm-zip is absent from the current lockfile. This does not patch consumers
still using an older release.

## npm advisory monitoring: visibility even without a fix

**The weekly Scorecard workflow also reports npm advisories in one bot-owned
issue.** This independent job audits the committed lockfile twice: all
dependencies, then production dependencies. It installs no packages, executes
no lifecycle scripts and receives no bank secrets. Scorecard publication and
the existing `analysis` SARIF configuration stay separate.

npm counts affected **package entries**, including inherited vulnerabilities;
the report deduplicates **advisories** by canonical GHSA URL. For example, the
current `eslint-plugin-check-file` → `micromatch` → `braces` chain means three
high affected-package entries but one development-only advisory. The separate
production scan determines scope; development-only means absent from that
scan, not proof that tooling cannot be exploited.

The direct runtime parsers, `parse5` and `@babel/parser`, are included in the
production dependency graph. Moving a parser from development to runtime can
change advisory scope even when its locked version stays the same.

Scheduled scans update the marked issue created by `github-actions[bot]`.
Repeated scans replace its body without comments or duplicate issues.
A verified clean scan closes that issue; recurrence reopens it. Human-created
issues remain untouched. Ownership ambiguity, more than 1,000 bot-authored
issue/PR entries, unsupported audit schemas, inconsistent results and GitHub
request failures fail explicitly. A failed scan keeps the previous report and
writes a failure summary; it never closes an issue or reports clean. Audit
processes have a two-minute timeout and an 8-MiB output limit each.

Manual runs on the default branch report to the workflow summary without
changing issues by default:

```bash
gh workflow run scorecard.yml -f audit_dry_run=true
```

Set `audit_dry_run=false` to publish a manually requested rescan. Feature-branch
dispatches skip the npm reporting job. A local dry run needs only Node/npm and
the committed manifests, not `node_modules` or a GitHub token:

```bash
node scripts/npm-audit-watch.mjs --out /tmp/npm-audit.md
```

Findings are a successful **monitoring** result; npm's exit status is checked at
the subprocess boundary, allowing status 1 only with a valid, nonempty audit.
Command, JSON and schema errors fail the job. Read the summary and issue, not
just a green workflow badge.
The report describes the latest successful scan; its issue includes the source
commit and workflow run. Reports exceeding the issue-body budget fail instead
of silently dropping advisories.

**Monitoring does not remove vulnerabilities.** Dependabot continues to open
fixable security updates, and Renovate maintains the lockfile. npm's
`fixAvailable` describes the remediation npm offers for the locked graph; it
does not prove an upstream patched release exists or is safe. Accepted risks
in `osv-scanner.toml` affect Scorecard only: this report keeps those advisories
visible. When npm offers no fix, the warning persists until a reviewed upgrade
or tooling replacement removes the affected dependency.

## Standing finding 3: braces — accepted risk, no fix exists

[`GHSA-vfj7-8cjw-p6xm`][braces-advisory] — deeply nested brace patterns
exhaust the stack (uncontrolled recursion, denial of service). CWE-674, high —
CVSS v3.1 7.5, v4.0 8.7 — affecting `<=3.0.3`.

**The latest published braces is 3.0.3 — inside the affected range.** There is
no version to upgrade to and nothing for an `overrides` entry to point at.

We never import braces. It is a dev-only dependency, reached through exactly
one chain: `eslint-plugin-check-file` → `micromatch` → `braces`.

| call site                                   | pattern source                       | matched against | runtime |
| ------------------------------------------- | ------------------------------------ | --------------- | ------- |
| `check-file/filename-naming-convention`     | literal globs in `eslint.config.mjs` | repo file paths | no      |
| `check-file/folder-naming-convention`       | literal globs in `eslint.config.mjs` | repo dir paths  | no      |
| `check-file/folder-match-with-fex`          | literal globs in `eslint.config.mjs` | repo file paths | no      |
| plugin naming presets (`PASCAL_CASE`, etc.) | constants inside the plugin          | path segments   | no      |

Residual risk is negligible for three independent reasons:

1. The only patterns that reach braces are written by maintainers, such as
   `'src/**/*.{ts,tsx}'`. Nothing user-supplied or network-supplied is ever
   expanded.
2. The worst outcome is a crashed lint run on a developer machine or in CI —
   no data exposure and no persistent effect.
3. braces is not in `lib/`, not in the published tarball, and not in any
   runtime dependency, so consumers of the package never install it.

**Action:** accepted, and suppressed for Scorecard in the root
`osv-scanner.toml` with `ignoreUntil = 2027-04-03`, so the ignore expires and
forces a fresh look. Re-evaluate sooner if braces publishes above 3.0.3 or
`eslint-plugin-check-file` drops micromatch. After the file lands on `main`,
run `gh workflow run scorecard.yml` to clear the alert.

[`GHSA-gcqx-w48m-w2h4`][deepmerge-advisory] — `deepmerge` `<=4.3.1` prototype
poisoning in `mergeObject()` (low, `CVE-2026-93753`) has no upstream fix
(latest published release is `4.3.1`) and is reached only at test time via
`jest` → `@jest/core` → `jest-config` merging the repository's own Jest
configuration. Because no upstream patch exists yet, its alert is kept open to
trace until `deepmerge` publishes a fix or `jest-config` drops it, while
`minimatch` (`GHSA-g3hv-75wg-m249`, `GHSA-cf2h-pxjq-68xw`,
`GHSA-hqmv-qgp3-jx75` and `GHSA-c859-jr93-m5j4`) and `glob`
(`GHSA-3g3m-2fjr-6pw4`) are resolved to patched releases (`^11.0.8` and
`$glob`) via `package.json` `overrides` (`scripts/run-typedoc.mjs` shims
`Minimatch.prototype.matchOne` for `typedoc` so `npm run docs` runs under the
locked `minimatch@11`).

## Standing finding 4: dev-scoped transitive alerts were auto-dismissed

**A fixable transitive advisory stayed open for weeks because GitHub's
auto-triage dismissed its Dependabot alert, and an open alert is the only thing
that makes Dependabot target an npm transitive.** The obvious fix — hand-editing
`package-lock.json` — clears today's alert and leaves the gap for the next one.

[`GHSA-jggr-w7fw-pc2j`][fast-copy-advisory] — fast-copy recurses without a
depth limit and exhausts the stack on deeply nested values. CWE-674, medium —
CVSS v4.0 6.3 — fixed in 4.1.0. The lockfile held 4.0.3, reached through one
dev-only chain: `pino-pretty` (a root `devDependency`) → `fast-copy`.

The cause chain:

1. The repository-level preset rule "Dismiss low impact issues for
   development-scoped dependencies" was enabled.
2. Dependabot alert 52 (fast-copy, scope `development`, transitive) was set to
   `auto_dismissed`.
3. A dismissed alert gets no Dependabot security pull request.
4. Version updates target direct dependencies only. None of them re-resolved
   fast-copy, so the lockfile stayed at 4.0.3.
5. Scorecard's OSV scan reads the lockfile on `main`, so code-scanning alert 63
   kept listing the advisory.

| Dependabot path  | targets an npm transitive?                                   | runs when                                   |
| ---------------- | ------------------------------------------------------------ | ------------------------------------------- |
| version updates  | **no** — direct only; npm has no `dependency-type: indirect` | the weekly schedule in `dependabot.yml`     |
| security updates | yes — a lockfile-only bump to the first patched version      | an alert is **open** and a fix is published |

**Action:** disable that preset rule and leave it off (Settings → Advanced
Security → Dependabot rules). The `npm-security` group in `.github/dependabot.yml` puts
every npm security update into one pull request. That pull request still needs
code-owner approval, like any other. The group uses the pattern `'*'`, so one
bump that fails CI holds back the rest. To unblock it, open a separate pull
request that bumps the failing package. Once that merges, Dependabot rebases
the group without it ([GitHub's recovery steps][grouped-security-errors]). Do
not narrow the group instead.
`src/Tests/Policy/DependabotSecurityGrouping.test.ts`
fails if the group is removed, renamed, or narrowed (`exclude-patterns`,
`dependency-type`, `update-types`). It also fails if another npm group is
scoped to anything but version updates. Only a missing `applies-to` defaults
to version updates; a key with an empty value fails. The version groups, and
why lint tooling has one of its own, are in
[Dependency updates](dependency-updates.md).

Turning the rule off is not documented to reopen alerts it already dismissed.
If alert 52 still reads `auto_dismissed`, reopen it (Security → Dependabot →
the alert → Reopen) so Dependabot can raise the pull request. Reopen only an
alert that has a patched version; without one there is nothing to bump.

**HTTP runtime.** Production dependency updates retain full-suite routing.
There is no browser-stack group, protocol gate or weekly browser watch.

**Limit:** Dependabot never targets a transitive that has no open alert. It
moves only when a direct-dependency bump happens to re-resolve it. A second
lane covers the rest: [Renovate lockfile maintenance][renovate-lfm], configured
in `renovate.json` with every other update type disabled, so it never
competes with Dependabot. The first `packageRules` entry disables every
package by name (`"*"`), so an update type Renovate adds later stays off too.
Lockfile maintenance has no package name, so that rule never matches it.

- Once a week (Friday, 00:00–05:59 Asia/Jerusalem) it regenerates the whole
  `package-lock.json` within the ranges in `package.json`. It opens at most one
  pull request, `chore(deps): lock file maintenance`, and only when the
  lockfile changes.
- `minimumReleaseAge: "3 days"` is not a guaranteed cooldown here. Renovate's
  [minimum release age guide][renovate-mra] lists lockfile maintenance as
  unsupported, because npm, not Renovate, picks the new versions. For npm,
  Renovate passes a `--before` cutoff three days back. If npm fails with
  `ETARGET`, for example because a locked package is newer than the cutoff,
  Renovate retries without `--before` and logs a warning. A version published
  in the last three days can therefore still land in the pull request.
- Friday only keeps this run apart from Dependabot's Monday run. It does not
  guarantee any package age. No automerge, code-owner review, the full unit
  and mocked E2E run, and keeping bank secrets out limit what a fresh release
  can reach before a human approves it. None of them enforces an age.
- `constraints.npm` pins the npm bundled with the build runtime in `.nvmrc`
  for reproducible lockfile maintenance. The Renovate policy regression
  checks pin that Node/npm pair; both consume lockfile format 3.
  The build pin is independent of the published consumer
  minimum, so 9.0.0 raised `engines.node` to `>= 24.11.0` without touching
  `constraints.npm` or `.nvmrc`: the package job derives that minimum from `engines.node` and
  runs packed CJS/ESM consumers with its exact Node binary. Docker also reads
  `.nvmrc`, rather than maintaining another build-runtime pin. The detector
  flags a `.nvmrc` change as `deps`, so a Node bump on its own still runs
  the unit legs and `lint:node-support` (CoverageLegGate CLG-5).
- Dependabot security pull requests take precedence. When one merges first and
  the lockfiles conflict, Renovate regenerates its branch on its next run
  (`rebaseWhen` defaults to rebasing a conflicted branch).
- The pull request is authored by `renovate[bot]`. `is-bot-pr.cjs` exempts it
  from the PR-body gates and the docs-staleness check, and
  `compute-gate-booleans.sh` keeps it off the
  real-bank gates, so bank secrets never reach freshly installed package code.
  The unit and mocked E2E suites still run (`deps` covers the lockfile).
- It is never auto-merged: it needs code-owner approval like any other pull
  request. `chore` is a hidden changelog type in `release-please-config.json`.
- The [Renovate app][renovate-app] must run this repository in Interactive
  mode; in Silent mode it opens no pull requests.

To roll back: switch the app to Silent (or uninstall it), close the open pull
request and delete its `renovate/lock-file-maintenance` branch, then revert the
commit that added `renovate.json`. Confirm no onboarding pull request appears.

`src/Tests/Policy/RenovateLockfileMaintenancePolicy.test.ts`
fails if `renovate.json` enables another update type, if `packageRules`
drifts from the exact catch-all and update-type pair, if the cooldown or the
schedule is dropped, if automerge is turned on, or if either bot exemption
drifts. It also pins the wiring in `pr.yml`. The workflow must run on every
pull request to `main`, with no path filter. The detector must flag
`package-lock.json` as `deps`, and the `changes` job must export that flag.
The `changes` job and its detector and gate steps must carry no `if:` or
`continue-on-error:`. The gate step must receive the PR author.
`real_gates_enabled` must reach `validate`. The unit, mocked E2E and
`package-factory` jobs must run whenever `deps` is set. All three jobs must need only `changes`. Inside `package-factory`, the factory E2E step keeps its own `deps` term
(PackageFactoryJob PFJ-4). Conditions
are compared after unwrapping `${{ }}` and every layer of outer parentheses.
In `pr-body-check.yml`, the job also runs `npm run lint:plan-refs` after
`check-breaking-note.mjs`, so an added line that cites a local planning ID
fails the same job — see the [CI gate matrix](ci.md#gate-matrix). A newer push
or body edit of the same pull request cancels the run it supersedes, so the
check reports the latest body
(WorkflowConcurrencyGate pins the key). Each gate is found by its step id
(`section-check`, `stage-body`). It must require `is-bot-pr.cjs` once, at the
top level, and return on `isBotPr(pr)` before it fails the check or stages
the body. Before
the guard, each gate declares exactly its own `const` bindings, none missing,
repeated or extra, each with its exact initializer: `fs` from
`require('node:fs')` (`stage-body` only), `isBotPr` from the workspace
`is-bot-pr.cjs` require, and `pr` from `context.payload.pull_request`. For a
bot pull request, the guard only calls `core.info` (in `stage-body`, then
exactly `core.setOutput('skip', 'true')`), then a bare `return`. The
`core.setOutput` calls are pinned too: `section-check` sets none, and
`stage-body` sets `skip` to `true` only inside the guard and to `false` once,
at the top level, after staging the body. The statements after the
`stage-body` guard are pinned verbatim (stage `pr.body || ''`, then set
`skip` to `false`), so the staged body cannot be blanked or the skip flipped
back. Neither gate step, nor the `body-check` job, may set `if:` or
`continue-on-error:`. The cited-path check is found by its exact `run`
command. It must appear once, run only when `skip` is not `true`, and set no
`continue-on-error:`. This is an exact syntactic check of the inline script,
not a semantic proof. It does not defend against deliberate obfuscation,
which code-owner review covers. The test also checks that there
is exactly one `chore` changelog section and that it stays hidden, so
lockfile commits stay out of release notes. `pr.yml`
changes too often to bind to this page, so the test guards it instead. When
the pre-commit quality gates run, the docs-staleness hook flags this page if a
bound file changes. The docs staleness step of the `Static checks` job in
`pr.yml` runs the same check
on every pull request that `is-bot-pr.cjs` does not exempt. It diffs from the
merge commit's first parent, which `Detect changes` resolves, so a bound file
changed on main after the pull request opened is not counted as its change.
Bot pull requests
are exempt through that predicate: Dependabot action bumps and release-please
version bumps routinely touch bound files, and a bot cannot update this page.
The predicate also exempts any same-repository branch named `dependabot/…` or
`release-please--…`, so a person with write access can exempt a hand-written
pull request by naming its branch that way. Two controls narrow the gap. The
pre-commit hook runs on a human commit pushed to a bot branch only when that
commit stages source code; it skips commits that touch only `.github/`,
`.husky/`, Markdown, JSON or YAML files, which covers most files bound to this
page. The guard tests still run on bot pull requests that touch CI scripts or
dependencies.
The compatibility tooling is part of `ci_scripts` for the same reason:
`build-compatibility.mjs`, `upgrade-notes.mjs`, `stamp-compatibility.mjs` and
`check-compatibility-versions.mjs` sit outside `src/`, so a script-only edit
would otherwise skip the unit suite that proves it. The compatibility version
gate is not exempt for bot pull requests: a release PR is checked against the
version release-please wrote to its own `package.json`, not against a manually
maintained list.
Two gaps remain, and each needs a person to update the page: a bot bump that
changes behaviour this page describes, such as a `scorecard-action` bump
whose engine fixes a finding recorded below, and a human commit on a bot
branch that touches only non-code bound files. The npm-pin gate needs no such
update: it follows the action's engine on its own. The job decides the exemption in a plain `node` step that runs
`docs-staleness-bot-skip.cjs`. It does not use `actions/github-script`, which
would hand the job's token to code loaded from the pull request's checkout. The
script reads the event payload and fails the job if the payload carries no pull
request, rather than skipping the scan.
`DocsStalenessGate.test.ts` pins the job's wiring. It pins each of the job's
three steps whole, the checkout action to any full commit SHA, and pins the
bot script's code and the `validate` aggregator step line for line, including
the check of every attempt's job records that excuses a bash 3.2 leg only when
this attempt gave it no runner and every attempt that did shows it passed. It
also runs that step over sample `needs` results, except on Windows, which has
no POSIX `bash`. It requires the workflow's strict `bash` shell with no job `defaults:` or step
`shell:` override, so a decoy step, an early `exit 0` or a lax shell cannot
quietly turn the gate off. It fixes the job's own fields, which keeps it on a
GitHub-hosted `ubuntu-latest` runner with no `container:` or `services:`. It
limits the `env:` keys the workflow and the job declare to a fixed allowlist,
so a preload declared there, such as `BASH_ENV` or `NODE_OPTIONS`, cannot run
code ahead of the pinned steps.

Verify after a change:

```bash
gh api repos/sergienko4/israeli-bank-scrapers/dependabot/alerts/52 --jq .state
gh pr list --author app/dependabot --search fast-copy --state all
npm ls fast-copy
gh workflow run scorecard.yml
gh run list --workflow scorecard.yml --limit 1 # copy the new run's id
gh run watch <run-id> --exit-status
gh api repos/sergienko4/israeli-bank-scrapers/code-scanning/alerts/63 --jq .state
```

The Dependabot alert should be `open` with a Dependabot pull request listed,
or `fixed` once that pull request merges. `npm ls` should show 4.1.0 or later.
Read alert 63 only after the Scorecard run finishes — SARIF processing can lag
a few minutes more — and expect `fixed`.

## Triage checklist

1. **zizmor finding?** Real. It blocks; fix it, or suppress it in-file with a
   reason (above). The failing job's plain-text log is the readable "why" —
   zizmor's `low` findings map to SARIF `level: note`, which the Security →
   Code scanning default view de-emphasises. Note also that the scan runs
   offline (no token is mapped in), so zizmor's online-only audits, such as
   `known-vulnerable-actions`, are skipped.
2. **CodeQL finding?** Real until proven otherwise.
3. **Scorecard `PinnedDependenciesID` on a `$/` line?** Standing finding 1 —
   should no longer reach you: `scripts/filter-scorecard-sarif.mjs` strips it
   from the SARIF before upload. If one appears anyway, the filter is broken
   (its line no longer matched `uses: $/…`, or the step was reordered after the
   upload) — fix the filter, do not dismiss the alert.
4. **Scorecard `PinnedDependenciesID` on an `npm` line?** Real. Replace the
   command with `npm ci` from a lockfile (see "npm installs" above) — an exact
   version does not clear it. The Scorecard npm-pin pull-request gate runs
   the same engine and should have caught it first; if it did not, check
   whether the engine pins have drifted, or the line sits in one of the blind
   spots listed under "The pull-request gate".
5. **Scorecard `VulnerabilitiesID`?** Check the named GHSAs against the current
   lockfile first; the check is a weekly snapshot and is often already fixed —
   an earlier snapshot of alert 63 named two browserslist advisories that
   `9ebcbc7` had already closed. It is one aggregate alert over all the OSV
   findings it lists, so it clears only when every one of them does. If a GHSA
   still reproduces against the lockfile but no Dependabot pull request exists,
   open the matching Dependabot alert: `auto_dismissed` means an auto-triage
   rule closed it, as happened with fast-copy
   [`GHSA-jggr-w7fw-pc2j`][fast-copy-advisory] (standing finding 4). braces is
   suppressed through `osv-scanner.toml` (standing finding 3). Any new entry
   there needs a matching standing finding on this page, a `reason`, and an
   `ignoreUntil` date. Note that the alert has never listed adm-zip, whose
   advisory bounds the range with `last_affected: 0.6.0` rather than a `fixed`
   version; the lockfile now holds 0.6.1, outside that range. If it is ever
   raised, check that the override still holds, which adm-zip entries the lock
   carries, whether the advisory range widened, and how the scanner reads
   `last_affected` (standing finding 2).
6. Need a fresh Scorecard result now? `gh workflow run scorecard.yml`. The
   weekly cadence alone meant a dependency fixed on a Tuesday stayed reported
   until the following Monday.
7. **Scorecard run failed?** Every alert it owns freezes at the last
   successful snapshot until a run succeeds again. Read the log first. A
   `workflow verification failed` warning means the `scorecard` job holds a
   step the scorecard.dev API does not accept (`SCP-1` should have caught it).
8. **Retiring an `overrides` entry?** An entry is worth keeping only while it
   changes what npm installs. Remove it, then check three things:
   `npm install --package-lock-only` leaves `package-lock.json` byte-identical;
   a resolve from scratch, without the lockfile, still picks a patched version
   for every copy; and `npm audit` reports nothing for the package. If all
   three hold, the entry goes. The `@babel/core` entry, added in #392 for
   Dependabot alert 32, passed all three: Jest and istanbul-lib-instrument ask
   for `^7.23.9` or later, and the single copy in the lock is 7.29.7. The former
   adm-zip override was retired with its browser dependency tree.

[self-repo-blog]: https://github.blog/changelog/2026-07-30-reference-same-repository-actions-with-self-repository-syntax/
[scorecard-5191]: https://github.com/ossf/scorecard/issues/5191
[scorecard-npm]: https://github.com/ossf/scorecard/blob/main/checks/raw/shell_download_validate.go
[scorecard-restrictions]: https://github.com/ossf/scorecard-action#workflow-restrictions
[stale-config]: https://docs.github.com/en/code-security/how-tos/manage-security-alerts/manage-code-scanning-alerts/resolve-alerts#removing-stale-configurations-and-alerts-from-a-branch
[adm-zip-advisory]: https://github.com/advisories/GHSA-vwc7-r8mq-g2x9
[braces-advisory]: https://github.com/advisories/GHSA-vfj7-8cjw-p6xm
[deepmerge-advisory]: https://github.com/advisories/GHSA-gcqx-w48m-w2h4
[fast-copy-advisory]: https://github.com/advisories/GHSA-jggr-w7fw-pc2j
[grouped-security-errors]: https://docs.github.com/en/code-security/reference/supply-chain-security/troubleshoot-dependabot/dependabot-errors#failed-to-update-dependency-in-grouped-pull-request
[renovate-lfm]: https://docs.renovatebot.com/configuration-options/#lockfilemaintenance
[renovate-mra]: https://docs.renovatebot.com/key-concepts/minimum-release-age/
[renovate-app]: https://github.com/apps/renovate
