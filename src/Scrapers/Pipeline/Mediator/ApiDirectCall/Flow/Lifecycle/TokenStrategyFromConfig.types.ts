/**
 * Type aliases + interfaces for the TokenStrategyFromConfig cluster.
 */

import type { IStoredCookie } from '../../../../Types/Domain/CookieSession.js';
import type { PersistentAuthStateCallback } from '../../../../Types/Domain/PersistentAuthInput.js';
import type { ITokenBus } from '../../../../Types/Domain/TokenBus.js';
import type { ITokenContext } from '../../../../Types/Domain/TokenContext.js';
import type { Procedure } from '../../../../Types/Procedure.js';
import type ITokenStrategy from '../../../Api/ITokenStrategy.js';
import type {
  IApiDirectCallConfig,
  IPersistentAuthConfig,
  PersistentAuthKind,
} from '../../ConfigContracts/index.js';
import type { JsonValue } from '../../Envelope/JsonPointer.js';
import type { IPersistentAuthStateV1 } from '../../PersistentAuthStateCodec.js';

/** Generic creds shape — strategies read named fields via config. */
type GenericCreds = Readonly<Record<string, unknown>>;

/** No durable options, or a bank whose config has no persistent-auth block. */
interface ILegacyAuthMode {
  readonly kind: 'legacy';
}

/** Validated inputs every durable mode carries — never the raw options. */
interface IDurableAuthModeBase {
  /** The bank's persistent-auth block, already narrowed to present. */
  readonly block: IPersistentAuthConfig;
  /** Caller hook that stores replacement state before a bearer is used. */
  readonly onUpdate: PersistentAuthStateCallback;
  /** Maximum wait for that callback, in milliseconds. */
  readonly callbackTimeoutMs?: number;
  /** Normalised account the durable state is bound to. */
  readonly account: string;
}

/** Callback without state: enroll through the existing flow, then publish. */
interface IDurableEnrollMode extends IDurableAuthModeBase {
  readonly kind: 'enroll';
}

/** State with callback: replay the stored token, or renew it on the bound device. */
interface IDurableResumeMode extends IDurableAuthModeBase {
  readonly kind: 'resume';
  /** Opaque state as supplied; decoded and validated before any request. */
  readonly encodedState: string;
}

/** A mode that owns device-bound state — everything except legacy. */
type DurableAuthMode = IDurableEnrollMode | IDurableResumeMode;

/** A completed flow's outcome: the state to publish and the carry to expose. */
interface ISettledFlow {
  readonly state: IPersistentAuthStateV1;
  readonly carrySnapshot: Readonly<Record<string, JsonValue>>;
}

/** Durable device-auth mode, resolved once before any auth request. */
type PersistentAuthMode = ILegacyAuthMode | DurableAuthMode;

/**
 * Extended ITokenStrategy exposing the most recent long-term token
 * + the post-login carry snapshot captured during a fresh flow.
 */
interface IConfigTokenStrategy extends ITokenStrategy<GenericCreds> {
  getLatestLongTermToken(): string;
  getLatestCarrySnapshot(): Readonly<Record<string, JsonValue>>;
  /** Whether the most recent prime reused a cached warm seed (vs cold flow). */
  lastPrimeWasWarm(): boolean;
  /**
   * Whether the stored seed was refused by local validation, before
   * any request went out. Distinguishes "we never asked the bank" from "the
   * bank said no", which read identically from the warm flag alone.
   */
  warmSeedRejectedLocally(): boolean;
  /**
   * How the warm attempt failed, as a ScraperErrorTypes tag, or '' when none
   * was attempted or it succeeded. The cold retry fires on any primeInitial
   * failure except a WAF block, so without this the fallback warning can only
   * guess.
   *
   * <p>The tag, never the message: banks echo credentials into `errorMessage`
   * (see PiiRedactor/ErrorLog, CodeQL js/clear-text-logging #28).
   */
  warmAttemptFailureType(): string;
  /**
   * Re-grants a rejected session in-run: a `carry-bundle` login resumes
   * from its private carry and cookie stash; every other kind logs in cold.
   */
  primeRecover: NonNullable<ITokenStrategy<GenericCreds>['primeRecover']>;
  /**
   * Whether the last in-run mint resumed the session rather than logging in
   * cold. Absent on a strategy that cannot resume.
   */
  lastRecoveryResumed?(): boolean;
}

/** Args for runConfiguredFlow — respects 3-param ceiling. */
interface IRunFlowArgs {
  readonly config: IApiDirectCallConfig;
  readonly bus: ITokenBus;
  readonly creds: GenericCreds;
  readonly companyId: ITokenContext['companyId'];
  readonly initialCarry?: Readonly<Record<string, JsonValue>>;
  readonly startStepIndex?: number;
}

/** Mutable capture slot updated on every successful flow. */
interface ILongTermTokenSlot {
  latest: string;
  latestCarrySnapshot: Readonly<Record<string, JsonValue>>;
  /** True when the last prime reused a cached warm seed; false on cold flow. */
  usedWarmPath?: boolean;
  /**
   * True when a supplied seed was refused by `restoreWarmSeed`, so it was never
   * sent; false when none was supplied. Only `primeInitial` writes it — a
   * later cold retry must not erase the reason the warm path was skipped.
   */
  warmSeedRejectedLocally?: boolean;
  /** ScraperErrorTypes tag from the warm attempt, when one was made and failed. */
  warmAttemptFailureType?: string;
  /**
   * Cold logins this run has already started. A cold flow replays the bank's
   * login from the beginning, walking the step that sends the SMS, so this is
   * the count of messages the run has cost. Capped at one per run: the
   * mediator refreshes once per rejected request, and without a counter a
   * session the bank keeps refusing spends one message per call.
   */
  coldFlowsStarted?: number;
  /**
   * Authorization header the run's one cold flow produced, absent until that
   * flow succeeds.
   *
   * <p>Kept so a budget refusal can hand back the session the run already
   * paid an SMS for instead of discarding it. Without this a warm resume that
   * is rejected *after* its own 401 already triggered the run's cold login
   * would fail the whole scrape, even though a valid bearer had just been
   * minted and installed.
   *
   * <p>Written on cold successes only, deliberately. A warm bearer reaching
   * this field would be surrendered on refusal even though the 401 that
   * forced the cold login is proof the bank had already rejected it — the run
   * would retry a known-dead token instead of surfacing the real diagnosis.
   * Distinct from `latest`, which holds the long-term token (OneZero's
   * `idToken`) rather than the bearer.
   */
  latestHeaderValue?: string;
  /**
   * Cookies an `isolate` hand-off moved out of the jar when the last login
   * finished. Values are secrets; never log them.
   */
  handoffCookies?: readonly IStoredCookie[];
  /** True when the last in-run mint resumed the session; false after a cold login. */
  lastMintResumed?: boolean;
  /**
   * Durable mode the strategy was built for; absent means legacy. Held here
   * rather than in creds or carry because it carries the caller's state and
   * storage callback, which must never reach templates, snapshots or logs.
   */
  readonly persistentAuth?: DurableAuthMode;
}

/** Subset of IFlowResult consumed by captureFlowResult. */
interface IFlowCapture {
  readonly longTermToken: string;
  readonly carrySnapshot: Readonly<Record<string, JsonValue>>;
}

/** What restoring and exporting a warm token read from a run. */
type IWarmRunArgs = Pick<IRunFlowArgs, 'config' | 'bus' | 'creds'>;

/** The carry a resumed flow starts from. */
type WarmCarry = Readonly<Record<string, JsonValue>>;

/** The carry a stored token restores, or false when the cold login runs. */
type WarmRestore = Promise<WarmCarry | false>;

/** The token a finished flow publishes for the next warm start ('' for none). */
type WarmPublish = Promise<string>;

/** Args for makeWarmArgs — respects 3-param ceiling. */
interface IMakeWarmArgs {
  readonly config: IApiDirectCallConfig;
  readonly bus: ITokenBus;
  readonly creds: GenericCreds;
  /** The carry the warm-start kind restored from the stored token. */
  readonly initialCarry: Readonly<Record<string, JsonValue>>;
  readonly companyId: ITokenContext['companyId'];
}

/** Args bundle for primeInitialImpl / primeFreshImpl. */
interface IPrimeArgs {
  readonly config: IApiDirectCallConfig;
  readonly bus: ITokenBus;
  readonly ctx: ITokenContext;
  readonly creds: GenericCreds;
  readonly slot: ILongTermTokenSlot;
}

/** What the local gate concluded about the caller's stored seed. */
interface IWarmSeedVerdict {
  /** The caller put a value in the seed field (any type but empty). */
  readonly supplied: boolean;
  /** The seed passed the local restoration checks and will be used. */
  readonly accepted: boolean;
}

/** Args for createTokenStrategyFromConfig. */
interface ICreateTokenStrategyArgs {
  readonly config: IApiDirectCallConfig;
  readonly name?: string;
  /** Resolved durable mode; omitted or legacy keeps the existing behaviour. */
  readonly persistentAuth?: PersistentAuthMode;
}

/** The legacy flow runner a durable primer borrows, injected to keep imports acyclic. */
type RunConfiguredFlow = (
  args: IRunFlowArgs,
  slot: ILongTermTokenSlot,
) => Promise<Procedure<string>>;

/** One durable prime, its block narrowed to a single persistent-auth kind. */
interface IDurablePrimeArgs<TKind extends PersistentAuthKind> {
  readonly prime: IPrimeArgs;
  readonly mode: DurableAuthMode;
  readonly block: Extract<IPersistentAuthConfig, { readonly kind: TKind }>;
  readonly runFlow: RunConfiguredFlow;
}

/** Strategy bindings — the 5 functions exposed by the strategy (without name). */
type IStrategyBindings = Omit<IConfigTokenStrategy, 'name'>;
export type {
  DurableAuthMode,
  GenericCreds,
  IConfigTokenStrategy,
  ICreateTokenStrategyArgs,
  IDurablePrimeArgs,
  IFlowCapture,
  ILongTermTokenSlot,
  IMakeWarmArgs,
  IPrimeArgs,
  IRunFlowArgs,
  ISettledFlow,
  IStrategyBindings,
  IWarmRunArgs,
  IWarmSeedVerdict,
  PersistentAuthMode,
  RunConfiguredFlow,
  WarmCarry,
  WarmPublish,
  WarmRestore,
};
