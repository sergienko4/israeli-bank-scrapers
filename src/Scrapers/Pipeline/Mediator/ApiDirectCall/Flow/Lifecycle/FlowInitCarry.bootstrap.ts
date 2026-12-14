/**
 * Bootstrap helpers: sha256-prefix-16 and JWT-claim extraction — each
 * surfacing a string Procedure for the dispatcher. The random kinds live in
 * `FlowInitCarry.random.ts`.
 */

import { createHash } from 'node:crypto';

import { ScraperErrorTypes } from '../../../../../Base/ErrorTypes.js';
import describeJsonParseFailure from '../../../../Types/JsonParseFailure.js';
import type { Procedure } from '../../../../Types/Procedure.js';
import { fail, isOk, succeed } from '../../../../Types/Procedure.js';
import { carryWarmOf } from '../WarmStartKind.js';
import {
  evalRandomBootstrap,
  isRandomBootstrap,
  type RandomBootstrap,
} from './FlowInitCarry.random.js';
import type {
  Creds,
  IJwtClaimArgs,
  IMakeJwtClaimArgs,
  ISeedScope,
  IStepJsonPathArgs,
  IWalkJsonCtx,
  SeedCarryBootstrapKind,
} from './FlowInitCarry.types.js';

/** Hex prefix length produced by the `'sha256-prefix-16'` bootstrap. */
const SHA256_PREFIX_LENGTH = 16;

/** Index of the JWT payload segment (between header and signature). */
const JWT_PAYLOAD_SEGMENT_INDEX = 1;

/** Bootstrap kinds whose generator reads creds. */
type ParameterisedBootstrap = Exclude<SeedCarryBootstrapKind, RandomBootstrap>;

/**
 * Standard failure for missing/empty source on sha256-prefix-16.
 * @param from - Creds field name.
 * @returns Procedure failure.
 */
function sha256MissingFail(from: string): Procedure<string> {
  return fail(
    ScraperErrorTypes.Generic,
    `sha256-prefix-16 bootstrap: creds.${from} missing or empty`,
  );
}

/**
 * Deterministically derive a 16-character hex prefix from another creds field.
 * @param from - Creds field name whose UTF-8 bytes are hashed.
 * @param creds - Caller credentials.
 * @returns Procedure with the 16-hex prefix (lowercase).
 */
function bootstrapSha256Prefix16(from: string, creds: Creds): Procedure<string> {
  const raw = creds[from];
  if (typeof raw !== 'string' || raw.length === 0) return sha256MissingFail(from);
  const digest = createHash('sha256').update(raw, 'utf8').digest('hex');
  const prefix = digest.slice(0, SHA256_PREFIX_LENGTH);
  return succeed(prefix);
}

/**
 * Step the json-path walker one segment forward.
 * @param args - Cursor + segment + walk context bundle.
 * @returns Updated cursor procedure.
 */
function stepJsonPath(args: IStepJsonPathArgs): Procedure<unknown> {
  const { acc, segment, ctx } = args;
  if (!isOk(acc)) return acc;
  const cursor = acc.value;
  if (cursor === null || typeof cursor !== 'object') {
    return fail(ScraperErrorTypes.Generic, `jwt-claim: path '${ctx.path}' miss at '${segment}'`);
  }
  return succeed((cursor as Record<string, unknown>)[segment]);
}

/**
 * Coerce the final walker cursor to a string Procedure.
 * @param walked - Walker outcome.
 * @param path - Dotted path (for diagnostics).
 * @returns Procedure with the string value.
 */
function coerceWalkedString(walked: Procedure<unknown>, path: string): Procedure<string> {
  if (!isOk(walked)) return walked;
  if (typeof walked.value !== 'string') {
    return fail(ScraperErrorTypes.Generic, `jwt-claim: path '${path}' non-string`);
  }
  return succeed(walked.value);
}

/**
 * Walk a dotted path through a record-of-records, returning the leaf string.
 * @param root - Decoded JWT payload (untyped JSON).
 * @param path - Dotted path (e.g. `pl.uId`).
 * @returns Procedure with the leaf string.
 */
function walkJsonPath(root: unknown, path: string): Procedure<string> {
  const segments = path.split('.');
  const seed: Procedure<unknown> = succeed(root);
  const ctx: IWalkJsonCtx = { path };
  const walked = segments.reduce<Procedure<unknown>>(
    (acc, segment) => stepJsonPath({ acc, segment, ctx }),
    seed,
  );
  return coerceWalkedString(walked, path);
}

/**
 * Decode + parse one base64url JWT segment.
 * @param payloadB64 - Raw base64url-encoded JWT payload segment.
 * @returns Procedure with the parsed value or fail.
 */
function tryParseJwtSegment(payloadB64: string): Procedure<unknown> {
  try {
    const decoded = Buffer.from(payloadB64, 'base64url').toString('utf8');
    const parsed = JSON.parse(decoded) as unknown;
    return succeed(parsed);
  } catch (error) {
    const reason = describeJsonParseFailure(error);
    return fail(ScraperErrorTypes.Generic, `jwt-claim: payload decode failed: ${reason}`);
  }
}

/**
 * Decode a JWT payload from base64url and parse it as JSON.
 * @param jwt - JWT string (three base64url-encoded segments).
 * @returns Procedure with the parsed payload.
 */
function decodeJwtPayload(jwt: string): Procedure<unknown> {
  const segments = jwt.split('.');
  if (segments.length !== 3) {
    return fail(ScraperErrorTypes.Generic, 'jwt-claim: JWT must have 3 segments');
  }
  const payloadB64 = segments[JWT_PAYLOAD_SEGMENT_INDEX];
  return tryParseJwtSegment(payloadB64);
}

/** Where a jwt-claim reads its JWT, and the name a failure gives it. */
interface IJwtSource {
  readonly name: string;
  readonly value: unknown;
}

/**
 * Where a jwt-claim reads its JWT. The carry warm start's own creds field
 * holds the stored token, which the warm restore has already opened and
 * checked into the carry, so that field is read from the carry: a cold start
 * or a refused token leaves no claim. Any other field is read from creds.
 * @param args - Bootstrap args bundle.
 * @returns The source's name and value.
 */
function jwtSourceOf(args: IJwtClaimArgs): IJwtSource {
  const { creds, config, carry } = args.scope;
  const warm = carryWarmOf(config);
  if (warm !== false && warm.credsField === args.from) {
    return { name: `carry.${warm.carryField}`, value: carry[warm.carryField] };
  }
  return { name: `creds.${args.from}`, value: creds[args.from] };
}

/**
 * Surface a missing/empty source — strict fails fast, optional yields ''.
 * @param args - Args bundle.
 * @param name - The source's name, for the failure.
 * @returns Procedure with empty string (optional) or fail (strict).
 */
function emptySourceOutcome(args: IJwtClaimArgs, name: string): Procedure<string> {
  if (args.optional) return succeed('');
  const reason = `jwt-claim bootstrap: ${name} missing or empty`;
  return fail(ScraperErrorTypes.Generic, reason);
}

/**
 * Decode a JWT and walk to one claim.
 * @param jwt - Compact JWT.
 * @param claim - Dotted path into the payload.
 * @returns Procedure with the leaf string.
 */
function claimOf(jwt: string, claim: string): Procedure<string> {
  const decoded = decodeJwtPayload(jwt);
  if (!isOk(decoded)) return decoded;
  return walkJsonPath(decoded.value, claim);
}

/**
 * Decode the JWT at the bootstrap's source and walk to `args.claim`.
 * @param args - Bootstrap args bundle.
 * @returns Procedure with the leaf string; '' for an optional miss.
 */
function bootstrapJwtClaim(args: IJwtClaimArgs): Procedure<string> {
  const source = jwtSourceOf(args);
  const jwt = source.value;
  if (typeof jwt !== 'string' || jwt.length === 0) return emptySourceOutcome(args, source.name);
  const claimed = claimOf(jwt, args.claim);
  if (isOk(claimed) || !args.optional) return claimed;
  return succeed('');
}

/**
 * Build the bootstrapJwtClaim args bundle from a discriminated descriptor.
 * @param args - Bootstrap descriptor + seed scope bundle.
 * @returns IJwtClaimArgs bundle.
 */
function makeJwtClaimArgs(args: IMakeJwtClaimArgs): IJwtClaimArgs {
  const { bootstrap, scope } = args;
  return {
    from: bootstrap.from,
    claim: bootstrap.claim,
    optional: bootstrap.optional === true,
    scope,
  };
}

/**
 * Dispatch parameterised bootstrap kinds (everything except the random ones).
 * @param bootstrap - Discriminated bootstrap descriptor (non-random kind).
 * @param scope - Credentials, config and the carry so far.
 * @returns Procedure with the bootstrap-produced value.
 */
function evalParameterisedBootstrap(
  bootstrap: ParameterisedBootstrap,
  scope: ISeedScope,
): Procedure<string> {
  const { creds } = scope;
  if (bootstrap.kind === 'sha256-prefix-16') return bootstrapSha256Prefix16(bootstrap.from, creds);
  const args = makeJwtClaimArgs({ bootstrap, scope });
  return bootstrapJwtClaim(args);
}

/**
 * Dispatch a bootstrap kind to its generator.
 * @param bootstrap - Discriminated bootstrap descriptor.
 * @param scope - Credentials, config and the carry so far.
 * @returns Procedure with the bootstrap-produced value.
 */
function evalBootstrap(bootstrap: SeedCarryBootstrapKind, scope: ISeedScope): Procedure<string> {
  if (isRandomBootstrap(bootstrap)) return evalRandomBootstrap(bootstrap);
  return evalParameterisedBootstrap(bootstrap, scope);
}

export default evalBootstrap;
