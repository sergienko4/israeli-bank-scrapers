/**
 * Where the jwt-claim bootstrap reads its JWT: the warm start's own creds
 * field is read from the carry the warm restore seeded, never from creds, so
 * only a token the restore opened and checked yields the claim. Any other
 * field is read from creds. The PayBox config pins the bank-fallback key.
 */

import type { IApiDirectCallConfig } from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/ConfigContracts/index.js';
import buildInitialCarry from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/Lifecycle/FlowInitCarry.build.js';
import { encodeRawCarry } from '../../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/WarmRawCarry.js';
import { assertOk } from '../../../../../Helpers/AssertProcedure.js';
import { restoredInitialCarry, uidJwt } from './WarmSeedCarry.js';

const PHONE = '972500000000';
const EMAIL = 'syn@example.test';
const PASSWORD = 'syn-password';
const UID = 'syn-uId';

/**
 * A config whose only seed is the `pl.uId` claim.
 * @param warmStart - Warm-start block, or none.
 * @returns API-direct-call config.
 */
function configWith(warmStart?: IApiDirectCallConfig['warmStart']): IApiDirectCallConfig {
  return {
    flow: 'sms-otp',
    envelope: {},
    warmStart,
    seedCarryFromCreds: [
      {
        field: 'uId',
        bootstrap: {
          kind: 'jwt-claim',
          from: 'otpLongTermToken',
          claim: 'pl.uId',
          optional: true,
        },
      },
    ],
    steps: [],
  };
}

/** The bound warm start the tests exercise. */
const WARM = {
  credsField: 'otpLongTermToken',
  carryField: 'token',
  fromStepIndex: 1,
  provider: 'syn-bank',
  accountFields: ['phoneNumber', 'email'],
  accountTagKey: 'syn-fallback',
} as const;

/**
 * The warm config whose only seed is a strict `pl.uId` claim.
 * @param from - Creds field the claim names.
 * @returns API-direct-call config.
 */
function strictClaimConfig(from: string): IApiDirectCallConfig {
  const seed = { field: 'uId', bootstrap: { kind: 'jwt-claim', from, claim: 'pl.uId' } } as const;
  return { ...configWith(WARM), seedCarryFromCreds: [seed] };
}

describe('jwt-claim bootstrap warm source', () => {
  it('reads the claim from a keyed token the restore opened', async (): Promise<void> => {
    const raw = uidJwt(UID);
    const encoded = await encodeRawCarry(
      { provider: 'syn-bank', accounts: [PHONE, EMAIL], tagKey: PASSWORD },
      raw,
    );
    assertOk(encoded);
    const config = configWith(WARM);
    const creds = { phoneNumber: PHONE, email: EMAIL, password: PASSWORD };
    const carry = await restoredInitialCarry(config, { ...creds, otpLongTermToken: encoded.value });
    assertOk(carry);
    expect(carry.value.uId).toBe(UID);
  });

  it('reads the claim from a legacy raw JWT the restore seeded', async (): Promise<void> => {
    const raw = uidJwt(UID);
    const config = configWith(WARM);
    const carry = await restoredInitialCarry(config, { phoneNumber: PHONE, otpLongTermToken: raw });
    assertOk(carry);
    expect(carry.value.uId).toBe(UID);
  });

  it('never decodes the stored token itself on a cold start', (): void => {
    const raw = uidJwt(UID);
    const config = configWith(WARM);
    const carry = buildInitialCarry(config, { phoneNumber: PHONE, otpLongTermToken: raw }, {});
    assertOk(carry);
    expect(carry.value.uId).toBe('');
  });

  it('names the carry slot when a strict claim finds no restored token', (): void => {
    const strict = strictClaimConfig('otpLongTermToken');
    const raw = uidJwt(UID);
    const result = buildInitialCarry(strict, { phoneNumber: PHONE, otpLongTermToken: raw }, {});
    expect(result.success).toBe(false);
    if (!result.success) expect(result.errorMessage).toContain('carry.token missing or empty');
  });

  it('reads creds for a field other than the warm token', (): void => {
    const config = strictClaimConfig('sessionJwt');
    const raw = uidJwt(UID);
    const carry = buildInitialCarry(config, { phoneNumber: PHONE, sessionJwt: raw }, {});
    assertOk(carry);
    expect(carry.value.uId).toBe(UID);
  });

  it('reads creds when no warm start is configured', (): void => {
    const raw = uidJwt(UID);
    const config = configWith();
    const carry = buildInitialCarry(config, { phoneNumber: PHONE, otpLongTermToken: raw }, {});
    assertOk(carry);
    expect(carry.value.uId).toBe(UID);
  });
});
