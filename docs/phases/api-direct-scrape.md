# API-DIRECT-SCRAPE

Shape-driven HTTP data collection for every bank. The
`PRE → ACTION → POST → FINAL` lifecycle fetches and maps transactions and
balances from the authenticated session; it does not execute a DOM walk.

|                 |                                                                                                                                                                                                                                                                                                                                               |
| --------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Always-on?**  | All banks                                                                                                                                                                                                                                                                                                                                     |
| **Owner slots** | `scrape`, `balanceResolution`                                                                                                                                                                                                                                                                                                                 |
| **Source**      | [`ApiDirectScrapePhase.ts`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Phases/ApiDirectScrape/ApiDirectScrapePhase.ts) + [`ApiDirectScrapeSteps.ts`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Phases/ApiDirectScrape/ApiDirectScrapeSteps.ts) |

## Sub-step contract

| Hook      | What it does                                                                                                                                                                                                                                                                                                                                                              |
| --------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `.pre`    | Read `IApiDirectScrapeShape` from the bank's `PipelineDescriptor`: per-account txn query + per-account balance query + extractors.                                                                                                                                                                                                                                        |
| `.action` | For each `accountId`, run `fetchAccountTransactions` (calls the txn endpoint, extracts via the bank's `txnExtract`) + `fetchBalance` (calls the balance endpoint, extracts via `balanceExtract`, returning an `IBalanceOutcome` that records whether the value is real or a `fallbackOnFail` mask). Per-account `balance` lands on `scrape.accounts[i].balance` directly. |
| `.post`   | Forensic audit — emits the per-account `--- Account <masked> \| <N> txns ---` line via `logForensicAudit`, then runs the optional **result guard** (see below).                                                                                                                                                                                                           |
| `.final`  | **Emit `balanceResolution` from `scrape.accounts`** — records known per-account balances for `PipelineResult`; unknown balances remain unknown.                                                                                                                                                                                                                           |

## HTTP session continuity

Cookie-only banks authorise post-auth requests from the login session.
Any HTML page a login needs is fetched as a plain HTTP step in
API-DIRECT-CALL, not opened in a browser.

The FIBI-group banks use their online origins (`online.fibi.co.il`,
`online.bankmassad.co.il`, `online.bankotsar.co.il`, `online.pagi.co.il`).
API-DIRECT-CALL's SSO steps keep the portal-shell `authorization` through
`sessionCarry`. There is no separate browser/session-discovery phase.

## .final — Emit balanceResolution from scrape.accounts

The final stage collects each known account balance into the shared
resolution map. It does not turn an absent balance into zero. Per-card
balances remain attached to their account/card records.

`PipelineResult.combineWithBalance` reads `ctx.balanceResolution` when
building the public account results.

See [Account and card balances](../architecture/balance-resolve.md) for
the current account/card semantics and unknown-balance behavior.

## Result guard — fail-closed degraded-token detection

A structurally-valid but server-revoked warm token can clear login yet
produce an empty scrape: the balance endpoint errors, the bank's
`fallbackOnFail` masks that error to `0`, the transactions endpoint
returns an empty page, and the phase would otherwise emit a silent
`success([])` — zero transactions, no error. That silent-success path
is the regression the test pyramid previously missed.

The optional `resultGuard` shape hook closes it. After the `.post`
forensic audit, the phase summarises the run into an
`IApiDirectScrapeGuardSummary` (`accountCount`, `totalTxns`,
`balanceDegraded`, and optional `observedCaveats`) and hands it to the bank's
guard. `observedCaveats` aggregates each account's post-mapping ledger
independently of public window coverage: an empty array means no ledger
channel fired, while an absent field means evidence is unavailable. The
summary keys on the balance step **outcome**, never its value: because each
`fetchBalance` returns an `IBalanceOutcome` (`{ value, degraded, authRejected? }`), a
genuine balance of `0` stays distinguishable from a fallback-masked `0`.

PayBox opts in via `payBoxResultGuard`, which fails the phase closed
with a `Generic` error when `accountCount >= 1 && totalTxns === 0 &&
balanceDegraded` — i.e. a degraded token produced an empty scrape.

When a shape declares **no** `resultGuard`, the phase applies the
default `zeroAccountsGuard`: it fails the run closed when `accountCount
=== 0`, a universally invalid post-login outcome that otherwise surfaces
as a silent empty scrape (e.g. Max's `403` or Yahav's BaNCS `93194`
leaving the account list empty). It keys on accounts only, never
transactions, so an empty-but-healthy account (OneZero / Pepper) stays
successful.

The zero-account floor is **universal**, so a shape's own guard must add
to it rather than replace it. `withZeroAccountsFloor` composes the two:
it runs the floor first and only then delegates to the shape's
`ScrapeResultGuard`. The phase previously wired `shape.resultGuard ??
zeroAccountsGuard`, which meant declaring a guard silently _lost_ the
floor — PayBox was the only such shape, and so the only bank that could
complete a scrape resolving no accounts as a silent success.

### `fallbackOnFail` — masked zero vs truthful unknown

A shape's balance step may declare `fallbackOnFail` so a rejected
balance degrades the run instead of failing it. The value chosen decides
what the caller is told:

| Declaration        | Balance reported     | Meaning to a consumer                 |
| ------------------ | -------------------- | ------------------------------------- |
| numeric (e.g. `0`) | the number           | indistinguishable from a genuine zero |
| `BALANCE_UNKNOWN`  | key omitted entirely | explicitly "not known"                |
| none               | run fails            | loud failure, no partial result       |

`BALANCE_UNKNOWN` (type `BalanceUnknown`) is the truthful option and the
one Pepper uses. Because `ITransactionsAccount.balance` is optional,
omitting the key is the only way to express "unknown" without inventing
a figure; a shape can additionally declare `isAbsent` (Pepper supplies
`balanceIsAbsent`) so a payload that carries no balance at all is
treated as unknown rather than as a parse failure.

An edge refusal is the exception. A balance call the bank's WAF refused
fails the run with `WAF_BLOCKED` whatever `fallbackOnFail` declares, and
the phase does not recover the session over it: the bank never saw the
call, so a masked figure would report a blocked host as a healthy scrape,
and a cold re-login could send an SMS without unblocking it. Both checks
use `isTerminalFailure`, the same predicate the login transport uses.
An oversized response or digest mismatch is also terminal: its internal
integrity-refusal tag prevents fallback and session recovery without calling
an unrecognized response a WAF block.

The same holds when the block arrives one step removed. A balance call
answered `401` triggers a token refresh, and if the edge refuses that
refresh the call fails with the refresh's `WAF_BLOCKED`, not the `401`, so
the fallback above still does not fire. Likewise, when a warm scrape's
session recovery is itself refused, the phase returns that `WAF_BLOCKED`
rather than the degraded or failed first scrape. Both sites use
`preferTerminalFailure` (`src/Scrapers/Pipeline/Types/Procedure.ts`).

## Bank response text in failures

Bank response text is omitted by default. The scrape shape carries that policy
to `omitBankResponseText`, which replaces failed customer (including secondary
identity), balance, and transaction call messages with the call name and HTTP
status, or error type when no status is available. A bank whose replies never
quote the customer may opt in with `omitBankText: false`. A native HTTP or
GraphQL error scrape failure also needs the transport's `omitBankText: false`;
the API-direct flag alone controls the scrape-layer sanitiser and login
extracts. Local dispatch and hydration failures keep their diagnostic message.
The failure type remains available for recovery; successful calls are unchanged.

## Session recovery

`runScrapeWithRecovery` runs the scrape. When `shouldRecoverSession` says so,
it calls `recoverSession` (a re-grant when the strategy has `primeRecover`,
else a cold login; see [Auth recovery](api-direct-call/auth.md#auth-recovery)) and
re-runs the whole scrape once, bootstrap included. A failed recovery returns
the first outcome. An edge refusal never recovers (see above). Otherwise the
bank's [`authRecovery`](api-direct-call/auth.md#auth-recovery) picks one of two
rules, and they never mix:

| Mode                    | Recovers when                                                                                         | Stands                                                                                         |
| ----------------------- | ----------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `per-request` (default) | the run failed auth-shaped (a 401/403), or a balance fallback answered one, and the session was warm  | anything from a cold session, a 5xx, a rate limit, an empty body, or another non-auth fallback |
| `whole-scrape`          | the run failed with a 401 or 403 (`isAuthRejectedFailure`), warm or cold, at a bootstrap or data call | a 5xx, a bank status, an incomplete session, a rate limit, an empty body, a degraded success   |

Under `whole-scrape` the mediator does not retry a rejected call itself
(`rearmOnReject` is off), so the 401 reaches the phase as is. A balance step
that declares `fallbackOnFail` would turn that 401 into a degraded success,
which this mode does not recover — even though the per-request mode recognises
that degrade as auth-shaped (`authRejected`). A whole-scrape shape should
therefore leave `fallbackOnFail` off its balance step.

## Run bounds — accounts and rows

The bank's replies decide how much work a scrape does, so two ceilings stop a
broken or hostile provider from growing it without limit. Neither publishes a
partial scrape as a whole one.

- **Accounts per run — 100.** `iterateAccounts`
  (`ApiDirectScrapeAccountWalk.ts`) refuses a longer account list before any
  per-account call and fails the scrape with a `Generic` error naming the cap.
  A card issuer's cards are its accounts here, so this bounds them too.
- **Rows per walk — 100,000.** `fetchPaginated` halts a walk that already holds
  more than `MAX_PAGINATED_ROWS` rows while another page is on offer. It keeps
  what it holds and reports `rowCeiling`, which the
  [coverage audit](../observability/coverage-audit.md) counts as loss
  (`paginationStoppedEarly`). A final page that crosses the line still
  completes the walk. The cap is per walk; backfill runs a bounded number of
  walks per account.

## Per-bank shape extractors

Each api-direct bank declares its own `IApiDirectScrapeShape`:

| Bank    | TXN query                          | Balance query                 | Source                                                                                                                                    |
| ------- | ---------------------------------- | ----------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------- |
| OneZero | `GET_ACCOUNT_TRANSACTIONS` GraphQL | `GET_ACCOUNT_BALANCE` GraphQL | [`Banks/OneZero/scrape/`](https://github.com/sergienko4/israeli-bank-scrapers/tree/{{BRANCH}}/src/Scrapers/Pipeline/Banks/OneZero/scrape) |
| Pepper  | REST `/transactions`               | REST `/balance`               | [`Banks/Pepper/scrape/`](https://github.com/sergienko4/israeli-bank-scrapers/tree/{{BRANCH}}/src/Scrapers/Pipeline/Banks/Pepper/scrape)   |
| PayBox  | REST `/wallet/transactions`        | REST `/wallet/balance`        | [`Banks/PayBox/scrape/`](https://github.com/sergienko4/israeli-bank-scrapers/tree/{{BRANCH}}/src/Scrapers/Pipeline/Banks/PayBox/scrape)   |

The shape interface (`balanceVars`, `balanceExtract`, `txnVars`, `txnExtract`) is uniform; only the per-bank closures differ.

Every shape goes through one factory, `buildGenericApiDirectScrape`, which turns it into the phase's scrape function. The `buildApiDirectScrapePhase` builder calls it, so no bank brings its own scrape loop.

## Shared family shapes — one contract, several brands

Some banks are not independent institutions but **brands of one bank running one portal**. The four First-International brands (Beinleumi, Massad, Pagi, OtsarHahayal) all serve the same Mataf/`appsng` BFF: the same `userData` identity GET, the same `accountType` lookup, the same `balances/{type}` path, the same single full-window `POST .../transactions/list` envelope. Only the origin differs.

Declaring that contract once per brand means a wire change has to land four times, and a fix applied to three of the four drifts silently. So the family contract lives in one neutral factory — [`Banks/_Shared/FibiGroup/`](https://github.com/sergienko4/israeli-bank-scrapers/tree/{{BRANCH}}/src/Scrapers/Pipeline/Banks/_Shared/FibiGroup) — and each brand declares only what is genuinely its own.

`IFibiGroupConfig` carries the post-login origin the factory binds its URL builders to. `makeFibiGroupShape` takes the brand's `IFibiBrand` record plus its step name and `windowNarrowing` stance, and returns the assembled `IApiDirectScrapeShape`. The factory owns everything origin-independent: the request envelope, the two-GET identity merge over `IFibiAcct`, the response extractors, and the four URL producers derived from `brand.origin`. Each brand keeps one thin binding file (`BeinleumiShape.ts`, `MassadShape.ts`, `OtsarHahayalShape.ts`, `PagiShape.ts`); the same registry brand record also builds its login transport, so the scrape can never target a host other than the one the session authenticated against.

Every FIBI financial call — `userData`, `accountType`, `balances/{type}` and the transactions list — carries the factory's `fibiCallHeaders`: a fresh `X-FIBI-Transaction-Id` per call (the driver resolves function-form headers at call time, so two calls never share one) and, once an api-direct login has kept the portal-shell `authorization` answer through `sessionCarry`, that value verbatim as `Authorization`, with `Accept: application/json` and `FIBI_UA` as `User-Agent`. The bank answers these calls without `Origin`/`Referer`, so the shape sends neither. A session without the `authorization` slot gets the transaction id only. The FIBI bank config therefore uses `authScheme: 'none'`: the bus must not send its own authorization next to the shape's.

The transactions envelope asks for the date range with `order: 0`. `order: 1` is a different query — the last 50 rows — which drops older rows from a busy window.

Two constraints shape that split, and both are load-bearing:

- **The factory lives under `Phases/`, not `Banks/`.** Two gates enumerate directories under `Banks/` and treat each one as a bank (`CheckBankIntegrationCoverage`, `WindowDeclaredCanary`); a shared folder there would be mistaken for a fifth brand. `Phases/` also inherits the same ESLint size caps, so the move costs no guardrail strength.
- **`windowNarrowing` is passed in, never inherited.** Each brand keeps declaring its own backfill stance in its own `scrape/` folder, where the WINDOW-CANARY gate scans for it — a shared default would turn a conscious per-bank decision into an invisible one.

**No bank imports another bank.** A brand depends on the neutral factory; never on a sibling. The values that cross module boundaries are branded (`FibiUid` for the per-request cache-busting GUID, `FibiAccountBalance`, `FibiAccountNumberDisplay`) so a raw string cannot be substituted for a parsed one.

The pattern generalises: any set of brands sharing one portal belongs behind one family factory on these terms.

### The Ring family — Isracard and Amex

Isracard and Amex are two issuers on one mobile app API: each runs its own ring host, but the login, card-list, transactions and next-debit calls are identical apart from the host, the app id, the company code and the session-token wallet id. Those values are the brand's `IRingConstants` (`ISRACARD_RING`, `AMEX_RING`). The family follows the FibiGroup terms above: the neutral factory [`Banks/_Shared/Ring/`](https://github.com/sergienko4/israeli-bank-scrapers/tree/{{BRANCH}}/src/Scrapers/Pipeline/Banks/_Shared/Ring) owns the wire, and each brand's shape module (`IsracardShape.ts`, `AmexShape.ts`) passes `makeRingShape` an `IRingShapeArgs` of its ring constants, step name and `windowNarrowing` stance. The result is a `RingShape`, run over HTTP — no browser starts.

| Piece        | Module                | What it does                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| ------------ | --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Card list    | `RingShapeCards.ts`   | `cardsVars` and `cardsUrl` POST `CardsList_102Digital` to the `service` endpoint. `buildExtractCards` returns a `RingCardsExtract` reading one `IRingCard` per row (last four digits, payment day, company code); a row whose card number is not four digits breaks the contract, so no card is returned and `ZeroAccountsGuard` fails the scrape. `accountNumberOf` is the last four digits.                                                                                                                                                                                                        |
| Headers      | `RingShapeHeaders.ts` | `buildRingHeaders` returns a `RingHeaders` builder: the brand's `ringStaticHeaders` (the `Host`, `Accept-Encoding: identity` and `Connection: keep-alive` framing first, then the app headers), the post-login `BCKey` (read from the session context) and a fresh `TraceIdentifier` per call. Login-step static headers do not reach scrape calls, so the shape sends its own. The edge admits this order and the capitalized names; Node's stock order is challenged.                                                                                                                              |
| Transactions | `RingShapeTxns.ts`    | `txnsVars` wraps one billing month in a `gatewayBody` for GetTransactionsList, POSTed to `gatewayUrl`. `txnsExtractPage` merges the three voucher containers through `mergeRingRows` and advances the shared card-issuer month cursor. `RING_DECLARED_ROWS` declares the out-of-statement container for the coverage audit.                                                                                                                                                                                                                                                                          |
| Balance      | `RingShapeBalance.ts` | `balanceVars` asks the same call for the card's next statement month: `nextDebitMonth` picks next month once today is past the card's payment day. `nextDebitOf` returns that month's total as a `RingNextDebit`, or 0 when the month has no vouchers. `balanceIsAbsent` publishes no balance when the card has no payment day or the month's vouchers carry no finite total.                                                                                                                                                                                                                        |
| Reply check  | `RingShape.ts`        | `checkRingBody` is the shape's `BodyCheck`. Every ring reply carries the bank's verdict inside an HTTP 200 — `Header.Status` on the `service` endpoint, `isSuccess` on GatewayV2 — and a reply the bank did not confirm fails its call with a fixed message, so a refusal never reads as an empty card list or month. An expired session (`Header.Status -2`) fails the same way and is marked `authRejected`, so the warm run's recover-once re-login runs. GatewayV2 reports an expired session as an HTTP 500, which fails the call but is not auth-shaped, so it does not trigger warm recovery. |

The login side is config, not code. `buildRingSteps` (warm path from `RING_WARM_STEP_INDEX`), `buildRingBodies` (an `IRingBodies` per company code and session-token wallet id), `buildRingApiDirectCall` and `buildRingTransport` turn a brand's ring constants into its registry entries — `ISRACARD_API_DIRECT_CALL` and `ISRACARD_TRANSPORT` for Isracard, `AMEX_API_DIRECT_CALL` and `AMEX_TRANSPORT` for Amex. Both transports use the `openssl-http1` ClientHello; the edge challenges Node's stock handshake. The warm token is a `carry-bundle`: it keeps the device key, its session `bcKey` and the session cookies the cold login earned, and the transport declares the issuer's registrable `cookieDomains` so the bundle can restore that jar. A key-only resume is challenged on some Cloudflare PoPs; restoring the app's cookies keeps the resume on the same session.

## Shared card-issuer cursor — one calendar walk, four issuers

The four card issuers (Amex, Isracard, Max, VisaCal) do not page by an opaque server token. They page by **billing month**, walking the scrape window one month at a time.

Each issuer previously kept a private copy of the same arithmetic, so the walk now lives once in [`Banks/_Shared/CardIssuer/`](https://github.com/sergienko4/israeli-bank-scrapers/tree/{{BRANCH}}/src/Scrapers/Pipeline/Banks/_Shared/CardIssuer).

`startMonth` floors the window start to the first of its month. `offsetOf` maps the `TMonthCursor` pagination cursor — `false` on the first call, otherwise a 0-based month offset — onto a branded `TMonthOffset`. `monthAt` resolves the target month, and `billingMonthAt` renders the branded `TBillingMonth`, the composite `01/MM/YYYY` form that the Amex and Isracard request bodies carry. `lastOffset` computes the highest in-window offset, and `nextCursorOf` advances the cursor until that ceiling is reached.

Three constraints shape the split, and all three are load-bearing:

- **The module is named `*ShapeTxns.ts` under `Phases/ApiDirectScrape/`.** That path is what keeps it inside the window-end ESLint rule's glob, which bans reading the clock and forces the bound to come from `scrapeWindowEnd(ctx)`. A shared module outside the glob would silently opt out of the coverage backfill and re-introduce the transaction loss the backfill exists to close.
- **The open-cycle floor is issuer policy, not a defaulted `0`.** The public boundary rejects a negative, non-integer or over-24 `futureMonthsToScrape` before the walk, so shapes receive 0–24; an omitted request resolves to `DEFAULT_FUTURE_MONTHS` (1). Omitting the floor passes that resolved count through unchanged, and within the validated range a floor of `0` produces the same result as no floor. VisaCal's floor of `1` deliberately raises a requested `0` to `1` because its cycles are indexed by debit date; the floor therefore lives at VisaCal's call site rather than in shared code.
- **The ceiling is passed to `nextCursorOf`, never recomputed inside it.** VisaCal floors its walk at one month because CAL indexes a billing month by its _debit_ date, so a purchase made today belongs to next month's cycle. Taking the ceiling as an argument lets that divergence live at VisaCal's call site instead of becoming a branch in shared code.

## urlTag resolution — WK token or inline literal URL

Each shape step (`customer`, `balance`, `transactions`) carries a `urlTag` of type `WKUrlOrLiteral` — either a Well-Known `WKUrlGroup` token resolved through the WK registry, or an absolute REST URL declared inline. Browser banks migrating to the hard-model post-auth path keep their whole API contract in one shape by wrapping each endpoint with `literalUrl(url)` (a branded `LiteralUrl`); GraphQL and Well-Known-registered banks keep using their `WKUrlGroup` token unchanged.

`resolveWkUrl` in [`UrlsWK.ts`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Registry/WK/UrlsWK.ts) short-circuits on `isLiteralUrl(tag)` and returns the literal URL verbatim before the WK map lookup, so existing tokens resolve exactly as before.

## REST verb — GET vs POST

Each REST shape step carries an optional `method` of type `ScrapeHttpMethod` (`'GET' | 'POST'`). It defaults to `POST`, so every existing bank is unaffected. When a step sets `method: 'GET'`, `dispatchStep` routes it to `apiGet` with the resolved `urlTag` and the step's options (`extraHeaders`, exactly as a POST step gets them) and sends **no** request body (GET carries its params in the path/query, built by the `urlTag` producer); `bodyTemplate` and `buildVars` are inert for that step. A GET step without `extraHeaders` sends the same headers it always did. Banks whose whole contract is GET (e.g. the Discount/Titan family) declare `method: 'GET'` on all three steps. GraphQL steps (no `urlTag`) ignore `method` and keep routing through `apiQuery`.

## Per-account headers

A step's `extraHeaders` (`ApiDirectScrapeHeadersLike`) is a static `HeaderMap` or a producer `(ctx, call) => HeaderMap` that the driver calls afresh on every call. `call` is an `IScrapeCallInfo`: on balance and transactions calls its `accountId` is the shape's optional `callAccountIdOf(acct)`, falling back to `accountNumberOf(acct)`, so a bank can send the account in a header even when the API's id differs from the number users see (Discount's `AccountNumber` carries the Titan path id, not the display number); on bootstrap, customer and the customer's secondary identity GET it is empty. [`ApiDirectScrapeHeaders.ts`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Phases/ApiDirectScrape/ApiDirectScrapeHeaders.ts) resolves the headers: `headerOpts` takes a thunk for the call info and runs it only when the step declares a producer, so a static map never touches the account; `accountlessOpts` is `headerOpts` with the empty info, and `ApiDirectScrapeDispatchArgs.ts` supplies the account thunk for balance and transactions. A one-argument producer (Pepper's per-request ids) ignores `call` and behaves as before. A header whose value is `''` is sent with that empty value; only a step whose map has no headers at all keeps the shared empty options.

## REST body — an object or a top-level array

A customer, balance or transactions step's `buildVars` returns `ApiPostData` ([`ApiPostData.ts`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Types/Domain/ApiPostData.ts)): a JSON object, or a top-level JSON array for an endpoint that takes a list (a bank whose transactions POST carries `[]`). The fetch strategies write either as its JSON text, byte for byte (`[]` goes out as `[]`), and an HMAC header signer signs those same bytes. One serializer produces them: [`serializeJsonBody`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Strategy/Fetch/JsonBody.ts) returns an `ISerializedJsonBody` (the text and its UTF-8 bytes), and the JSON body writer, the HMAC header signer and the body digest below all read it, so none of them can drift from the bytes on the wire. A bootstrap step's `buildVars` stays an object (`VarsMap`).

GraphQL variables, `bodyTemplate` scopes and the shape `signer` need an object, so `dispatchStep` fails the call as `GENERIC` before anything is sent when a step pairs array vars with one of them:

| Step uses        | Failure message                             |
| ---------------- | ------------------------------------------- |
| GraphQL (no URL) | `scrape vars must be an object for GraphQL` |
| `bodyTemplate`   | `scrape bodyTemplate needs object vars`     |
| shape `signer`   | `scrape body signing needs an object`       |

A plain REST POST step sends array vars as they are; a GET step sends no body, so its vars stay inert. Form-encoded bodies are a login-step feature (`encoding: 'form'`) and always come from an object template.

## Body digest

Some native-app banks (Yahav) want every POST to carry a header that digests its own body. A shape opts in with `bodyDigest` (`IBodyDigestConfig`, in `SignerTypes`):

| Field    | Meaning                                                          |
| -------- | ---------------------------------------------------------------- |
| `header` | Request header the digest rides in                               |
| `prefix` | Fixed text placed before the body hash (the app's ident key)     |
| `hash`   | `'sha256-hex'`: lower-case hex SHA-256 of the body's UTF-8 bytes |
| `encode` | `'base64'`: base64 of `prefix` + hash, read as ASCII             |

[`computeBodyDigest`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Mediator/ApiDirectCall/Crypto/BodyDigest.ts) picks the hasher and encoder from two maps keyed by `hash` and `encode`. `dispatchStep` applies it through `withBodyDigest` (`ApiDirectScrapeBodyDigest.ts`) on a REST object POST only, after the shape `signer` has run, so the digest covers the body that is sent. It hashes the bytes of `serializeJsonBody`, the same bytes the JSON writer puts on the wire. GET steps, array POSTs and GraphQL steps send no digest. A shape with no `bodyDigest` leaves the step options untouched.

## Response session

A bank whose session rotates on every answer (Yahav's BaNCS session id, XSRF token and security block) declares `responseSession` (`IResponseSessionSpec`): the response `headers` to read, in any case, and a `patch` built from each answer. `dispatchStep` runs it on every successful answer — bootstrap, customer, balance and transactions — after `checkBody`, and merges the patch into the session-context before the call returns, so the next call reads the rotated values.

[`captureAnswer`](https://github.com/sergienko4/israeli-bank-scrapers/blob/{{BRANCH}}/src/Scrapers/Pipeline/Phases/ApiDirectScrape/ApiDirectScrapeResponseSession.ts) gives the call's opts an `IFetchCallPolicy.headerSink` for the lower-cased names; a native transport hands that sink each answer's declared headers, its HTTP status and the URL that gave it, which the capture does not read. The `IAnswerCapture` keeps every answer and the last one counts, so a call retried after a 401 reads its final answer. `readResponseSession` then hands the patch an `IResponseSessionArgs`: the checked `body`, the `headers` by lower-case name, the `status` and the `ctx`.

The call fails, named after it (`queryTag`, or the bootstrap step's `name`), when:

| Cause                                                   | Failure message                                          |
| ------------------------------------------------------- | -------------------------------------------------------- |
| the patch fails                                         | `<call> <patch message>`, its error type                 |
| the patch throws                                        | `<call> shape responseSession.patch threw: <ErrorClass>` |
| the mediator refuses the merged session-context         | `<call> session patch refused`                           |
| no answer reached the sink (for example a GraphQL step) | `<call> response unseen`                                 |

A failed answer, or a failed body check, never reaches the patch. A shape with no `responseSession` sends its opts untouched. The customer secondary identity GET is not read.

## Optional shape hooks

Beyond the three required steps (`customer` / `balance` / `transactions`), `IApiDirectScrapeShape` exposes optional hooks a bank declares only when needed:

- `customer.secondaryUrlTag` — a second identity GET fired after the primary customer fetch; its parsed response reaches `extractAccounts` as `secondaryBody` (FIBI account-type lookup). `buildSecondaryOpts` resolves the customer step's `extraHeaders` afresh for this call, so time-varying auth headers are not reused from the primary request.
- `customer.skipFetch` / `balance.skipFetch` — skip the network call entirely; the extractor still runs but with `body: {}` (PayBox `uId`-derived accounts; Max's per-card cycle debit already on the account; Amex/Isracard's deterministic zero balance).
- `bodyTemplate` (per step) — a `JsonValueTemplate` hydrated against the post-login scope and POSTed as the request body (PayBox class-y `auth` envelopes).
- `signer` + `secrets` (shape root) — an `IAesSignerConfig` body-pointer signer applied to every scrape-step body before POST (PayBox).
  Both live in `ApiDirectScrapeBody.ts`: `resolveStepBody` hydrates the step body (or passes the bare object vars through) and `maybeSignBody` attaches the signature; `dispatchStep` calls them in that order on a REST POST step.
- `responseSession` (shape root) — an `IResponseSessionSpec` whose patch reads every successful answer's body, declared headers and status, and is merged into the session-context (Yahav). See [Response session](#response-session).
- `bodyDigest` (shape root) — an `IBodyDigestConfig` that adds a digest header over every REST object POST body (Yahav). See [Body digest](#body-digest).
- `resultGuard` — a fail-closed POST-stage guard over a PII-free `IApiDirectScrapeGuardSummary`. `resultGuardFromPolicy` builds a `ScrapeResultGuard` from an `IResultGuardPolicy`; bank shapes use it to declare their policy checks as data. The universal zero-account floor always runs first and can reject the run without invoking the custom guard. Leumi and PayBox declare their checks through the factory; every other bank needs no extra check.
- `checkBody` (shape root, type `BodyCheck`) — a check run on every **successful** scrape response (bootstrap, customer and its secondary identity GET, balance, transactions) before the step reads it. For banks that report a failure inside an HTTP 200 body: a failed check fails the call exactly as a non-2xx would, so balance falls back to `fallbackOnFail` and the phase's recover-once re-login runs when the check marks the failure auth-shaped, instead of the body yielding no rows silently. `dispatchStep` and the secondary GET share `applyBodyChecks`; a successful response with no check passes through unchanged (the ring issuers fail a `Header.Status: -2` "session expired" body).
- `checkBodyByOperation` (shape root, `OperationBodyChecks`) — selects a `BodyCheck` by `ScrapeOperation`: `bootstrap`, `customer`, `customer-secondary`, `balance` or `txns`. `applyBodyChecks` runs the selected check before `checkBody`, passing its successful output to the global check; the first failure stops extraction. Unlisted operations retain global-check behavior, and a dispatch with a map but no operation fails before I/O. A check that throws is converted to a typed failure, `shape checkBody threw: <ErrorClass>` or `shape checkBodyByOperation threw: <ErrorClass>`, which never carries the thrown message because a parse error can quote the answer. The converted failure is an ordinary `Generic` one, so it is not auth-shaped and does not trigger a warm re-login; a check's own typed 401/403 refusal keeps its marker and can recover, while a WAF or integrity refusal still never recovers.
- `omitBankText` (shape root) — copied by `withApiDirect` from the login config's flag (`bindBankTextRule`). A failed call (bootstrap, customer and its secondary identity GET, balance, transactions) carries only its name and HTTP status (`customer HTTP 500`), never the reply text; a WAF block keeps its fixed reason. Omitted text is the default; `false` opts in and keeps the transport message. Local dispatch and hydration failures keep their diagnostic message. `checkAnswer` reads the call's name, check and flag from an `IAnswerGuard` and applies the flag through the login flow's `sanitiseStepFailure`.
- `bootstrap` — an `IApiDirectScrapeBootstrapStep`, or an ordered list of them, that runs **once before** the per-account scrape to seed the session context with material later steps need (PayBox's per-session HMAC key). See below.
- `isCardIssuer` — declares that this shape's rows are **card** transactions, so the mapper inverts the issuer's sign convention. See below.

## isCardIssuer — card amount signs

A card issuer reports a charge as a **positive** magnitude ("you owe 122.17"), the opposite of the account convention the canonical shape uses, where spend is negative. `isCardIssuer: true` (Amex, Isracard, Max, VisaCal) declares that convention on the shape; `ApiDirectScrapeActions.mapTxns` forwards it to `autoMapTransaction`, which routes **both** raw amounts — charged and original — through `signCardAmounts` (`Mediator/Scrape/TxnMapper/TxnSign.ts`). That function takes an `ICardSignArgs` (the two raw amounts plus the flag) and returns the resolved pair as `ISignedAmounts`.

The sign is inverted rather than forced, because forcing it (`-Math.abs`) turns a refund back into a charge — a charge and its later refund would both map to spend, so refunded money never returns.

Two issuer styles exist and one rule covers both:

| Issuer          | how a refund row is signed                                                                       |
| --------------- | ------------------------------------------------------------------------------------------------ |
| VisaCal         | charged amount is an **unsigned** magnitude; only the original-currency amount carries the minus |
| Isracard / Amex | **both** amounts are already negative                                                            |

So a card row counts as a credit when **exactly one of its two amounts is negative** — a disagreement only a refund produces, since a refund is a refund in both currencies (Isracard proves it even on a foreign-currency refund, where the two amounts differ in magnitude and currency yet agree in sign). A negative value is unambiguous evidence of a credit, while a positive one cannot distinguish a charge from an unsigned magnitude, so the negative side wins. Both amounts are normalised negative before the inversion, which flips them back to positive for the refund and leaves ordinary charges negative. Rows whose fields already agree are untouched, so the rule is idempotent across both styles.

## Start-date window — honouring the caller's `startDate`

`ScraperOptions.startDate` means "give me transactions from this date onwards". Every shape formats it into the outbound request, but providers treat it as a **hint**, not a contract — and card issuers ignore it almost entirely. Isracard and Amex are queried per _billing cycle_ (`startOf('month')` of `startDate`, walked forward to `now + futureMonthsToScrape`), and a cycle carries rows whose purchase date can be far older than the cycle itself: installments and out-of-statement charges. Measured against captured Isracard traffic, a 180-day request returned **15 months** of history — 61 of 239 rows predated the window.

The generic path had a client-side filter for exactly this (`filterAfterStart`, in `Strategy/Scrape/ScrapeData/ScrapeDataDedup.ts`), but no api-direct bank ever reached it: `withApiDirect` short-circuits the builder straight to this phase, bypassing the legacy `Strategy/Scrape` chain. So the window was silently unenforced for all api-direct banks.

`applyStartWindow` (`Mediator/Scrape/StartWindow.ts`) closes that gap. `refineTxns` applies it as the last step of refinement — after `mapTxns`, after the map-reject report, and after any duplicate collapse — passing an `IStartWindowArgs` (`txns`, `startDate`, `label`) and receiving an `IStartWindowResult` (`kept`, `dropped`).

Three deliberate choices:

| Choice                                  | Why                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  |
| --------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Lower bound only**                    | `futureMonthsToScrape` means callers explicitly request charges dated after today — VisaCal's newest billing date sits two weeks past the run date. An upper bound would delete data the caller asked for.                                                                                                                                                                                                                                                                                                                                                                                                           |
| **Filters on `date`**                   | Isracard exposes no distinct billing-date field, so its mapped `processedDate` is a copy of `date`. Windowing on `processedDate` would be identical there and inconsistent across banks.                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **A missing bound passes rows through** | Deleting every row because a test fixture omitted `startDate` would turn a fixture gap into silent data loss — the exact failure this phase's guardrails exist to catch.                                                                                                                                                                                                                                                                                                                                                                                                                                             |
| **An undated row passes through**       | `filterAfterStart` compares `NaN >= startMs`, which is always false, so a row whose date the mapper could not parse is dropped without trace. A row we cannot classify has not been _proven_ out of window, so the window fails open and leaves it to the mapper-reject counter. This is why the legacy helper is deliberately not reused. "Undated" also covers the epoch sentinel: `ITransaction.date` is a required ISO string with no representation for "unknown", so a mapper facing an unreadable value must invent one (see PayBox's `dateOf`), and no real transaction or caller `startDate` predates 1970. |

The log line is `debug`, not `warn`: card issuers trim rows on every run, so a warning would fire forever and train reviewers to ignore it. The one actionable case — a window that removes _every_ row, meaning either a mistaken `startDate` or dates the mapper failed to parse — does warn.

This pairs with the [coverage audit](../observability/coverage-audit.md): the audit warns when rows discoverable in the response are missing from the shape's output, and the window proves the caller receives only what it asked for. Both are needed — on Isracard the container fix recovers 52 in-window rows (49% of the caller's requested data) that the pre-fix shape silently dropped.

## Window upper bound — `scrapeWindowEnd` and the `windowNarrowing` declaration

The lower bound comes from the caller. The **upper** bound was, until now, decided twelve separate times: each `*ShapeTxns.ts` read the clock itself and encoded "today" in its own wire format — `YYYYMMDD` in a Hapoalim query string, RFC-1123 inside Leumi's JSON-in-a-string body, a `{Day,Month,Year}` triple in Yahav's filter, `DD/MM/YYYY` for the card issuers. That made the bound unreachable from outside the shape, so once the [coverage audit](../observability/coverage-audit.md) reported a gap, nothing could ask the provider for an older slice.

The bound now lives on `IActionContext.windowEnd` (an `Option<Date>`) and is read through a single accessor, `scrapeWindowEnd` (`Mediator/Scrape/ScrapeWindowEnd.ts`), which falls back to `new Date()` when no bound is named. The accessor normalises an absent slot to `none()` rather than requiring every context builder to set one, mirroring `ApiMediatorAccessor.readSlot`: a context that never mentions a bound _is_ an unbounded one. The field itself stays required on the interface so the compiler keeps enumerating production builders. An ESLint rule (`eslint.config.mjs` §20) plus a canary stop a thirteenth shape from reading the clock again. `OneZeroShapeTxns` and `MizrahiShapeTxns` are the two exclusions, and neither reads the clock for an upper bound: each clamps the window's _start_ to its provider's absolute history floor (OneZero one year; Mizrahi 365 days, below which `get428Index` answers HTTP 500), which must stay pinned to wall-clock now. A backfill round that measured the floor from its narrowed end would ask for days the provider refuses. Mizrahi also lifts a narrowed end that falls before the floor (bank midnight passed between rounds) to the floor day, so the round never sends a start after its end.

Moving the bound only helps where it reaches the wire, so every shape declares `transactions.windowNarrowing` — a claim about what a narrower bound would actually change:

| Stance              | Banks                                                                          | Meaning                                                                                                                           |
| ------------------- | ------------------------------------------------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `windowEnd`         | Hapoalim, Beinleumi, Massad, OtsarHahayal, Pagi, Leumi, Pepper, Yahav, Mizrahi | The bound reaches the request. A gap can be closed by re-asking with an earlier end.                                              |
| `periodEnumeration` | Isracard, Amex, Max, VisaCal                                                   | The request names a fixed provider **billing period**, derived from `startDate`. The bound only decides how many periods to walk. |
| `lowerBoundOnly`    | Discount, Mercantile                                                           | The provider accepts no upper bound at all.                                                                                       |
| `providerCursor`    | OneZero, PayBox                                                                | The walk is driven by a provider cursor, not by dates.                                                                            |

A declaration is worth exactly as much as the test behind it, so `WindowNarrowing.test.ts` builds each bank's real request twice under two different bounds and compares the bytes — in both directions, so a bank cannot be quietly under-claimed either.

Two findings from writing that contract are worth keeping:

- **A stance is a claim about the whole walk, not one request.** Yahav was nearly mis-declared: it always opens at chunk 0, so its _first_ request is byte-identical under any bound. Its chunk _list_ does shrink. The contract therefore samples cursor positions across the walk rather than probing the first call.
- **`periodEnumeration` has no narrower re-ask.** A billing month cannot be subdivided, so a gap _inside_ one month has no follow-up request that would close it. This includes Isracard and Amex — for them, correct container extraction and honest reporting are the whole remedy, and the backfill path must not pretend otherwise.

## Coverage backfill — asking again for the slice that did not arrive

The coverage audit deliberately calls a shortfall `unproven`, never `truncated`, because one response cannot tell a quiet account from a capped one. Only a second request can. `collectAccountRows` (`Phases/ApiDirectScrape/ApiDirectScrapeBackfill.ts`) owns that loop: it runs the normal paginated walk, assesses what arrived, and — when the bank's declared stance allows it — narrows `ctx.windowEnd` and walks again.

The decision itself is one function, `planBackfill` (`Mediator/Scrape/WindowBackfill.ts`), which returns an `IBackfillPlan` (`shouldAsk`, `nextEnd`, `reason`) from an `IBackfillPlanArgs` bundle. It decides and reports in one step — it reads the kill-switch below from the environment and logs the outcome, so it is deliberately not a pure function; a decision an operator cannot see in the log is worse than no decision. It refuses in a fixed order, and the reason is logged either way — "we asked and could not get more" and "we never asked" are different facts:

1. `WINDOW_BACKFILL=off` — operator kill-switch. Any other value leaves backfill on, so a typo cannot silently disable it.
2. The window is already covered.
3. No row carried a usable date, so there is no bound to derive.
4. The stance cannot be narrowed. The reason comes from `BACKFILL_EXCLUSION` (`Types/WindowNarrowing.ts`), a map over `UnbackfillableStance` rather than a branch, so adding a stance is a compile error instead of a bank that silently drops out.
5. `MAX_BACKFILL_ASKS` (12, one per month of the longest supported window) has been reached.

Otherwise the next bound is the **end of the oldest day held** — inclusive, so that day is asked for again. The exclusive bound this replaced (the day _before_ the oldest row) assumed provider truncation is day-aligned. It is not: a bank that caps by row count can hand back the first `N` rows of a day and withhold the rest, and a bound set before that day makes those withheld rows unreachable for good. Re-asking the day costs the rows already held being re-served, which `trackOverlap` removes below.

**The loop's termination guarantee survives that change:** if the re-ask yields nothing genuinely new, `oldest` stays where it was, the same bound is derived again, and a bound that does not move strictly backwards stops the walk. No separate zero-progress counter is needed. The bound is set to the _end_ of the day rather than its start because one bank — Leumi — encodes the bound as an instant (RFC 1123) rather than a date; for every other bank both render identically under `YYYYMMDD`.

One case stays out of reach by construction: a **single day holding more rows than the provider's page cap**. No date bound can split a day, so narrowing cannot recover it. That is a reporting problem, not a narrowing one.

Providers answer in whole periods, so a narrowed request routinely re-serves rows the previous one already delivered. `trackOverlap` (`Mediator/Scrape/RawOverlap.ts`) removes them. It builds one `OverlapCollapse` per walk, which returns an `IOverlapResult` for each reply; `trackAccountOverlap` starts the one each account's backfill walk carries across its rounds. The collapse counts each held row once (`countCopy`, `Mediator/Scrape/Multiset.ts`), as the walk's held rows grow, so its cost stays linear in the rows held rather than re-counting them on every reply. It is a **multiset** difference on the raw row, not a set difference: a row is dropped only while an unconsumed byte-identical copy is still held. Two genuinely distinct purchases can serialize identically — same day, same merchant, same amount — and a set difference would delete one of them silently. This is narrower than [duplicate collapse](#duplicate-collapse-opt-in-and-only-when-redundancy-is-proven) on purpose: there the redundancy is the provider's and needs a declared key; here we caused it by asking twice, so identity is the whole test.

The coverage assessment runs **per account**, not per page, and on the raw rows before the start-window trims them. Per page it would fire on almost every page of every card issuer by construction — an August page cannot reach a February start — and after trimming it would be circular, since trimming is precisely what guarantees nothing predates the start.

For a quiet `windowEnd` account whose rows genuinely stop short of `startDate`, the loop spends exactly one extra request: it comes back with nothing older, the bound fails to move, and the walk ends logging `bound did not move`. That request is the point — it is what distinguishes a quiet account from a capped one, which a single response never can.

A shape may also walk backwards on its own, using a cap the bank states in the response — [Hapoalim](../banks/hapoalim.md#truncated-transaction-windows) does. A shape-level walk is the more precise of the two where a bank declares a cap, because it never spends the probe request on a quiet account; the generic loop is the floor beneath every bank that declares nothing.

The two do **not** compose safely by default, and it is worth being blunt about why. A shape walk reaches past `startDate` on its own, so the window afterwards assesses as `covered` and `planBackfill` asks for nothing — the generic loop is masked. Anything the shape walk lost is therefore lost for the run. That is not a reason to remove either mechanism; it is the reason a shape that walks its own pages must declare `pagesMayOverlap: true`, which makes each page boundary an inclusive re-ask joined by `trackOverlap` (see [Hapoalim](../banks/hapoalim.md#truncated-transaction-windows)). A shape that walks pages under an exclusive boundary and declares nothing is silently trusting its own walk to be lossless.

Two limits are worth stating plainly, because neither raises an error:

- **A `covered` verdict is not a guarantee the bank never truncates.** It says the rows in hand reach the requested start on this run. An account quiet enough to fit under a provider's cap will read `covered` every time until it is not.
- **`periodEnumeration` gaps are reported, not closed.** The loop refuses with the bank's own reason and the shortfall stays in the log rather than being silently absorbed.

Both limits concern what the loop cannot recover. What it can always report is whether it tried and fell short. `collectAccountRows` returns an `ICollectedRows` — the rows plus `isBackfillExhausted` — so an exhausted walk is distinguishable from a covered one at the call site, not only in the log. Exhaustion means the loop **did** ask and the window still came back short, whether it ran out of asks or the bound stopped moving. A walk that never asked is **not** exhausted: that covers both the stance-forbidden case above and the ordinary case where the first response already reached the start. Conflating the two would mark every `periodEnumeration` bank and every quiet account as short, which is the same false-positive the audit avoids by saying `unproven` instead of `truncated`.

The flag folds per account into `IScrapeState.backfillExhausted` — `some` across the accounts, mirroring how `balanceDegraded` folds — and the POST audit (`Mediator/Scrape/WindowCompletenessAudit.ts`) raises it to a **warning**, so a shortfall is visible in `pipeline.log` without reading every per-round line. It deliberately does not feed `isDegradedScrapeState`: a short window is a reporting fact, not a reason to re-run the scrape.

### Where the audit cannot see

The audit reads the rows a shape returns. Two known cases sit upstream of that, so a gap there is invisible to it:

- **Leumi double-encodes its payload.** Transactions arrive as a JSON string inside the `jsonResp` field rather than as JSON. A parse that fails, or a schema drift inside that inner string, yields zero rows — which the audit reports as an empty account, indistinguishable from an account that genuinely had no activity.
- **A provider may hold less than the caller asks for.** OneZero refuses movements older than roughly a year, so its walk stops at that floor and a caller asking for two years receives one. The floor is a property of the provider, fixed against the current date, so it is measured from the wall clock and deliberately exempt from ESLint §20 — measuring it from a narrowed window end would push it earlier than the provider actually serves. The shortfall is reported by the audit and refused by `planBackfill` with OneZero's `providerCursor` reason: reported, not closed.

A canary (`WindowDeclaredCanary.test.ts`) keeps the cross-bank contract from drifting behind the product: every bank declaring a stance in the source tree must appear in it. ESLint §20 covers the other half, keeping a shape's window bound tied to `scrapeWindowEnd(ctx)`.

## Duplicate collapse — opt-in, and only when redundancy is proven

`fetchPaginated` filters each page through a `PageMerge` — a two-argument function over the rows already held and the page just fetched that returns the page rows to keep. The paginator appends them to one accumulator in place rather than copying the accumulator per page. Its default is `keepEveryRow` (`Strategy/Fetch/Pagination.ts`), which keeps the whole page, so under that default a provider that ignores the cursor and re-serves a page emits every row on it twice. A shape declaring `pagesMayOverlap: true` gets `buildOverlapMerge` (`Mediator/Scrape/OverlapMerge.ts`) instead, which runs each page through one `trackOverlap` collapse built for the walk — the same multiset difference the backfill re-ask uses, applied at every page boundary rather than once at the end, with each held row counted once. PayBox solves the problem a third way, inside its own cursor logic.

The paginator also halts on a **repeated cursor**: if a provider hands back the cursor it was just given, the walk stops and keeps what it has rather than spinning to `MAX_PAGES`. The guard is cursor identity and not accumulator length on purpose — Yahav walks month chunks and an empty month is legitimate, so a length-based guard would truncate it at the first quiet month.

`MAX_PAGES` behind it is a runaway backstop, not a budget, and is sized so it cannot fire on legitimate work. That sizing matters because of which end it truncates: month-chunked shapes walk **oldest-first**, so a walk cut short at the ceiling loses the most **recent** months — and the window guardrails would not report it, because they assert the old end of the range against `startDate`. At 300 a month-chunked walk spans 25 years, beyond any Israeli bank's retention, while a genuine non-terminating walk still stops. A ceiling halt is always a WARN naming the reason and the row count. A second ceiling bounds the rows a walk holds rather than the pages it fetches — see [Run bounds](#run-bounds-accounts-and-rows).

`collapseDuplicates` (`Mediator/Scrape/TxnDedup.ts`) is the generic mechanism, and it is **off unless a shape declares `transactions.dedupKeyFields`**. `refineTxns` passes an `IDedupArgs` (`txns`, `keyFields`, `label`) and receives an `IDedupResult` (`kept`, `collapsed`, `collisions`). **No bank declares a key today**, so behaviour is unchanged for all of them.

That default is not caution for its own sake — it is what the captured traffic showed. Neither obvious key is safe:

| Candidate key                            | Measured result                                                                                                                                                                       |
| ---------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `identifier`                             | Not unique. Beinleumi repeats one identifier across **33 of 42** distinct rows; Leumi and Yahav repeat theirs too. Collapsing on it would have deleted most of a Beinleumi statement. |
| `date` + `chargedAmount` + `description` | Collides on genuinely distinct rows — Isracard and Amex each carry one such pair. Two identical coffees on the same day are two transactions, not one.                                |

So a declared key only nominates candidates. A row is removed **only when its key _and_ its full content match a row already kept**. A key that matches while the content differs is a mis-declared key: the row is kept and `collisions` rises, which warns. Nothing is lost while a wrong key is in place — but the warning says the collapse cannot be trusted and the key must be corrected or withdrawn.

Reproduce those measurements before declaring a key for a bank.

## bootstrap — one-shot session-context seeding

Some api-direct banks cannot sign their first data call until an
**unsigned** exchange call hands back per-session key material. The
optional `bootstrap` hook runs a single dispatch before the account
walk and merges its result into the mediator session context.

`buildBootstrapDispatchArgs` turns the step's shape into the same
dispatch args the scrape steps use (so the bootstrap call rides the
identical transport). The step's `extractPatch(args: IBootstrapExtractArgs)`
reads the response body plus the current context and returns a
`Procedure<SessionContextPatch>` — a procedure carrying the partial
context that the phase read-merges onto the live session context,
preserving `uId` / `token` / `deviceId16Hex` while adding the new
material. The extract is fail-closed: a missing or malformed exchange
response aborts the run rather than scraping unsigned. The read-merge
is `mergeSessionContext` (`ApiDirectScrapeSessionMerge.ts`), the same
helper the [response session](#response-session) stores its patch with.

A bank that needs several calls before its reads declares `bootstrap`
as an ordered list. The steps run one after another: each step's patch
is merged before the next step dispatches, so a later step's
`bodyTemplate` can `$ref` an earlier patch (`carry.<field>`). The first
failed call or extraction stops the list and aborts the run; the later
steps never dispatch. An empty list is the same as no bootstrap. A
single step (PayBox) behaves exactly as before. A step's optional `name`
(`login`, `portfolio`) is the name its response-session failures carry;
an unnamed step is `bootstrap`.
