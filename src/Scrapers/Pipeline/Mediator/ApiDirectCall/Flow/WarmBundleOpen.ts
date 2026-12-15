/**
 * The pipeline's warm-bundle opener. Device identity and the warm-start
 * strategy both open a carry-bundle token through it, so a warm run decodes
 * the token, and derives a keyed bundle's key, once (`WarmBundleRunMemo.ts`).
 */

import createWarmBundleMemo from './WarmBundleRunMemo.js';
import { decodeWarmBundle } from './WarmCarryBundle.js';

/** Open a stored bundle; an equal open later in the same run reuses the decode. */
const OPEN_WARM_BUNDLE = createWarmBundleMemo(decodeWarmBundle);

export default OPEN_WARM_BUNDLE;
