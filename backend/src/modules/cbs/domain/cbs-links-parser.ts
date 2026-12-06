import { linkSubBudget } from '../../computation/index.js';
import type { SpreadsheetSheet } from '../../../platform/spreadsheet/index.js';
import type { CbsNode, DraftState, PlanNode } from '../../planning/index.js';
import { toEn } from '../../wbs/index.js';
import { faNum, faRial, MAX_LINKS_PER_LEAF } from './cbs-tree.js';
import { linkValue, type LinkOp } from './link-ops.js';
import { normalizeQtyText, parseRialAmountDetailed, resolveSheetHeader, type ParsedCbsRow } from './cbs-excel-engine.js';
import { autoMapLinkColumns, type LinkColumnMapping, type LinkImportOptions } from './cbs-excel-schema.js';

// استخراج و اعتبارسنجی اتصالات WBS ↔ CBS از دو منبع:
// ۱) ستون کد WBS درون برگهٔ CBS (در همان ورود CBS)
// ۲) برگهٔ دوم اتصالات در فایل اکسل یا برگهٔ اصلی ورود W15

export interface ParsedLinkRow {
  readonly row: number;
  readonly source: 'cbs_sheet' | 'link_sheet';
  readonly wbsCode: string;
  readonly cbsCode: string;
  readonly wbsTitle: string | null;
  readonly cbsTitle: string | null;
  readonly quantity: number | null;
  readonly amount: string | null;
  readonly subBudget: string | null;
  readonly errors: string[];
  readonly warnings: string[];
}

export interface ParsedLinksBundle {
  readonly rows: readonly ParsedLinkRow[];
  readonly ops: readonly LinkOp[];
  readonly leafIds: ReadonlySet<string>;
  readonly skippedGroupLinkCount: number;
}

interface RawLinkCandidate {
  readonly row: number;
  readonly source: 'cbs_sheet' | 'link_sheet';
  readonly wbsCode: string;
  readonly cbsCode: string;
  readonly qtyRaw: string;
  readonly amountRaw: string;
  readonly autoFillFromCbs: boolean;
}

/** استخراج اتصالات هم از ستون WBS برگهٔ CBS و هم از برگهٔ اختیاری دوم در همان فایل اکسل. */
export function parseCbsCombinedLinks(params: {
  readonly cbsRows: readonly ParsedCbsRow[];
  readonly tempIdByCode: ReadonlyMap<string, string>;
  readonly linkSheet: SpreadsheetSheet | null;
  readonly linkOptions: LinkImportOptions;
  readonly state: DraftState;
  readonly mode: 'replace' | 'append';
}): ParsedLinksBundle {
  const { cbsRows, tempIdByCode, linkSheet, linkOptions, state, mode } = params;
  const candidates: RawLinkCandidate[] = [];
  const earlyRows: ParsedLinkRow[] = [];
  let skippedGroupLinkCount = 0;

  for (const row of cbsRows) {
    if (row.autoCreated || !row.wbsCodeRaw) continue;
    // در فایل‌های درختی کامل، روی سرگروه‌ها هم کد WBS والد نوشته می‌شود؛ اتصال هزینه فقط برای اقلام برگ برقرار می‌شود.
    if (row.isGroup) {
      skippedGroupLinkCount += 1;
      continue;
    }
    const wbsCodes = row.wbsCodeRaw
      .split(/[,،;؛]+/)
      .map((s) => s.trim())
      .filter(Boolean);
    if (wbsCodes.length > 1) {
      earlyRows.push({
        row: row.row,
        source: 'cbs_sheet',
        wbsCode: row.wbsCodeRaw,
        cbsCode: row.code,
        wbsTitle: null,
        cbsTitle: row.title || null,
        quantity: null,
        amount: null,
        subBudget: null,
        errors: ['برای اتصال یک قلم CBS به چند فعالیت WBS، از برگهٔ «اتصالات» با مقدار یا مبلغ هر فعالیت استفاده کنید.'],
        warnings: [],
      });
      continue;
    }
    const wbsCode = wbsCodes[0];
    if (!wbsCode) continue;
    candidates.push({
      row: row.row,
      source: 'cbs_sheet',
      wbsCode,
      cbsCode: row.code,
      qtyRaw: row.linkQtyRaw,
      amountRaw: row.linkAmountRaw,
      autoFillFromCbs: !row.linkQtyRaw && !row.linkAmountRaw,
    });
  }

  if (linkSheet) {
    const sheetCandidates = extractLinkSheetCandidates(linkSheet, linkOptions);
    candidates.push(...sheetCandidates);
  }

  if (candidates.length === 0 && earlyRows.length === 0) {
    return { rows: [], ops: [], leafIds: new Set(), skippedGroupLinkCount };
  }

  const cbsCatalog = buildCombinedCbsCatalog(cbsRows, tempIdByCode, state, mode);
  const cbsUseCount = new Map<string, number>();
  for (const c of candidates) cbsUseCount.set(c.cbsCode, (cbsUseCount.get(c.cbsCode) ?? 0) + 1);

  return { ...evaluateLinkCandidates(candidates, earlyRows, state, cbsCatalog, cbsUseCount, mode === 'replace'), skippedGroupLinkCount };
}

/** پارس برگهٔ مستقل اتصالات برای صفحهٔ W15 (`LinksImport`). */
export function parseStandaloneLinksSheet(
  sheet: SpreadsheetSheet,
  state: DraftState,
  options: LinkImportOptions = {},
): ParsedLinksBundle & { readonly headerRow: number; readonly mapping: LinkColumnMapping } {
  const { headerRowNumber, headers, dataRows } = resolveSheetHeader(sheet, options.headerRow, 'links');
  if (dataRows.length === 0) {
    throw new Error('برگهٔ انتخاب‌شده ردیف داده‌ای ندارد. دست‌کم یک ردیف اتصال وارد کنید.');
  }
  const mapping: LinkColumnMapping = options.mapping ? { ...options.mapping } : autoMapLinkColumns(headers);
  const wbsCol = typeof mapping.wbsCode === 'number' && mapping.wbsCode >= 0 ? mapping.wbsCode : -1;
  const cbsCol = typeof mapping.cbsCode === 'number' && mapping.cbsCode >= 0 ? mapping.cbsCode : -1;
  if (wbsCol < 0 || cbsCol < 0) {
    throw new Error('ستون «کد WBS» یا «کد CBS» تطبیق داده نشده است. هر دو ستون را مشخص کنید.');
  }
  const qtyCol = typeof mapping.qty === 'number' && mapping.qty >= 0 ? mapping.qty : -1;
  const amtCol = typeof mapping.amount === 'number' && mapping.amount >= 0 ? mapping.amount : -1;

  const candidates: RawLinkCandidate[] = dataRows.map((entry) => ({
    row: entry.rowNumber,
    source: 'link_sheet',
    wbsCode: toEn((entry.cells[wbsCol] ?? '').trim()),
    cbsCode: toEn((entry.cells[cbsCol] ?? '').trim()),
    qtyRaw: qtyCol >= 0 ? normalizeQtyText(entry.cells[qtyCol] ?? '') : '',
    amountRaw: amtCol >= 0 ? (entry.cells[amtCol] ?? '').trim() : '',
    autoFillFromCbs: false,
  }));

  const cbsCatalog = new Map<string, CbsNode>();
  for (const node of state.cbs) if (!cbsCatalog.has(node.code)) cbsCatalog.set(node.code, node);
  const cbsUseCount = new Map<string, number>();
  for (const c of candidates) cbsUseCount.set(c.cbsCode, (cbsUseCount.get(c.cbsCode) ?? 0) + 1);

  const bundle = evaluateLinkCandidates(candidates, [], state, cbsCatalog, cbsUseCount, false);
  return { ...bundle, headerRow: headerRowNumber, mapping };
}

function extractLinkSheetCandidates(sheet: SpreadsheetSheet, options: LinkImportOptions): RawLinkCandidate[] {
  const { headers, dataRows } = resolveSheetHeader(sheet, options.headerRow, 'links');
  if (dataRows.length === 0) return [];
  const mapping: LinkColumnMapping = options.mapping ? { ...options.mapping } : autoMapLinkColumns(headers);
  const wbsCol = typeof mapping.wbsCode === 'number' && mapping.wbsCode >= 0 ? mapping.wbsCode : -1;
  const cbsCol = typeof mapping.cbsCode === 'number' && mapping.cbsCode >= 0 ? mapping.cbsCode : -1;
  if (wbsCol < 0 || cbsCol < 0) {
    throw new Error(`در برگهٔ اتصالات «${sheet.name}»، ستون «کد WBS» یا «کد CBS» تطبیق داده نشده است.`);
  }
  const qtyCol = typeof mapping.qty === 'number' && mapping.qty >= 0 ? mapping.qty : -1;
  const amtCol = typeof mapping.amount === 'number' && mapping.amount >= 0 ? mapping.amount : -1;
  return dataRows.map((entry) => {
    const qtyRaw = qtyCol >= 0 ? normalizeQtyText(entry.cells[qtyCol] ?? '') : '';
    const amountRaw = amtCol >= 0 ? (entry.cells[amtCol] ?? '').trim() : '';
    return {
      row: entry.rowNumber,
      source: 'link_sheet',
      wbsCode: toEn((entry.cells[wbsCol] ?? '').trim()),
      cbsCode: toEn((entry.cells[cbsCol] ?? '').trim()),
      qtyRaw,
      amountRaw,
      autoFillFromCbs: !qtyRaw && !amountRaw,
    };
  });
}

function buildCombinedCbsCatalog(
  cbsRows: readonly ParsedCbsRow[],
  tempIdByCode: ReadonlyMap<string, string>,
  state: DraftState,
  mode: 'replace' | 'append',
): Map<string, CbsNode> {
  const catalog = new Map<string, CbsNode>();
  if (mode === 'append') {
    for (const node of state.cbs) if (!catalog.has(node.code)) catalog.set(node.code, node);
  }
  for (const row of cbsRows) {
    if (!row.code) continue;
    const id = tempIdByCode.get(row.code);
    if (!id) continue;
    catalog.set(row.code, {
      id,
      parentId: row.parentCode ? (tempIdByCode.get(row.parentCode) ?? null) : null,
      code: row.code,
      title: row.title,
      sortOrder: 0,
      isLeaf: !row.isGroup,
      costType: row.costType ?? 'other',
      pricingMode: row.pricing,
      unit: row.unit,
      estimatedQuantity: row.qty !== null ? String(row.qty) : null,
      unitRate: row.rate,
      lumpSumAmount: row.lump,
      supplierNote: row.supplier,
    });
  }
  return catalog;
}

function evaluateLinkCandidates(
  candidates: readonly RawLinkCandidate[],
  earlyRows: readonly ParsedLinkRow[],
  state: DraftState,
  cbsCatalog: ReadonlyMap<string, CbsNode>,
  cbsUseCount: ReadonlyMap<string, number>,
  replacedCbs: boolean,
): ParsedLinksBundle {
  const wbsByCode = new Map<string, PlanNode>();
  for (const node of state.nodes) if (!wbsByCode.has(node.code)) wbsByCode.set(node.code, node);

  const seenPairs = new Set<string>();
  const perLeaf = new Map<string, number>();
  const ops: LinkOp[] = [];
  const leafIds = new Set<string>();

  const rows: ParsedLinkRow[] = [...earlyRows];
  for (const item of candidates) {
    rows.push(validateLinkCandidate(item, wbsByCode, cbsCatalog, cbsUseCount, seenPairs, perLeaf, ops, leafIds));
  }

  // جایگزینی اتصال‌های هر برگ WBS که در فایل آمده (در حالت جایگزینی کامل CBS، خود remove قبلی‌ها را برداشته است).
  const unlinks: LinkOp[] = replacedCbs
    ? []
    : state.links
        .filter((link) => leafIds.has(link.wbsItemId))
        .map((link) => ({ type: 'unlink', wbsItemId: link.wbsItemId, cbsItemId: link.cbsItemId }));
  return { rows, ops: [...unlinks, ...ops], leafIds, skippedGroupLinkCount: 0 };
}

function validateLinkCandidate(
  candidate: RawLinkCandidate,
  wbsByCode: ReadonlyMap<string, PlanNode>,
  cbsCatalog: ReadonlyMap<string, CbsNode>,
  cbsUseCount: ReadonlyMap<string, number>,
  seenPairs: Set<string>,
  perLeaf: Map<string, number>,
  ops: LinkOp[],
  leafIds: Set<string>,
): ParsedLinkRow {
  const errors: string[] = [];
  const warnings: string[] = [];
  const leaf = wbsByCode.get(candidate.wbsCode);
  const cbs = cbsCatalog.get(candidate.cbsCode);

  if (!leaf) errors.push(`کد WBS «${candidate.wbsCode || '—'}» در نسخهٔ کاری نیست.`);
  else if (!leaf.isLeaf) errors.push('فعالیت WBS برگ نیست؛ اتصال فقط روی فعالیت‌های برگ مجاز است.');
  else if (leaf.isMilestone) errors.push('نقطهٔ عطف اتصال هزینه نمی‌گیرد.');

  if (!cbs) errors.push(`کد CBS «${candidate.cbsCode || '—'}» در این فایل یا نسخهٔ کاری نیست.`);
  else if (!cbs.isLeaf) errors.push('قلم CBS سرگروه است؛ اتصال فقط روی اقلام برگ مجاز است.');
  else if (!cbs.pricingMode) errors.push('قلم CBS شیوهٔ قیمت معتبر ندارد؛ ابتدا قیمت آن را کامل کنید.');

  const pair = `${candidate.wbsCode}|${candidate.cbsCode}`;
  if (candidate.wbsCode && candidate.cbsCode) {
    if (seenPairs.has(pair)) errors.push('این جفت اتصال (WBS و CBS) تکراری است.');
    seenPairs.add(pair);
  }

  if (leaf) {
    const count = (perLeaf.get(leaf.id) ?? 0) + 1;
    perLeaf.set(leaf.id, count);
    if (count > MAX_LINKS_PER_LEAF) errors.push(`بیش از ${faNum(MAX_LINKS_PER_LEAF)} اتصال برای این فعالیت WBS مجاز نیست.`);
  }

  let qtyText = candidate.qtyRaw;
  const parsedAmount = parseRialAmountDetailed(candidate.amountRaw);
  let amount = parsedAmount?.amount ?? null;
  if (parsedAmount?.rounded) {
    warnings.push(`مبلغ اعشاری اتصال («${candidate.amountRaw}») با قاعدهٔ نیمه‌به‌بالا به «${faRial(BigInt(parsedAmount.amount))}» گرد شد.`);
  }
  const canAutoFill = candidate.autoFillFromCbs && cbs && cbs.isLeaf && (cbsUseCount.get(candidate.cbsCode) ?? 0) === 1;
  if (canAutoFill && cbs.pricingMode === 'unit_rate' && cbs.estimatedQuantity) {
    qtyText = cbs.estimatedQuantity;
    warnings.push('چون مقدار اتصال خالی و این قلم تک‌اتصاله بود، کل مقدار برآوردی تخصیص داده شد.');
  } else if (canAutoFill && cbs.pricingMode === 'lump_sum' && cbs.lumpSumAmount) {
    amount = cbs.lumpSumAmount;
    warnings.push('چون مبلغ اتصال خالی و این قلم تک‌اتصاله بود، کل مبلغ مقطوع تخصیص داده شد.');
  }

  let subBudget: string | null = null;
  if (leaf && cbs && errors.length === 0) {
    try {
      const value = linkValue(cbs, qtyText || null, amount);
      subBudget = linkSubBudget(cbs, value).toString();
      leafIds.add(leaf.id);
      ops.push({ type: 'link', wbsItemId: leaf.id, cbsItemId: cbs.id, quantity: value.quantity, amount: value.allocatedAmount });
    } catch (cause) {
      errors.push(cause instanceof Error ? cause.message : 'مقدار یا مبلغ اتصال نامعتبر است.');
    }
  }

  return {
    row: candidate.row,
    source: candidate.source,
    wbsCode: candidate.wbsCode,
    cbsCode: candidate.cbsCode,
    wbsTitle: leaf?.title ?? null,
    cbsTitle: cbs?.title ?? null,
    quantity: cbs?.pricingMode === 'unit_rate' && qtyText ? Number(qtyText) : null,
    amount: cbs?.pricingMode === 'lump_sum' ? amount : null,
    subBudget,
    errors,
    warnings,
  };
}
