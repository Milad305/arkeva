import { buildXlsx } from '../../../platform/spreadsheet/index.js';

// تولید فایل‌های قالب واقعی Excel (.xlsx) برای ورود CBS و اتصالات WBS–CBS (cbs.md ۱۰).

export function buildCbsTemplateXlsx(): Promise<Buffer> {
  return buildXlsx([
    {
      name: 'اقلام CBS',
      columns: [
        { header: 'کد', width: 12 },
        { header: 'عنوان', width: 28 },
        { header: 'کد والد', width: 12 },
        { header: 'نوع هزینه', width: 22 },
        { header: 'شیوهٔ قیمت', width: 14 },
        { header: 'واحد', width: 12 },
        { header: 'مقدار برآوردی', width: 15 },
        { header: 'نرخ واحد (ریال)', width: 18 },
        { header: 'مبلغ مقطوع (ریال)', width: 20 },
        { header: 'توضیح یا تأمین‌کننده', width: 24 },
        { header: 'کد WBS متصل', width: 15 },
        { header: 'مقدار اتصال', width: 14 },
        { header: 'مبلغ اتصال (ریال)', width: 18 },
      ],
      rows: [
        ['C.1', 'مصالح سازه', '', 'مصالح', '', '', '', '', '', 'گروه سرشاخه (بدون قیمت)', '', '', ''],
        ['C.1.1', 'بتن آماده رده C25', 'C.1', 'مصالح', 'نرخ واحد', 'مترمکعب', 100, 30000000, '', 'تأمین‌کننده بتن', '1.1', 100, ''],
        ['C.1.2', 'میلگرد آجدار A3', 'C.1', 'مصالح', 'نرخ واحد', 'تن', 20, 450000000, '', 'ذوب‌آهن', '', '', ''],
        ['C.2', 'تجهیز و برچیدن کارگاه', '', 'بالاسری و تجهیز کارگاه', 'مقطوع', '', '', '', 2500000000, 'قلم مقطوع نمونه', '', '', ''],
      ],
    },
    {
      name: 'اتصالات WBS-CBS',
      columns: [
        { header: 'کد WBS', width: 14 },
        { header: 'کد CBS', width: 14 },
        { header: 'مقدار', width: 16 },
        { header: 'مبلغ (ریال)', width: 20 },
      ],
      rows: [
        ['1.1', 'C.1.2', 12, ''],
        ['1.2', 'C.1.2', 8, ''],
        ['2.1', 'C.2', '', 2500000000],
      ],
    },
  ]);
}

export function buildLinksTemplateXlsx(): Promise<Buffer> {
  return buildXlsx([
    {
      name: 'اتصالات WBS-CBS',
      columns: [
        { header: 'کد WBS', width: 16 },
        { header: 'کد CBS', width: 16 },
        { header: 'مقدار', width: 18 },
        { header: 'مبلغ (ریال)', width: 22 },
      ],
      rows: [
        ['1.1', 'C.1.1', 50, ''],
        ['1.2', 'C.1.1', 50, ''],
        ['2.1', 'C.2', '', 2500000000],
      ],
    },
  ]);
}
