import { getFixedSolarIranHolidays, getIranHolidays } from '@avan-persian/holidays';
import { getEvents } from 'persian-holidays';
import 'persian-holidays/hijri';
import { daysInJalaliMonth, eachDay, fromJalali } from './jalali.js';

// موتور پایهٔ تعطیلات رسمی ایران (F02 ۶؛ تصمیم کاربر 1405/09/09):
// ۱) سال‌های منتشرشدهٔ تقویم رسمی کشور (مرکز تقویم مؤسسهٔ ژئوفیزیک دانشگاه تهران) از `@avan-persian/holidays`
// ۲) سال‌های خارج از بازهٔ منتشرشده با ترکیب تعطیلات خورشیدی + موتور قمری `persian-holidays` (با برچسب tentative)
// تغییرات مصوب جدید، تعطیلات اضطراری و جابه‌جایی‌های استهلال در لایهٔ سازمانی (`OrgOfficialHoliday`) روی این پایه می‌نشینند.

export interface BaseOfficialHoliday {
  readonly date: string;
  readonly title: string;
  readonly category: 'solar' | 'lunar';
  readonly tentative: boolean;
}

const hijriFormatter = new Intl.DateTimeFormat('en-US-u-ca-islamic-civil-nu-latn', {
  timeZone: 'UTC',
  month: 'numeric',
  day: 'numeric',
});

const yearCache = new Map<number, readonly BaseOfficialHoliday[]>();

function toHijriMonthDay(iso: string): { readonly month: number; readonly day: number } {
  const parts = Object.fromEntries(
    hijriFormatter.formatToParts(new Date(`${iso}T00:00:00Z`)).map((part) => [part.type, part.value]),
  );
  return { month: Number(parts['month'] ?? 1), day: Number(parts['day'] ?? 1) };
}

function jalaliIsoToGregorian(jalaliIso: string): string | null {
  const [jy = 0, jm = 0, jd = 0] = jalaliIso.split('-').map(Number);
  return fromJalali(jy, jm, jd);
}

function nextIsoDay(iso: string): string {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
}

function lunarTitlesForDay(iso: string): string[] {
  const { month, day } = toHijriMonthDay(iso);
  const titles = getEvents('hijri', month, day)
    .filter((event) => event.isHolidayInIran)
    .map((event) => event.title.fa);

  // روز دوم شوال در ایران تعطیل رسمی عید سعید فطر است
  if (month === 10 && day === 2) {
    titles.push('تعطیل به مناسبت عید سعید فطر');
  }
  // وقتی ماه صفر ۲۹ روزه است، شهادت امام رضا (ع) در روز ۲۹ صفر قرار می‌گیرد
  if (month === 2 && day === 29 && toHijriMonthDay(nextIsoDay(iso)).month === 3) {
    for (const event of getEvents('hijri', 2, 30).filter((item) => item.isHolidayInIran)) {
      titles.push(event.title.fa);
    }
  }
  return titles;
}

function computeFallbackYear(year: number): BaseOfficialHoliday[] {
  const byDate = new Map<string, BaseOfficialHoliday>();
  for (const solar of getFixedSolarIranHolidays(year)) {
    const iso = jalaliIsoToGregorian(solar.date);
    if (iso) byDate.set(iso, { date: iso, title: solar.title, category: 'solar', tentative: false });
  }

  const start = fromJalali(year, 1, 1);
  const finish = fromJalali(year, 12, daysInJalaliMonth(year, 12));
  if (!start || !finish) return [...byDate.values()];

  for (const iso of eachDay(start, finish)) {
    const lunarTitles = lunarTitlesForDay(iso);
    if (lunarTitles.length === 0) continue;
    const existing = byDate.get(iso);
    const mergedTitle = existing ? `${existing.title} / ${lunarTitles.join(' / ')}` : lunarTitles.join(' / ');
    byDate.set(iso, {
      date: iso,
      title: mergedTitle,
      category: existing ? 'solar' : 'lunar',
      tentative: !existing,
    });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** فهرست تعطیلات رسمی پایهٔ کشور (خورشیدی + قمری) برای یک سال شمسی. */
export function baseIranHolidays(year: number): readonly BaseOfficialHoliday[] {
  const cached = yearCache.get(year);
  if (cached) return cached;

  const fixedSolarDates = new Set(getFixedSolarIranHolidays(year).map((item) => item.date));
  const published = getIranHolidays(year);
  const hasPublishedLunar = published.length > fixedSolarDates.size;

  const resolved: BaseOfficialHoliday[] = hasPublishedLunar
    ? published.flatMap((item) => {
        const iso = jalaliIsoToGregorian(item.date);
        if (!iso) return [];
        const isPureSolar = fixedSolarDates.has(item.date) && !item.title.includes('/');
        return [
          {
            date: iso,
            title: item.title,
            category: isPureSolar ? ('solar' as const) : ('lunar' as const),
            tentative: Boolean(item.tentative),
          },
        ];
      })
    : computeFallbackYear(year);

  const sorted = [...resolved].sort((a, b) => a.date.localeCompare(b.date));
  yearCache.set(year, sorted);
  return sorted;
}
