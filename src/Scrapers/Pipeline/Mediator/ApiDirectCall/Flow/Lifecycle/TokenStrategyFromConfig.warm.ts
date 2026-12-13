/**
 * Warm-start kinds for TokenStrategyFromConfig. A carry warm start replays the
 * stored token as a carry slot; a cookie-jar warm start replays it as the
 * session jar (`TokenStrategyFromConfig.jar.ts`); a carry-bundle warm start
 * replays several slots and, optionally, the jar
 * (`TokenStrategyFromConfig.bundle.ts`). The kind decides how the stored
 * token is restored, what a cold start resets, and what a flow publishes.
 */

import type {
  ICarryBundleWarmStart,
  ICarryWarmStart,
  ICookieJarWarmStart,
} from '../../ConfigContracts/index.js';
import { carryBundleWarmOf, carryWarmOf, cookieJarWarmOf } from '../WarmStartKind.js';
import { isColdStart } from './TokenStrategyFromConfig.budget.js';
import { exportBundle, restoreBundle } from './TokenStrategyFromConfig.bundle.js';
import { exportJar, restoreJar } from './TokenStrategyFromConfig.jar.js';
import { exportRawCarry, restoreRawCarry } from './TokenStrategyFromConfig.raw.js';
import { pickWarmSeed } from './TokenStrategyFromConfig.shared.js';
import type {
  IFlowCapture,
  IRunFlowArgs,
  IWarmRunArgs,
  WarmPublish,
  WarmRestore,
} from './TokenStrategyFromConfig.types.js';

/** How one warm-start kind restores a stored token, resets, and publishes the next. */
interface IWarmKindOps {
  /** Turn a stored token into the resumed flow's starting carry; false runs cold. */
  readonly restore: (stored: string) => WarmRestore;
  /** Clear what a stored token or a rejected resume left behind, before step 0. */
  readonly resetCold: () => true;
  /** The token a finished flow publishes for the next warm start. */
  readonly publish: (capture: IFlowCapture) => WarmPublish;
}

/**
 * Empty the session jar, so neither a stored jar nor the cookies a rejected
 * resume set reach the fresh session.
 * @param args - Config, bus and creds.
 * @returns True (ack contract).
 */
function clearJar(args: IWarmRunArgs): true {
  args.bus.cookies?.clear();
  return true;
}

/**
 * Empty the jar and stop presenting the client cert an earlier login
 * installed. The restored carry needs no reset: only a warm resume is
 * handed it, so a cold start begins from an empty carry.
 * @param args - Config, bus and creds.
 * @returns True (ack contract).
 */
function clearBundle(args: IWarmRunArgs): true {
  clearJar(args);
  args.bus.clientCert?.clear();
  return true;
}

/**
 * Nothing to reset: a carry token lives only in the carry.
 * @returns True (ack contract).
 */
function keepAll(): true {
  return true;
}

/**
 * Cookie-jar ops: the stored token is the session jar.
 * @param args - Config, bus and creds.
 * @param jar - Cookie-jar warm start.
 * @returns The kind's ops.
 */
function jarOps(args: IWarmRunArgs, jar: ICookieJarWarmStart): IWarmKindOps {
  return {
    /**
     * Import the stored jar.
     * @param stored - Stored token.
     * @returns An empty carry, or false when skipped.
     */
    restore: (stored: string): WarmRestore => restoreJar({ ...args, jar, stored }),
    /**
     * Empty the jar.
     * @returns True (ack contract).
     */
    resetCold: (): true => clearJar(args),
    /**
     * Encode the jar the login ended with.
     * @returns The jar token, or ''.
     */
    publish: (): WarmPublish => exportJar(args, jar),
  };
}

/**
 * Carry-bundle ops: the stored token holds the kept slots and, optionally, the jar.
 * @param args - Config, bus and creds.
 * @param bundle - Carry-bundle warm start.
 * @returns The kind's ops.
 */
function bundleOps(args: IWarmRunArgs, bundle: ICarryBundleWarmStart): IWarmKindOps {
  return {
    /**
     * Import the stored jar, then seed the kept slots.
     * @param stored - Stored token.
     * @returns The kept slots, or false when skipped.
     */
    restore: (stored: string): WarmRestore => restoreBundle({ ...args, bundle, stored }),
    /**
     * Empty the jar and drop the client cert.
     * @returns True (ack contract).
     */
    resetCold: (): true => clearBundle(args),
    /**
     * Encode the slots (and jar) the login ended with.
     * @param capture - The flow's outputs.
     * @returns The bundle token, or ''.
     */
    publish: (capture: IFlowCapture): WarmPublish => exportBundle(args, bundle, capture),
  };
}

/**
 * No carry warm start: nothing to restore or bind.
 * @returns No-op ops.
 */
function noCarryOps(): IWarmKindOps {
  return {
    /**
     * Seed no carry slot.
     * @returns An empty carry.
     */
    restore: (): WarmRestore => Promise.resolve({}),
    resetCold: keepAll,
    /**
     * Publish the flow's own token unchanged.
     * @param capture - The flow's outputs.
     * @returns The flow's long-term token.
     */
    publish: (capture: IFlowCapture): WarmPublish => Promise.resolve(capture.longTermToken),
  };
}

/**
 * Bind the restore step to one carry warm start.
 * @param args - Config, bus and creds.
 * @param warm - Carry warm start.
 * @returns A restore function.
 */
function carryRestore(args: IWarmRunArgs, warm: ICarryWarmStart): (stored: string) => WarmRestore {
  return (stored: string): WarmRestore => restoreRawCarry(args, warm, stored);
}

/**
 * Bind the publish step to one carry warm start.
 * @param args - Config, bus and creds.
 * @param warm - Carry warm start.
 * @returns A publish function.
 */
function carryPublish(
  args: IWarmRunArgs,
  warm: ICarryWarmStart,
): (capture: IFlowCapture) => WarmPublish {
  return (capture: IFlowCapture): WarmPublish => exportRawCarry(args, warm, capture.longTermToken);
}

/**
 * Carry ops: the stored token is one carry slot, and the flow's own token is
 * the next one.
 * @param args - Config, bus and creds.
 * @param warm - Carry warm start, or false when none is declared.
 * @returns The kind's ops.
 */
function carryOps(args: IWarmRunArgs, warm: ICarryWarmStart | false): IWarmKindOps {
  if (warm === false) return noCarryOps();
  return {
    restore: carryRestore(args, warm),
    resetCold: keepAll,
    publish: carryPublish(args, warm),
  };
}

/**
 * The ops of the config's warm-start kind.
 * @param args - Config, bus and creds.
 * @returns Ops for the declared kind; carry ops when there is none.
 */
function warmOpsOf(args: IWarmRunArgs): IWarmKindOps {
  const jar = cookieJarWarmOf(args.config);
  if (jar !== false) return jarOps(args, jar);
  const bundle = carryBundleWarmOf(args.config);
  if (bundle !== false) return bundleOps(args, bundle);
  const warm = carryWarmOf(args.config);
  return carryOps(args, warm);
}

/**
 * Turn the stored token into the resumed flow's starting carry.
 * @param args - Config, bus and creds.
 * @returns The starting carry, or false when the cold login should run.
 */
async function restoreWarmSeed(args: IWarmRunArgs): WarmRestore {
  const stored = pickWarmSeed(args.config, args.creds);
  if (stored === false) return false;
  const ops = warmOpsOf(args);
  return ops.restore(stored);
}

/**
 * Reset what the warm-start kind left behind before a cold login's step 0;
 * a warm resume keeps everything.
 * @param args - Run args about to start a flow.
 * @returns True (ack contract).
 */
function prepareColdStart(args: IRunFlowArgs): true {
  if (!isColdStart(args)) return true;
  const ops = warmOpsOf(args);
  return ops.resetCold();
}

/**
 * The token a finished flow publishes for the next warm start.
 * @param args - Config, bus and creds.
 * @param capture - The flow's outputs: its own token and carry.
 * @returns The token the warm-start kind publishes.
 */
function exportWarmToken(args: IWarmRunArgs, capture: IFlowCapture): WarmPublish {
  const ops = warmOpsOf(args);
  return ops.publish(capture);
}

export { exportWarmToken, prepareColdStart, restoreWarmSeed };
