import { cbsLeafBudget, linkSubBudget, quantityScaled } from '../../computation/index.js';
import { leafBacOf, type CbsNode, type CostType, type LinkNode, type PlanNode, type PricingModeCode } from '../../planning/index.js';
import { treeOrder, weightsInProject } from '../../wbs/index.js';
import { validateCbs } from './cbs-checks.js';
import type { ImportHealthCheck } from './cbs-excel-schema.js';
import { faNum, toCbsForest } from './cbs-tree.js';

// موتور اتصال خودکار WBS ↔ CBS (W15). تابع خالص؛ همهٔ محاسبات بودجه با BigInt سمت سرور (D07، C02).

export type AutoMatchScope = 'unlinked_only' | 'replace_all';
export type AutoMatchReason = 'exact_code' | 'prefixed_code' | 'path_and_title' | 'unique_title';

export interface AutoMatchOptions {
  readonly scope: AutoMatchScope;
  readonly matchExactCode: boolean;
  readonly matchPrefixedCode: boolean;
  readonly matchPathAndTitle: boolean;
  readonly matchUniqueTitle: boolean;
}

export const DEFAULT_AUTO_MATCH_OPTIONS: AutoMatchOptions = {
  scope: 'unlinked_only',
  matchExactCode: true,
  matchPrefixedCode: true,
  matchPathAndTitle: true,
  matchUniqueTitle: true,
};

export interface AutoMatchProposal {
  readonly wbsItemId: string;
  readonly wbsCode: string;
  readonly wbsTitle: string;
  readonly wbsPath: string;
  readonly cbsItemId: string;
  readonly cbsCode: string;
  readonly cbsTitle: string;
  readonly cbsPath: string;
  readonly costType: CostType;
  readonly pricingMode: PricingModeCode | null;
  readonly unit: string | null;
  readonly reason: AutoMatchReason;
  readonly confidence: 'high' | 'medium';
  readonly quantity: number | null;
  readonly amount: string | null;
  readonly subBudget: string;
}

export interface AutoMatchCbsCandidate {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly path: string;
  readonly costType: CostType;
  readonly pricingMode: PricingModeCode | null;
  readonly unit: string | null;
  readonly unitRate: string | null;
  readonly budget: string;
  readonly unallocated: string;
  readonly remainingQuantity: number | null;
}

export interface AutoMatchWbsCandidate {
  readonly id: string;
  readonly code: string;
  readonly title: string;
  readonly path: string;
  readonly weightInProject: number;
  readonly linkCount: number;
}

export interface AutoMatchResult {
  readonly scope: AutoMatchScope;
  readonly options: AutoMatchOptions;
  readonly summary: {
    readonly totalLinkableWbs: number;
    readonly totalCbsLeaves: number;
    readonly alreadyLinkedWbs: number;
    readonly matchedCount: number;
    readonly matchedByReason: Record<AutoMatchReason, number>;
    readonly unmatchedWbsCount: number;
    readonly unmatchedCbsCount: number;
    readonly projectedBac: string;
    readonly cbsBudgetTotal: string;
    readonly unallocatedTotal: string;
  };
  readonly matches: AutoMatchProposal[];
  readonly unmatchedWbs: AutoMatchWbsCandidate[];
  readonly unmatchedCbs: AutoMatchCbsCandidate[];
  readonly availableCbs: AutoMatchCbsCandidate[];
  readonly checks: ImportHealthCheck[];
}

export interface CbsRemainingCapacity {
  readonly budget: bigint;
  readonly allocatedAmount: bigint;
  readonly remainingAmount: bigint;
  readonly estimatedQtyScaled: bigint | null;
  readonly remainingQtyScaled: bigint | null;
}

const FA_AR_DIGITS: Record<string, string> = {
  '۰': '0', '۱': '1', '۲': '2', '۳': '3', '۴': '4',
  '۵': '5', '۶': '6', '۷': '7', '۸': '8', '۹': '9',
  '٠': '0', '١': '1', '٢': '2', '٣': '3', '٤': '4',
  '٥': '5', '٦': '6', '٧': '7', '٨': '8', '٩': '9',
};

const toAsciiDigits = (value: string): string => value.replace(/[۰-۹٠-٩]/g, (ch) => FA_AR_DIGITS[ch] ?? ch);

export function normalizeMatchText(value: string): string {
  return toAsciiDigits(value)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/\u200c/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

export function normalizeMatchCode(value: string): string {
  return toAsciiDigits(value).replace(/\s+/g, '').trim().toUpperCase();
}

/** حذف پیشوندهای رایج کد CBS یا WBS (مانند `CBS-1.1.1.1`، `C.1.1.1.1`، `C1.1.1.1` ← `1.1.1.1`). */
export function stripCodePrefix(code: string): string {
  const norm = normalizeMatchCode(code);
  const stripped = norm.replace(/^(?:CBS|WBS|C|W)[-_.\s]*(?=\d)/, '');
  return stripped || norm;
}

export const formatScaledQuantity = (scaled: bigint): string =>
  `${scaled / 10_000n}.${(scaled % 10_000n).toString().padStart(4, '0')}`;

/** محاسبهٔ ماندهٔ تخصیص‌نیافته (مبلغ و مقدار) برای هر قلم برگ CBS نسبت به مجموعهٔ اتصال‌های پایه. */
export function remainingCapacityOf(cbs: readonly CbsNode[], links: readonly LinkNode[]): Map<string, CbsRemainingCapacity> {
  const byId = new Map(cbs.filter((n) => n.isLeaf).map((n) => [n.id, n]));
  const usedAmount = new Map<string, bigint>();
  const usedQty = new Map<string, bigint>();

  for (const link of links) {
    const item = byId.get(link.cbsItemId);
    if (!item) continue;
    const sub = linkSubBudget(item, link);
    usedAmount.set(item.id, (usedAmount.get(item.id) ?? 0n) + sub);
    if (item.pricingMode === 'unit_rate') {
      const q = quantityScaled(link.quantity) ?? 0n;
      usedQty.set(item.id, (usedQty.get(item.id) ?? 0n) + q);
    }
  }

  const out = new Map<string, CbsRemainingCapacity>();
  for (const item of byId.values()) {
    const budget = cbsLeafBudget(item);
    const allocatedAmount = usedAmount.get(item.id) ?? 0n;
    const remainingAmount = budget > allocatedAmount ? budget - allocatedAmount : 0n;
    if (item.pricingMode === 'unit_rate') {
      const est = quantityScaled(item.estimatedQuantity);
      const used = usedQty.get(item.id) ?? 0n;
      const rem = est !== null && est > used ? est - used : 0n;
      out.set(item.id, { budget, allocatedAmount, remainingAmount, estimatedQtyScaled: est, remainingQtyScaled: rem });
    } else {
      out.set(item.id, { budget, allocatedAmount, remainingAmount, estimatedQtyScaled: null, remainingQtyScaled: null });
    }
  }
  return out;
}

function buildAncestorPaths<T extends { readonly id: string; readonly parentId: string | null; readonly title: string }>(
  nodes: readonly T[],
): Map<string, { display: string; fullKey: string; parentTitleKey: string | null }> {
  const byId = new Map(nodes.map((n) => [n.id, n]));
  const map = new Map<string, { display: string; fullKey: string; parentTitleKey: string | null }>();
  for (const node of nodes) {
    const ancestors: string[] = [];
    let parentId = node.parentId;
    while (parentId) {
      const parent = byId.get(parentId);
      if (!parent) break;
      ancestors.unshift(parent.title);
      parentId = parent.parentId;
    }
    const immediateParent = node.parentId ? byId.get(node.parentId)?.title ?? null : null;
    map.set(node.id, {
      display: ancestors.join(' › '),
      fullKey: [...ancestors, node.title].map(normalizeMatchText).join(' / '),
      parentTitleKey: immediateParent ? `${normalizeMatchText(immediateParent)} / ${normalizeMatchText(node.title)}` : null,
    });
  }
  return map;
}

function isPricedCbsLeaf(item: CbsNode, cap: CbsRemainingCapacity): boolean {
  if (!item.isLeaf || !item.pricingMode) return false;
  if (item.pricingMode === 'lump_sum') return Boolean(item.lumpSumAmount) && cap.remainingAmount > 0n;
  if (item.pricingMode === 'unit_rate') return Boolean(item.unit && item.unitRate) && (cap.remainingQtyScaled ?? 0n) > 0n;
  return false;
}

export function computeAutoMatch(
  wbs: readonly PlanNode[],
  cbs: readonly CbsNode[],
  existingLinks: readonly LinkNode[],
  rawOptions: Partial<AutoMatchOptions>,
  live: boolean,
): AutoMatchResult {
  const options: AutoMatchOptions = { ...DEFAULT_AUTO_MATCH_OPTIONS, ...rawOptions };
  const baseLinks: readonly LinkNode[] = options.scope === 'replace_all' ? [] : existingLinks;
  const capacity = remainingCapacityOf(cbs, baseLinks);
  const wbsPaths = buildAncestorPaths(wbs);
  const cbsPaths = buildAncestorPaths(cbs);
  const weights = weightsInProject(wbs);

  const linkCountByWbs = new Map<string, number>();
  for (const link of baseLinks) linkCountByWbs.set(link.wbsItemId, (linkCountByWbs.get(link.wbsItemId) ?? 0) + 1);

  const orderedWbs = treeOrder(wbs).filter((n) => n.isLeaf && !n.isMilestone);
  const alreadyLinkedWbs = orderedWbs.filter((n) => (linkCountByWbs.get(n.id) ?? 0) > 0).length;
  const candidateWbs = options.scope === 'unlinked_only' ? orderedWbs.filter((n) => (linkCountByWbs.get(n.id) ?? 0) === 0) : orderedWbs;

  const cbsLeaves = cbs.filter((n) => n.isLeaf);
  const candidateCbs = cbsLeaves.filter((n) => {
    const cap = capacity.get(n.id);
    return cap ? isPricedCbsLeaf(n, cap) : false;
  });

  const usedWbs = new Set<string>();
  const usedCbs = new Set<string>();
  const matchedPairs: Array<{ wbs: PlanNode; cbs: CbsNode; reason: AutoMatchReason; confidence: 'high' | 'medium' }> = [];

  const runUniquePass = (
    reason: AutoMatchReason,
    confidence: 'high' | 'medium',
    wbsKey: (node: PlanNode) => string | null,
    cbsKey: (node: CbsNode) => string | null,
  ) => {
    const cbsBuckets = new Map<string, CbsNode[]>();
    for (const item of candidateCbs) {
      if (usedCbs.has(item.id)) continue;
      const key = cbsKey(item);
      if (!key) continue;
      const list = cbsBuckets.get(key) ?? [];
      list.push(item);
      cbsBuckets.set(key, list);
    }
    const wbsBuckets = new Map<string, PlanNode[]>();
    for (const leaf of candidateWbs) {
      if (usedWbs.has(leaf.id)) continue;
      const key = wbsKey(leaf);
      if (!key) continue;
      const list = wbsBuckets.get(key) ?? [];
      list.push(leaf);
      wbsBuckets.set(key, list);
    }
    for (const [key, wList] of wbsBuckets) {
      const wLeaf = wList.length === 1 ? wList[0] : undefined;
      const cList = cbsBuckets.get(key);
      const cLeaf = cList && cList.length === 1 ? cList[0] : undefined;
      if (!wLeaf || !cLeaf) continue;
      usedWbs.add(wLeaf.id);
      usedCbs.add(cLeaf.id);
      matchedPairs.push({ wbs: wLeaf, cbs: cLeaf, reason, confidence });
    }
  };

  if (options.matchExactCode) {
    runUniquePass('exact_code', 'high', (w) => normalizeMatchCode(w.code) || null, (c) => normalizeMatchCode(c.code) || null);
  }
  if (options.matchPrefixedCode) {
    runUniquePass('prefixed_code', 'high', (w) => stripCodePrefix(w.code) || null, (c) => stripCodePrefix(c.code) || null);
  }
  if (options.matchPathAndTitle) {
    runUniquePass('path_and_title', 'high', (w) => wbsPaths.get(w.id)?.fullKey ?? null, (c) => cbsPaths.get(c.id)?.fullKey ?? null);
    runUniquePass('path_and_title', 'high', (w) => wbsPaths.get(w.id)?.parentTitleKey ?? null, (c) => cbsPaths.get(c.id)?.parentTitleKey ?? null);
  }
  if (options.matchUniqueTitle) {
    runUniquePass('unique_title', 'medium', (w) => normalizeMatchText(w.title) || null, (c) => normalizeMatchText(c.title) || null);
  }

  // مرتب‌سازی پیشنهادها بر اساس ترتیب درخت WBS برای خوانایی کاربر
  const wbsOrderIndex = new Map(orderedWbs.map((n, idx) => [n.id, idx]));
  matchedPairs.sort((a, b) => (wbsOrderIndex.get(a.wbs.id) ?? 0) - (wbsOrderIndex.get(b.wbs.id) ?? 0));

  const proposedLinkNodes: LinkNode[] = [];
  const matches: AutoMatchProposal[] = [];
  const matchedByReason: Record<AutoMatchReason, number> = {
    exact_code: 0,
    prefixed_code: 0,
    path_and_title: 0,
    unique_title: 0,
  };

  for (const pair of matchedPairs) {
    const cap = capacity.get(pair.cbs.id);
    if (!cap) continue;
    matchedByReason[pair.reason] += 1;
    let linkNode: LinkNode;
    let quantity: number | null = null;
    let amount: string | null = null;
    if (pair.cbs.pricingMode === 'unit_rate') {
      const qtyStr = formatScaledQuantity(cap.remainingQtyScaled ?? 0n);
      quantity = Number(qtyStr);
      linkNode = { wbsItemId: pair.wbs.id, cbsItemId: pair.cbs.id, quantity: qtyStr, allocatedAmount: null };
    } else {
      amount = cap.remainingAmount.toString();
      linkNode = { wbsItemId: pair.wbs.id, cbsItemId: pair.cbs.id, quantity: null, allocatedAmount: amount };
    }
    const subBudget = linkSubBudget(pair.cbs, linkNode);
    proposedLinkNodes.push(linkNode);
    matches.push({
      wbsItemId: pair.wbs.id,
      wbsCode: pair.wbs.code,
      wbsTitle: pair.wbs.title,
      wbsPath: wbsPaths.get(pair.wbs.id)?.display ?? '',
      cbsItemId: pair.cbs.id,
      cbsCode: pair.cbs.code,
      cbsTitle: pair.cbs.title,
      cbsPath: cbsPaths.get(pair.cbs.id)?.display ?? '',
      costType: pair.cbs.costType,
      pricingMode: pair.cbs.pricingMode,
      unit: pair.cbs.unit,
      reason: pair.reason,
      confidence: pair.confidence,
      quantity,
      amount,
      subBudget: subBudget.toString(),
    });
  }

  const nextLinks = [...baseLinks, ...proposedLinkNodes];
  const forest = toCbsForest(cbs);
  const validation = validateCbs(forest, nextLinks, live);
  const leafBac = leafBacOf({ wbs, cbs, links: nextLinks });
  const projectedBac = [...leafBac.values()].reduce((sum, val) => sum + val, 0n);
  const cbsBudgetTotal = cbsLeaves.reduce((sum, item) => sum + cbsLeafBudget(item), 0n);
  const unallocatedTotal = cbsBudgetTotal > projectedBac ? cbsBudgetTotal - projectedBac : 0n;

  const toCbsDto = (item: CbsNode): AutoMatchCbsCandidate => {
    const cap = capacity.get(item.id);
    return {
      id: item.id,
      code: item.code,
      title: item.title,
      path: cbsPaths.get(item.id)?.display ?? '',
      costType: item.costType,
      pricingMode: item.pricingMode,
      unit: item.unit,
      unitRate: item.pricingMode === 'unit_rate' ? item.unitRate : null,
      budget: (cap?.budget ?? 0n).toString(),
      unallocated: (cap?.remainingAmount ?? 0n).toString(),
      remainingQuantity: cap?.remainingQtyScaled != null ? Number(formatScaledQuantity(cap.remainingQtyScaled)) : null,
    };
  };

  const unmatchedWbs: AutoMatchWbsCandidate[] = candidateWbs
    .filter((w) => !usedWbs.has(w.id))
    .map((w) => ({
      id: w.id,
      code: w.code,
      title: w.title,
      path: wbsPaths.get(w.id)?.display ?? '',
      weightInProject: weights.get(w.id) ?? 0,
      linkCount: linkCountByWbs.get(w.id) ?? 0,
    }));

  const unmatchedCbs: AutoMatchCbsCandidate[] = candidateCbs.filter((c) => !usedCbs.has(c.id)).map(toCbsDto);
  const availableCbs: AutoMatchCbsCandidate[] = candidateCbs.map(toCbsDto);

  const checks: ImportHealthCheck[] = [];
  checks.push(
    matches.length > 0
      ? {
          id: 'auto-match-ready',
          rule: 'WBS-CBS',
          severity: 'ok',
          title: 'پیشنهادهای اتصال خودکار آمادهٔ بررسی هستند',
          detail: `${faNum(matches.length)} اتصال خودکار شناسایی شد؛ پیش از ثبت می‌توانید موارد را بازبینی یا دستی تطبیق دهید.`,
        }
      : {
          id: 'auto-match-empty',
          rule: 'WBS-CBS',
          severity: 'warning',
          title: 'تطابق خودکاری پیدا نشد',
          detail: 'با قواعد انتخاب‌شده جفت خودکاری یافت نشد؛ می‌توانید در تب‌های تطبیق دستی اقلام را جفت کنید یا قواعد را تغییر دهید.',
        },
  );
  for (const err of validation.errors) {
    if (err.code === 'cbs_over_allocated') {
      checks.push({ id: `v08-${checks.length}`, rule: err.rule, severity: 'error', title: 'تخصیص بیش از برآورد (V-08)', detail: err.message });
    }
  }
  if (unallocatedTotal > 0n) {
    const unallocCbsCount = cbsLeaves.filter((item) => {
      const cap = remainingCapacityOf(cbs, nextLinks).get(item.id);
      return cap ? cap.remainingAmount > 0n : false;
    }).length;
    if (unallocCbsCount > 0) {
      checks.push({
        id: 'w06-preview',
        rule: 'W-06',
        severity: 'warning',
        title: 'بودجهٔ تخصیص‌نیافته (W-06)',
        detail: `${faNum(unallocCbsCount)} قلم CBS هنوز بودجهٔ تخصیص‌نیافته دارند؛ این بخش در BAC پروژه لحاظ نمی‌شود.`,
      });
    }
  }
  if (unmatchedWbs.length > 0) {
    checks.push({
      id: 'al-str-01-preview',
      rule: 'AL-STR-01',
      severity: 'warning',
      title: 'فعالیت‌های برگ بدون اتصال',
      detail: `${faNum(unmatchedWbs.length)} فعالیت برگ هنوز تطابق خودکار نگرفته‌اند؛ می‌توانید در تب «فعالیت‌های تطبیق‌نیافته» آن‌ها را دستی وصل کنید.`,
    });
  }

  return {
    scope: options.scope,
    options,
    summary: {
      totalLinkableWbs: orderedWbs.length,
      totalCbsLeaves: cbsLeaves.length,
      alreadyLinkedWbs,
      matchedCount: matches.length,
      matchedByReason,
      unmatchedWbsCount: unmatchedWbs.length,
      unmatchedCbsCount: unmatchedCbs.length,
      projectedBac: projectedBac.toString(),
      cbsBudgetTotal: cbsBudgetTotal.toString(),
      unallocatedTotal: unallocatedTotal.toString(),
    },
    matches,
    unmatchedWbs,
    unmatchedCbs,
    availableCbs,
    checks,
  };
}
