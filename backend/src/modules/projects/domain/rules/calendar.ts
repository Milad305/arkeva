import type { OfficialHolidayCategory, OfficialHolidayOverrideKind, OfficialHolidaySource } from '@projeyar/shared';
import { baseIranHolidays } from '../../../../platform/time/iran-holidays.js';
import { jalaliYear } from '../../../../platform/time/jalali.js';
import type { CalendarHoliday, DayModeKey, WeekdayKey, WorkWeekDay } from '../project-settings.entity.js';
import { WEEKDAY_KEYS } from '../project-settings.entity.js';

// تقویم پروژه و تعطیلات رسمی (F02 ۶؛ W28؛ تصمیم کاربر 1405/09/09) — قواعد خالص بدون وابستگی به ORM.

export const CALENDAR_PRESETS = [
  { id: 'cal-site6', name: 'کارگاه — ۶ روز در هفته', isDefault: true, modes: ['full', 'full', 'full', 'full', 'full', 'half', 'off'] },
  { id: 'cal-office5', name: 'اداری — ۵ روز در هفته', isDefault: false, modes: ['full', 'full', 'full', 'full', 'full', 'off', 'off'] },
] as const satisfies readonly { id: string; name: string; isDefault: boolean; modes: readonly DayModeKey[] }[];

export type CalendarPresetId = (typeof CALENDAR_PRESETS)[number]['id'];

export function presetOf(id: string | null | undefined): (typeof CALENDAR_PRESETS)[number] {
  return CALENDAR_PRESETS.find((preset) => preset.id === id) ?? CALENDAR_PRESETS[0];
}

export function workWeekOf(modes: readonly DayModeKey[]): WorkWeekDay[] {
  return WEEKDAY_KEYS.map((day, index) => ({ day, mode: modes[index] ?? 'off' }));
}

export interface OfficialHoliday {
  readonly date: string;
  readonly title: string;
}

export interface OrgHolidayOverride {
  readonly id: string;
  readonly kind: OfficialHolidayOverrideKind;
  readonly date: string;
  readonly replacesDate: string | null;
  readonly title: string;
}

export interface ResolvedOfficialHoliday extends OfficialHoliday {
  readonly id?: string;
  readonly source: OfficialHolidaySource;
  readonly category: OfficialHolidayCategory;
  readonly tentative: boolean;
  readonly replacesDate?: string;
}

export interface RemovedOfficialHoliday {
  readonly id: string;
  readonly date: string;
  readonly title: string;
  readonly category: 'solar' | 'lunar';
}

export interface YearOfficialResolution {
  readonly active: ResolvedOfficialHoliday[];
  readonly removed: RemovedOfficialHoliday[];
}

/** ترکیب تقویم پایهٔ کشور (خورشیدی + قمری) با بازنویسی‌های سازمان برای یک سال شمسی. */
export function resolveOfficialHolidays(year: number, overrides: readonly OrgHolidayOverride[]): YearOfficialResolution {
  const base = baseIranHolidays(year);
  const replacedByOrigin = new Map<string, OrgHolidayOverride>();
  for (const item of overrides) {
    if (item.replacesDate) replacedByOrigin.set(item.replacesDate, item);
  }

  const removed: RemovedOfficialHoliday[] = [];
  const byDate = new Map<string, ResolvedOfficialHoliday>();

  for (const item of base) {
    const override = replacedByOrigin.get(item.date);
    if (!override) {
      byDate.set(item.date, { date: item.date, title: item.title, source: 'system', category: item.category, tentative: item.tentative });
      continue;
    }
    if (override.kind === 'removed') {
      removed.push({ id: override.id, date: item.date, title: item.title, category: item.category });
    }
  }

  for (const item of overrides) {
    if (item.kind === 'removed' || jalaliYear(item.date) !== year) continue;
    const baseCategory = item.replacesDate ? baseIranHolidays(jalaliYear(item.replacesDate)).find((entry) => entry.date === item.replacesDate)?.category : undefined;
    byDate.set(item.date, {
      id: item.id,
      date: item.date,
      title: item.title,
      source: item.kind === 'moved' ? 'moved' : 'org',
      category: baseCategory ?? 'custom',
      tentative: false,
      ...(item.replacesDate ? { replacesDate: item.replacesDate } : {}),
    });
  }

  return {
    active: [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date)),
    removed: removed.sort((a, b) => a.date.localeCompare(b.date)),
  };
}

/** سال‌های شمسی پوشش پروژه. */
export function yearsBetween(start: string, finish: string | null): number[] {
  const from = jalaliYear(start);
  const to = finish && finish >= start ? jalaliYear(finish) : from;
  return Array.from({ length: to - from + 1 }, (_, index) => from + index);
}

/** سال‌هایی که هیچ تعطیلی رسمی‌شان در تقویم پروژه نیست (W28 «افزودن تعطیلات رسمی <سال>»). */
export function missingOfficialYears(holidays: readonly CalendarHoliday[], start: string | null, finish: string | null): number[] {
  if (!start) return [];
  const covered = new Set(holidays.filter((holiday) => holiday.type === 'official').map((holiday) => jalaliYear(holiday.date)));
  return yearsBetween(start, finish).filter((year) => !covered.has(year));
}

/** افزودن تعطیلات رسمی یک سال بی‌تکرار تاریخ (تعطیلی دستی همان روز می‌ماند). */
export function mergeOfficial(holidays: readonly CalendarHoliday[], official: readonly OfficialHoliday[]): CalendarHoliday[] {
  const existing = new Set(holidays.map((holiday) => holiday.date));
  const added = official.filter((holiday) => !existing.has(holiday.date)).map((holiday) => ({ date: holiday.date, title: holiday.title, type: 'official' as const, enabled: true }));
  return [...holidays, ...added].sort((a, b) => a.date.localeCompare(b.date));
}

/**
 * همگام‌سازی خودکار تعطیلات رسمی پروژه‌های فعال/پیش‌نویس برای سال‌هایی که پروژه از پیش پوشش داده است:
 * تعطیلات دستی کارگاه و کلید روشن/خاموش مدیر پروژه (حتی روی تاریخ جابه‌جاشده) حفظ می‌شوند.
 */
export function syncProjectOfficialHolidays(
  current: readonly CalendarHoliday[],
  resolvedByYear: ReadonlyMap<number, readonly OfficialHoliday[]>,
  movedDates: ReadonlyMap<string, string> = new Map(),
): CalendarHoliday[] {
  const coveredYears = new Set(
    current.filter((item) => item.type === 'official').map((item) => jalaliYear(item.date)),
  );
  const targetYears = [...resolvedByYear.keys()].filter((year) => coveredYears.has(year));
  if (targetYears.length === 0) return [...current];

  const targetSet = new Set(targetYears);
  const previousEnabled = new Map<string, boolean>();
  for (const item of current) {
    if (item.type === 'official') previousEnabled.set(item.date, item.enabled);
  }
  const reverseMoved = new Map<string, string>();
  for (const [fromDate, toDate] of movedDates) reverseMoved.set(toDate, fromDate);

  const preserved = current.filter((item) => item.type === 'manual' || !targetSet.has(jalaliYear(item.date)));
  const takenDates = new Set(preserved.map((item) => item.date));
  const synced: CalendarHoliday[] = [...preserved];

  for (const year of targetYears) {
    const official = resolvedByYear.get(year) ?? [];
    for (const item of official) {
      if (takenDates.has(item.date)) continue;
      const originDate = reverseMoved.get(item.date);
      const enabled = previousEnabled.get(item.date) ?? (originDate ? previousEnabled.get(originDate) : undefined) ?? true;
      synced.push({ date: item.date, title: item.title, type: 'official', enabled });
      takenDates.add(item.date);
    }
  }

  return synced.sort((a, b) => a.date.localeCompare(b.date));
}

const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;

export interface CalendarInput {
  readonly workWeek: readonly WorkWeekDay[];
  readonly dayStart: string;
  readonly dayEnd: string;
  readonly halfDayEnd: string;
  readonly holidays: readonly CalendarHoliday[];
}

/** خطاهای فیلدی تقویم W28 (پیام بی‌سرزنش با راه ادامه). */
export function calendarErrors(input: CalendarInput): { field: string; message: string }[] {
  const errors: { field: string; message: string }[] = [];
  if (![input.dayStart, input.dayEnd, input.halfDayEnd].every((value) => TIME.test(value))) {
    errors.push({ field: 'dayStart', message: 'ساعت‌ها را مثل ۰۷:۰۰ بنویسید.' });
  } else {
    if (input.dayEnd <= input.dayStart) errors.push({ field: 'dayEnd', message: 'پایان کار روزانه باید بعد از شروع باشد.' });
    if (input.halfDayEnd <= input.dayStart || input.halfDayEnd > input.dayEnd) {
      errors.push({ field: 'halfDayEnd', message: 'پایان نیم‌روز باید میان شروع و پایان کار روزانه باشد.' });
    }
  }
  const days = new Set(input.workWeek.map((day) => day.day));
  if (input.workWeek.length !== 7 || days.size !== 7) errors.push({ field: 'workWeek', message: 'هر هفت روز هفته را یک بار تنظیم کنید.' });
  if (!input.workWeek.some((day) => day.mode !== 'off')) errors.push({ field: 'workWeek', message: 'دست‌کم یک روز کاری در هفته لازم است.' });
  if (input.holidays.some((holiday) => !holiday.title.trim())) errors.push({ field: 'holidays', message: 'عنوان تعطیلی دستی را بنویسید.' });
  return errors;
}

/** حالت هر روز به ترتیب شنبه تا جمعه برای فرمول روز کاری. */
export function modesOf(workWeek: readonly WorkWeekDay[]): DayModeKey[] {
  return WEEKDAY_KEYS.map((key: WeekdayKey) => workWeek.find((day) => day.day === key)?.mode ?? 'off');
}
