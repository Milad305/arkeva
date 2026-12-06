import { describe, expect, it } from 'vitest';
import { fromJalali } from '../../../../platform/time/jalali.js';
import { resolveOfficialHolidays, syncProjectOfficialHolidays } from './calendar.js';

describe('F02 ۶ — قواعد بازنویسی و همگام‌سازی تعطیلات رسمی سازمان', () => {
  it('افزودن، جابه‌جایی تاریخ و لغو تعطیلی پایه را دقیق ترکیب می‌کند', () => {
    const nowruz1 = fromJalali(1405, 1, 1)!;
    const nowruz2 = fromJalali(1405, 1, 2)!;
    const eidFitr = fromJalali(1405, 12, 19)!;
    const eidFitrMoved = fromJalali(1405, 12, 21)!;
    const sudden = fromJalali(1405, 9, 15)!;

    const result = resolveOfficialHolidays(1405, [
      { id: 'ov-add', kind: 'added', date: sudden, replacesDate: null, title: 'تعطیلی آلودگی هوا' },
      { id: 'ov-move', kind: 'moved', date: eidFitrMoved, replacesDate: eidFitr, title: 'عید سعید فطر (اصلاح استهلال)' },
      { id: 'ov-rem', kind: 'removed', date: nowruz2, replacesDate: nowruz2, title: 'عید نوروز' },
    ]);

    expect(result.active.some((item) => item.date === nowruz1 && item.source === 'system')).toBe(true);
    expect(result.active.some((item) => item.date === nowruz2)).toBe(false);
    expect(result.removed).toEqual([expect.objectContaining({ id: 'ov-rem', date: nowruz2 })]);
    expect(result.active.some((item) => item.date === eidFitr)).toBe(false);
    expect(result.active).toContainEqual(
      expect.objectContaining({ id: 'ov-move', date: eidFitrMoved, replacesDate: eidFitr, source: 'moved' }),
    );
    expect(result.active).toContainEqual(
      expect.objectContaining({ id: 'ov-add', date: sudden, title: 'تعطیلی آلودگی هوا', source: 'org', category: 'custom' }),
    );
  });

  it('همگام‌سازی پروژه تعطیلات دستی و کلید خاموش مدیر پروژه را حتی پس از جابه‌جایی حفظ می‌کند', () => {
    const oldDate = fromJalali(1405, 12, 19)!;
    const newDate = fromJalali(1405, 12, 21)!;
    const manualDate = fromJalali(1405, 6, 10)!;
    const current = [
      { date: fromJalali(1405, 1, 1)!, title: 'عید نوروز', type: 'official' as const, enabled: true },
      { date: oldDate, title: 'عید سعید فطر', type: 'official' as const, enabled: false },
      { date: manualDate, title: 'بازدید ایمنی کارگاه', type: 'manual' as const, enabled: true },
    ];
    const nextOfficial = [
      { date: fromJalali(1405, 1, 1)!, title: 'عید نوروز' },
      { date: newDate, title: 'عید سعید فطر (اصلاح)' },
      { date: fromJalali(1405, 9, 15)!, title: 'تعطیلی اضطراری' },
    ];

    const synced = syncProjectOfficialHolidays(
      current,
      new Map([[1405, nextOfficial]]),
      new Map([[oldDate, newDate]]),
    );

    expect(synced).toContainEqual({ date: manualDate, title: 'بازدید ایمنی کارگاه', type: 'manual', enabled: true });
    expect(synced).toContainEqual({ date: newDate, title: 'عید سعید فطر (اصلاح)', type: 'official', enabled: false });
    expect(synced).toContainEqual({ date: fromJalali(1405, 9, 15)!, title: 'تعطیلی اضطراری', type: 'official', enabled: true });
    expect(synced.some((item) => item.date === oldDate)).toBe(false);
  });
});
