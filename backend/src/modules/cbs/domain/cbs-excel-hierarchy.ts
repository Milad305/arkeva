import type { CostType } from '../../planning/index.js';
import { resolveCostType, type MissingParentPolicy } from './cbs-excel-schema.js';

// تشخیص هوشمند سلسله‌مراتب درخت CBS از «کد والد» یا پیشوند کد (C.1.1 ← C.1)
// و ساخت اختیاری سرگروه‌های میانی غایب + تشخیص چرخه.

export interface HierarchyRecordInput {
  readonly code: string;
  readonly explicitParent: string;
  readonly costTypeRaw: string;
}

export interface AutoGroupSpec {
  readonly code: string;
  readonly title: string;
  readonly costType: CostType;
}

export interface HierarchyPlan {
  readonly parentByCode: ReadonlyMap<string, string | null>;
  readonly depthByCode: ReadonlyMap<string, number>;
  readonly childrenCount: ReadonlyMap<string, number>;
  readonly firstChildCostType: ReadonlyMap<string, CostType>;
  readonly missingParentErrors: ReadonlyMap<string, string>;
  readonly cycleErrors: ReadonlySet<string>;
  readonly autoGroups: readonly AutoGroupSpec[];
}

function directPrefixOf(code: string): string | null {
  const dot = code.lastIndexOf('.');
  if (dot > 0) return code.slice(0, dot);
  const dash = code.lastIndexOf('-');
  if (dash > 0) return code.slice(0, dash);
  return null;
}

function allPrefixesOf(code: string): string[] {
  const out: string[] = [];
  let cursor = directPrefixOf(code);
  while (cursor) {
    out.push(cursor);
    cursor = directPrefixOf(cursor);
  }
  return out;
}

export function resolveCbsHierarchy(
  records: readonly HierarchyRecordInput[],
  policy: MissingParentPolicy,
  defaultCostType: CostType | null,
  customCostTypeMap?: ReadonlyMap<string, CostType> | null,
): HierarchyPlan {
  const present = new Set(records.map((r) => r.code).filter(Boolean));
  const firstChildCostType = new Map<string, CostType>();
  const prefixUsageCount = new Map<string, number>();

  for (const r of records) {
    if (!r.code) continue;
    const ct = resolveCostType(r.costTypeRaw, customCostTypeMap) ?? defaultCostType ?? 'other';
    for (const p of allPrefixesOf(r.code)) {
      prefixUsageCount.set(p, (prefixUsageCount.get(p) ?? 0) + 1);
      if (!firstChildCostType.has(p)) firstChildCostType.set(p, ct);
    }
    if (r.explicitParent && !firstChildCostType.has(r.explicitParent)) firstChildCostType.set(r.explicitParent, ct);
  }

  const parentByCode = new Map<string, string | null>();
  const missingParentErrors = new Map<string, string>();
  const autoGroupMap = new Map<string, AutoGroupSpec>();

  const ensureAncestor = (code: string, childCode: string): string | null => {
    if (present.has(code) || autoGroupMap.has(code)) return code;
    if (policy === 'error') {
      missingParentErrors.set(childCode, `سرگروه میانی «${code}» در فایل نیست. آن را اضافه کنید یا گزینهٔ ساخت خودکار سرگروه را فعال کنید.`);
      return null;
    }
    const costType = firstChildCostType.get(code) ?? defaultCostType ?? 'other';
    autoGroupMap.set(code, { code, title: `گروه ${code}`, costType });
    const grand = findImplicitParent(code, present, autoGroupMap, prefixUsageCount);
    parentByCode.set(code, grand ? ensureAncestor(grand, code) : null);
    return code;
  };

  for (const r of records) {
    if (!r.code) continue;
    if (r.explicitParent) {
      if (r.explicitParent === r.code) {
        missingParentErrors.set(r.code, 'کد والد نمی‌تواند برابر با خود کد قلم باشد.');
        parentByCode.set(r.code, null);
      } else {
        parentByCode.set(r.code, ensureAncestor(r.explicitParent, r.code));
      }
      continue;
    }
    const targetParent = findImplicitParent(r.code, present, autoGroupMap, prefixUsageCount);
    parentByCode.set(r.code, targetParent ? ensureAncestor(targetParent, r.code) : null);
  }

  const cycleErrors = new Set<string>();
  const depthByCode = new Map<string, number>();
  const computeDepth = (code: string, trail: Set<string>): number => {
    const cached = depthByCode.get(code);
    if (cached !== undefined) return cached;
    if (trail.has(code)) {
      cycleErrors.add(code);
      return 1;
    }
    const parent = parentByCode.get(code) ?? null;
    if (!parent) {
      depthByCode.set(code, 1);
      return 1;
    }
    trail.add(code);
    const depth = 1 + computeDepth(parent, trail);
    trail.delete(code);
    depthByCode.set(code, depth);
    return depth;
  };

  for (const code of [...autoGroupMap.keys(), ...present]) computeDepth(code, new Set());

  const childrenCount = new Map<string, number>();
  for (const [code, parent] of parentByCode) {
    if (parent && !cycleErrors.has(code)) childrenCount.set(parent, (childrenCount.get(parent) ?? 0) + 1);
  }

  const autoGroups = [...autoGroupMap.values()].sort((a, b) => (depthByCode.get(a.code) ?? 1) - (depthByCode.get(b.code) ?? 1));
  return { parentByCode, depthByCode, childrenCount, firstChildCostType, missingParentErrors, cycleErrors, autoGroups };
}

function findImplicitParent(
  code: string,
  present: ReadonlySet<string>,
  autoGroups: ReadonlyMap<string, AutoGroupSpec>,
  prefixUsageCount: ReadonlyMap<string, number>,
): string | null {
  const prefixes = allPrefixesOf(code);
  if (prefixes.length === 0) return null;
  const direct = prefixes[0] as string;
  if (present.has(direct) || autoGroups.has(direct)) return direct;
  if (prefixes.slice(1).some((p) => present.has(p) || autoGroups.has(p))) return direct;
  if (direct.includes('.') && (prefixUsageCount.get(direct) ?? 0) >= 2) return direct;
  return null;
}
