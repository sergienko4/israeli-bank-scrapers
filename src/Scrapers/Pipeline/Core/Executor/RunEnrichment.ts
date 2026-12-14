/**
 * Credential enrichment inside the execution's run scope, so the caller's
 * signal and the run deadline bound the bank's hook as they bound a phase.
 */

import { ScraperErrorTypes } from '../../../Base/ErrorTypes.js';
import type { ScraperCredentials } from '../../../Base/Interface.js';
import { errorNameOf } from '../../Types/ErrorUtils.js';
import { fail, type Procedure, succeed } from '../../Types/Procedure.js';
import type { IPipelineDescriptor } from '../PipelineDescriptor.js';
import { abortRefusal } from './PipelineReducer.js';

/**
 * Let the bank fill credentials it can derive itself, when it declares a hook.
 * @param descriptor - Built pipeline descriptor.
 * @param credentials - Normalized caller credentials.
 * @returns The enriched credentials, or the hook's failure.
 */
async function enrichedCredentials(
  descriptor: IPipelineDescriptor,
  credentials: ScraperCredentials,
): Promise<Procedure<ScraperCredentials>> {
  if (descriptor.enrichCredentials === undefined) return succeed(credentials);
  return descriptor.enrichCredentials(credentials);
}

/**
 * Turn a throw or rejection from the enrichment hook into a typed failure
 * naming only the error class: the hook reads credentials, so its message
 * never reaches the result.
 * @param error - The caught value.
 * @returns A `Generic` failure naming the error class.
 */
function enrichmentThrew(error: unknown): Procedure<ScraperCredentials> {
  const errorName = errorNameOf(error);
  return fail(ScraperErrorTypes.Generic, `credential enrichment threw: ${errorName}`);
}

/**
 * Enrich credentials between two abort checks. An aborted run never starts
 * the hook, and an abort that fires while it runs — the deadline, say — wins
 * over its outcome. A key derivation cannot be interrupted, so the run stops
 * once the hook settles.
 * @param descriptor - Built pipeline descriptor.
 * @param credentials - Normalized caller credentials.
 * @returns The enriched credentials, the hook's failure, or the abort failure.
 */
async function enrichInRun(
  descriptor: IPipelineDescriptor,
  credentials: ScraperCredentials,
): Promise<Procedure<ScraperCredentials>> {
  const before = abortRefusal();
  if (before !== false) return before;
  const enriched = await enrichedCredentials(descriptor, credentials).catch(enrichmentThrew);
  const after = abortRefusal();
  return after === false ? enriched : after;
}

export default enrichInRun;
