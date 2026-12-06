import { cbsLeafBudget, quantityScaled } from '../../computation/index.js';
import type { SpreadsheetSheet } from '../../../platform/spreadsheet/index.js';
import type { CostType, DraftState, PricingModeCode } from '../../planning/index.js';
import { toEn } from '../../wbs/index.js';
import { faNum, faRial, locateCbs, MAX_CBS_DEPTH, toCbsForest, walkCbs } from './cbs-tree.js';
import { resolveCbsHierarchy, type HierarchyPlan } from './cbs-excel-hierarchy.js';
import {
  autoMapCbsColumns,
  buildCustomCostTypeMap,
  COST_TYPE_LABELS,
  detectHeaderRow,
  resolveCostType,
  type CbsColumnMapping,
  type CbsImportOptions,
  type MissingParentPolicy,
} from './cbs-excel-schema.js';

// موتور خالص پارس برگهٔ CBS از اکسل/CSV: نگاشت ستون‌ها، سلسله‌مراتب هوشمند، گردکردن نیمه‌به‌بالای ریال (C02) و محاسبهٔ سرور (D07).

export interface ParsedCbsRow {
  readonly row: number;
  readonly code: string;
  readonly parentCode: string | null;
  readonly depth: number;
  readonly title: string;
  readonly costType: CostType | null;
  readonly pricing: PricingModeCode | null;
  readonly unit: string | null;
  readonly qty: number | null;
  readonly rate: string | null;
  readonly lump: string | null;
  readonly fileBudget: string | null;
  readonly supplier: string | null;
  readonly budget: string | null;
  readonly isGroup: boolean;
  readonly autoCreated: boolean;
  readonly wbsCodeRaw: string;
  readonly linkQtyRaw: string;
  readonly linkAmountRaw: string;
  readonly errors: string[];
  readonly warnings: string[];
}

export interface ParsedCbsResult {
  readonly sheetName: string;
  readonly headerRow: number;
  readonly mapping: CbsColumnMapping;
  readonly rows: readonly ParsedCbsRow[];
  readonly autoCreatedGroupCount: number;
}

export interface ParsedRial {
  readonly amount: string;
  readonly rounded: boolean;
}

/** پارس ریال (C02): عدد صحیح مستقیم، یا عدد اعشاری غیرمنفی با گردکردن دقیق BigInt نیمه‌به‌بالا (half-up). */
export function parseRialAmountDetailed(raw: string): ParsedRial | null {
  const cleaned = toEn(raw)
    .replace(/ریال|rial|irr/gi, '')
    .replace(/[,٬_\s]/g, '')
    .replace('٫', '.')
    .trim();
  if (!cleaned) return null;
  const match = /^(\d+)(?:\.(\d+))?$/.exec(cleaned);
  if (!match) return null;
  const intPart = (match[1] as string).replace(/^0+(?=\d)/, '');
  const fracPart = match[2];
  if (!fracPart || /^0+$/.test(fracPart)) return { amount: intPart, rounded: false };
  const base = BigInt(intPart);
  const roundedVal = (fracPart[0] ?? '0') >= '5' ? base + 1n : base;
  return { amount: roundedVal.toString(), rounded: true };
}

export function parseRialAmount(raw: string): string | null {
  return parseRialAmountDetailed(raw)?.amount ?? null;
}

export function normalizeQtyText(raw: string): string {
  return toEn(raw)
    .replace(/[,٬\s]/g, '')
    .replace('٫', '.')
    .trim();
}

export function resolveSheetHeader(sheet: SpreadsheetSheet, headerRowOverride?: number | null, kind: 'cbs' | 'links' = 'cbs') {
  const targetRow = headerRowOverride && headerRowOverride > 0 ? headerRowOverride : detectHeaderRow(sheet, kind);
  const idx = sheet.rows.findIndex((row) => row.rowNumber === targetRow);
  const headerIdx = idx >= 0 ? idx : 0;
  const headerRow = sheet.rows[headerIdx];
  return {
    headerRowNumber: headerRow?.rowNumber ?? 1,
    headers: (headerRow?.cells ?? []).map((cell) => cell.trim()),
    dataRows: sheet.rows.slice(headerIdx + 1),
  };
}

interface RawCbsRecord {
  readonly row: number;
  readonly code: string;
  readonly explicitParent: string;
  readonly title: string;
  readonly costTypeRaw: string;
  readonly pricingRaw: string;
  readonly unit: string;
  readonly qtyRaw: string;
  readonly rateRaw: string;
  readonly lumpRaw: string;
  readonly fileBudgetRaw: string;
  readonly supplier: string;
  readonly wbsCodeRaw: string;
  readonly linkQtyRaw: string;
  readonly linkAmountRaw: string;
}

export function parseCbsSheet(
  sheet: SpreadsheetSheet,
  state: DraftState,
  mode: 'replace' | 'append',
  parentId: string | null,
  options: CbsImportOptions = {},
): ParsedCbsResult {
  const { headerRowNumber, headers, dataRows } = resolveSheetHeader(sheet, options.headerRow, 'cbs');
  if (dataRows.length === 0) throw new Error('برگهٔ انتخاب‌شده ردیف داده‌ای ندارد. دست‌کم یک ردیف قلم CBS وارد کنید.');
  const mapping: CbsColumnMapping = options.mapping ? { ...options.mapping } : autoMapCbsColumns(headers);
  const col = (key: keyof CbsColumnMapping): number => (typeof mapping[key] === 'number' && mapping[key] >= 0 ? mapping[key] : -1);
  if (col('code') < 0 || col('title') < 0) {
    throw new Error('ستون «کد» یا «عنوان» تطبیق داده نشده است. در گام تطبیق ستون‌ها هر دو ستون را مشخص کنید.');
  }

  const existingCodes = new Set<string>();
  const baseDepth = computeBaseDepth(state, mode, parentId, existingCodes);
  const records: RawCbsRecord[] = dataRows.map((entry) => {
    const get = (key: keyof CbsColumnMapping) => {
      const idx = col(key);
      return idx >= 0 ? (entry.cells[idx] ?? '').trim() : '';
    };
    return {
      row: entry.rowNumber,
      code: toEn(get('code')).trim(),
      explicitParent: toEn(get('parentCode')).trim(),
      title: get('title'),
      costTypeRaw: get('costType'),
      pricingRaw: get('pricing'),
      unit: get('unit'),
      qtyRaw: normalizeQtyText(get('qty')),
      rateRaw: get('rate'),
      lumpRaw: get('lump'),
      fileBudgetRaw: get('fileBudget'),
      supplier: get('supplier'),
      wbsCodeRaw: toEn(get('wbsCode')).trim(),
      linkQtyRaw: normalizeQtyText(get('linkQty')),
      linkAmountRaw: get('linkAmount'),
    };
  });

  const policy: MissingParentPolicy = options.missingParentPolicy ?? 'auto_create';
  const customCostTypes = buildCustomCostTypeMap(options.costTypeMapping);
  const hierarchy = resolveCbsHierarchy(records, policy, options.defaultCostType ?? null, customCostTypes);
  const codeCounts = new Map<string, number>();
  for (const r of records) if (r.code) codeCounts.set(r.code, (codeCounts.get(r.code) ?? 0) + 1);

  const parsedRows: ParsedCbsRow[] = hierarchy.autoGroups.map((autoGroup) => {
    const depth = baseDepth + (hierarchy.depthByCode.get(autoGroup.code) ?? 1);
    const errors: string[] = [];
    if (existingCodes.has(autoGroup.code)) errors.push('کد سرگروه ساخته‌شده در CBS نسخهٔ کاری وجود دارد.');
    if (depth > MAX_CBS_DEPTH) errors.push(`عمق این سرگروه (${faNum(depth)}) بیش از سقف مجاز ${faNum(MAX_CBS_DEPTH)} سطح (V-07) است.`);
    return {
      row: 0,
      code: autoGroup.code,
      parentCode: hierarchy.parentByCode.get(autoGroup.code) ?? null,
      depth,
      title: autoGroup.title,
      costType: autoGroup.costType,
      pricing: null,
      unit: null,
      qty: null,
      rate: null,
      lump: null,
      fileBudget: null,
      supplier: null,
      budget: null,
      isGroup: true,
      autoCreated: true,
      wbsCodeRaw: '',
      linkQtyRaw: '',
      linkAmountRaw: '',
      errors,
      warnings: [`سرگروه میانی «${autoGroup.code}» در فایل نبود و خودکار ساخته می‌شود.`],
    };
  });

  const ctx = { hierarchy, codeCounts, existingCodes, baseDepth, options, customCostTypes, hasPricingColumn: col('pricing') >= 0 };
  for (const record of records) parsedRows.push(validateCbsRecord(record, ctx));
  return { sheetName: sheet.name, headerRow: headerRowNumber, mapping, rows: parsedRows, autoCreatedGroupCount: hierarchy.autoGroups.length };
}

function computeBaseDepth(state: DraftState, mode: 'replace' | 'append', parentId: string | null, existingCodes: Set<string>): number {
  if (mode !== 'append') return 0;
  const forest = toCbsForest(state.cbs);
  walkCbs(forest, (node) => existingCodes.add(node.code));
  return parentId ? (locateCbs(forest, parentId)?.depth ?? 0) : 0;
}

interface ValidationCtx {
  readonly hierarchy: HierarchyPlan;
  readonly codeCounts: ReadonlyMap<string, number>;
  readonly existingCodes: ReadonlySet<string>;
  readonly baseDepth: number;
  readonly options: CbsImportOptions;
  readonly customCostTypes: ReadonlyMap<string, CostType> | null;
  readonly hasPricingColumn: boolean;
}

function validateCbsRecord(record: RawCbsRecord, ctx: ValidationCtx): ParsedCbsRow {
  const { hierarchy, codeCounts, existingCodes, baseDepth, options, customCostTypes, hasPricingColumn } = ctx;
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!record.code) errors.push('کد خالی است.');
  else if ((codeCounts.get(record.code) ?? 0) > 1) errors.push('کد در فایل تکراری است.');
  else if (existingCodes.has(record.code)) errors.push('این کد در CBS نسخهٔ کاری هست.');

  if (!record.title) errors.push('عنوان خالی است.');
  const missingErr = record.code ? hierarchy.missingParentErrors.get(record.code) : undefined;
  if (missingErr) errors.push(missingErr);
  if (record.code && hierarchy.cycleErrors.has(record.code)) errors.push('چرخه در ارتباط والد و فرزند تشخیص داده شد.');

  const depth = baseDepth + (record.code ? (hierarchy.depthByCode.get(record.code) ?? 1) : 1);
  if (depth > MAX_CBS_DEPTH) errors.push(`عمق این قلم (${faNum(depth)}) بیش از سقف مجاز ${faNum(MAX_CBS_DEPTH)} سطح (V-07) است.`);

  const isGroup = record.code ? (hierarchy.childrenCount.get(record.code) ?? 0) > 0 : false;
  const costType = resolveRecordCostType(record, isGroup, hierarchy, customCostTypes, options.defaultCostType ?? null, errors, warnings);
  const fileBudgetParsed = parseRialAmountDetailed(record.fileBudgetRaw);
  const pricingResult = evaluateLeafPricing(record, isGroup, fileBudgetParsed, hasPricingColumn, errors, warnings);

  return {
    row: record.row,
    code: record.code,
    parentCode: record.code ? (hierarchy.parentByCode.get(record.code) ?? null) : null,
    depth,
    title: record.title,
    costType,
    pricing: pricingResult.pricing,
    unit: pricingResult.unit,
    qty: pricingResult.qty,
    rate: pricingResult.rate,
    lump: pricingResult.lump,
    fileBudget: fileBudgetParsed?.amount ?? null,
    supplier: record.supplier || null,
    budget: pricingResult.budget,
    isGroup,
    autoCreated: false,
    wbsCodeRaw: record.wbsCodeRaw,
    linkQtyRaw: record.linkQtyRaw,
    linkAmountRaw: record.linkAmountRaw,
    errors,
    warnings,
  };
}

function resolveRecordCostType(
  record: RawCbsRecord,
  isGroup: boolean,
  hierarchy: HierarchyPlan,
  customMap: ReadonlyMap<string, CostType> | null,
  defaultCostType: CostType | null,
  errors: string[],
  warnings: string[],
): CostType | null {
  const direct = resolveCostType(record.costTypeRaw, customMap);
  if (direct) return direct;
  // سرگروه‌ها (مانند «خلاصه ساختار» یا فاز/بلوک) صرفاً برای دسته‌بندی‌اند و نبود یا تفاوت نوع هزینه روی آن‌ها مسدودکننده نیست.
  if (isGroup) return hierarchy.firstChildCostType.get(record.code) ?? defaultCostType ?? 'other';
  if (defaultCostType) {
    if (record.costTypeRaw) {
      warnings.push(`نوع هزینهٔ «${record.costTypeRaw}» با پیش‌فرض «${COST_TYPE_LABELS[defaultCostType]}» ثبت شد.`);
    }
    return defaultCostType;
  }
  errors.push(`نوع هزینهٔ «${record.costTypeRaw || '—'}» شناخته نشد؛ یکی از ${Object.values(COST_TYPE_LABELS).join('، ')} را بنویسید یا در گام ۲ تطبیق دهید.`);
  return null;
}

function evaluateLeafPricing(
  record: RawCbsRecord,
  isGroup: boolean,
  fileBudgetParsed: ParsedRial | null,
  hasPricingColumn: boolean,
  errors: string[],
  warnings: string[],
) {
  if (isGroup) {
    if (record.rateRaw || record.lumpRaw || record.qtyRaw) {
      warnings.push('این ردیف سرگروه است؛ بودجهٔ سرگروه از جمع فرزندان محاسبه می‌شود و مقدار/نرخ آن نادیده گرفته شد.');
    }
    return { pricing: null as PricingModeCode | null, unit: null as string | null, qty: null as number | null, rate: null as string | null, lump: null as string | null, budget: null as string | null };
  }

  let pricing: PricingModeCode | null = /مقطوع|lump/i.test(record.pricingRaw)
    ? 'lump_sum'
    : /نرخ|واحد|فهرست|unit/i.test(record.pricingRaw)
      ? 'unit_rate'
      : null;

  let lumpParsed: ParsedRial | null = record.lumpRaw ? parseRialAmountDetailed(record.lumpRaw) : null;
  let lumpRawSource = record.lumpRaw;
  if (!pricing && !record.pricingRaw) {
    if (record.qtyRaw || record.rateRaw) pricing = 'unit_rate';
    else if (record.lumpRaw) pricing = 'lump_sum';
    else if (!hasPricingColumn && fileBudgetParsed && BigInt(fileBudgetParsed.amount) > 0n) {
      pricing = 'lump_sum';
      lumpParsed = fileBudgetParsed;
      lumpRawSource = record.fileBudgetRaw;
      warnings.push('شیوهٔ قیمت از ستون مبلغ کل به‌صورت «مقطوع» استنباط شد.');
    }
  }
  if (!pricing) {
    errors.push('شیوهٔ قیمت باید «نرخ واحد» یا «مقطوع» باشد.');
    return { pricing: null, unit: null, qty: null, rate: null, lump: null, budget: null };
  }
  if (pricing === 'unit_rate') return evaluateUnitRate(record, fileBudgetParsed?.amount ?? null, errors, warnings);
  if (!lumpParsed || BigInt(lumpParsed.amount) <= 0n) {
    errors.push('مبلغ مقطوع (ریال، عدد مثبت) لازم است.');
    return { pricing, unit: null, qty: null, rate: null, lump: null, budget: null };
  }
  if (lumpParsed.rounded) {
    warnings.push(`مبلغ اعشاری فایل («${lumpRawSource}») با قاعدهٔ نیمه‌به‌بالا به «${faRial(BigInt(lumpParsed.amount))}» گرد شد.`);
  }
  checkFileBudgetMismatch(lumpParsed.amount, fileBudgetParsed?.amount ?? null, warnings);
  return { pricing, unit: null, qty: null, rate: null, lump: lumpParsed.amount, budget: lumpParsed.amount };
}

function evaluateUnitRate(record: RawCbsRecord, fileBudget: string | null, errors: string[], warnings: string[]) {
  const scaled = record.qtyRaw ? quantityScaled(record.qtyRaw) : null;
  const rateParsed = parseRialAmountDetailed(record.rateRaw);
  if (!record.unit) errors.push('واحد خالی است.');
  const qty = scaled !== null && scaled > 0n ? Number(record.qtyRaw) : null;
  if (qty === null) errors.push('مقدار برآورد باید عددی بزرگ‌تر از صفر با حداکثر چهار رقم اعشار باشد.');
  if (!rateParsed || BigInt(rateParsed.amount) <= 0n) errors.push('نرخ واحد (ریال، عدد مثبت) لازم است.');
  else if (rateParsed.rounded) {
    warnings.push(`نرخ اعشاری فایل («${record.rateRaw}») با قاعدهٔ نیمه‌به‌بالا به «${faRial(BigInt(rateParsed.amount))}» گرد شد.`);
  }
  const budget =
    record.unit && qty !== null && rateParsed && BigInt(rateParsed.amount) > 0n
      ? cbsLeafBudget({ pricingMode: 'unit_rate', estimatedQuantity: record.qtyRaw, unitRate: rateParsed.amount, lumpSumAmount: null }).toString()
      : null;
  checkFileBudgetMismatch(budget, fileBudget, warnings);
  return { pricing: 'unit_rate' as const, unit: record.unit || null, qty, rate: rateParsed?.amount ?? null, lump: null, budget };
}

function checkFileBudgetMismatch(serverBudget: string | null, fileBudget: string | null, warnings: string[]) {
  if (!serverBudget || !fileBudget) return;
  const diff = BigInt(serverBudget) - BigInt(fileBudget);
  if ((diff < 0n ? -diff : diff) > 1n) {
    warnings.push(`بودجهٔ محاسبه‌شدهٔ سرور (${faRial(BigInt(serverBudget))}) با مبلغ کل فایل (${faRial(BigInt(fileBudget))}) اختلاف دارد؛ عدد سرور ملاک است.`);
  }
}
