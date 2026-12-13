# Observability

> **Who this is for:** maintainers debugging a failed run, security reviewers auditing the redaction guarantee, anyone filing a bug report.

The package redacts PII before writing `pipeline.log` or captured
`network/*.json` bodies. `FORENSIC_TRACE=true` opts into that run folder;
there are no screenshots or DOM snapshots. The default root is
`<os tmpdir>/israeli-bank-scrapers-<uuid>/runs`, with a random `<uuid>` per
process, so another local user cannot create it in advance; `RUNS_ROOT`
overrides it. On POSIX `ensurePrivateRunRoot` provisions the root component
by component: each folder it creates must end up a real directory owned by
the current user, and an unsafe path fails closed before any forensic data is
written. Folders are created `0700` and the log file `0600`. Windows has no
POSIX owner or mode bits, so none of this applies there. `RUNS_ROOT` must
therefore point at a private location. On a failed CI job the diagnostics
bundle uploads to the access-controlled private store, not a public artifact.
Keep redaction enabled and inspect captures before sharing.

## In this section

| Page                                | What it covers                                                                                   |
| ----------------------------------- | ------------------------------------------------------------------------------------------------ |
| [Structured events](events.md)      | Every event the library emits — name, level, fields, when it fires                               |
| [PII redaction](redaction.md)       | What gets redacted, what survives, the two enforcement layers                                    |
| [Forensic audit](forensic-audit.md) | The per-account `--- Account ***                                                                 | N txns ---`line in`pipeline.log` |
| [Coverage audit](coverage-audit.md) | Proving a shape read every transaction its response carried, instead of silently returning fewer |

## Two enforcement layers

```mermaid
flowchart LR
    LOG[".info / .debug / .warn / .error"]
    PINO[Pino transport]
    REDACT["PiiRedactor<br/>(censor callback)"]
    SINKS["pipeline.log<br/>network/*.json"]
    AST["ESLint AST rules<br/>+ PII-Log canary"]
    BLOCK([Pre-commit blocks])

    LOG --> PINO --> REDACT --> SINKS
    AST -.->|"reject at commit"| BLOCK
```

| Layer                                                 | Where it runs                                                                                       | What it catches                                                                                                                                                                    |
| ----------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Runtime** (`PiiRedactor.ts`)                        | Inside Pino's `redact.censor` callback — every record runs through it before _any_ transport writes | Account / card / Israeli ID / phone numbers, customer names, merchant strings, transaction amounts, auth tokens, OTP codes, URLs with PII query keys, HTML text + value attributes |
| **Commit-time** (ESLint AST + `lint-and-validate.ts`) | Every pre-commit and CI run                                                                         | Code that tries to bypass the runtime: PII identifiers interpolated into `LOG.*` template literals, full payload objects passed under `result                                      | accounts | transactions | ...` keys |

If you spot something leaking past both layers, [open an issue](https://github.com/sergienko4/israeli-bank-scrapers/issues) — it's a load-bearing bug, not cosmetic.

## Pretty terminal output

The library writes **no logs at all by default**. `buildTransport` returns
`false` when neither a forensic trace file nor `PRETTY_LOGS` asks for a
destination, and the logger is then built with `level: 'silent'`. That is
deliberate and predates this flag: a library must not print to a host
application's STDOUT uninvited, and without the explicit silent level Pino v10
falls back to STDOUT on its own.

So a destination is always opted into — `FORENSIC_TRACE` for the run-folder
file, `PRETTY_LOGS=true` for readable terminal output while developing, or
both. `LOG_LEVEL` tunes verbosity but has nothing to tune until one of them is
set.

The flag is **default-deny**: only the literal string `true` (trimmed,
case-insensitive) enables it. `PRETTY_LOGS=1` does not.

Two pieces of `RootLogger.ts` implement this:

| Export           | Responsibility                                                                                                                                                                                                      |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `buildTransport` | Chooses the transport for a given log file — the pretty target only when `PRETTY_LOGS=true`, the `pino/file` target only when `FORENSIC_TRACE` produced a path, both when both apply, and `false` when neither does |
| `getRootLogger`  | Builds the logger on first use; if the chosen transport cannot be constructed it emits a `process.emitWarning` and degrades one step rather than throwing                                                           |

The failure checks use `isErrorLike` from `Types/ErrorUtils.ts`, so a
cross-realm Error takes the degradation path instead of being returned as a
logger.

The option builders live in `Logging/RootLoggerOptions.ts`: `buildPinoOptions`
and `buildSilentOptions` compose the pino options, `buildFdOptions` and
`buildPreferredFd` select the file-descriptor transport, and
`optionsWithoutPretty` builds the one-step-down fallback.

That second guarantee matters outside development. `pino-pretty` is a
devDependency, so it is **absent from a consumer's production install**. The
selector used to infer "developing" from `CI` being unset and `NODE_ENV` not
being `production` — which is simply the default state of any application that
depends on this package. Those consumers were handed a transport they had never
installed, and Pino threw while resolving it before the scrape reached the
network ([#552](https://github.com/sergienko4/israeli-bank-scrapers/issues/552)).

Asking for pretty output where it is unavailable is now a warning and a
downgrade — to the file transport when one is configured, otherwise to silence —
never a failed scrape.
