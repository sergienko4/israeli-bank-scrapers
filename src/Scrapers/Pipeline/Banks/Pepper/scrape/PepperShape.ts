/**
 * Pepper scrape shape — pure data declaration consumed by the generic
 * API-direct scrape driver. Numeric cursor (1-based page
 * number), posted + pending rows merged per page, termination when
 * totalCount is reached or a page underfills. Helpers split into
 * PepperShapeHelpers.ts (customer/balance) + PepperShapeTxns.ts.
 */

import { randomUUID } from 'node:crypto';

import type {
  HeaderMap,
  IApiDirectScrapeShape,
} from '../../../Phases/ApiDirectScrape/IApiDirectScrapeShape.js';
import { BALANCE_UNKNOWN } from '../../../Phases/ApiDirectScrape/IApiDirectScrapeShape.js';
import type { Brand } from '../../../Types/Brand.js';
import type { IActionContext } from '../../../Types/PipelineContext.js';
import createRunSlot, { type IRunSlot } from '../../../Types/RunSlot.js';
import type { IPepperCreds } from '../PepperCreds.js';

/** Pepper user id (phone without country code) — branded for Rule #15. */
type PepperUserId = Brand<string, 'PepperUserId'>;
import {
  accountNumberOf,
  balanceExtract,
  balanceIsAbsent,
  balanceVars,
  countDiscovered,
  customerVars,
  extractAccounts,
  type IPepperAcct,
} from './PepperShapeHelpers.js';
import { txnsExtractPage, txnsVars } from './PepperShapeTxns.js';

/** Pepper Android client version header (from APK manifest). */
const APP_VERSION = '11.5.1-202603051858';

/** The client id each run sends as `x-pepper-id`. */
const PEPPER_ID: IRunSlot<string> = createRunSlot();

/** Israeli country-code prefix carried by the international-flat form. */
const IL_COUNTRY_CODE = '972';

/**
 * Resolve the x-user-id header — Pepper uses the phone without the
 * country-code prefix (local-only form).
 *
 * Pepper's `phoneNumberFormat` is `'international-flat'`, and the
 * API-direct ACTION rejects anything that cannot be normalised to it,
 * so by the time this runs the credential is guaranteed to read
 * `972XXXXXXXXX`. The x-user-id header is a SEPARATE concern from the
 * body (header vs body) and expects the subscriber digits alone, so this
 * helper strips the `972` prefix.
 *
 * It deliberately does not repair any other shape. Rewriting a malformed
 * value here would paper over a broken upstream invariant inside a header
 * builder; the credential boundary is the one place allowed to reject.
 * @param ctx - Action context carrying credentials.
 * @returns x-user-id string (empty when phone absent).
 */
function userIdOf(ctx: IActionContext): PepperUserId {
  const creds = ctx.credentials as unknown as IPepperCreds;
  const candidate = creds.phoneNumber as unknown;
  const raw = typeof candidate === 'string' ? candidate : '';
  if (raw.startsWith(IL_COUNTRY_CODE)) return raw.slice(IL_COUNTRY_CODE.length) as PepperUserId;
  return raw as PepperUserId;
}

/**
 * The current run's x-pepper-id: drawn once and sent on every call of the run,
 * so runs in one process (any user, concurrent or later) are never linked by
 * a shared id. Outside a run each call draws its own.
 * @returns The run's client id.
 */
function pepperIdOfRun(): string {
  const held = PEPPER_ID.read();
  if (held !== false) return held;
  const drawn = randomUUID();
  PEPPER_ID.write(drawn);
  return drawn;
}

/**
 * Build the per-call GraphQL header set for a given queryname.
 * x-transaction-id is fresh per call, x-pepper-id fixed for the run, and
 * x-user-id follows the credentials.
 * @param queryname - GraphQL operation name.
 * @returns Function that produces the header map at call time.
 */
function dynamicHeaders(queryname: string): (ctx: IActionContext) => HeaderMap {
  return (ctx): HeaderMap => ({
    queryname,
    'x-pepper-id': pepperIdOfRun(),
    'x-user-id': userIdOf(ctx),
    appversion: APP_VERSION,
    'x-transaction-id': randomUUID(),
  });
}

/** Pepper shape declaration — passed to the API-direct scrape driver. */
const PEPPER_SHAPE: IApiDirectScrapeShape<IPepperAcct, number> = {
  stepName: 'PepperScrape',
  accountNumberOf,
  customer: {
    buildVars: customerVars,
    extractAccounts,
    countDiscovered,
    extraHeaders: dynamicHeaders('UserDataV2'),
  },
  balance: {
    buildVars: balanceVars,
    extract: balanceExtract,
    isAbsent: balanceIsAbsent,
    // A rejected balance call must not discard a scrape whose transactions are
    // already in hand (issue #550). Pepper HAS a real figure, so no number
    // would be honest here — the account is published without a balance.
    fallbackOnFail: BALANCE_UNKNOWN,
    extraHeaders: dynamicHeaders('fetchAccountBalance'),
  },
  transactions: {
    buildVars: txnsVars,
    extractPage: txnsExtractPage,
    windowNarrowing: 'windowEnd',
    extraHeaders: dynamicHeaders('Transactions'),
  },
};

export default PEPPER_SHAPE;
