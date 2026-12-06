import type { SpreadsheetSheet, SpreadsheetWorkbook } from '../../../platform/spreadsheet/index.js';
import type { CostType } from '../../planning/index.js';
import {
  CBS_FIELD_KEYS,
  CBS_PATTERNS,
  LINK_FIELD_KEYS,
  LINK_PATTERNS,
  normHeader,
  resolveCostType,
  type CbsColumnMapping,
  type CbsFieldKey,
  type LinkColumnMapping,
  type LinkFieldKey,
} from './cbs-excel-patterns.js';
export { buildCbsTemplateXlsx, buildLinksTemplateXlsx } from './cbs-excel-templates.js';
export {
  buildCustomCostTypeMap,
  CBS_FIELD_KEYS,
  COST_TYPE_LABELS,
  LINK_FIELD_KEYS,
  normHeader,
  resolveCostType,
  type CbsColumnMapping,
  type CbsFieldKey,
  type LinkColumnMapping,
  type LinkFieldKey,
} from './cbs-excel-patterns.js';

// بازرسی برگه‌ها، تشخیص خودکار سرستون/نگاشت ستون‌ها و مقادیر یکتای ستون‌ها برای ویزارد ورود CBS (cbs.md ۱۰).

export type MissingParentPolicy = 'auto_create' | 'error';

export interface CbsImportOptions {
  readonly cbsSheet?: string | null;
  readonly headerRow?: number | null;
  readonly mapping?: CbsColumnMapping | null;
  readonly defaultCostType?: CostType | null;
  readonly costTypeMapping?: Readonly<Record<string, CostType>> | null;
  readonly missingParentPolicy?: MissingParentPolicy | null;
  readonly includeLinks?: boolean | null;
  readonly linkSheet?: string | null;
  readonly linkHeaderRow?: number | null;
  readonly linkMapping?: LinkColumnMapping | null;
}

export interface LinkImportOptions {
  readonly sheetName?: string | null;
  readonly headerRow?: number | null;
  readonly mapping?: LinkColumnMapping | null;
}

export interface InspectedColumn {
  readonly index: number;
  readonly letter: string;
  readonly header: string;
  readonly samples: readonly string[];
  readonly distinctValues: readonly string[];
}

export interface InspectedSheet {
  readonly name: string;
  readonly rowCount: number;
  readonly headerRow: number;
  readonly headerCandidates: readonly { readonly rowNumber: number; readonly preview: string }[];
  readonly columns: readonly InspectedColumn[];
  readonly resolvedCostTypes: Readonly<Record<string, CostType>>;
  readonly suggestedCbsMapping: CbsColumnMapping;
  readonly suggestedLinkMapping: LinkColumnMapping;
  readonly cbsScore: number;
  readonly linkScore: number;
}

export interface ImportHealthCheck {
  readonly id: string;
  readonly rule: string;
  readonly severity: 'ok' | 'warning' | 'error';
  readonly title: string;
  readonly detail: string;
}

const MAX_DISTINCT_VALUES = 40;
const DASHBOARD_SHEET_RE = /dashboard|summary|overview|param|assumption|setting|داشبورد|خلاصه|مبانی|مفروضات|تنظیمات/i;
const LINK_SHEET_HINT_RE = /link|wbs|اتصال|تخصیص/i;

function matchScore(headerNorm: string, patterns: readonly string[]): number {
  if (!headerNorm) return 0;
  for (const raw of patterns) {
    const pattern = normHeader(raw);
    if (headerNorm === pattern) return 100 + pattern.length;
  }
  for (const raw of patterns) {
    const pattern = normHeader(raw);
    if (pattern.length >= 2 && (headerNorm.startsWith(`${pattern} `) || headerNorm.endsWith(` ${pattern}`))) {
      return 70 + pattern.length;
    }
  }
  for (const raw of patterns) {
    const pattern = normHeader(raw);
    if (pattern.length >= 3 && headerNorm.includes(pattern)) return 40 + pattern.length;
  }
  return 0;
}

function autoMap<K extends string>(headers: readonly string[], keys: readonly K[], patterns: Record<K, readonly string[]>): Partial<Record<K, number>> {
  const normalized = headers.map(normHeader);
  const pairs: { key: K; col: number; score: number }[] = [];
  for (const key of keys) {
    for (let col = 0; col < normalized.length; col += 1) {
      const score = matchScore(normalized[col] ?? '', patterns[key]);
      if (score > 0) pairs.push({ key, col, score });
    }
  }
  pairs.sort((a, b) => b.score - a.score || a.col - b.col);
  const usedCols = new Set<number>();
  const mapping: Partial<Record<K, number>> = {};
  for (const pair of pairs) {
    if (mapping[pair.key] !== undefined || usedCols.has(pair.col)) continue;
    mapping[pair.key] = pair.col;
    usedCols.add(pair.col);
  }
  return mapping;
}

export function autoMapCbsColumns(headers: readonly string[]): CbsColumnMapping {
  return autoMap<CbsFieldKey>(headers, CBS_FIELD_KEYS, CBS_PATTERNS);
}

export function autoMapLinkColumns(headers: readonly string[]): LinkColumnMapping {
  return autoMap<LinkFieldKey>(headers, LINK_FIELD_KEYS, LINK_PATTERNS);
}

function scoreCbsMapping(mapping: CbsColumnMapping): number {
  let score = 0;
  if (mapping.code !== undefined && mapping.code !== null) score += 30;
  if (mapping.title !== undefined && mapping.title !== null) score += 30;
  if (mapping.costType !== undefined && mapping.costType !== null) score += 15;
  if (mapping.pricing !== undefined && mapping.pricing !== null) score += 10;
  if (mapping.unit !== undefined && mapping.unit !== null) score += 10;
  if (mapping.qty !== undefined && mapping.qty !== null) score += 10;
  if (mapping.rate !== undefined && mapping.rate !== null) score += 10;
  if (mapping.lump !== undefined && mapping.lump !== null) score += 10;
  if (mapping.fileBudget !== undefined && mapping.fileBudget !== null) score += 5;
  if (mapping.wbsCode !== undefined && mapping.wbsCode !== null) score += 5;
  return score;
}

function scoreLinkMapping(mapping: LinkColumnMapping): number {
  let score = 0;
  if (mapping.wbsCode !== undefined && mapping.wbsCode !== null) score += 45;
  if (mapping.cbsCode !== undefined && mapping.cbsCode !== null) score += 45;
  if (mapping.qty !== undefined && mapping.qty !== null) score += 10;
  if (mapping.amount !== undefined && mapping.amount !== null) score += 10;
  return score;
}

/** تشخیص بهترین ردیف سرستون در ۱۰ ردیف نخست هر برگه (برای فایل‌هایی که بالای جدول عنوان پروژه دارند). */
export function detectHeaderRow(sheet: SpreadsheetSheet, kind: 'cbs' | 'links' | 'auto' = 'auto'): number {
  const limit = Math.min(sheet.rows.length, 10);
  if (limit === 0) return 1;
  let bestRow = sheet.rows[0]?.rowNumber ?? 1;
  let bestScore = -1;
  for (let i = 0; i < limit; i += 1) {
    const row = sheet.rows[i];
    if (!row) continue;
    const cbsScore = scoreCbsMapping(autoMapCbsColumns(row.cells));
    const linkScore = scoreLinkMapping(autoMapLinkColumns(row.cells));
    const score = kind === 'cbs' ? cbsScore : kind === 'links' ? linkScore : Math.max(cbsScore, linkScore);
    if (score > bestScore) {
      bestScore = score;
      bestRow = row.rowNumber;
    }
  }
  return bestRow;
}

export function colIndexToLetter(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function collectColumnStats(dataRows: SpreadsheetSheet['rows'], index: number): { samples: string[]; distinctValues: string[] } {
  const samples: string[] = [];
  const distinct = new Set<string>();
  let overflow = false;
  for (const row of dataRows) {
    const value = (row.cells[index] ?? '').trim();
    if (!value) continue;
    if (samples.length < 3 && !samples.includes(value)) samples.push(value);
    if (!overflow) {
      distinct.add(value);
      if (distinct.size > MAX_DISTINCT_VALUES) overflow = true;
    } else if (samples.length >= 3) {
      break;
    }
  }
  return { samples, distinctValues: overflow ? [] : [...distinct] };
}

export function inspectSheet(sheet: SpreadsheetSheet, headerRowOverride?: number | null): InspectedSheet {
  const headerRow = headerRowOverride && headerRowOverride > 0 ? headerRowOverride : detectHeaderRow(sheet, 'auto');
  const headerIndex = sheet.rows.findIndex((row) => row.rowNumber === headerRow);
  const actualIdx = headerIndex >= 0 ? headerIndex : 0;
  const headerCells = sheet.rows[actualIdx]?.cells ?? [];
  const dataRows = sheet.rows.slice(actualIdx + 1);
  const colCount = Math.max(headerCells.length, ...dataRows.slice(0, 20).map((row) => row.cells.length), 0);
  const paddedHeaders = Array.from({ length: colCount }, (_, idx) => (headerCells[idx] ?? '').trim());
  const resolvedCostTypes: Record<string, CostType> = {};
  const columns: InspectedColumn[] = paddedHeaders.map((header, index) => {
    const { samples, distinctValues } = collectColumnStats(dataRows, index);
    for (const val of distinctValues) {
      const resolved = resolveCostType(val);
      if (resolved) resolvedCostTypes[val] = resolved;
    }
    return { index, letter: colIndexToLetter(index), header: header || `ستون ${colIndexToLetter(index)}`, samples, distinctValues };
  });
  const suggestedCbsMapping = autoMapCbsColumns(paddedHeaders);
  const suggestedLinkMapping = autoMapLinkColumns(paddedHeaders);
  const headerCandidates = sheet.rows.slice(0, 8).map((row) => ({
    rowNumber: row.rowNumber,
    preview: row.cells
      .map((cell) => cell.trim())
      .filter(Boolean)
      .slice(0, 5)
      .join(' | '),
  }));
  return {
    name: sheet.name,
    rowCount: Math.max(0, dataRows.length),
    headerRow: sheet.rows[actualIdx]?.rowNumber ?? 1,
    headerCandidates,
    columns,
    resolvedCostTypes,
    suggestedCbsMapping,
    suggestedLinkMapping,
    cbsScore: scoreCbsMapping(suggestedCbsMapping),
    linkScore: scoreLinkMapping(suggestedLinkMapping),
  };
}

function isLikelyDashboardSheet(sheet: InspectedSheet): boolean {
  return DASHBOARD_SHEET_RE.test(sheet.name) && sheet.headerRow > 2;
}

export function inspectWorkbook(workbook: SpreadsheetWorkbook) {
  const sheets = workbook.sheets.map((sheet) => inspectSheet(sheet));
  const bestCbs =
    [...sheets].sort((a, b) => {
      const aPen = isLikelyDashboardSheet(a) ? -40 : 0;
      const bPen = isLikelyDashboardSheet(b) ? -40 : 0;
      return b.cbsScore + bPen - (a.cbsScore + aPen) || b.rowCount - a.rowCount;
    })[0] ?? null;

  // وقتی برگهٔ اصلی CBS خودش ستون کد WBS دارد، فقط برگهٔ اختصاصی اتصالات (نه داشبورد یا تکرار برگ‌ها) خودکار پیشنهاد می‌شود.
  const cbsHasInlineWbs = bestCbs?.suggestedCbsMapping.wbsCode !== undefined && bestCbs.suggestedCbsMapping.wbsCode !== null;
  const bestLink =
    sheets
      .filter(
        (sheet) =>
          sheet.name !== bestCbs?.name &&
          sheet.linkScore >= 90 &&
          !isLikelyDashboardSheet(sheet) &&
          (!cbsHasInlineWbs || (LINK_SHEET_HINT_RE.test(sheet.name) && sheet.headerRow <= 2)),
      )
      .sort((a, b) => {
        const aBoost = LINK_SHEET_HINT_RE.test(a.name) ? 15 : 0;
        const bBoost = LINK_SHEET_HINT_RE.test(b.name) ? 15 : 0;
        const aTop = a.headerRow <= 2 ? 10 : 0;
        const bTop = b.headerRow <= 2 ? 10 : 0;
        return b.linkScore + bBoost + bTop - (a.linkScore + aBoost + aTop) || b.rowCount - a.rowCount;
      })[0] ?? null;

  return {
    format: workbook.format,
    sheets,
    suggestedCbsSheet: bestCbs?.name ?? null,
    suggestedLinkSheet: bestLink?.name ?? null,
  };
}
