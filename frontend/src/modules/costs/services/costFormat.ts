import { toEnDigits } from '@/shared/utils/num';
import type { CbsItemDto } from '@/modules/cbs/types';
import type { CostImportRowDto, CostSource } from '../types';

export const COST_SOURCE_LABEL: Record<CostSource, string> = {
  manual: 'ثبت دستی',
  excel: 'ورود Excel',
  subcontractor_statement: 'صورت‌وضعیت پیمانکار جزء',
  integration: 'یکپارچه‌سازی',
};

export const COST_TYPE_OPTIONS = [
  { value: 'materials', label: 'مصالح' },
  { value: 'labor', label: 'نیروی انسانی' },
  { value: 'equipment', label: 'ماشین‌آلات' },
  { value: 'subcontract', label: 'پیمانکار جزء' },
  { value: 'overhead', label: 'بالاسری' },
  { value: 'transport', label: 'حمل‌ونقل' },
  { value: 'other', label: 'سایر' },
] as const;

/** تبدیل ورودی مقدار اعشاری به رشتهٔ تمیز انگلیسی. */
export function sanitizeDecimalInput(raw: string): string {
  const en = toEnDigits(raw)
    .replace(/[٬,\s]/g, '')
    .replace(/٫|\//g, '.');
  const cleaned = en.replace(/[^\d.]/g, '');
  const parts = cleaned.split('.');
  if (parts.length <= 1) return cleaned;
  return `${parts[0]}.${parts.slice(1).join('')}`;
}

/** دانلود فایل CSV UTF-8 با BOM (سازگار با Excel فارسی). */
function downloadCsv(filename: string, rows: string[][]) {
  const escapeCell = (value: string) => {
    const str = value ?? '';
    return /[",\n\r]/.test(str) ? `"${str.replace(/"/g, '""')}"` : str;
  };
  const csv = '\uFEFF' + rows.map((row) => row.map(escapeCell).join(',')).join('\r\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.click();
  URL.revokeObjectURL(url);
}

/** دانلود قالب ورود گروهی هزینه (سرستون‌های دقیق مورد انتظار CostImport.parse). */
export function downloadCostImportTemplate(projectCode: string, sampleLeaf?: CbsItemDto) {
  const headers = [
    'کد قلم CBS',
    'تاریخ تحقق',
    'مبلغ (ریال)',
    'مقدار',
    'شمارهٔ سند',
    'طرف حساب',
    'شرح',
    'شناسهٔ ردیف',
    'منبع',
  ];
  const sampleRow = [
    sampleLeaf?.code ?? '1.1',
    '1405/01/15',
    '250000000',
    sampleLeaf?.pricingMode === 'unit_rate' ? '10' : '',
    'INV-1001',
    'تأمین‌کننده نمونه',
    'خرید مصالح — ردیف نمونه (قبل از بارگذاری ویرایش یا حذف کنید)',
    'ROW-001',
    'خرید',
  ];
  downloadCsv(`cost-import-template-${projectCode}.csv`, [headers, sampleRow]);
}

/** دانلود ردیف‌های خطادار پیش‌نمایش ورود برای اصلاح در Excel. */
export function downloadCostImportErrors(fileName: string, rows: CostImportRowDto[]) {
  const errorRows = rows.filter((r) => r.status === 'error');
  const headers = [
    'شماره ردیف',
    'کد قلم CBS',
    'تاریخ تحقق',
    'مبلغ (ریال)',
    'مقدار',
    'شمارهٔ سند',
    'طرف حساب',
    'شرح',
    'دلیل خطا',
  ];
  const body = errorRows.map((r) => [
    String(r.row),
    r.cbsCode,
    r.costDate ?? '',
    r.amount ?? '',
    r.quantity ?? '',
    r.documentNo ?? '',
    r.counterparty ?? '',
    r.description ?? '',
    r.errors.join(' | '),
  ]);
  const base = fileName.replace(/\.[^.]+$/, '');
  downloadCsv(`${base}-errors.csv`, [headers, ...body]);
}
