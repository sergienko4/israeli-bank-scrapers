---
source-files:
  - .github/workflows/stale.yml
  - .github/workflows/issue-intake.yml
  - .github/ISSUE_TEMPLATE/bug_report.yml
  - .github/ISSUE_TEMPLATE/feature_request.yml
  - .github/ISSUE_TEMPLATE/config.yml
  - scripts/issue-intake.mjs
  - src/Tests/Policy/IssueIntakeWiring.test.ts
  - src/Tests/Policy/NoResponseIssueGate.test.ts
---

# Issue triage automation

> **Who this is for:** maintainers triaging incoming issues, and reporters
> wondering why an issue was closed automatically.

The repository runs an intake validator for structured issue forms, plus two
independent staleness lanes. The validator lives in
[`.github/workflows/issue-intake.yml`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/.github/workflows/issue-intake.yml)
and [`scripts/issue-intake.mjs`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/scripts/issue-intake.mjs);
both lanes live in
[`.github/workflows/stale.yml`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/.github/workflows/stale.yml).
They exist for different reasons and must not be confused.

| Mechanism                                     | Scope              | Trigger                    | Timing                             | Outcome                                                                                                  |
| --------------------------------------------- | ------------------ | -------------------------- | ---------------------------------- | -------------------------------------------------------------------------------------------------------- |
| **Intake validation** (`issue-intake.yml`)    | issues only        | opened, edited or reopened | immediately                        | missing fields → guidance comment + `needs-info`; complete edit → comment resolved, `needs-info` removed |
| **General inactivity** (`stale` job)          | issues **and** PRs | no activity at all         | 60 days → `Stale`, 14 more → close | closed `not_planned`                                                                                     |
| **Awaiting the reporter** (`no-response` job) | issues only        | `needs-info` is applied    | 7 days of silence → close          | closed `not_planned`, labelled `closed-no-response`                                                      |

`needs: stale` orders the two jobs inside a run, and a `stale-issues`
concurrency group stops two runs overlapping — a manual dispatch landing on top
of the nightly cron would otherwise have both lanes acting on the same issue
and double-spending the API rate limit.

The lanes stay disjoint by arithmetic rather than by exemption: both measure
from `updated_at`, and seven days elapses before sixty, so an issue carrying
`needs-info` is always closed by the fast lane first. The general lane is
deliberately _not_ made to skip `needs-info`, because that would remove the
only backstop if the fast lane ever stopped firing.

## Issue intake validation

The GitHub issue forms and `blank_issues_enabled: false` enforce required
fields in the web UI, but issues created through the API bypass the forms. The
intake workflow closes that gap on every `opened`, `edited` and `reopened`
issue event:

- It re-reads the current issue body and labels from the GitHub API on every
  event instead of trusting the event snapshot, so a stale label list cannot
  leave `needs-info` behind or skip a newer edit.
- It expects the `###` headings rendered by the matching form. Bug reports
  need Institution or area, Library version, Node.js version and OS, Account
  type, What happened?, Steps to reproduce, Relevant trace logs, and a checked
  Redaction confirmation. Feature requests need Institution or area, Library
  version, Problem or use case, Proposed solution, and a checked Redaction
  confirmation; `Alternatives considered` is recognized as an optional section
  but not required. When labels do not identify the form, the validator picks
  the kind whose overall heading signature matches more fields rather than
  trusting one user-written subheading. Only headings from the matching form
  act as section boundaries outside fenced code blocks, so user-written `###`
  subheadings and code samples stay inside their answer.
- Empty sections, GitHub's `_No response_` placeholder, and a fenced block that
  contains only a placeholder or no content count as missing. When a heading
  appears more than once, one filled copy is enough, so a reporter can add an
  answer without deleting the empty section.
- When fields are missing, it posts one bot-owned guidance comment naming the
  missing headings and applies `needs-info`. The comment carries a hidden
  pending marker until the label write succeeds; only then does it say that the
  label was added and switch to the applied marker. An interrupted run is
  therefore retried on the next event instead of being misread as a maintainer
  removal. If only that last comment update failed, the issue's label history
  shows that the label was added, so removing it is still respected. Later
  edits update that same comment instead of posting duplicates. When a
  maintainer removed the label and that override is preserved, the comment
  keeps the applied marker but omits the label-added and seven-day closure
  notice.
- When an edit supplies every required field, it persists a hidden resolving
  marker on the guidance comment before removing `needs-info`, then replaces it
  with the resolved marker. If that sequence is interrupted, the next event
  either finishes the resolution or re-applies `needs-info` when the issue is
  incomplete again. A confirmed label that a maintainer removed on an ordinary
  edit is left removed; reopening the issue re-applies it when fields are still
  missing. A label applied manually to an issue the validator has not flagged
  is left alone. On an issue it has flagged, supplying every field removes the
  label no matter who added it.
- Runs for the same issue wait in one queue (`queue: max`, up to 100 runs)
  instead of cancelling each other. By default GitHub keeps only one waiting
  run, so a later edit could replace the reopen run that restores `needs-info`
  after an automatic closure. The result does not depend on the order in which
  the queued runs start.
- Bot-authored issues (for example the dev-tooling watch issue) and issues
  labelled `not-stale` are skipped.

The workflow only requests `contents: read` for checking out the default
branch without credentials and `issues: write` for comments and labels. It
passes the event payload to Node through the API adapter; no issue body text is
interpolated into shell commands or the workflow file, and the guidance comment
is built from the fixed schema headings only.

## The label is the state machine

`actions/stale` decides staleness from `updated_at`. It knows an issue is
quiet; it has no idea **whose turn it is**. The `needs-info` label supplies
that missing half: the seven-day clock runs only while the label is present.

```mermaid
stateDiagram-v2
    [*] --> Open
    Open --> AwaitingReporter: intake validator or maintainer adds needs-info
    AwaitingReporter --> AwaitingReporter: anyone comments<br/>(clock restarts)
    AwaitingReporter --> Open: maintainer removes needs-info, or<br/>complete edit resolves the bot's guidance
    AwaitingReporter --> Closed: 7 days of silence
    Closed --> Open: maintainer reopens on request
```

One consequence follows, and it is enforced by
`src/Tests/Policy/NoResponseIssueGate.test.ts`
(the `NRI-*` assertions), because it fails silently:

- **The two lanes must not share a label.** The fast lane marks with
  `closed-no-response`, never the generic `Stale`, or the jobs would fight
  over one marker.

A reply from anyone restarts the clock on its own: the action measures
inactivity from the issue's `updated_at`, which a comment bumps. The stale
lane does not remove the label automatically, though, so once you have your
answer, **remove `needs-info`** — otherwise a later quiet week closes an issue
that was in fact answered. The intake validator removes it automatically only
when it resolves its own missing-fields guidance comment after the required
fields become complete.

## For maintainers

Ask for what you need, then apply the label:

```bash
gh issue edit <number> -R sergienko4/israeli-bank-scrapers --add-label needs-info
```

- **Opt an issue out entirely:** add `not-stale`. The intake validator and
  both lanes honour it.
- **Cancel the clock:** remove `needs-info`. An ordinary edit to an issue whose
  fields are still missing will not re-add a maintainer-removed label; only a
  reopen re-applies it. If the bot was mid-way through removing the label, its
  resolving marker lets the next event finish removal or restore `needs-info`
  if the issue becomes incomplete again. If the bot's label write was
  interrupted, its pending marker makes the next event finish applying the
  label. Use `not-stale` to opt out of all issue automation.
- Any comment restarts the seven days, because the action measures from the
  issue's `updated_at`. That includes your own follow-ups, which errs on the
  generous side.
- The seven days run from when you apply `needs-info`, not from when the issue
  was opened — labelling an issue updates it, and that is the clock.

## For reporters

If the issue was opened outside the forms (for example through the API), the
intake bot will comment with the missing `###` sections. Edit the issue body to
add them and save; the bot then resolves its comment and removes `needs-info`
when present. If your issue was closed with `closed-no-response`, nothing is
lost: add the information that was requested and ask for it to be reopened;
the history is intact. The closure means only that we could not investigate
without those details.

## Why "7 days" is configured as 7 + 0

`actions/stale` is a mark-then-close processor, so "close after seven days with
no warning period" is expressed as `days-before-issue-stale: 7` plus
`days-before-issue-close: 0`, which closes in the _same_ run.

That is a verified property of the action, not an assumption. In
`actions/stale` v11.0.0, `_markStale` sets
`issue.updated_at = new Date().toString()` before the close check runs, and
`Date.toString()` keeps only whole seconds. The close check asks the inverse of
what you might expect — whether the issue _was_ updated inside the close
window, `millisSinceLastUpdated <= 0` — and closes when the answer is no.
Because the stamp was truncated to the second, the elapsed value is between 1
and 999 ms, so the answer is no and the issue closes on the spot. Simulated
over 20 000 trials, this closes in the same run 100% of the time.
Setting the close window to `1` would instead defer every closure by a day.

One further trap, documented in the action's own `action.yml`: omitting
`stale-issue-message` does not merely make the bot quiet — with no message it
**will not mark issues stale at all**, silently disabling the lane. `NRI-10`
asserts the message is present for that reason. `close-issue-message` is
deliberately left unset so the same-run closure posts exactly one comment.

## Security posture

`stale.yml` runs on a schedule and on manual dispatch only — never on an
event an outside contributor can trigger — and the lane requests just
`issues: write`. No attacker-controlled text reaches a shell: the job is a
single pinned action invocation with no `run:` step.

`issue-intake.yml` does run on issue events an outside contributor can trigger,
so it keeps its permissions narrow (`contents: read`, `issues: write`), checks
out the default branch with `persist-credentials: false`, and runs no shell
step. The issue body stays in JavaScript data and is never embedded in the
workflow, a shell command, or a comment; comments contain only the fixed
schema field names and headings. Parsing time grows only in proportion to the
length of the body, so a crafted issue cannot stall the run or the queue
behind it.

Both workflows are audited by the `zizmor` gate described in
[Code scanning triage](code-scanning.md).
