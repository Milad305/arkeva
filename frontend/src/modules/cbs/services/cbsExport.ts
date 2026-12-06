import { ENDPOINTS } from '@/config/endpoints';
import { toast } from '@/shared/components/feedback/toastStore';
import type { EntityId } from '@/shared/types/api';
import { downloadCsv, toCsv, type CsvColumn } from '@/shared/utils/csv';
import { downloadAuthenticatedFile } from '@/shared/utils/download';
import { COST_TYPE_LABELS } from '@/shared/types/tone';
import type { CbsItemDto } from '../types';
import { PRICING_LABEL } from './cbsView';

/**
 * خروجی دفتر CBS (cbs.md ۱۰) به CSV سمت مرورگر (تصمیم 1405/08/27): ستون‌های قالب ورود به‌علاوهٔ ستون‌های فقط‌خواندنی مصرف و
 * پیش‌بینی. مبلغ را سرور برای کاربر بی `cbs.view_amounts` حذف کرده است (AC-CBS-06).
 */
export function exportCbsExcel(
  project: { code: string },
  items: readonly CbsItemDto[],
  options: { includeAmounts: boolean },
): void {
  const fileName = `cbs-${project.code}`;

  const percent = (value: number | null | undefined) =>
    value == null ? '' : String(Math.round(value * 100) / 100);
  const columns: Array<CsvColumn<CbsItemDto>> = [
    { header: 'کد', value: (item) => item.code },
    { header: 'عنوان', value: (item) => item.title },
    { header: 'نوع هزینه', value: (item) => COST_TYPE_LABELS[item.costType] },
    {
      header: 'شیوهٔ قیمت',
      value: (item) => (item.pricingMode ? PRICING_LABEL[item.pricingMode] : ''),
    },
    { header: 'واحد', value: (item) => item.unit },
    { header: 'مقدار برآورد', value: (item) => item.estimatedQuantity },
  ];
  if (options.includeAmounts) {
    columns.push(
      { header: 'نرخ واحد ریال', value: (item) => item.unitRate },
      { header: 'مبلغ مقطوع ریال', value: (item) => item.lumpSumAmount },
      { header: 'بودجه ریال (فقط‌خواندنی)', value: (item) => item.budget },
      { header: 'هزینهٔ واقعی ریال (فقط‌خواندنی)', value: (item) => item.progress?.ac },
      { header: 'پیش‌بینی ریال (فقط‌خواندنی)', value: (item) => item.progress?.eac },
    );
  }
  columns.push(
    { header: 'درصد مصرف (فقط‌خواندنی)', value: (item) => percent(item.progress?.consumedPercent) },
    { header: 'شمار اتصال WBS (فقط‌خواندنی)', value: (item) => item.linkCount },
    { header: 'تأمین‌کننده', value: (item) => item.supplierNote },
  );
  downloadCsv(fileName, toCsv(items, columns));
}

/** دانلود قالب واقعی Excel (.xlsx) دوبرگه‌ای CBS و اتصالات از سرور (تصمیم 1405/09/12). */
export function downloadCbsTemplate(projectId?: EntityId): void {
  if (projectId) {
    void downloadAuthenticatedFile(ENDPOINTS.CBS_IMPORT_TEMPLATE(projectId), 'cbs-template.xlsx').catch((err) => {
      toast.error(err instanceof Error ? err.message : 'دانلود قالب ناموفق بود.');
    });
    return;
  }
  const header = [
    'کد',
    'عنوان',
    'کد والد',
    'نوع هزینه',
    'شیوهٔ قیمت',
    'واحد',
    'مقدار برآورد',
    'نرخ واحد ریال',
    'مبلغ مقطوع ریال',
    'تأمین‌کننده',
    'کد WBS متصل',
  ];
  const rows = [
    ['C.1', 'مصالح سازه', '', 'مصالح', '', '', '', '', '', '', ''],
    ['C.1.1', 'بتن آماده رده C25', 'C.1', 'مصالح', 'نرخ واحد', 'مترمکعب', '100', '30000000', '', 'تأمین‌کننده بتن', '1.1'],
    ['C.2', 'تجهیز کارگاه', '', 'بالاسری و تجهیز کارگاه', 'مقطوع', '', '', '', '2500000000', '', ''],
  ];
  downloadCsv('cbs-template', [header, ...rows].map((cells) => cells.join(',')).join('\r\n'));
}
