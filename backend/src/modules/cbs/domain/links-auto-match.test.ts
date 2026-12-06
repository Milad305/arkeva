import { describe, expect, it } from 'vitest';
import type { CbsNode, LinkNode, PlanNode } from '../../planning/index.js';
import { computeAutoMatch, stripCodePrefix } from './links-auto-match.js';

const wbsNode = (id: string, parentId: string | null, code: string, title: string, isLeaf = true, isMilestone = false): PlanNode => ({
  id,
  parentId,
  sortOrder: 0,
  code,
  codeMode: 'auto',
  title,
  isLeaf,
  isMilestone,
  weightInParent: '25.0000',
  plannedStart: '2026-11-22',
  plannedFinish: '2026-12-22',
  measurementMethod: 'percent',
  unit: null,
  totalQuantity: null,
  steps: null,
  isCritical: null,
  totalFloatDays: null,
});

const cbsNode = (
  id: string,
  parentId: string | null,
  code: string,
  title: string,
  pricing: { mode: 'lump_sum'; lump: string } | { mode: 'unit_rate'; unit: string; qty: string; rate: string } | null,
): CbsNode => ({
  id,
  parentId,
  sortOrder: 0,
  code,
  title,
  isLeaf: pricing !== null,
  costType: 'subcontract',
  pricingMode: pricing ? pricing.mode : null,
  unit: pricing?.mode === 'unit_rate' ? pricing.unit : null,
  estimatedQuantity: pricing?.mode === 'unit_rate' ? pricing.qty : null,
  unitRate: pricing?.mode === 'unit_rate' ? pricing.rate : null,
  lumpSumAmount: pricing?.mode === 'lump_sum' ? pricing.lump : null,
  supplierNote: null,
});

describe('links-auto-match domain engine', () => {
  it('stripCodePrefix strips common CBS/WBS prefixes before digits only', () => {
    expect(stripCodePrefix('CBS-1.1.1.1')).toBe('1.1.1.1');
    expect(stripCodePrefix('C.1.2.3')).toBe('1.2.3');
    expect(stripCodePrefix('c_2.4')).toBe('2.4');
    expect(stripCodePrefix('WBS-3.1')).toBe('3.1');
    expect(stripCodePrefix('1.1.1.1')).toBe('1.1.1.1');
  });

  it('AC-CBS-13 — matches by exact_code, prefixed_code, path_and_title, unique_title while skipping milestones and ambiguous duplicates', () => {
    const wbs: PlanNode[] = [
      wbsNode('wg1', null, '1', 'بلوک 1', false),
      wbsNode('w1', 'wg1', '1.1', 'تجهیز کارگاه'),
      wbsNode('w2', 'wg1', '1.2', 'فونداسیون'),
      wbsNode('w3', 'wg1', '1.3', 'اسکلت فلزی'),
      wbsNode('w4', 'wg1', '1.4', 'محوطه‌سازی اختصاصی'),
      wbsNode('wm', 'wg1', '1.5', 'تحویل موقت', true, true), // milestone -> ignored
      wbsNode('wg2', null, '2', 'بلوک 2', false),
      wbsNode('w5', 'wg2', '2.1', 'کار مشترک بدون کد'),
      wbsNode('w6', 'wg2', '2.2', 'کار مشترک بدون کد'),
    ];
    const cbs: CbsNode[] = [
      cbsNode('cg1', null, 'CBS-1', 'بلوک 1', null),
      cbsNode('c1', 'cg1', '1.1', 'تجهیز', { mode: 'lump_sum', lump: '20000000' }), // exact_code
      cbsNode('c2', 'cg1', 'CBS-1.2', 'فونداسیون بلوک یک', { mode: 'unit_rate', unit: 'مترمکعب', qty: '10.0000', rate: '7000000' }), // prefixed_code
      cbsNode('c3', 'cg1', 'X-99', 'اسکلت فلزی', { mode: 'lump_sum', lump: '160000000' }), // path_and_title (بلوک 1 / اسکلت فلزی)
      cbsNode('c4', null, 'Y-88', 'محوطه سازی اختصاصی', { mode: 'lump_sum', lump: '40000000' }), // unique_title (ZWNJ normalized)
      cbsNode('c5', null, 'Z-1', 'کار مشترک بدون کد', { mode: 'lump_sum', lump: '10000000' }), // ambiguous (2 WBS leaves) -> unmatched
    ];

    const res = computeAutoMatch(wbs, cbs, [], {}, false);
    expect(res.summary.totalLinkableWbs).toBe(6); // milestone excluded
    expect(res.summary.matchedCount).toBe(4);
    expect(res.summary.matchedByReason).toEqual({
      exact_code: 1,
      prefixed_code: 1,
      path_and_title: 1,
      unique_title: 1,
    });
    expect(res.summary.projectedBac).toBe('290000000'); // 20M + 70M + 160M + 40M
    expect(res.summary.cbsBudgetTotal).toBe('300000000');
    expect(res.summary.unallocatedTotal).toBe('10000000');
    expect(res.unmatchedWbs.map((w) => w.id)).toEqual(['w5', 'w6']);
    expect(res.unmatchedCbs.map((c) => c.id)).toEqual(['c5']);
  });

  it('respects existing links in unlinked_only scope and replaces in replace_all scope', () => {
    const wbs: PlanNode[] = [wbsNode('w1', null, '1.1', 'فونداسیون'), wbsNode('w2', null, '1.2', 'اسکلت')];
    const cbs: CbsNode[] = [
      cbsNode('c1', null, 'CBS-1.1', 'فونداسیون', { mode: 'lump_sum', lump: '50000000' }),
      cbsNode('c2', null, 'CBS-1.2', 'اسکلت', { mode: 'lump_sum', lump: '100000000' }),
    ];
    const existing: LinkNode[] = [{ wbsItemId: 'w1', cbsItemId: 'c1', quantity: null, allocatedAmount: '30000000' }];

    const unlinkedOnly = computeAutoMatch(wbs, cbs, existing, { scope: 'unlinked_only' }, false);
    expect(unlinkedOnly.matches).toHaveLength(1);
    expect(unlinkedOnly.matches[0]?.wbsItemId).toBe('w2');
    expect(unlinkedOnly.summary.projectedBac).toBe('130000000'); // 30M existing + 100M new

    const replaceAll = computeAutoMatch(wbs, cbs, existing, { scope: 'replace_all' }, false);
    expect(replaceAll.matches).toHaveLength(2);
    expect(replaceAll.summary.projectedBac).toBe('150000000'); // full 50M + 100M
  });
});
