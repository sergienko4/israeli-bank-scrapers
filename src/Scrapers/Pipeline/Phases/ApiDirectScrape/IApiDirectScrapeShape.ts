/**
 * ApiDirectScrape shape — generic per-bank contract consumed by the
 * buildApiDirectScrapePhase factory. Pure data: WK query labels,
 * variable builders, response unwrappers, pagination cursor shape.
 * Zero bank-name coupling here.
 *
 * Unified-flow extensions (commit 1.F):
 *   - `urlTag` per step → REST dispatch via `apiPost` (defaults to
 *     GraphQL via `apiQuery` when absent, preserving Pepper/OneZero).
 *   - `bodyTemplate` per step → hydrated by the SAME `JsonValueTemplate`
 *     engine the login flow uses, against a scope whose `carry` is the
 *     post-login session-context. Lets banks (PayBox) declare class-y
 *     `auth: { ... }` envelopes as data, not code.
 *   - `signer` at shape root → SAME `IAesSignerConfig` type as the
 *     login flow's signer; the dispatcher applies `attachBodySignature`
 *     to each scrape-step body using the configured pointer (typically
 *     `/auth/signature`).
 *   - `extractAccounts({body, sessionContext})` → can read the
 *     post-login carry without a dedicated accounts endpoint.
 *   - `customer.skipFetch` → skip the network call entirely when
 *     accounts derive purely from session-context (PayBox uId case).
 */

import type { WindowCaveat } from '../../../../WindowCoverage.js';
import type {
  IAesSignerConfig,
  IBodyDigestConfig,
  JsonValueTemplate,
} from '../../Mediator/ApiDirectCall/ConfigContracts/index.js';
import type { IDeclaredRowSpec } from '../../Mediator/Scrape/CoverageAudit/DeclaredRows.js';
import type { IEvidenceLedger } from '../../Mediator/Scrape/CoverageAudit/EvidenceLedger.js';
import type { WKUrlOrLiteral } from '../../Registry/WK/UrlsWK.js';
import type { IPage } from '../../Strategy/Fetch/Pagination.js';
import type { ApiPostData } from '../../Types/Domain/ApiPostData.js';
import type { IActionContext } from '../../Types/PipelineContext.js';
import type { Procedure } from '../../Types/Procedure.js';
import type { IWindowRequestPolicy } from '../../Types/WindowNarrowing.js';

/** Opaque headers map (shape step may declare per-call extraHeaders). */
export type HeaderMap = Record<string, string>;

/**
 * REST verb for a `urlTag`-dispatched scrape step. Defaults to `POST`
 * (preserves every existing body-dispatch bank: PayBox/OneZero/Pepper).
 * GET banks — whose accounts / balance / transactions ride path + query
 * params (Discount, Max, VisaCal) — declare `method: 'GET'`; the driver
 * then calls `apiGet` with the resolved URL and the step's opts, and sends
 * no request body.
 */
export type ScrapeHttpMethod = 'GET' | 'POST';

/**
 * What the driver tells a header producer about the call it is building
 * headers for. On balance and transactions calls `accountId` is the
 * shape's `callAccountIdOf(acct)`, or `accountNumberOf(acct)` when the shape
 * declares none; it is absent on bootstrap, customer and the customer's
 * secondary identity GET, which belong to no account.
 */
export interface IScrapeCallInfo {
  readonly accountId?: string;
}

/**
 * extraHeaders may be a static map (OneZero) or a function producing
 * a map on every call (Pepper — per-request UUIDs). The driver calls
 * the function at call time, never caches its result, and hands it the
 * call's {@link IScrapeCallInfo}; a one-argument function ignores it.
 */
export type ApiDirectScrapeHeadersLike =
  HeaderMap | ((ctx: IActionContext, call: IScrapeCallInfo) => HeaderMap);
/**
 * Opaque variables object — GraphQL variables, a template scope, or a REST
 * body. A REST POST step may instead return a top-level array
 * ({@link ApiPostData}); dispatch refuses one wherever an object is needed.
 */
export type VarsMap = Record<string, unknown>;
/** Generic API response body — shape's extractor narrows as needed. */
export type ApiBody = Record<string, unknown>;

/** A shape-level check on a successful response body — see `checkBody`. */
export type BodyCheck = (body: ApiBody) => Procedure<ApiBody>;

/** Identity of a scrape response before its body is extracted. */
export type ScrapeOperation = 'bootstrap' | 'customer' | 'customer-secondary' | 'balance' | 'txns';

/** Optional body checks selected by scrape operation. */
export type OperationBodyChecks = Readonly<Partial<Record<ScrapeOperation, BodyCheck>>>;

/**
 * REST URL tag — when set, the driver dispatches via `bus.apiPost`
 * instead of the GraphQL default. The producer variants take the
 * relevant per-call inputs (ctx / acct / cursor) so banks can pick
 * different endpoints per account kind (PayBox wallet vs debit).
 */
type CustomerUrlTag = WKUrlOrLiteral | ((ctx: IActionContext) => WKUrlOrLiteral);
type BalanceUrlTag<TAcct> = WKUrlOrLiteral | ((acct: TAcct) => WKUrlOrLiteral);
export type TxnsUrlTag<TAcct, TCursor> =
  WKUrlOrLiteral | ((acct: TAcct, cursor: TCursor | false, ctx: IActionContext) => WKUrlOrLiteral);

/**
 * Bundle passed to {@link IApiDirectScrapeCustomerStep.extractAccounts}.
 * Carries both the parsed response body and the post-login
 * session-context so banks whose accounts derive from login state
 * (e.g. PayBox `uId` from `/loginBySms`) can read it back without a
 * dedicated accounts endpoint.
 */
export interface IExtractAccountsArgs {
  readonly body: ApiBody;
  readonly sessionContext: Readonly<Record<string, unknown>>;
  /**
   * Response of the optional `customer.secondaryUrlTag` identity GET, or
   * `{}` when the shape declares none. Lets banks whose account identity
   * spans two calls (FIBI: `userData` accounts + a session-level
   * `accountType` lookup) fold both into each account reference. Existing
   * single-call banks ignore it.
   */
  readonly secondaryBody?: ApiBody;
}

/** Customer-step shape — fetches the account list once per scrape. */
export interface IApiDirectScrapeCustomerStep<TAcct> {
  readonly buildVars: (ctx: IActionContext) => ApiPostData;
  readonly extractAccounts: (args: IExtractAccountsArgs) => readonly TAcct[];
  /**
   * Optional — how many products the payload held BEFORE `extractAccounts`
   * filtered it. Declared only by shapes that exclude known-unsupported
   * products at discovery (Pepper, issue #550).
   *
   * <p>Excluding a product is a silent omission of money unless an operator
   * can see it happened, so when this hook reports more products than
   * `extractAccounts` kept, the driver logs the counts. Absent ⇒ the shape
   * filters nothing and the driver logs nothing, which is why the other
   * api-direct banks sharing this driver are unaffected.
   */
  readonly countDiscovered?: (args: IExtractAccountsArgs) => number;
  readonly extraHeaders?: ApiDirectScrapeHeadersLike;
  /** REST dispatch override; absent ⇒ GraphQL via apiQuery('customer'). */
  readonly urlTag?: CustomerUrlTag;
  /**
   * Optional secondary identity GET fired once, immediately after the
   * primary customer fetch. Its parsed response reaches `extractAccounts`
   * as `secondaryBody`. GET-only (carries no request body); absent ⇒
   * `secondaryBody` is `{}`. Used by FIBI banks whose transactions body
   * needs a session-level `accountType` the accounts call omits.
   */
  readonly secondaryUrlTag?: CustomerUrlTag;
  /** REST verb when `urlTag` is set; default POST. GET sends no body. */
  readonly method?: ScrapeHttpMethod;
  /**
   * Optional `JsonValueTemplate` body — when set, the dispatcher
   * hydrates this against the post-login scope (carry + creds +
   * config) and POSTs the result as the request body. Replaces
   * `buildVars` output for the actual wire payload when present.
   */
  readonly bodyTemplate?: JsonValueTemplate;
  /**
   * Skip the customer-step network call entirely — for banks whose
   * accounts are synthesised from session-context alone (PayBox
   * derives accounts from the `uId` carry slot captured during
   * login). `extractAccounts` still runs but with `body: {}`.
   */
  readonly skipFetch?: boolean;
}

/**
 * Sentinel meaning "the balance is real but we could not reach it".
 *
 * Declared as a shape's {@link IApiDirectScrapeBalanceStep.fallbackOnFail} so
 * a rejected balance call neither discards a scrape whose transactions are
 * already in hand nor publishes a substitute number the bank never sent.
 */
export const BALANCE_UNKNOWN = 'balance-unknown';

/** The {@link BALANCE_UNKNOWN} sentinel's type. */
export type BalanceUnknown = typeof BALANCE_UNKNOWN;

/** Balance-step shape — fetches one account's current balance. */
export interface IApiDirectScrapeBalanceStep<TAcct> {
  /**
   * Build the balance-call variables (REST body when `urlTag` is set).
   * Receives `ctx` — symmetric with the customer/transactions steps — so
   * banks whose balance body carries a runtime session token (Leumi's WCF
   * `SessionHeader.SessionID`) can read it back from the mediator
   * session-context. Shapes that ignore it keep their `(acct) => …` form.
   */
  readonly buildVars: (acct: TAcct, ctx: IActionContext) => ApiPostData;
  /**
   * Read the balance for one account.
   *
   * Receives the account alongside the response — symmetric with
   * `buildVars` and {@link IExtractPageArgs} — so a shape whose balance
   * already rode an earlier step's payload can answer without a second
   * call. Max carries its per-card cycle debit this way and pairs it with
   * `skipFetch`. Shapes that only need the response keep their
   * `(body) => …` form.
   *
   * Only consulted when {@link IApiDirectScrapeBalanceStep.isAbsent} does not
   * declare the figure missing, so it always answers a real number.
   */
  readonly extract: (body: ApiBody, acct: TAcct) => number;
  /**
   * Declare that a SUCCESSFUL response carried NO balance figure.
   *
   * Optional and consulted before `extract`. Without it a shape whose payload
   * lost its figure — a schema change, a partial response — can do no better
   * than coerce to `0`, which publishes a fabricated number that no consumer
   * can tell from a genuinely empty account and that sets no degraded flag.
   * Declaring absence instead makes the driver omit the account's `balance`
   * field and mark the scrape degraded.
   *
   * A shape whose balance is definitionally zero must NOT declare this — its
   * `0` is the true figure, not a missing one. A `card-cycle` issuer that
   * publishes a real next-debit figure (VisaCal) should.
   */
  readonly isAbsent?: (body: ApiBody, acct: TAcct) => boolean;
  readonly extraHeaders?: ApiDirectScrapeHeadersLike;
  /**
   * What to answer when the balance call FAILS; undefined → propagate the
   * failure and discard the whole scrape.
   *
   * {@link BALANCE_UNKNOWN} keeps the account and its transactions but
   * publishes no balance at all — the truthful answer for a bank that has a
   * real figure the failed call simply could not reach. A number substitutes
   * that literal value instead, which is only honest for a shape whose
   * balance is definitionally zero. Either way the scrape is flagged degraded.
   */
  readonly fallbackOnFail?: number | BalanceUnknown;
  /** REST dispatch override; absent ⇒ GraphQL via apiQuery('balance'). */
  readonly urlTag?: BalanceUrlTag<TAcct>;
  /** REST verb when `urlTag` is set; default POST. GET sends no body. */
  readonly method?: ScrapeHttpMethod;
  /** Optional body template — same semantics as customer.bodyTemplate. */
  readonly bodyTemplate?: JsonValueTemplate;
  /**
   * Skip the balance-step network call entirely.
   *
   * Two kinds of shape use it. PayBox's balance call answers 400 and
   * poisons the session, so it is never made and `extract` yields a
   * deterministic zero. Max instead carries its per-card cycle debit on the
   * account itself, so it skips the fetch because the value is already in
   * hand — not because none exists. VisaCal, Isracard and Amex fetch each
   * card's next debit and do not skip. Mirrors
   * {@link IApiDirectScrapeCustomerStep.skipFetch}.
   */
  readonly skipFetch?: boolean;
}

/**
 * Bundle passed to {@link IApiDirectScrapeTxnsStep.extractPage}.
 * Carries the per-account context so dispatching shapes (e.g. PayBox)
 * can pick the right branch on the first call where `cursor === false`.
 */
export interface IExtractPageArgs<TAcct, TCursor> {
  readonly body: ApiBody;
  readonly cursor: TCursor | false;
  readonly acct: TAcct;
  readonly ctx: IActionContext;
  /**
   * Where a shape-level guardrail reports row loss it alone can detect.
   *
   * Optional because most shapes have nothing to say and every existing test
   * fixture predates it; the pipeline always supplies one. A shape that owns
   * an ordering or completeness guard notes into it instead of only logging,
   * which is what lets the account's coverage verdict see the guard's finding.
   */
  readonly ledger?: IEvidenceLedger;
}

/**
 * How a bank's transactions request expresses the window's upper bound.
 * Re-exported from `Types/WindowNarrowing.ts`, where it is shared with the
 * Mediator that acts on the declaration.
 */
export type { WindowNarrowing } from '../../Types/WindowNarrowing.js';

/** Transactions-step shape — paginated per-account fetch. */
export interface IApiDirectScrapeTxnsStep<TAcct, TCursor> extends IWindowRequestPolicy {
  readonly buildVars: (acct: TAcct, cursor: TCursor | false, ctx: IActionContext) => ApiPostData;
  readonly extractPage: (args: IExtractPageArgs<TAcct, TCursor>) => IPage<object, TCursor>;
  /**
   * Whether consecutive pages of this step's walk can re-serve the same rows.
   *
   * A shape whose cursor re-asks a boundary **inclusively** — the only way to
   * recover rows a row-count cap withheld part-way through a day — receives
   * rows it already holds. Declaring this makes the paginator drop them by raw
   * row identity instead of concatenating. Absent means pages are disjoint and
   * concatenation is safe, which is true of every date-chunked walk.
   */
  readonly pagesMayOverlap?: boolean;
  readonly stop?: (acc: readonly object[], ctx: IActionContext) => boolean;
  readonly extraHeaders?: ApiDirectScrapeHeadersLike;
  /** REST dispatch override; absent ⇒ GraphQL via apiQuery('transactions'). */
  readonly urlTag?: TxnsUrlTag<TAcct, TCursor>;
  /** REST verb when `urlTag` is set; default POST. GET sends no body. */
  readonly method?: ScrapeHttpMethod;
  /**
   * Optional body template — banks whose transactions endpoint
   * accepts a structured class-y body declare it here. When set,
   * the dispatcher hydrates against a scope augmented with the
   * step's `buildVars` output bundled under `carry.<varName>`.
   */
  readonly bodyTemplate?: JsonValueTemplate;
  /**
   * Canonical field names that identify one row, enabling duplicate
   * collapse for this bank. Absent ⇒ no dedup, which is the default.
   *
   * Opt-in because collapsing is destructive and no obvious key is
   * safe: measured across captured traffic, `identifier` repeats
   * across distinct rows on three of nine banks, and a
   * date + amount + description composite collides on two more. A
   * declared key therefore only nominates candidates — a row is
   * removed only when its key *and* its full content match one
   * already kept, and a key that matches while content differs is
   * reported as mis-declared rather than acted on. See
   * `Mediator/Scrape/TxnDedup.ts` for the measurements a bank needs
   * to reproduce before declaring one.
   */
  readonly dedupKeyFields?: readonly string[];
  /**
   * Containers whose response states its own row count beside the rows,
   * enabling authoritative loss detection for this bank. Absent ⇒ only the
   * heuristic coverage audit applies, which is the default.
   *
   * A count is an oracle only when it sits beside the rows it counts.
   * Response-level totals were measured and rejected: Isracard/Amex's
   * `transactionsCount` summarises a whole billing cycle and never once
   * matched the extracted row count, so checking against it would warn on
   * every healthy run. See `Mediator/Scrape/CoverageAudit/DeclaredRows.ts`.
   */
  readonly declaredRowSpecs?: readonly IDeclaredRowSpec[];
  /**
   * Whether a hunted row belongs to this account.
   *
   * Declared only by banks whose response carries **every** account merged, so
   * the per-account extractor legitimately returns a subset. Without it the
   * coverage audit hunts the whole body and reports every *other* account's
   * rows as loss — a WARN on every page of every run, forever.
   *
   * Absent means the response is already scoped to one account, which is the
   * case for every bank but Max. Declared rather than inferred: whether a
   * response is merged is part of a bank's hard model, not something the
   * generic audit should guess at.
   */
  readonly auditOwnsRow?: (row: object, acct: TAcct) => boolean;
  /**
   * Whether a hunted row is a transaction at all.
   *
   * Declared only by banks whose transactions table also carries a row the
   * canonical mapper can read but that is not a movement — Mizrahi's balance
   * line, dated today with the balance as its amount. Without it the coverage
   * audit counts that row as unread and downgrades the window on every page
   * that reaches today.
   *
   * Absent means every row the mapper can read is a transaction, which is the
   * case for every bank but Mizrahi. Declare the same predicate the extractor
   * filters with, so the audit and the extractor cannot drift.
   */
  readonly auditIsTxnRow?: (row: object) => boolean;
}

/**
 * Balance fetch outcome: the figure plus whether it came from a fallback.
 *
 * `value` is ABSENT when the balance is unknown — either the call failed
 * under {@link BALANCE_UNKNOWN} or a successful response carried no
 * figure. Absent is not `0`: the driver omits the account's optional
 * `balance` field so an unknown balance never masquerades as an empty one.
 */
export interface IBalanceOutcome {
  readonly value?: number;
  readonly degraded: boolean;
  /** The fallback answered an auth-shaped (401/403) balance failure. */
  readonly authRejected?: boolean;
}

/**
 * Read-only summary of a completed scrape, handed to a shape's optional
 * {@link IApiDirectScrapeShape.resultGuard}. Carries only the signals a
 * fail-closed guard needs — never PII, never raw rows.
 */
export interface IApiDirectScrapeGuardSummary {
  readonly accountCount: number;
  readonly totalTxns: number;
  readonly balanceDegraded: boolean;
  /** Post-mapping evidence; absent when no ledger snapshot is available. */
  readonly observedCaveats?: readonly WindowCaveat[];
}

/**
 * Session-context patch a bootstrap step deposits. The driver MERGES it
 * into the existing session-context snapshot (never replaces), so the
 * post-login identity fields (`uId`, `token`, `deviceId16Hex`) survive.
 */
export type SessionContextPatch = Readonly<Record<string, unknown>>;

/** Bundle handed to a bootstrap step's patch extractor. */
export interface IBootstrapExtractArgs {
  readonly body: ApiBody;
  readonly ctx: IActionContext;
}

/**
 * Optional pre-scrape BOOTSTRAP step. Dispatched exactly once, before
 * the customer step, through the same signed-POST
 * machinery the scrape steps use (shape-level `signer` + `secrets`). Its
 * parsed response body is handed to `extractPatch`, whose returned patch
 * is merged into the mediator session-context so later steps — and the
 * transport-level request signer — can read the deposited values.
 *
 * <p>PayBox uses one step to fetch + decrypt its per-session HMAC signing
 * key (`getKey`) before the authenticated reads that now require signed
 * request headers. A bank that needs several calls first declares them as
 * an ordered list; a later step's body can `$ref` an earlier step's patch.
 */
export interface IApiDirectScrapeBootstrapStep {
  /** Name this call's response-session failures carry; `bootstrap` when absent. */
  readonly name?: string;
  readonly urlTag: WKUrlOrLiteral;
  readonly method?: ScrapeHttpMethod;
  readonly buildVars: (ctx: IActionContext) => VarsMap;
  readonly bodyTemplate?: JsonValueTemplate;
  readonly extraHeaders?: ApiDirectScrapeHeadersLike;
  readonly extractPatch: (args: IBootstrapExtractArgs) => Procedure<SessionContextPatch>;
}

/** What a response-session patch reads from one successful scrape answer. */
export interface IResponseSessionArgs {
  /** The answer's body, after the shape's `checkBody`. */
  readonly body: ApiBody;
  /** The declared headers the answer carried, by lower-case name. */
  readonly headers: Readonly<Record<string, string>>;
  /** HTTP status of the answer. */
  readonly status: number;
  readonly ctx: IActionContext;
}

/**
 * Session state a bank rotates on every scrape answer: the response
 * headers to read and the patch built from each answer.
 */
export interface IResponseSessionSpec {
  /** Response header names the patch reads, in any case. */
  readonly headers: readonly string[];
  /**
   * Builds the session-context patch; a failure fails the call. A throw is
   * converted to a typed failure naming `responseSession.patch` and the error
   * class, never the thrown message.
   */
  readonly patch: (args: IResponseSessionArgs) => Procedure<SessionContextPatch>;
}

/**
 * Shape a bank plugs into buildApiDirectScrapePhase.
 *
 * <p>A shape that cannot build a truthful value rejects the payload rather than
 * fabricating one, and the phase guards the seven callbacks that read a payload
 * or decide the walk: {@link IApiDirectScrapeCustomerStep.extractAccounts},
 * {@link IApiDirectScrapeBalanceStep.isAbsent},
 * {@link IApiDirectScrapeBalanceStep.extract},
 * {@link IApiDirectScrapeTxnsStep.extractPage},
 * {@link IApiDirectScrapeTxnsStep.stop},
 * {@link IWindowRequestPolicy.validatePlan} and
 * {@link IApiDirectScrapeBootstrapStep.extractPatch}. Their throws become a
 * typed `Generic` failure carrying `shape <callback> threw: <error class>`
 * instead of an escaping exception, which keeps the scrape inside its `Procedure`
 * contract and lets `runScrapeWithRecovery` see a warm-session failure and retry
 * once.
 *
 * <p>The dispatch-argument builders (`accountNumberOf`, the `buildVars` family,
 * URL and header producers) run earlier, while a request is assembled, and are
 * not guarded: their throw stays a programming error and reaches
 * `PipelineExecutor`'s cleanup catch, not the recover-once path.
 */
export interface IApiDirectScrapeShape<TAcct, TCursor> {
  readonly stepName: string;
  readonly accountNumberOf: (acct: TAcct) => string;
  /**
   * The account id header producers receive in {@link IScrapeCallInfo}
   * when the API names an account differently from the user-facing
   * `accountNumberOf` (Discount's `AccountNumber` is the Titan path id).
   */
  readonly callAccountIdOf?: (acct: TAcct) => string;
  /**
   * True for a credit-card issuer, false or absent for a bank account.
   *
   * Card issuers report a charge as a POSITIVE number — "you owe 122.17" —
   * while a bank reports the same movement as negative. The mapper flips the
   * sign for the former and leaves the latter alone, so it has to know which
   * it is looking at.
   *
   * This is a fact about the INSTITUTION, which is why it is declared here
   * instead of sniffed from the payload. The mapper used to infer it from the
   * presence of a `dealSumType` field, which only some issuers send: every
   * other card issuer was silently treated as a bank, and its charges came out
   * positive — recorded as money received rather than spent. Nothing failed
   * and no row was dropped; the amounts were simply inverted.
   *
   * Optional so every existing shape keeps its current behaviour: absent means
   * "not a card issuer", which is what a bank shape wants.
   */
  readonly isCardIssuer?: boolean;
  /**
   * Optional pre-scrape bootstrap — one step or an ordered list of
   * {@link IApiDirectScrapeBootstrapStep}. Runs once before the customer
   * step; each patch is merged into session-context before the next step
   * dispatches, and the first failure aborts the scrape.
   * Absent ⇒ no bootstrap.
   */
  readonly bootstrap?: IApiDirectScrapeBootstrapStep | readonly IApiDirectScrapeBootstrapStep[];
  /**
   * Optional class-y body-pointer signer applied to every scrape-step
   * body before POST. Same `IAesSignerConfig` type used by the login
   * flow — only the `bodySignatureField` pointer differs (typically
   * `/auth/signature` for post-login envelopes). Absent ⇒ no body
   * signing (Pepper/OneZero pattern).
   */
  readonly signer?: IAesSignerConfig;
  /**
   * Optional body digest header on every REST object POST, computed after
   * `signer` over the exact JSON bytes sent. GET, array POST and GraphQL
   * steps carry none. Absent ⇒ no digest.
   */
  readonly bodyDigest?: IBodyDigestConfig;
  /**
   * Optional crypto secrets exposed to the shape-level signer's
   * `keyRef: 'config.secrets.<name>'` lookup. Banks that body-sign
   * scrape calls (PayBox) plug the same `secrets` block their login
   * config carries — the dispatcher merges it into the synthetic
   * scope-config that backs `$ref` resolution.
   */
  readonly secrets?: Readonly<Record<string, string>>;
  /**
   * Optional check run on every successful scrape response — bootstrap,
   * customer (and its secondary identity GET), balance and transactions —
   * before the step reads it. For banks that report a failure inside an
   * HTTP 200 body (an expired session, say): returning a failure makes the
   * call fail as a non-2xx would, so balance falls back and the phase's
   * recovery runs, instead of the body yielding nothing silently. A throw is
   * converted to the same typed failure, naming the check and the error class,
   * never the thrown message. Absent ⇒ every 2xx body is used as-is.
   */
  readonly checkBody?: BodyCheck;
  /**
   * Optional checks selected by operation and run before `checkBody`.
   * Unlisted operations retain the existing global-check behavior.
   */
  readonly checkBodyByOperation?: OperationBodyChecks;
  /**
   * Whether a failed scrape call names only the call and its HTTP status,
   * never the response text. Omitted text is the default; set `false` to let
   * a bank's own text reach the failure. `withApiDirect` copies it from the
   * login config's `omitBankText`, so a bank declares it once.
   */
  readonly omitBankText?: boolean;
  /**
   * Optional session read from every successful answer `dispatchStep`
   * returns — bootstrap, customer, balance and transactions — after
   * `checkBody`. The patch is merged into session-context before the next
   * call. A failed patch, a refused merge, or an answer whose headers never
   * reached the call's sink fails the call.
   * The customer secondary identity GET is not read. Absent ⇒ the
   * session-context changes only through bootstrap patches.
   */
  readonly responseSession?: IResponseSessionSpec;
  readonly customer: IApiDirectScrapeCustomerStep<TAcct>;
  readonly balance: IApiDirectScrapeBalanceStep<TAcct>;
  readonly transactions: IApiDirectScrapeTxnsStep<TAcct, TCursor>;
  /**
   * Optional fail-closed guard run in the phase POST stage. Receives a
   * PII-free {@link IApiDirectScrapeGuardSummary} and returns a failure
   * Procedure to abort the run (e.g. zero transactions from a degraded
   * warm session) or `succeed(undefined)` to pass through. Build bank-specific
   * checks with `resultGuardFromPolicy`. The universal zero-account floor
   * always runs first and can reject the run without invoking this guard; a
   * custom guard adds checks only after the floor passes, and
   * `succeed(undefined)` passes only the custom check. Absent ⇒ only the floor
   * runs.
   */
  readonly resultGuard?: (summary: IApiDirectScrapeGuardSummary) => Procedure<void>;
}
