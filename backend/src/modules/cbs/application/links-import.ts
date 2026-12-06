import { Injectable } from '@nestjs/common';
import { DomainError } from '../../../platform/http/errors.js';
import { readSpreadsheet, SpreadsheetError, type SpreadsheetSheet, type SpreadsheetWorkbook } from '../../../platform/spreadsheet/index.js';
import { IMPORT_MAX_BYTES, type UploadedCsv, WbsDraftService } from '../../wbs/index.js';
import { validateCbs } from '../domain/cbs-checks.js';
import { buildLinksTemplateXlsx, inspectWorkbook, type ImportHealthCheck, type LinkImportOptions } from '../domain/cbs-excel-schema.js';
import { parseStandaloneLinksSheet } from '../domain/cbs-links-parser.js';
import { faNum, toCbsForest } from '../domain/cbs-tree.js';
import { applyLinkOps } from '../domain/link-ops.js';
import { isLive } from './cbs-draft.service.js';
import { LinksService } from './links.service.js';

// ورود اتصال‌ها از فایل Excel (.xlsx) و CSV UTF-8 در W15 (cbs.md ۱۰؛ تصمیم 1405/09/12):
// پشتیبانی از انتخاب برگه، تطبیق ستون و شبیه‌سازی کنترل‌های V-08/W-06 پیش از تأیید همه یا هیچ.

export interface LinkImportInput {
  readonly file: UploadedCsv | undefined;
  readonly draftRevision: number;
  readonly options?: LinkImportOptions;
}

@Injectable()
export class LinksImport {
  constructor(
    private readonly wbs: WbsDraftService,
    private readonly links: LinksService,
  ) {}

  /** `GET /projects/:pid/plan-draft/links/import/template` — قالب واقعی .xlsx اتصالات. */
  async template(projectId: string): Promise<Buffer> {
    await this.wbs.editable(projectId);
    return buildLinksTemplateXlsx();
  }

  /** `POST /projects/:pid/plan-draft/links/import/inspect` — شناسایی برگه‌ها و ستون‌های فایل اتصالات. */
  async inspect(projectId: string, file: UploadedCsv | undefined) {
    const state = await this.wbs.editable(projectId);
    const { workbook, uploaded } = this.readFile(file);
    const inspected = inspectWorkbook(workbook);
    const bestSheet = [...inspected.sheets].sort((a, b) => b.linkScore - a.linkScore || b.rowCount - a.rowCount)[0]?.name ?? null;
    return {
      fileName: uploaded.originalname,
      format: inspected.format,
      sheets: inspected.sheets,
      suggestedSheet: bestSheet,
      draftRevision: state.draft?.draftRevision ?? 0,
    };
  }

  /** `POST /projects/:pid/plan-draft/links/import/preview` */
  async preview(projectId: string, input: LinkImportInput) {
    const parsed = await this.analyze(projectId, input);
    return {
      fileName: parsed.file.originalname,
      sheetName: parsed.sheetName,
      headerRow: parsed.headerRow,
      mapping: parsed.mapping,
      rows: parsed.rows,
      checks: parsed.checks,
      errorCount: parsed.totalErrorCount,
      leafCount: parsed.leafIds.size,
      budgetTotal: parsed.rows.reduce((sum, row) => sum + BigInt(row.subBudget ?? '0'), 0n).toString(),
    };
  }

  /** `POST /projects/:pid/plan-draft/links/import/confirm` */
  async confirm(projectId: string, input: LinkImportInput) {
    const parsed = await this.analyze(projectId, input);
    if (parsed.totalErrorCount > 0) {
      const firstErr = parsed.checks.find((c) => c.severity === 'error');
      throw new DomainError('CBS_IMPORT_INVALID', 422, {
        reason:
          firstErr?.detail ??
          `فایل ${faNum(parsed.totalErrorCount)} خطا دارد؛ هیچ اتصالی وارد نشد. خطاها را رفع کنید و دوباره تلاش کنید.`,
      });
    }
    await this.links.commit(parsed.state, parsed.ops, input.draftRevision, (error) => {
      throw new DomainError('CBS_IMPORT_INVALID', 422, { reason: error.message });
    });
    return this.links.draft(projectId);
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

  private async analyze(projectId: string, input: LinkImportInput) {
    const state = await this.wbs.editable(projectId);
    const { workbook, uploaded } = this.readFile(input.file);
    this.wbs.checkRevision(state, input.draftRevision);
    const opts = input.options ?? {};
    const sheet = selectLinkSheet(workbook, opts.sheetName);

    let parsed;
    try {
      parsed = parseStandaloneLinksSheet(sheet, state, opts);
    } catch (error) {
      throw new DomainError('CBS_IMPORT_INVALID', 422, { reason: error instanceof Error ? error.message : 'خواندن فایل اتصالات ناموفق بود.' });
    }

    const rowErrors = parsed.rows.reduce((sum, row) => sum + row.errors.length, 0);
    const checks: ImportHealthCheck[] = [];
    let simErrors = 0;

    if (rowErrors === 0) {
      const sim = applyLinkOps([...state.links], parsed.ops, state.nodes, state.cbs);
      for (const err of sim.errors) {
        simErrors += 1;
        checks.push({ id: `link-op-${err.index}`, rule: err.code, severity: 'error', title: 'خطای اعمال اتصال', detail: err.message });
      }
      const validation = validateCbs(toCbsForest(state.cbs), sim.links, isLive(state));
      for (const err of validation.errors) {
        if (err.code === 'cbs_over_allocated') {
          simErrors += 1;
          checks.push({ id: `v08-${checks.length}`, rule: err.rule, severity: 'error', title: 'تخصیص بیش از برآورد (V-08)', detail: err.message });
        }
      }
      for (const warn of validation.warnings) {
        checks.push({ id: `w06-${checks.length}`, rule: warn.rule, severity: 'warning', title: 'بودجهٔ تخصیص‌نیافته (W-06)', detail: warn.message });
      }
      if (simErrors === 0) {
        checks.unshift({
          id: 'links-ok',
          rule: 'V-08',
          severity: 'ok',
          title: 'اتصالات آمادهٔ ورود هستند',
          detail: `${faNum(parsed.rows.length)} اتصال روی ${faNum(parsed.leafIds.size)} فعالیت برگ بدون بیش‌تخصیصی آمادهٔ ثبت است.`,
        });
      }
    } else {
      checks.push({
        id: 'links-row-errors',
        rule: 'WBS-CBS',
        severity: 'error',
        title: 'خطا در ردیف‌های اتصال',
        detail: `${faNum(rowErrors)} خطا در ردیف‌ها وجود دارد؛ جزئیات در جدول پایین نمایش داده شده است.`,
      });
    }

    return {
      file: uploaded,
      state,
      sheetName: sheet.name,
      headerRow: parsed.headerRow,
      mapping: parsed.mapping,
      rows: parsed.rows,
      ops: parsed.ops,
      leafIds: parsed.leafIds,
      checks,
      totalErrorCount: rowErrors + simErrors,
    };
  }
}

function selectLinkSheet(workbook: SpreadsheetWorkbook, requestedName?: string | null): SpreadsheetSheet {
  if (requestedName) {
    const found = workbook.sheets.find((sheet) => sheet.name === requestedName);
    if (!found) throw new DomainError('CBS_IMPORT_INVALID', 422, { reason: `برگهٔ «${requestedName}» در فایل پیدا نشد.` });
    return found;
  }
  const inspected = inspectWorkbook(workbook);
  const best = [...inspected.sheets].sort((a, b) => b.linkScore - a.linkScore || b.rowCount - a.rowCount)[0]?.name;
  return workbook.sheets.find((sheet) => sheet.name === best) ?? (workbook.sheets[0] as SpreadsheetSheet);
}
