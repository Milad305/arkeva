import { COST_TYPES, type CostType } from '../../planning/index.js';
import { toEn } from '../../wbs/index.js';

// الگوهای تطبیق سرستون‌ها و مترادف‌های نوع هزینه برای ورود CBS و اتصالات از Excel (cbs.md ۱۰).

export const CBS_FIELD_KEYS = [
  'code',
  'title',
  'parentCode',
  'costType',
  'pricing',
  'unit',
  'qty',
  'rate',
  'lump',
  'fileBudget',
  'supplier',
  'wbsCode',
  'linkQty',
  'linkAmount',
] as const;
export type CbsFieldKey = (typeof CBS_FIELD_KEYS)[number];
export type CbsColumnMapping = Partial<Record<CbsFieldKey, number | null>>;

export const LINK_FIELD_KEYS = ['wbsCode', 'cbsCode', 'qty', 'amount'] as const;
export type LinkFieldKey = (typeof LINK_FIELD_KEYS)[number];
export type LinkColumnMapping = Partial<Record<LinkFieldKey, number | null>>;

/** برچسب‌های تأییدشدهٔ نوع هزینه (cbs.md ۴.۲؛ تصمیم کاربر 1405/08/23). */
export const COST_TYPE_LABELS: Record<CostType, string> = {
  materials: 'مصالح',
  labor: 'نیروی انسانی',
  equipment: 'ماشین‌آلات',
  transport: 'حمل',
  subcontract: 'پیمانکار جزء',
  overhead: 'بالاسری و تجهیز کارگاه',
  other: 'سایر',
};

/** نرمال‌سازی سرستون فارسی/عربی/انگلیسی برای تطبیق مقاوم در برابر ک/ک، ی/ي، نیم‌فاصله و علائم. */
export function normHeader(raw: string): string {
  return toEn(raw)
    .replace(/ي/g, 'ی')
    .replace(/ك/g, 'ک')
    .replace(/[\u200c\u200f]/g, ' ')
    .replace(/[\u064b-\u065f]/gu, '')
    .replace(/[()[\]/:،,؛;._-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

const COST_TYPE_SYNONYMS: readonly (readonly [string, CostType])[] = [
  ...COST_TYPES.map((code) => [code, code] as const),
  ...Object.entries(COST_TYPE_LABELS).map(([code, label]) => [label, code as CostType] as const),
  ...['مصالح و متریال', 'متریال', 'مواد و مصالح', 'material'].map((t) => [t, 'materials'] as const),
  ...['دستمزد', 'کارگر', 'پرسنل', 'نیروی کار', 'نیرو', 'اجرت', 'manpower', 'labour'].map((t) => [t, 'labor'] as const),
  ...['تجهیزات', 'ماشین الات', 'ماشین‌آلات و تجهیزات', 'machinery'].map((t) => [t, 'equipment'] as const),
  ...['حمل و نقل', 'حمل‌ونقل', 'ترابری', 'باربری', 'کرایه حمل', 'freight', 'logistics'].map((t) => [t, 'transport'] as const),
  ...['پیمانکاری', 'پیمانکار', 'پیمانکاری جزء', 'پیمانکار فرعی', 'مقاطعه‌کار', 'subcontractor'].map((t) => [t, 'subcontract'] as const),
  ...['بالاسری', 'تجهیز کارگاه', 'تجهیز', 'عمومی', 'غیرمستقیم', 'هزینه‌های عمومی', 'کارهای عمومی و کارگاه', 'عمومی و کارگاه', 'indirect'].map(
    (t) => [t, 'overhead'] as const,
  ),
  ...['سایر هزینه‌ها', 'متفرقه', 'misc', 'miscellaneous'].map((t) => [t, 'other'] as const),
];

const COST_TYPE_MAP = new Map<string, CostType>(COST_TYPE_SYNONYMS.map(([text, code]) => [normHeader(text), code]));

export function buildCustomCostTypeMap(custom?: Readonly<Record<string, CostType>> | null): ReadonlyMap<string, CostType> | null {
  if (!custom) return null;
  const entries = Object.entries(custom);
  if (entries.length === 0) return null;
  const map = new Map<string, CostType>();
  for (const [raw, code] of entries) {
    const key = normHeader(raw);
    if (key && COST_TYPES.includes(code)) map.set(key, code);
  }
  return map.size > 0 ? map : null;
}

export function resolveCostType(raw: string, customMap?: ReadonlyMap<string, CostType> | null): CostType | null {
  const key = normHeader(raw);
  if (!key) return null;
  if (customMap?.has(key)) return customMap.get(key) ?? null;
  return COST_TYPE_MAP.get(key) ?? null;
}

export const CBS_PATTERNS: Record<CbsFieldKey, readonly string[]> = {
  code: ['کد cbs', 'کد قلم', 'کد هزینه', 'cbs code', 'item code', 'کد', 'code', 'شماره قلم', 'ردیف'],
  title: ['عنوان قلم', 'عنوان', 'شرح قلم', 'شرح هزینه', 'شرح', 'نام قلم', 'نام', 'title', 'description', 'name', 'item'],
  parentCode: ['کد والد', 'کد سرگروه', 'والد', 'سرگروه', 'گروه والد', 'parent code', 'parent'],
  costType: ['نوع هزینه', 'دسته هزینه', 'طبقه هزینه', 'گروه هزینه', 'دسته', 'cost type', 'cost category', 'category'],
  pricing: ['شیوه قیمت', 'روش قیمت', 'نحوه قیمت', 'نوع قیمت', 'pricing mode', 'pricing', 'price mode'],
  unit: ['واحد اندازه گیری', 'واحد', 'یکا', 'unit', 'uom'],
  qty: ['مقدار برآوردی', 'مقدار برآورد', 'مقدار کل', 'مقدار', 'حجم', 'تعداد', 'estimated quantity', 'quantity', 'qty'],
  rate: ['نرخ واحد', 'بهای واحد', 'قیمت واحد', 'فی واحد', 'فی', 'نرخ', 'unit rate', 'unit price', 'rate'],
  lump: ['مبلغ مقطوع', 'بودجه مقطوع', 'مقطوع', 'lump sum', 'lump', 'fixed amount'],
  fileBudget: ['مبلغ کل', 'جمع مبلغ', 'جمع کل', 'برآورد کل', 'بودجه کل', 'بودجه', 'planned budget', 'total budget', 'total amount', 'budget', 'total'],
  supplier: ['تأمین کننده', 'تامین کننده', 'توضیح یا تأمین کننده', 'توضیحات', 'توضیح', 'یادداشت', 'supplier', 'vendor', 'note', 'notes', 'remarks'],
  wbsCode: ['کد wbs متصل', 'کد wbs', 'کد فعالیت', 'فعالیت wbs', 'فعالیت متصل', 'wbs متصل', 'wbs code', 'linked wbs', 'wbs'],
  linkQty: ['مقدار اتصال', 'مقدار تخصیص', 'تخصیص مقدار', 'link qty', 'link quantity', 'allocated qty'],
  linkAmount: ['مبلغ اتصال', 'مبلغ تخصیص', 'زیربودجه', 'تخصیص مبلغ', 'link amount', 'allocated amount', 'subbudget'],
};

export const LINK_PATTERNS: Record<LinkFieldKey, readonly string[]> = {
  wbsCode: ['کد wbs', 'کد فعالیت', 'فعالیت wbs', 'wbs code', 'wbs'],
  cbsCode: ['کد cbs', 'کد قلم', 'قلم cbs', 'cbs code', 'cbs'],
  qty: ['مقدار اتصال', 'مقدار تخصیص', 'مقدار', 'quantity', 'qty'],
  amount: ['مبلغ اتصال', 'مبلغ تخصیص', 'زیربودجه', 'مبلغ', 'amount', 'allocated amount', 'subbudget'],
};
