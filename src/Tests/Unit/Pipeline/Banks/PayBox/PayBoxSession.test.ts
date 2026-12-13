/**
 * PayBox login session id: each run mints its own `pbsession`, and every
 * login request of that run sends the same value, so two users' logins in one
 * process never share a session id.
 */

import { CompanyTypes } from '../../../../../Definitions.js';
import type { IApiDirectCallConfig } from '../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/ConfigContracts/index.js';
import { runSmsOtpFlow } from '../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/Lifecycle/SmsOtpFlow.js';
import { registerWkUrl } from '../../../../../Scrapers/Pipeline/Registry/WK/UrlsWK.js';
import type { Procedure } from '../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { succeed } from '../../../../../Scrapers/Pipeline/Types/Procedure.js';
import { assertOk } from '../../../../Helpers/AssertProcedure.js';
import { callOfModule } from '../../../../Helpers/BankConfigModule.js';
import { makeJwtExpiringInWithClaims } from '../../../../Helpers/Jwt.js';
import {
  type IApiPostCapture,
  makeStubMediator,
} from '../../Mediator/ApiDirectCall/Flow/StubMediator.js';
import { FIXT_PHONE } from './PayBoxBusFactory.js';

/** PayBox call-config module, loaded dynamically per the test architecture rule. */
const CALL_PATH = '../../../../../Scrapers/Pipeline/Registry/Config/PipelineBankConfigPayBox.js';
/** Origin for the login URLs; the stub mediator never dials it. */
const SYNTHETIC_ORIGIN = 'https://example.test';
/** RFC 4122 UUID shape. */
const UUID = /^[\da-f]{8}-[\da-f]{4}-[\da-f]{4}-[\da-f]{4}-[\da-f]{12}$/;
/** Synthetic PayBox user id returned by the final login step. */
const UID = 'syn-paybox-uId';
/** Digits one synthetic SMS delivers. */
const OTP_DIGITS = '481902';

/** Synthetic login credentials: the fixture phone and a one-code retriever. */
const CREDS = {
  phoneNumber: FIXT_PHONE,
  /**
   * Hand back the one delivered code.
   * @returns The synthetic OTP digits.
   */
  otpCodeRetriever: (): Promise<string> => Promise.resolve(OTP_DIGITS),
} as const;

/**
 * Load the PayBox call config.
 * @returns The config literal.
 */
async function loadCall(): Promise<IApiDirectCallConfig> {
  const mod = (await import(CALL_PATH)) as Record<string, unknown>;
  return callOfModule(mod);
}

/**
 * Answer the three login steps in order: two access tokens, then the JWT.
 * @returns Scripted responses, oldest first.
 */
function loginReplies(): Procedure<unknown>[] {
  const jwt = makeJwtExpiringInWithClaims(3600, { pl: { uId: UID } });
  return [
    succeed({ content: { access_token: 'syn-access-1' } }),
    succeed({ content: { access_token: 'syn-access-2' } }),
    succeed({ content: { access_token: jwt, uId: UID } }),
  ];
}

/**
 * Run one cold PayBox login and collect the session id each request sent.
 * @param config - PayBox call config.
 * @returns The `pbsession` header of every login request, in order.
 */
async function sessionIdsOfOneRun(config: IApiDirectCallConfig): Promise<string[]> {
  const captures: IApiPostCapture[] = [];
  const responses = loginReplies();
  const bus = makeStubMediator({ responses, captures });
  const result = await runSmsOtpFlow({ config, bus, creds: CREDS, companyId: CompanyTypes.PayBox });
  assertOk(result);
  return captures.map((capture): string => capture.extraHeaders?.pbsession ?? '');
}

describe('PayBox login session id', () => {
  beforeAll(async (): Promise<void> => {
    const config = await loadCall();
    for (const step of config.steps) {
      registerWkUrl(step.urlTag, CompanyTypes.PayBox, `${SYNTHETIC_ORIGIN}/${step.urlTag}`);
    }
  });

  it('sends one id on every login request of a run', async () => {
    const config = await loadCall();
    const ids = await sessionIdsOfOneRun(config);
    const distinct = new Set(ids);
    expect(ids).toHaveLength(3);
    expect(distinct.size).toBe(1);
    expect(ids[0]).toMatch(UUID);
  });

  it('mints a new id for each run', async () => {
    const config = await loadCall();
    const first = await sessionIdsOfOneRun(config);
    const second = await sessionIdsOfOneRun(config);
    expect(second[0]).not.toBe(first[0]);
  });
});
