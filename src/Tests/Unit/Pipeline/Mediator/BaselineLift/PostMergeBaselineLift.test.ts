/**
 * Coverage backfill — restores `test:pipeline` branches gate to >=95%
 * after merging PR #310 (Mode A/B hard gate) into PR #306. The merge
 * landed several Mediator helpers with happy-path-only coverage that
 * dropped the global pipeline branches threshold from 95.04% to 94.89%.
 *
 * Each test below targets ONE previously-uncovered branch in a
 * different module — pure, deterministic. The PR
 * description tracks a follow-up ticket
 * ("Phase 2 coverage tightening — lift branch buffer above 95.01")
 * to keep raising coverage; this file unblocks atomic landing of
 * the CR PR #306 cycle-2 fix without lowering the threshold.
 */

import { lengthTag } from '../../../../../Scrapers/Pipeline/Types/PiiRedactor/CommonHelpers.js';

describe('PostMergeBaselineLift — narrow coverage backfill', () => {
  it('lengthTag reports zero graphemes for empty input', () => {
    const tag = lengthTag('msg', '');
    expect(tag).toBe('<msg:0>');
  });
});
