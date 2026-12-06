import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type CSSProperties, type ReactNode } from 'react';
import DatePicker, { DateObject, type DatePickerRef } from 'react-multi-date-picker';
import gregorian from 'react-date-object/calendars/gregorian';
import persian from 'react-date-object/calendars/persian';
import gregorian_en from 'react-date-object/locales/gregorian_en';
import gregorian_fa from 'react-date-object/locales/gregorian_fa';
import persian_en from 'react-date-object/locales/persian_en';
import persian_fa from 'react-date-object/locales/persian_fa';
import { toJalaali } from 'jalaali-js';

import { useGetOfficialHolidaysQuery } from '@/shared/api/calendarApi';
import { formatJalaliDate, jalaliToIso, todayIso } from '@/shared/utils/date';
import { displayPrefsVersion, getDisplayPrefs, subscribeDisplayPrefs } from '@/shared/utils/displayPrefs';
import { toEnDigits } from '@/shared/utils/num';
import { Icon, type IconName } from './Icon';
import { TextInput, type FieldSize } from './TextInput';

export interface DatePickerInputProps {
  id?: string;
  /** تاریخ میلادی `YYYY-MM-DD` (قرارداد C03)؛ خالی = `null` یا `''`. */
  value: string | null | undefined;
  /** بازگشت تاریخ میلادی `YYYY-MM-DD` یا `null`. */
  onChange: (iso: string | null) => void;
  /** گزارش وضعیت معتبر نبودن متن تایپ‌شده به فرم والد. */
  onInvalidChange?: (isInvalid: boolean) => void;
  /** در فرم‌هایی مثل WBS که تغییر با خروج از فیلد یا کلیک تقویم ذخیره می‌شود. */
  commitOnBlur?: boolean;
  size?: FieldSize;
  placeholder?: string;
  disabled?: boolean;
  readOnly?: boolean;
  readOnlyLook?: boolean;
  invalid?: boolean;
  icon?: IconName | false;
  trailing?: ReactNode;
  clearable?: boolean;
  minDate?: string;
  maxDate?: string;
  className?: string;
  style?: CSSProperties;
  'aria-label'?: string;
}

function jalaliYearOfIso(iso: string): number {
  const [gy = 2026, gm = 1, gd = 1] = iso.split('-').map(Number);
  return toJalaali(gy, gm, gd).jy;
}

function dateObjectToIso(dateObj: DateObject): string {
  return new DateObject(dateObj).convert(gregorian, gregorian_en).format('YYYY-MM-DD');
}

/**
 * انتخابگر تاریخ شمسی/میلادی منطبق با کیت بوم (`.fld`) و ترجیحات کاربر در W32 (`displayPrefs`).
 *
 * - هم انتخاب دیداری از روی تقویم و هم تایپ مستقیم (`۱۴۰۵/۰۹/۱۵`) پشتیبانی می‌شود.
 * - تعطیلات رسمی کشور و بازنویسی‌های سازمان را از `/v1/calendar/official-holidays` خوانده و روی تقویم نمایش می‌دهد.
 * - همیشه `YYYY-MM-DD` میلادی به فرم می‌دهد و دریافت می‌کند (`C03`).
 */
export function DatePickerInput({
  id,
  value,
  onChange,
  onInvalidChange,
  commitOnBlur = false,
  size = 'md',
  placeholder,
  disabled = false,
  readOnly = false,
  readOnlyLook = false,
  invalid = false,
  icon = 'calendar',
  trailing,
  clearable = true,
  minDate,
  maxDate,
  className,
  style,
  'aria-label': ariaLabel,
}: DatePickerInputProps) {
  useSyncExternalStore(subscribeDisplayPrefs, displayPrefsVersion, displayPrefsVersion);
  const prefs = getDisplayPrefs();
  const isGregorian = prefs.calendar === 'gregorian';
  const isFaDigits = prefs.digits === 'fa';

  const calendar = isGregorian ? gregorian : persian;
  const locale = isGregorian
    ? isFaDigits
      ? gregorian_fa
      : gregorian_en
    : isFaDigits
      ? persian_fa
      : persian_en;

  const pickerRef = useRef<DatePickerRef | null>(null);
  const normalizedIso = value && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : null;
  const formattedProp = normalizedIso ? formatJalaliDate(normalizedIso) : '';

  const [text, setText] = useState(formattedProp);
  const [typingInvalid, setTypingInvalid] = useState(false);
  const [isOpen, setIsOpen] = useState(false);
  const [viewedJalaliYear, setViewedJalaliYear] = useState(() => jalaliYearOfIso(normalizedIso ?? todayIso()));
  const [hoveredHoliday, setHoveredHoliday] = useState<string | null>(null);

  useEffect(() => {
    setText(formattedProp);
    setTypingInvalid(false);
    if (normalizedIso) setViewedJalaliYear(jalaliYearOfIso(normalizedIso));
  }, [formattedProp, normalizedIso]);

  const { data: yearHolidays } = useGetOfficialHolidaysQuery(viewedJalaliYear, {
    skip: !isOpen,
  });

  const holidaysByIso = useMemo(() => {
    const map = new Map<string, string>();
    for (const item of yearHolidays ?? []) map.set(item.date, item.title);
    return map;
  }, [yearHolidays]);

  const pickerValue = useMemo(() => {
    if (!normalizedIso) return null;
    return new DateObject({ date: normalizedIso, format: 'YYYY-MM-DD', calendar: gregorian, locale: gregorian_en }).convert(
      calendar,
      locale,
    );
  }, [normalizedIso, calendar, locale]);

  const minDateObj = useMemo(
    () => (minDate ? new DateObject({ date: minDate, format: 'YYYY-MM-DD', calendar: gregorian, locale: gregorian_en }).convert(calendar, locale) : undefined),
    [minDate, calendar, locale],
  );
  const maxDateObj = useMemo(
    () => (maxDate ? new DateObject({ date: maxDate, format: 'YYYY-MM-DD', calendar: gregorian, locale: gregorian_en }).convert(calendar, locale) : undefined),
    [maxDate, calendar, locale],
  );

  const reportInvalid = (bad: boolean) => {
    setTypingInvalid(bad);
    onInvalidChange?.(bad);
  };

  const handleManualText = (raw: string) => {
    setText(raw);
    const trimmed = raw.trim();
    if (trimmed === '') {
      reportInvalid(false);
      if (!commitOnBlur) onChange(null);
      return;
    }
    const parsed = jalaliToIso(toEnDigits(trimmed));
    if (parsed) {
      reportInvalid(false);
      setViewedJalaliYear(jalaliYearOfIso(parsed));
      if (!commitOnBlur) onChange(parsed);
    } else if (!commitOnBlur) {
      reportInvalid(true);
      onChange(null);
    } else {
      setTypingInvalid(false);
    }
  };

  const handleBlurCommit = () => {
    if (!commitOnBlur) return;
    const trimmed = text.trim();
    if (trimmed === formattedProp) return;
    if (trimmed === '') {
      reportInvalid(false);
      onChange(null);
      return;
    }
    const parsed = jalaliToIso(toEnDigits(trimmed));
    if (!parsed) {
      reportInvalid(true);
      return;
    }
    reportInvalid(false);
    setText(formatJalaliDate(parsed));
    onChange(parsed);
  };

  const selectIso = (iso: string | null) => {
    reportInvalid(false);
    setText(iso ? formatJalaliDate(iso) : '');
    if (iso) setViewedJalaliYear(jalaliYearOfIso(iso));
    onChange(iso);
    pickerRef.current?.closeCalendar();
  };

  const interactive = !disabled && !readOnly && !readOnlyLook;
  const effectivePlaceholder = placeholder ?? (isGregorian ? '2026/11/30' : '۱۴۰۵/۰۹/۰۹');

  const syncViewedYear = (dateObj: DateObject) => {
    const iso = dateObjectToIso(dateObj);
    const jy = jalaliYearOfIso(iso);
    if (jy >= 1300 && jy <= 1500) setViewedJalaliYear(jy);
  };

  const selectedHolidayTitle = normalizedIso ? holidaysByIso.get(normalizedIso) ?? null : null;

  if (!interactive) {
    return (
      <TextInput
        id={id}
        size={size}
        icon={icon || undefined}
        ltr
        value={text}
        placeholder={effectivePlaceholder}
        disabled={disabled}
        readOnly={readOnly || readOnlyLook}
        readOnlyLook={readOnlyLook}
        invalid={invalid}
        trailing={trailing}
        className={className}
        style={style}
        aria-label={ariaLabel}
      />
    );
  }

  return (
    <DatePicker
      ref={pickerRef}
      value={pickerValue}
      calendar={calendar}
      locale={locale}
      format={isGregorian ? 'YYYY-MM-DD' : 'YYYY/MM/DD'}
      minDate={minDateObj}
      maxDate={maxDateObj}
      portal
      zIndex={220}
      offsetY={6}
      arrow={false}
      onOpenPickNewDate={false}
      calendarPosition="bottom-right"
      className="pj-datepicker"
      containerStyle={{ display: 'inline-flex', width: style?.width ?? '100%', flex: style?.flex }}
      onOpen={() => {
        setIsOpen(true);
        setHoveredHoliday(null);
      }}
      onClose={() => {
        setIsOpen(false);
        setHoveredHoliday(null);
      }}
      onMonthChange={syncViewedYear}
      onYearChange={syncViewedYear}
      onChange={(picked) => {
        if (!picked || Array.isArray(picked)) {
          selectIso(null);
          return;
        }
        selectIso(dateObjectToIso(picked));
      }}
      mapDays={({ date }) => {
        const iso = dateObjectToIso(date);
        const holidayTitle = holidaysByIso.get(iso);
        const isFriday = isGregorian ? date.weekDay.index === 5 : date.weekDay.index === 6;
        if (!holidayTitle && !isFriday) return undefined;
        return {
          className: holidayTitle ? 'pj-dp-holiday pj-dp-official' : 'pj-dp-holiday',
          title: holidayTitle ?? 'جمعه',
          onMouseEnter: () => setHoveredHoliday(holidayTitle ?? null),
          onMouseLeave: () => setHoveredHoliday(null),
        };
      }}
      render={(_renderedValue, openCalendar) => (
        <TextInput
          id={id}
          size={size}
          icon={icon || undefined}
          ltr
          value={text}
          placeholder={effectivePlaceholder}
          invalid={invalid || typingInvalid}
          className={className}
          style={{ width: '100%', ...style }}
          aria-label={ariaLabel}
          onFocus={openCalendar}
          onClick={openCalendar}
          onChange={(event) => handleManualText(event.target.value)}
          onBlur={handleBlurCommit}
          onKeyDown={(event) => {
            if (event.key === 'Enter' && commitOnBlur) {
              (event.target as HTMLInputElement).blur();
            } else if (event.key === 'Escape') {
              pickerRef.current?.closeCalendar();
            }
          }}
          trailing={
            <>
              {trailing}
              {clearable && text.trim() !== '' && (
                <button
                  type="button"
                  className="pj-dp-clear"
                  aria-label="پاک کردن تاریخ"
                  tabIndex={-1}
                  onClick={(event) => {
                    event.stopPropagation();
                    selectIso(null);
                  }}
                >
                  <Icon name="x" size={12} />
                </button>
              )}
            </>
          }
        />
      )}
    >
      <div className="pj-dp-footer" dir="rtl">
        <span className="pj-dp-holiday-note trunc" title={hoveredHoliday ?? selectedHolidayTitle ?? undefined}>
          {hoveredHoliday ?? selectedHolidayTitle ?? 'نقطهٔ قرمز: تعطیل رسمی'}
        </span>
        <span className="row g6 shrink-0">
          <button type="button" className="pj-dp-btn pri" onClick={() => selectIso(todayIso())}>
            امروز
          </button>
          {clearable && normalizedIso && (
            <button type="button" className="pj-dp-btn" onClick={() => selectIso(null)}>
              پاک کردن
            </button>
          )}
        </span>
      </div>
    </DatePicker>
  );
}
