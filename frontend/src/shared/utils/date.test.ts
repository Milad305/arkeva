import { describe, expect, it } from 'vitest';
import { formatJalaliDate, jalaliToIso } from './date';

describe('C03 — تبدیل و اعتبارسنجی تاریخ در فرانت‌اند', () => {
  it('تاریخ‌های معتبر شمسی و فارسی را دقیق به ISO میلادی تبدیل می‌کند', () => {
    expect(jalaliToIso('۱۴۰۳/۱۲/۳۰')).toBe('2025-03-20'); // ۱۴۰۳ کبیسه است
    expect(jalaliToIso('1405/01/01')).toBe('2026-03-21');
    expect(formatJalaliDate('2026-03-21')).toBe('۱۴۰۵/۰۱/۰۱');
  });

  it('تاریخ‌های ناموجود (۳۰ اسفند غیرکبیسه و روز ۳۱ نیمهٔ دوم) را رد می‌کند', () => {
    expect(jalaliToIso('۱۴۰۴/۱۲/۳۰')).toBeNull();
    expect(jalaliToIso('1404/07/31')).toBeNull();
    expect(jalaliToIso('2026-02-30')).toBeNull();
  });
});
