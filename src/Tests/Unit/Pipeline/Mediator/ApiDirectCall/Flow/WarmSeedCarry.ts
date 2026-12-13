/**
 * The jwt-claim seed from a warm token: a JWT carrying a `pl.uId` claim, and
 * a flow's initial carry built the way a prime builds it — from what the warm
 * restore accepted, or from nothing when it refuses the stored token.
 *
 * Kept apart from `WarmStartFixtures.ts`: these import the restore itself,
 * and a suite that mocks the logger before importing the strategy must not
 * load that graph through a static fixture import.
 */

import type { IApiDirectCallConfig } from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/ConfigContracts/index.js';
import buildInitialCarry from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/Lifecycle/FlowInitCarry.build.js';
import { restoreWarmSeed } from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/Lifecycle/TokenStrategyFromConfig.warm.js';
import { makeJwtExpiringInWithClaims } from '../../../../../Helpers/Jwt.js';
import { makeStubMediator } from './StubMediator.js';

/** What `buildInitialCarry` returns. */
type InitialCarryOutcome = ReturnType<typeof buildInitialCarry>;

/**
 * A JWT carrying the bootstrap's `pl.uId` claim, fresh for an hour.
 * @param uid - Claim value.
 * @returns Compact JWT.
 */
function uidJwt(uid: string): string {
  return makeJwtExpiringInWithClaims(3600, { pl: { uId: uid } });
}

/**
 * Restore the stored warm token, then build the initial carry from it.
 * @param config - Call config.
 * @param creds - Caller credentials, including any stored token.
 * @returns The initial carry procedure.
 */
async function restoredInitialCarry(
  config: IApiDirectCallConfig,
  creds: Readonly<Record<string, unknown>>,
): Promise<InitialCarryOutcome> {
  const bus = makeStubMediator({ responses: [], captures: [] });
  const restored = await restoreWarmSeed({ config, bus, creds });
  const initialCarry = restored === false ? {} : restored;
  return buildInitialCarry(config, creds, initialCarry);
}

export { restoredInitialCarry, uidJwt };
