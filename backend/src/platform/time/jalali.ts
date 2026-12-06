import { isValidJalaaliDate, jalaaliMonthLength, toGregorian, toJalaali } from 'jalaali-js';

// تبدیل تاریخ میلادی ↔ شمسی (C03: ذخیره میلادی، نمایش شمسی). ابزار تاریخ است، نه فرمول کسب‌وکار.
// مبتنی بر هستهٔ استاندارد `jalaali-js` مشترک با فرانت‌اند تا هر دو لایه دقیقاً یک رفتار داشته باشند.

export interface JalaliDate {
  readonly year: number;
  readonly month: number;
  readonly day: number;
}

const DAY_MS = 86_400_000;

function parseIso(iso: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso)) throw new Error(`تاریخ ${iso} به شکل YYYY-MM-DD نیست`);
  const [gy, gm, gd] = iso.split('-').map(Number);
  const time = Date.UTC(gy ?? 0, (gm ?? 1) - 1, gd ?? 1);
  if (Number.isNaN(time) || isoOf(time) !== iso) throw new Error(`تاریخ ${iso} معتبر نیست`);
  return time;
}

const isoOf = (time: number): string => new Date(time).toISOString().slice(0, 10);

/** تاریخ میلادی YYYY-MM-DD ← شمسی. */
export function toJalali(iso: string): JalaliDate {
  parseIso(iso);
  const [gy = 0, gm = 1, gd = 1] = iso.split('-').map(Number);
  const { jy, jm, jd } = toJalaali(gy, gm, gd);
  return { year: jy, month: jm, day: jd };
}

/** بررسی صحت تاریخ شمسی (شامل کبیسهٔ اسفند و ماه‌های ۳۰/۳۱ روزه). */
export function isValidJalali(year: number, month: number, day: number): boolean {
  return Number.isInteger(year) && Number.isInteger(month) && Number.isInteger(day) && isValidJalaaliDate(year, month, day);
}

/** تعداد روزهای یک ماه شمسی (۲۹، ۳۰ یا ۳۱). */
export function daysInJalaliMonth(year: number, month: number): number {
  return jalaaliMonthLength(year, month);
}

/** شمسی ← تاریخ میلادی YYYY-MM-DD؛ تاریخ ناموجود (مثل ۳۰ اسفند سال غیرکبیسه) null. */
export function fromJalali(year: number, month: number, day: number): string | null {
  if (!isValidJalali(year, month, day)) return null;
  const { gy, gm, gd } = toGregorian(year, month, day);
  return `${String(gy).padStart(4, '0')}-${String(gm).padStart(2, '0')}-${String(gd).padStart(2, '0')}`;
}

/** سال شمسی یک تاریخ میلادی. */
export const jalaliYear = (iso: string): number => toJalali(iso).year;

/** «۱۴۰۴/۰۴/۰۱» با ارقام لاتین؛ تبدیل ارقام با toFaDigits در لایهٔ پیام. */
export function formatJalali(iso: string): string {
  const { year, month, day } = toJalali(iso);
  return `${year}/${String(month).padStart(2, '0')}/${String(day).padStart(2, '0')}`;
}

/** روزهای میلادی از start تا finish، هر دو سر شامل. */
export function eachDay(start: string, finish: string): string[] {
  const days: string[] = [];
  for (let time = parseIso(start); time <= parseIso(finish); time += DAY_MS) days.push(isoOf(time));
  return days;
}

/** روز هفته: ۰ = شنبه … ۶ = جمعه (ترتیب هفتهٔ ایرانی). */
export function weekdayIndex(iso: string): number {
  return (new Date(parseIso(iso)).getUTCDay() + 1) % 7;
}
