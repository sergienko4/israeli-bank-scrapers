/**
 * PayBox warm-token bootstrap: the `uId` seed reads the JWT the warm restore
 * opened from a published `v1.` envelope, and a token the restore refuses
 * leaves the cold login to fill `uId`, because the bootstrap is optional.
 */

import type { IApiDirectCallConfig } from '../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/ConfigContracts/index.js';
import { encodeRawCarry } from '../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/WarmRawCarry.js';
import { carryWarmOf } from '../../../../../Scrapers/Pipeline/Mediator/ApiDirectCall/Flow/WarmStartKind.js';
import { assertOk } from '../../../../Helpers/AssertProcedure.js';
import { callOfModule } from '../../../../Helpers/BankConfigModule.js';
import { restoredInitialCarry, uidJwt } from '../../Mediator/ApiDirectCall/Flow/WarmSeedCarry.js';

const CALL_PATH = '../../../../../Scrapers/Pipeline/Registry/Config/PipelineBankConfigPayBox.js';
const PHONE = '972500000000';
const UID = 'syn-paybox-uId';

/**
 * Load the PayBox call config.
 * @returns The config literal.
 */
async function loadCall(): Promise<IApiDirectCallConfig> {
  const mod = (await import(CALL_PATH)) as Record<string, unknown>;
  return callOfModule(mod);
}

/**
 * Wrap a raw JWT in the config's PayBox envelope.
 * @param config - PayBox call config.
 * @param raw - Raw JWT.
 * @returns The envelope token.
 */
async function wrap(config: IApiDirectCallConfig, raw: string): Promise<string> {
  const warm = carryWarmOf(config);
  if (warm === false || warm.provider === undefined || warm.accountFields === undefined) {
    throw new RangeError('PayBox warm start is not bound');
  }
  const token = await encodeRawCarry(
    { provider: warm.provider, accounts: [PHONE], tagKey: warm.accountTagKey ?? '' },
    raw,
  );
  assertOk(token);
  return token.value;
}

describe('PayBox warm-token bootstrap', () => {
  it('reads uId from the JWT inside a published envelope', async (): Promise<void> => {
    const config = await loadCall();
    const jwt = uidJwt(UID);
    const token = await wrap(config, jwt);
    const creds = { phoneNumber: PHONE, otpLongTermToken: token };
    const carry = await restoredInitialCarry(config, creds);
    assertOk(carry);
    expect(carry.value.uId).toBe(UID);
  });

  it('reads uId from a legacy raw JWT', async (): Promise<void> => {
    const config = await loadCall();
    const jwt = uidJwt(UID);
    const carry = await restoredInitialCarry(config, { phoneNumber: PHONE, otpLongTermToken: jwt });
    assertOk(carry);
    expect(carry.value.uId).toBe(UID);
  });

  it('keeps the cold path open when the inner JWT is malformed', async (): Promise<void> => {
    const config = await loadCall();
    const token = await wrap(config, 'not-a-jwt');
    const creds = { phoneNumber: PHONE, otpLongTermToken: token };
    const carry = await restoredInitialCarry(config, creds);
    assertOk(carry);
    expect(carry.value.uId).toBe('');
  });

  it('keeps the cold path open for an envelope bound to another phone', async (): Promise<void> => {
    const config = await loadCall();
    const warm = carryWarmOf(config);
    if (warm === false || warm.provider === undefined) throw new RangeError('unbound config');
    const raw = uidJwt(UID);
    const foreign = await encodeRawCarry(
      { provider: warm.provider, accounts: ['972500000099'], tagKey: warm.accountTagKey ?? '' },
      raw,
    );
    assertOk(foreign);
    const creds = { phoneNumber: PHONE, otpLongTermToken: foreign.value };
    const carry = await restoredInitialCarry(config, creds);
    assertOk(carry);
    expect(carry.value.uId).toBe('');
  });

  it('keeps the cold path open when the stored token is unusable', async (): Promise<void> => {
    const config = await loadCall();
    const creds = { phoneNumber: PHONE, otpLongTermToken: 'v1.not-a-json-body' };
    const carry = await restoredInitialCarry(config, creds);
    assertOk(carry);
    expect(carry.value.uId).toBe('');
  });
});
