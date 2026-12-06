import type { DraftState } from '../../planning/index.js';
import type { CbsIssue } from '../domain/cbs-checks.js';
import type { ParsedCbsRow } from '../domain/cbs-excel-engine.js';
import type { ImportHealthCheck } from '../domain/cbs-excel-schema.js';
import type { ParsedLinksBundle } from '../domain/cbs-links-parser.js';
import type { CbsOpError } from '../domain/cbs-ops.js';
import { faNum } from '../domain/cbs-tree.js';
import type { LinkOpError } from '../domain/link-ops.js';
import { isLive } from './cbs-draft.service.js';

export interface ImportSimulationResult {
  readonly cbsErrors: readonly CbsOpError[];
  readonly linkErrors: readonly LinkOpError[];
  readonly validation: { readonly errors: readonly CbsIssue[]; readonly warnings: readonly CbsIssue[] };
}

/** ساخت چک‌لیست کامل سلامت ورود CBS و اتصالات برای گام ۳ ویزارد (V-07، V-08، W-06، D07). */
export function buildCbsImportChecks(
  rows: readonly ParsedCbsRow[],
  links: ParsedLinksBundle,
  simulation: ImportSimulationResult | null,
  state: DraftState,
  mode: 'replace' | 'append',
): ImportHealthCheck[] {
  const checks: ImportHealthCheck[] = [];
  const rowErrors = rows.reduce((sum, r) => sum + r.errors.length, 0);
  const autoGroups = rows.filter((r) => r.autoCreated).length;
  const rowWarnings = rows.reduce((sum, r) => sum + r.warnings.length, 0);

  checks.push(
    rowErrors > 0
      ? {
          id: 'cbs-rows',
          rule: 'V-07/V-08',
          severity: 'error',
          title: 'اعتبارسنجی ردیف‌های CBS',
          detail: `${faNum(rowErrors)} خطا در ردیف‌های اقلام CBS وجود دارد؛ جزئیات هر ردیف در جدول پایین مشخص است.`,
        }
      : {
          id: 'cbs-rows',
          rule: 'V-07/V-08',
          severity: 'ok',
          title: 'ساختار و قیمت‌گذاری اقلام CBS سالم است',
          detail: `${faNum(rows.length)} قلم (${faNum(rows.filter((r) => !r.isGroup).length)} برگ قیمت‌دار و ${faNum(rows.filter((r) => r.isGroup).length)} سرگروه) آمادهٔ ورود است.`,
        },
  );

  if (autoGroups > 0) {
    checks.push({
      id: 'auto-groups',
      rule: 'سلسله‌مراتب',
      severity: 'warning',
      title: 'ساخت خودکار سرگروه‌های میانی',
      detail: `${faNum(autoGroups)} سرگروه میانی در فایل نبود و برای حفظ ساختار درختی خودکار ساخته می‌شود.`,
    });
  }

  if (rowWarnings > autoGroups) {
    checks.push({
      id: 'row-warnings',
      rule: 'D07',
      severity: 'warning',
      title: 'تفاوت‌ها و استنباط‌های خودکار',
      detail: `${faNum(rowWarnings - autoGroups)} هشدار روی ردیف‌ها ثبت شده است (مانند اختلاف مبلغ کل فایل با محاسبهٔ سرور یا قیمت روی سرگروه).`,
    });
  }

  const linkErrors = links.rows.reduce((sum, r) => sum + r.errors.length, 0);
  const milestoneLinkErrors = links.rows.filter((r) => r.errors.some((e) => e.includes('نقطهٔ عطف'))).length;
  if (links.rows.length > 0) {
    const groupHint =
      links.skippedGroupLinkCount > 0 ? ` (${faNum(links.skippedGroupLinkCount)} ردیف سرگروه به‌طور خودکار رد شد).` : '';
    checks.push(
      linkErrors > 0
        ? {
            id: 'links-rows',
            rule: 'WBS-CBS',
            severity: 'error',
            title: 'اعتبارسنجی اتصالات WBS ↔ CBS',
            detail: `${faNum(linkErrors)} خطا در ردیف‌های اتصال وجود دارد؛ جدول اتصالات را بررسی کنید.${groupHint}`,
          }
        : {
            id: 'links-rows',
            rule: 'WBS-CBS',
            severity: 'ok',
            title: 'اتصالات WBS ↔ CBS شناسایی شد',
            detail: `${faNum(links.rows.length)} اتصال روی ${faNum(links.leafIds.size)} فعالیت برگ WBS همراه با اقلام CBS ذخیره می‌شود.${groupHint}`,
          },
    );
  }
  if (milestoneLinkErrors > 0) {
    checks.push({
      id: 'milestone-wbs-hint',
      rule: 'راهنما',
      severity: 'warning',
      title: 'فعالیت‌های WBS مقصد «نقطهٔ عطف» (مدت صفر) هستند',
      detail: `${faNum(milestoneLinkErrors)} اتصال به فعالیت‌هایی اشاره دارد که در WBS با مدت صفر (نقطهٔ عطف) ثبت شده‌اند و اتصال هزینه نمی‌گیرند. اگر فایل MSP زمان‌بندی بدون مدت بوده، ابتدا در WBS یا MSP مدت فعالیت‌ها را اصلاح کنید، یا در گام ۲ گزینهٔ «کد WBS متصل» را روی «تطبیق‌نشده» بگذارید تا فعلاً فقط اقلام CBS وارد شوند.`,
    });
  }

  if (simulation) appendSimulationChecks(checks, simulation);

  if (isLive(state)) {
    checks.push({
      id: 'live-budget-revision',
      rule: 'بازنگری بودجه',
      severity: 'warning',
      title: 'پروژه فعال است',
      detail:
        mode === 'append'
          ? 'با افزودن این اقلام، نسخهٔ کاری به‌عنوان «بازنگری بودجه» ثبت می‌شود و تا زمان اعمال نسخه، برنامهٔ جاری تغییر نمی‌کند.'
          : 'پروژه فعال است.',
    });
  }
  return checks;
}

function appendSimulationChecks(checks: ImportHealthCheck[], simulation: ImportSimulationResult): void {
  for (const err of simulation.cbsErrors) {
    checks.push({ id: `sim-cbs-${err.index}`, rule: err.code, severity: 'error', title: 'خطای اعمال عملیات CBS', detail: err.message });
  }
  for (const err of simulation.linkErrors) {
    checks.push({ id: `sim-link-${err.index}`, rule: err.code, severity: 'error', title: 'خطای اعمال اتصال WBS–CBS', detail: err.message });
  }
  for (const err of simulation.validation.errors) {
    checks.push({ id: `val-err-${err.code}-${checks.length}`, rule: err.rule, severity: 'error', title: 'خطای سلامت CBS (مسدودکننده)', detail: err.message });
  }
  for (const warn of simulation.validation.warnings) {
    checks.push({ id: `val-warn-${warn.code}-${checks.length}`, rule: warn.rule, severity: 'warning', title: 'هشدار سلامت CBS', detail: warn.message });
  }
}
