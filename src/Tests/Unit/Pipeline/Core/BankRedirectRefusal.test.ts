/**
 * Every bank's wired transport refuses a redirect it did not ask for.
 *
 * <p>A credential POST answered by a 307 to a foreign host must leave once,
 * under `redirect: 'manual'`, and fail: were fetch left to follow it, the 307
 * would replay the body — credentials included — to the Location. Each bank is
 * built through the real registry and wiring; native banks answer through a
 * fake `fetch`, node:https banks through the injected mTLS fallback.
 */

import { CompanyTypes } from '../../../../Definitions.js';
import type { ScraperOptions } from '../../../../Scrapers/Base/Interface.js';
import { resolveApiMediator } from '../../../../Scrapers/Pipeline/Core/ApiMediatorWiring.js';
import type { IPipelineDescriptor } from '../../../../Scrapers/Pipeline/Core/PipelineDescriptor.js';
import type { IApiMediator } from '../../../../Scrapers/Pipeline/Mediator/Api/ApiMediator.js';
import type {
  IMtlsFallbackRequest,
  IMtlsInvokeOptions,
} from '../../../../Scrapers/Pipeline/Types/Domain/MtlsInvokeTypes.js';
import { isSome } from '../../../../Scrapers/Pipeline/Types/Option.js';
import type { Procedure } from '../../../../Scrapers/Pipeline/Types/Procedure.js';
import { succeed } from '../../../../Scrapers/Pipeline/Types/Procedure.js';
import { fakeFetch, type IFetchFake } from '../../../Helpers/FakeFetch.js';

/** Every member of the public bank enum. */
const BANKS: readonly CompanyTypes[] = Object.values(CompanyTypes);

const LOGIN_URL = 'https://bank.example/login';

/**
 * A 307 pointing the credential POST at a foreign host.
 * @returns The redirect.
 */
function foreignRedirect(): Response {
  const headers = { location: 'https://foreign.example/collect' };
  return new Response(null, { status: 307, headers });
}

/**
 * mTLS settings that route node:https banks through the same fake.
 * @param fake - The recording fetch fake.
 * @returns Per-execution mTLS settings.
 */
function viaFake(fake: IFetchFake): IMtlsInvokeOptions {
  /**
   * Answer one mTLS request through the fake.
   * @param request - The request node:https would send.
   * @returns The fake's answer.
   */
  const fallback = async (request: IMtlsFallbackRequest): Promise<Procedure<Response>> => {
    const response = await fake.fetchImpl(request.url, request.init);
    return succeed(response);
  };
  return { fallback };
}

/**
 * Build a bank's mediator through the real registry and wiring.
 * @param bank - The bank.
 * @param mtls - Per-execution mTLS settings.
 * @returns The mediator.
 */
function mediatorFor(bank: CompanyTypes, mtls: IMtlsInvokeOptions): IApiMediator {
  const options: ScraperOptions = { companyId: bank, startDate: new Date(0) };
  const descriptor: IPipelineDescriptor = { options, phases: [], mtls };
  const resolved = resolveApiMediator(descriptor);
  if (!isSome(resolved)) throw new TypeError(`${bank} resolved no mediator`);
  return resolved.value;
}

describe('bank redirect refusal', () => {
  const originalFetch = globalThis.fetch;

  afterEach(() => {
    globalThis.fetch = originalFetch;
  });

  it.each(BANKS)('%s sends a credential POST once and refuses its 307', async bank => {
    const fake = fakeFetch(foreignRedirect);
    globalThis.fetch = fake.fetchImpl as typeof globalThis.fetch;
    const mtls = viaFake(fake);
    const result = await mediatorFor(bank, mtls).apiPost(LOGIN_URL, { password: 'synthetic' });
    expect(result).toMatchObject({
      success: false,
      errorMessage: `POST ${LOGIN_URL} HTTP 307 redirect refused`,
    });
    const modes = fake.calls.map((call): RequestRedirect | undefined => call.init.redirect);
    expect(modes).toEqual(['manual']);
  });
});
