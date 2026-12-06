import { Injectable } from '@nestjs/common';
import { newId } from '../../../platform/database/ids.js';
import { ConflictError, DomainError, NotFoundError } from '../../../platform/http/errors.js';
import { readSpreadsheet, SpreadsheetError, type SpreadsheetSheet, type SpreadsheetWorkbook } from '../../../platform/spreadsheet/index.js';
import type { DraftState } from '../../planning/index.js';
import { IMPORT_MAX_BYTES, type UploadedCsv, WbsDraftService } from '../../wbs/index.js';
import { NEEDS_REVISE_BUDGET, type CbsOp } from '../domain/cbs-ops.js';
import { faNum, locateCbs, toCbsForest } from '../domain/cbs-tree.js';
import { parseCbsSheet, type ParsedCbsRow } from '../domain/cbs-excel-engine.js';
import {
  buildCbsTemplateXlsx,
  COST_TYPE_LABELS,
  inspectWorkbook,
  type CbsImportOptions,
} from '../domain/cbs-excel-schema.js';
import { parseCbsCombinedLinks, type ParsedLinksBundle } from '../domain/cbs-links-parser.js';
import { CbsDraftService, isLive } from './cbs-draft.service.js';
import { buildCbsImportChecks } from './cbs-import-checks.js';

export { COST_TYPE_LABELS };

// ورود کامل CBS و اتصالات WBS–CBS از فایل Excel (.xlsx) و CSV UTF-8 به نسخهٔ کاری (cbs.md ۱۰؛ تصمیم 1405/09/12):
// گام ۱: inspect برگه‌ها و ستون‌ها ← گام ۲: تطبیق ستون و preview با چک‌لیست سلامت (V-07/V-08/W-06) ← گام ۳: confirm اتمیک.

export interface CbsImportInput {
  readonly file: UploadedCsv | undefined;
  readonly mode: 'replace' | 'append';
  readonly parentId: string | null;
  readonly draftRevision: number;
  readonly options?: CbsImportOptions;
}

@Injectable()
export class CbsImport {
  constructor(
    private readonly wbs: WbsDraftService,
    private readonly drafts: CbsDraftService,
  ) {}

  /** `GET /projects/:pid/plan-draft/cbs/import/template` — قالب واقعی Excel (.xlsx) دوبرگه‌ای. */
  async template(projectId: string): Promise<Buffer> {
    await this.wbs.editable(projectId);
    return buildCbsTemplateXlsx();
  }

  /** `POST /projects/:pid/plan-draft/cbs/import/inspect` — گام ۱ ویزارد: شناسایی برگه‌ها، سرستون و ستون‌ها. */
  async inspect(projectId: string, file: UploadedCsv | undefined) {
    const state = await this.wbs.editable(projectId);
    const { workbook, uploaded } = this.readFile(file);
    const inspected = inspectWorkbook(workbook);
    const existingWbsLeafCount = state.nodes.filter((n) => n.isLeaf && !n.isMilestone).length;
    const existingWbsMilestoneCount = state.nodes.filter((n) => n.isLeaf && n.isMilestone).length;
    return {
      fileName: uploaded.originalname,
      ...inspected,
      existingWbsLeafCount,
      existingWbsMilestoneCount,
      isDraftProject: state.project.status === 'draft',
      canReviseBudget: this.drafts.canReviseBudget(projectId),
      draftRevision: state.draft?.draftRevision ?? 0,
    };
  }

  /** `POST /projects/:pid/plan-draft/cbs/import/preview` — گام ۲ و ۳ ویزارد: پیش‌نمایش درختی، اتصالات و چک‌لیست سلامت. */
  async preview(projectId: string, input: CbsImportInput) {
    const analyzed = await this.analyze(projectId, input);
    const leafCount = analyzed.rows.filter((r) => !r.isGroup).length;
    const groupCount = analyzed.rows.filter((r) => r.isGroup).length;
    const rowErrorCount = analyzed.rows.reduce((sum, row) => sum + row.errors.length, 0);
    const linkErrorCount = analyzed.links.rows.reduce((sum, row) => sum + row.errors.length, 0);
    const warningCount =
      analyzed.rows.reduce((sum, row) => sum + row.warnings.length, 0) +
      analyzed.links.rows.reduce((sum, row) => sum + row.warnings.length, 0) +
      analyzed.checks.filter((c) => c.severity === 'warning').length;
    return {
      fileName: analyzed.file.originalname,
      sheetName: analyzed.sheetName,
      headerRow: analyzed.headerRow,
      mapping: analyzed.mapping,
      linkSheetName: analyzed.linkSheetName,
      mode: input.mode,
      parentId: input.parentId,
      rows: analyzed.rows,
      links: analyzed.links.rows,
      checks: analyzed.checks,
      errorCount: analyzed.totalErrorCount,
      rowErrorCount,
      linkErrorCount,
      warningCount,
      itemCount: analyzed.rows.length,
      leafCount,
      groupCount,
      autoCreatedGroupCount: analyzed.autoCreatedGroupCount,
      linkCount: analyzed.links.rows.length,
      skippedGroupLinkCount: analyzed.links.skippedGroupLinkCount,
      budgetTotal: analyzed.rows.reduce((sum, row) => sum + BigInt(row.budget ?? '0'), 0n).toString(),
      linkedBudgetTotal: analyzed.links.rows.reduce((sum, row) => sum + BigInt(row.subBudget ?? '0'), 0n).toString(),
    };
  }

  /** `POST /projects/:pid/plan-draft/cbs/import/confirm` — ورود اتمیک همه یا هیچ (CBS + اتصالات). */
  async confirm(projectId: string, input: CbsImportInput) {
    const analyzed = await this.analyze(projectId, input);
    if (analyzed.totalErrorCount > 0) {
      const firstCheck = analyzed.checks.find((c) => c.severity === 'error');
      throw new DomainError('CBS_IMPORT_INVALID', 422, {
        reason:
          firstCheck?.detail ??
          `فایل ${faNum(analyzed.totalErrorCount)} خطای مسدودکننده دارد؛ هیچ ردیفی وارد نشد. خطاها را رفع کنید و دوباره تلاش کنید.`,
      });
    }
    const idMap = await this.drafts.commitWithLinks(analyzed.state, analyzed.cbsOps, analyzed.links.ops, input.draftRevision, (error) => {
      throw new DomainError('CBS_IMPORT_INVALID', 422, { reason: error.message });
    });
    return {
      ...(await this.drafts.tree(projectId)),
      idMap,
      importedItems: analyzed.rows.length,
      importedLinks: analyzed.links.rows.length,
    };
  }

  private readFile(file: UploadedCsv | undefined): { workbook: SpreadsheetWorkbook; uploaded: UploadedCsv } {
    if (!file) throw new DomainError('CBS_IMPORT_INVALID', 422, { reason: 'فایلی نرسید. فایل Excel (.xlsx) یا CSV را انتخاب کنید.' });
    if (file.size > IMPORT_MAX_BYTES) throw new DomainError('CBS_IMPORT_INVALID', 413, { reason: 'حجم فایل بیش از ۲۰ مگابایت است. فایل را کوچک‌تر کنید.' });
    try {
      return { workbook: readSpreadsheet(file), uploaded: file };
    } catch (error) {
      if (error instanceof SpreadsheetError) throw new DomainError('CBS_IMPORT_INVALID', 422, { reason: error.message });
      throw error;
    }
  }

  private async analyze(projectId: string, input: CbsImportInput) {
    const state = await this.wbs.editable(projectId);
    if (input.mode === 'replace' && state.project.status !== 'draft') {
      throw new ConflictError('CBS_IMPORT_NOT_ALLOWED', {
        reason: 'جایگزینی کامل CBS فقط در پروژهٔ پیش‌نویس است. در پروژهٔ فعال ردیف‌ها زیر یک گروه افزوده می‌شوند.',
      });
    }
    if (isLive(state) && !this.drafts.canReviseBudget(projectId)) {
      throw new ConflictError('CBS_IMPORT_NOT_ALLOWED', { reason: NEEDS_REVISE_BUDGET });
    }
    const { workbook, uploaded } = this.readFile(input.file);
    this.wbs.checkRevision(state, input.draftRevision);
    if (input.mode === 'append' && input.parentId && !locateCbs(toCbsForest(state.cbs), input.parentId)) {
      throw new NotFoundError('CBS_ITEM_NOT_FOUND');
    }

    const opts = input.options ?? {};
    const cbsSheet = selectSheet(workbook, opts.cbsSheet, 'cbs');
    let parsed;
    try {
      parsed = parseCbsSheet(cbsSheet, state, input.mode, input.parentId, opts);
    } catch (error) {
      throw new DomainError('CBS_IMPORT_INVALID', 422, { reason: error instanceof Error ? error.message : 'خواندن فایل ناموفق بود.' });
    }

    const { ops: cbsOps, tempIdByCode } = buildCbsOps(parsed.rows, state, input);
    const includeLinks = opts.includeLinks !== false;
    const linkSheet = includeLinks && opts.linkSheet && opts.linkSheet !== cbsSheet.name ? findSheetByName(workbook, opts.linkSheet) : null;
    let links: ParsedLinksBundle = { rows: [], ops: [], leafIds: new Set(), skippedGroupLinkCount: 0 };
    if (includeLinks) {
      try {
        links = parseCbsCombinedLinks({
          cbsRows: parsed.rows,
          tempIdByCode,
          linkSheet,
          linkOptions: { sheetName: linkSheet?.name ?? null, headerRow: opts.linkHeaderRow ?? null, mapping: opts.linkMapping ?? null },
          state,
          mode: input.mode,
        });
      } catch (error) {
        throw new DomainError('CBS_IMPORT_INVALID', 422, { reason: error instanceof Error ? error.message : 'خواندن برگهٔ اتصالات ناموفق بود.' });
      }
    }

    const rowErrors = parsed.rows.reduce((sum, row) => sum + row.errors.length, 0);
    const linkRowErrors = links.rows.reduce((sum, row) => sum + row.errors.length, 0);
    const simulation = rowErrors === 0 && linkRowErrors === 0 ? await this.drafts.simulateWithLinks(state, cbsOps, links.ops) : null;
    const checks = buildCbsImportChecks(parsed.rows, links, simulation, state, input.mode);
    const simErrorCount = simulation
      ? simulation.cbsErrors.length + simulation.linkErrors.length + simulation.validation.errors.length
      : 0;
    const totalErrorCount = rowErrors + linkRowErrors + simErrorCount;

    return {
      file: uploaded,
      state,
      sheetName: parsed.sheetName,
      headerRow: parsed.headerRow,
      mapping: parsed.mapping,
      linkSheetName: linkSheet?.name ?? null,
      rows: parsed.rows,
      autoCreatedGroupCount: parsed.autoCreatedGroupCount,
      cbsOps,
      links,
      checks,
      totalErrorCount,
    };
  }
}

function selectSheet(workbook: SpreadsheetWorkbook, requestedName: string | null | undefined, kind: 'cbs' | 'links'): SpreadsheetSheet {
  if (requestedName) {
    const exact = findSheetByName(workbook, requestedName);
    if (!exact) throw new DomainError('CBS_IMPORT_INVALID', 422, { reason: `برگهٔ «${requestedName}» در فایل پیدا نشد.` });
    return exact;
  }
  const inspected = inspectWorkbook(workbook);
  const picked = kind === 'cbs' ? inspected.suggestedCbsSheet : inspected.suggestedLinkSheet;
  return (picked ? findSheetByName(workbook, picked) : null) ?? (workbook.sheets[0] as SpreadsheetSheet);
}

function findSheetByName(workbook: SpreadsheetWorkbook, name: string): SpreadsheetSheet | null {
  return workbook.sheets.find((sheet) => sheet.name === name) ?? null;
}

function buildCbsOps(
  rows: readonly ParsedCbsRow[],
  state: DraftState,
  input: CbsImportInput,
): { ops: CbsOp[]; tempIdByCode: Map<string, string> } {
  const tempIdByCode = new Map<string, string>();
  for (const row of rows) {
    if (row.code && !tempIdByCode.has(row.code)) tempIdByCode.set(row.code, `import:${newId()}`);
  }
  const ops: CbsOp[] = input.mode === 'replace' ? toCbsForest(state.cbs).map((node) => ({ type: 'remove', id: node.id })) : [];
  const ordered = rows.map((row, index) => ({ row, index })).sort((a, b) => a.row.depth - b.row.depth || a.index - b.index);
  for (const { row } of ordered) {
    if (!row.code) continue;
    const tempId = tempIdByCode.get(row.code) as string;
    const parentTempId = row.parentCode ? (tempIdByCode.get(row.parentCode) ?? null) : null;
    ops.push({
      type: 'add',
      tempId,
      parentId: parentTempId ?? (input.mode === 'append' ? input.parentId : null),
      item: {
        title: row.title,
        code: row.code,
        costType: row.costType ?? 'other',
        supplier: row.supplier,
        ...(row.isGroup || !row.pricing ? {} : { pricing: row.pricing, unit: row.unit, qty: row.qty, rate: row.rate, lump: row.lump }),
      },
    });
  }
  return { ops, tempIdByCode };
}
