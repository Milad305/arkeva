// قالب‌بندی عدد — تنها جایی که ارقام فارسی تولید می‌شود.
//
// قاعدهٔ AGENTS.md بخش ۳: داده و منطق محاسباتی با ارقام انگلیسی است،
// نمایش با ارقام فارسی. هیچ کامپوننتی regex تبدیل رقم ننویسد؛ از اینجا import کند.
//
// نویسه‌های مورد استفاده در بوم:
//   ٬ U+066C جداکنندهٔ هزارگان    ٫ U+066B ممیز
//   ٪ U+066A درصد                 − U+2212 علامت منها (نه خط تیرهٔ ASCII)

import { getDisplayPrefs } from './displayPrefs';

const FA_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'] as const;

const latin = () => getDisplayPrefs().digits === 'latin';
/** جداکننده‌ها با ترجیح ارقام کاربر (W32): فارسی «٬ ٫ ٪»، لاتین «, . %». */
const thousandsSep = () => (latin() ? ',' : '٬');
const decimalSep = () => (latin() ? '.' : '٫');
const percentSign = () => (latin() ? '%' : '٪');
const MINUS_SIGN = '−';

/**
 * ارقام لاتین → فارسی، و خط تیره → علامت منهای فارسی.
 * اگر کاربر در W32 «لاتین 123» را برگزیده باشد، ارقام لاتین می‌مانند (C03، اصلاح 1405/08/19).
 */
export function toFaDigits(value: string | number): string {
  const text = String(value);
  if (latin()) return text;
  return text.replace(/\d/g, (d) => FA_DIGITS[Number(d)]!).replace(/-/g, MINUS_SIGN);
}

/**
 * ارقام فارسی/عربی → لاتین، و ممیز فارسی → نقطه.
 * برای نرمال‌سازی ورودی فرم قبل از اعتبارسنجی و ارسال به API.
 */
export function toEnDigits(value: string): string {
  return value
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[٫,]/g, '.')
    .replace(/[٬‌\s]/g, '')
    .replace(/[−–—]/g, '-');
}

/** عدد با جداکنندهٔ هزارگان فارسی: ۱۹۰۵۰ → «۱۹٬۰۵۰» */
export function faNum(value: number, fractionDigits?: number): string {
  if (!Number.isFinite(value)) return '—';

  const negative = value < 0;
  const abs = Math.abs(value);
  const fixed = fractionDigits !== undefined ? abs.toFixed(fractionDigits) : String(abs);
  const [intPart = '0', fracPart] = fixed.split('.');

  const grouped = intPart.replace(/\B(?=(\d{3})+(?!\d))/g, thousandsSep());
  const joined = fracPart ? `${grouped}.${fracPart}` : grouped;

  return (negative ? (latin() ? '-' : MINUS_SIGN) : '') + toFaDigits(joined).replace(/\./g, decimalSep());
}

/** درصد: ۶۵ → «۶۵٪» */
export function formatPercent(value: number, fractionDigits = 0): string {
  if (!Number.isFinite(value)) return '—';
  return faNum(value, fractionDigits) + percentSign();
}

/** درصد با حداکثر یک رقم اعشار و بدون صفر اضافه: ۵۵ → «۵۵٪»، ۴۹٫۲ → «۴۹٫۲٪». */
export function formatPercentAuto(value: number, maxFraction = 1): string {
  if (!Number.isFinite(value)) return '—';
  const factor = 10 ** maxFraction;
  const rounded = Math.round(value * factor) / factor;
  const digits = rounded % 1 === 0 ? 0 : maxFraction;
  return faNum(rounded, digits) + percentSign();
}

/** انحراف با علامت: ۳ → «+۳٪» ، ‎-۱۵ → «−۱۵٪» ، ۰ → «۰٪» */
export function formatDelta(value: number, fractionDigits = 0): string {
  if (!Number.isFinite(value)) return '—';
  const sign = value > 0 ? '+' : '';
  return sign + formatPercent(value, fractionDigits);
}

/** نسبت بی‌واحد مثل CPI/SPI: ۰٫۹۲ */
export function formatRatio(value: number, fractionDigits = 2): string {
  return faNum(value, fractionDigits);
}

/**
 * ورودی مبلغ.
 * C02: مبالغ `bigint` ریال‌اند و در JSON به‌صورت **رشته** می‌آیند.
 * هیچ محاسبهٔ کسب‌وکاری یا مقیاس میلیارد/میلیون روی مبلغ انجام نمی‌شود (D07)؛
 * همیشه ریال کامل با جداکنندهٔ سه‌رقمی هزارگان نمایش داده می‌شود.
 */
export type RialInput = string | number | bigint;

function parseRialParts(amount: RialInput): { negative: boolean; digits: string } | null {
  if (typeof amount === 'bigint') {
    return { negative: amount < 0n, digits: (amount < 0n ? -amount : amount).toString() };
  }
  if (typeof amount === 'number') {
    if (!Number.isFinite(amount)) return null;
    const rounded = Math.round(amount);
    return { negative: rounded < 0, digits: String(Math.abs(rounded)) };
  }
  const normalized = toEnDigits(amount).trim();
  if (!normalized) return null;
  if (/^-?\d+$/.test(normalized)) {
    const negative = normalized.startsWith('-');
    const raw = (negative ? normalized.slice(1) : normalized).replace(/^0+(?=\d)/, '');
    return { negative: negative && raw !== '0', digits: raw || '0' };
  }
  const parsed = Number(normalized);
  if (!Number.isFinite(parsed)) return null;
  const rounded = Math.round(parsed);
  return { negative: rounded < 0, digits: String(Math.abs(rounded)) };
}

function groupDigits(digits: string): string {
  return toFaDigits(digits.replace(/\B(?=(\d{3})+(?!\d))/g, thousandsSep()));
}

/**
 * مبلغ ریالی کامل با جداکنندهٔ هزارگان (C02).
 *   "2000000" → «۲٬۰۰۰٬۰۰۰ ریال» (یا «2,000,000 ریال» با ترجیح ارقام لاتین)
 */
export function formatRial(amount: RialInput, options?: { unit?: boolean }): string {
  const parsed = parseRialParts(amount);
  if (!parsed) return '—';
  const withUnit = options?.unit !== false;
  const sign = parsed.negative ? (latin() ? '-' : MINUS_SIGN) : '';
  const value = `${sign}${groupDigits(parsed.digits)}`;
  return withUnit ? `${value} ریال` : value;
}

/** مبلغ به دو تکهٔ عدد با جداکننده و واحد «ریال» برای کارت KPI و `<Money />`. */
export function formatRialParts(amount: RialInput): { value: string; unit: string } {
  const value = formatRial(amount, { unit: false });
  return value === '—' ? { value: '—', unit: '' } : { value, unit: 'ریال' };
}

/**
 * نرمال‌سازی ورودی مبلغ کاربر به رشتهٔ ریال صحیح لاتین (`"2000000"`) یا `null` وقتی خالی است.
 * ارقام فارسی/عربی و جداکننده‌های هزارگان را می‌پذیرد.
 */
export function normalizeRialInput(raw: string): string | null {
  const ascii = raw
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[^\d]/g, '');
  if (!ascii) return null;
  return ascii.replace(/^0+(?=\d)/, '');
}

/** قالب‌بندی مقدار درون فیلد ورودی مبلغ با جداکنندهٔ سه‌رقمی: `"2000000"` → `"۲٬۰۰۰٬۰۰۰"` */
export function formatRialInput(raw: string | null | undefined): string {
  if (raw === null || raw === undefined) return '';
  const normalized = normalizeRialInput(raw);
  if (normalized === null) return '';
  return groupDigits(normalized);
}

/** مقدار و واحد اندازه‌گیری WBS: «۱٬۴۵۰ مترمربع» */
export function formatQuantity(value: number | null | undefined, unit?: string | null): string {
  if (value === null || value === undefined || !Number.isFinite(value)) return '—';
  return unit ? `${faNum(value)} ${unit}` : faNum(value);
}

/** حجم فایل: ۱۳۰۰۰۰۰ → «۱٫۲ مگابایت» */
export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '—';
  if (bytes < 1024) return `${faNum(bytes)} بایت`;
  if (bytes < 1024 ** 2) return `${faNum(bytes / 1024, 0)} کیلوبایت`;
  return `${faNum(bytes / 1024 ** 2, 1)} مگابایت`;
}

/** درصد را به بازهٔ ۰ تا ۱۰۰ محدود می‌کند — برای عرض نوار پیشرفت. */
export function clampPercent(value: number): number {
  if (!Number.isFinite(value)) return 0;
  return Math.min(100, Math.max(0, value));
}
