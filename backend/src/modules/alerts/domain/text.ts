import { toFaDigits } from '../../../platform/http/fa.js';
import { formatJalali } from '../../../platform/time/jalali.js';

// قالب‌بندی جای‌خالی‌های راهنما (04-alert-engine ۳): ارقام فارسی، درصد تا یک رقم اعشار، مبلغ به ریال کامل با جداکننده.

type Value = string | number | null | undefined;

export function fa(value: Value, decimals = 1): string {
  if (value === null || value === undefined) return '—';
  if (typeof value === 'string') return toFaDigits(value);
  const rounded = Math.round(value * 10 ** decimals) / 10 ** decimals;
  const text = Math.abs(rounded).toString().replace('.', '٫');
  return `${rounded < 0 ? '−' : ''}${toFaDigits(text)}`;
}

/** مبلغ ریال (رشتهٔ bigint) ← «۱٬۰۶۱٬۲۲۴٬۴۹۰ ریال». */
export function amount(value: Value): string {
  if (value === null || value === undefined) return '—';
  const raw = typeof value === 'number' ? String(Math.round(value)) : value.trim();
  if (!raw || !/^-?\d+$/.test(raw)) return '—';
  const negative = raw.startsWith('-');
  const digits = (negative ? raw.slice(1) : raw).replace(/^0+(?=\d)/, '') || '0';
  return `${negative && digits !== '0' ? '−' : ''}${toFaDigits(digits.replace(/\B(?=(\d{3})+(?!\d))/g, '٬'))} ریال`;
}

export const date = (value: Value): string => (typeof value === 'string' ? toFaDigits(formatJalali(value)) : '—');
