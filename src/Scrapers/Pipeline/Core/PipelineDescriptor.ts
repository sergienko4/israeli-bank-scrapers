/**
 * Pipeline descriptor — the output of PipelineBuilder.
 * Contains the ordered list of phases to execute.
 */

import type { ScraperCredentials, ScraperOptions } from '../../Base/Interface.js';
import type { CredRule } from '../Mediator/ApiDirectCall/ConfigContracts/index.js';
import type BasePhase from '../Phases/Base/BasePhase.js';
import type { IMtlsInvokeOptions } from '../Types/Domain/MtlsInvokeTypes.js';
import type { Procedure } from '../Types/Procedure.js';

/** A bank's always-required credential fields and their rules. */
interface ICredentialPolicy {
  readonly requiredCreds?: Readonly<Record<string, CredRule>>;
}

/** Descriptor produced by PipelineBuilder, consumed by PipelineExecutor. */
interface IPipelineDescriptor {
  readonly options: ScraperOptions;
  readonly phases: readonly BasePhase[];
  /** Bank-declared required credentials, checked at the public boundary. */
  readonly credentialPolicy?: ICredentialPolicy;
  /**
   * Optional bank hook that fills credentials it can derive itself — a
   * device signature generated per host, for example. Runs once per scrape
   * inside the run, before any phase, so the caller's signal and the deadline
   * bound it. A failure stops the run before a request; a throw or rejection
   * is a `Generic` failure naming only the error class.
   */
  readonly enrichCredentials?: (
    credentials: ScraperCredentials,
  ) => Promise<Procedure<ScraperCredentials>>;
  /**
   * Optional test transport for mocked mTLS suites; production leaves it
   * undefined and uses node:https with the default timeout.
   */
  readonly mtls?: IMtlsInvokeOptions;
}

/**
 * Factory that builds a pipeline descriptor for a specific bank.
 *
 * <p>OCP: this is the only pipeline-registry contract Core declares — it knows
 * NOTHING about concrete banks. The bank -> factory map lives in the Banks
 * layer (`Banks/PipelineRegistry.ts`), so adding a bank touches only
 * `Banks/**`. The `CoreBankIndependence` architecture test enforces that Core
 * carries zero imports of `Banks/**`.
 */
type PipelineFactory = (options: ScraperOptions) => Procedure<IPipelineDescriptor>;

export type { IPipelineDescriptor, PipelineFactory };
