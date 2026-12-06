import { useState } from 'react';

import {
  syncedHolidayToastMessage,
  useAddOrgOfficialHolidayMutation,
  useOverrideOrgOfficialHolidayMutation,
  useUpdateOrgOfficialHolidayMutation,
  type OfficialHolidayDto,
} from '@/shared/api/calendarApi';
import { toast } from '@/shared/components/feedback/toastStore';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { DatePickerInput } from '@/shared/components/ui/DatePickerInput';
import { Modal } from '@/shared/components/ui/Modal';
import { TextInput } from '@/shared/components/ui/TextInput';
import { getApiErrorMessage } from '@/shared/utils/apiError';
import { formatJalaliDate } from '@/shared/utils/date';

export type HolidayDialogMode =
  | { kind: 'add'; defaultDate: string | null }
  | { kind: 'edit-base'; holiday: OfficialHolidayDto }
  | { kind: 'edit-override'; holiday: OfficialHolidayDto };

export function OrgHolidayDialog({
  mode,
  onClose,
}: {
  mode: HolidayDialogMode;
  onClose: () => void;
}) {
  const initialDate = mode.kind === 'add' ? mode.defaultDate : mode.holiday.date;
  const initialTitle = mode.kind === 'add' ? '' : mode.holiday.title;

  const [date, setDate] = useState<string | null>(initialDate);
  const [dateBad, setDateBad] = useState(false);
  const [title, setTitle] = useState(initialTitle);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [addHoliday, addState] = useAddOrgOfficialHolidayMutation();
  const [overrideHoliday, overrideState] = useOverrideOrgOfficialHolidayMutation();
  const [updateHoliday, updateState] = useUpdateOrgOfficialHolidayMutation();

  const loading = addState.isLoading || overrideState.isLoading || updateState.isLoading;
  const titleError = touched && !title.trim() ? 'عنوان تعطیلی را بنویسید.' : null;
  const dateError =
    dateBad || (touched && !date)
      ? 'تاریخ را شمسی بنویسید یا از روی تقویم انتخاب کنید.'
      : null;

  async function submit() {
    setTouched(true);
    setError(null);
    if (!date || dateBad || !title.trim()) return;

    try {
      if (mode.kind === 'add') {
        const res = await addHoliday({ date, title: title.trim() }).unwrap();
        toast.success(syncedHolidayToastMessage('تعطیلی رسمی جدید ثبت شد', res.syncedProjectsCount));
      } else if (mode.kind === 'edit-base') {
        const res = await overrideHoliday({
          replacesDate: mode.holiday.date,
          kind: 'moved',
          date,
          title: title.trim(),
        }).unwrap();
        toast.success(syncedHolidayToastMessage('جابه‌جایی/ویرایش تعطیلی ثبت شد', res.syncedProjectsCount));
      } else if (mode.holiday.id) {
        const res = await updateHoliday({
          id: mode.holiday.id,
          date,
          title: title.trim(),
        }).unwrap();
        toast.success(syncedHolidayToastMessage('تغییرات تعطیلی ذخیره شد', res.syncedProjectsCount));
      }
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  const modalTitle =
    mode.kind === 'add'
      ? 'افزودن تعطیلی رسمی یا اضطراری'
      : mode.kind === 'edit-base'
        ? 'جابه‌جایی یا ویرایش تعطیلی رسمی'
        : 'ویرایش تعطیلی سازمان';

  const originDate =
    mode.kind === 'edit-base'
      ? mode.holiday.date
      : mode.kind === 'edit-override'
        ? mode.holiday.replacesDate
        : undefined;

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="md"
      title={modalTitle}
      description={
        originDate
          ? `تاریخ پایه در تقویم رسمی کشور: ${formatJalaliDate(originDate)}`
          : 'این روز به تقویم رسمی سازمان افزوده می‌شود و پروژه‌های فعال همگام می‌شوند.'
      }
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose}>
            انصراف
          </AppButton>
          <AppButton variant="primary" icon="check" loading={loading} onClick={() => void submit()}>
            ذخیره و همگام‌سازی
          </AppButton>
        </>
      }
    >
      <div className="col g14">
        <div className="fg">
          <label className="lbl" htmlFor="org-holiday-date">
            تاریخ تعطیلی <span className="req">*</span>
          </label>
          <DatePickerInput
            id="org-holiday-date"
            value={date}
            clearable={false}
            onChange={setDate}
            onInvalidChange={setDateBad}
            invalid={Boolean(dateError)}
          />
          {dateError && <span className="hint err">{dateError}</span>}
        </div>

        <div className="fg">
          <label className="lbl" htmlFor="org-holiday-title">
            عنوان مناسبت یا دلیل تعطیلی <span className="req">*</span>
          </label>
          <TextInput
            id="org-holiday-title"
            value={title}
            placeholder="مثلاً «تعطیلی اضطراری آلودگی هوا» یا «عید سعید فطر»"
            onChange={(event) => setTitle(event.target.value)}
            invalid={Boolean(titleError)}
          />
          {titleError && <span className="hint err">{titleError}</span>}
        </div>

        <Alert tone="inf" icon="info">
          پس از ذخیره، تقویم پروژه‌های فعال و پیش‌نویس که این سال شمسی را پوشش می‌دهند به‌طور خودکار به‌روزرسانی و روزهای کاری بازمحاسبه می‌شود (تعطیلات دستی کارگاه‌ها حفظ می‌ماند).
        </Alert>

        {error && (
          <Alert tone="err" icon="alert-octagon">
            {error}
          </Alert>
        )}
      </div>
    </Modal>
  );
}
