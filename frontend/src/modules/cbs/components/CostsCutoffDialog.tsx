import { useState } from 'react';

import { toast } from '@/shared/components/feedback/toastStore';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { DatePickerInput } from '@/shared/components/ui/DatePickerInput';
import { FormField } from '@/shared/components/ui/FormField';
import { Modal } from '@/shared/components/ui/Modal';
import { TextInput } from '@/shared/components/ui/TextInput';
import type { EntityId } from '@/shared/types/api';
import { getApiErrorMessage } from '@/shared/utils/apiError';
import { formatJalaliDate, todayIso } from '@/shared/utils/date';
import { useSetCostsCompleteThroughMutation } from '../api/cbsApi';

export interface CostsCutoffDialogProps {
  projectId: EntityId;
  currentDate: string | null;
  onClose: () => void;
}

/**
 * دیالوگ ثبت «تاریخ کامل بودن هزینه‌ها» (`PUT /projects/:pid/costs-complete-through` — OD-19).
 * شاخص‌های هزینه (CPI، EAC) تا این تاریخ محاسبه می‌شوند تا هزینه‌های ثبت‌نشده نتیجه را منحرف نکنند.
 */
export function CostsCutoffDialog({ projectId, currentDate, onClose }: CostsCutoffDialogProps) {
  const [date, setDate] = useState<string | null>(currentDate ?? todayIso());
  const [reason, setReason] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [save, state] = useSetCostsCompleteThroughMutation();

  const today = todayIso();
  const backwards = Boolean(currentDate && (!date || date < currentDate));
  const futureError = date && date > today ? 'تاریخ کامل بودن هزینه‌ها نمی‌تواند از امروز جلوتر باشد.' : null;
  const reasonError = backwards && reason.trim().length < 3 ? 'برای عقب بردن یا پاک کردن تاریخ قبلی، دلیل را بنویسید.' : null;

  async function submit() {
    setError(null);
    if (futureError) {
      setError(futureError);
      return;
    }
    if (reasonError) {
      setError(reasonError);
      return;
    }
    try {
      await save({
        projectId,
        date,
        reason: backwards ? reason.trim() : null,
      }).unwrap();
      toast.success(
        date
          ? `تاریخ کامل بودن هزینه‌ها تا ${formatJalaliDate(date)} ثبت شد.`
          : 'تاریخ کامل بودن هزینه‌ها پاک شد.',
      );
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="sm"
      title="تاریخ کامل بودن هزینه‌ها"
      description="شاخص‌های هزینه (CPI و EAC) فقط تا این تاریخ محاسبه می‌شوند تا هزینه‌های ثبت‌نشده نتیجه را منحرف نکنند."
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose}>
            انصراف
          </AppButton>
          <AppButton variant="primary" icon="calendar-check" loading={state.isLoading} onClick={() => void submit()}>
            ثبت تاریخ
          </AppButton>
        </>
      }
    >
      <div className="col g12">
        {currentDate && (
          <Alert tone="inf" icon="calendar">
            {`تاریخ ثبت‌شدهٔ فعلی: ${formatJalaliDate(currentDate)}`}
          </Alert>
        )}

        <FormField
          label="هزینه‌های واقعی تا این تاریخ کامل ثبت شده‌اند"
          error={futureError ?? undefined}
          hint="نمی‌تواند از تاریخ امروز جلوتر باشد."
        >
          <div className="row g8" style={{ alignItems: 'center' }}>
            <div className="grow">
              <DatePickerInput
                value={date}
                onChange={(next) => {
                  setDate(next);
                  setError(null);
                }}
                placeholder="انتخاب تاریخ"
              />
            </div>
            <AppButton
              size="sm"
              variant="outline"
              onClick={() => {
                setDate(today);
                setError(null);
              }}
            >
              امروز
            </AppButton>
          </div>
        </FormField>

        {backwards && (
          <FormField
            label="دلیل عقب بردن تاریخ"
            required
            error={reasonError ?? undefined}
            hint="عقب بردن تاریخ کامل بودن هزینه‌ها در تاریخچهٔ ممیزی ثبت می‌شود."
          >
            <TextInput
              value={reason}
              onChange={(event) => {
                setReason(event.target.value);
                setError(null);
              }}
              placeholder="مثلاً «اصلاح فاکتورهای ثبت‌نشدهٔ ماه گذشته»"
            />
          </FormField>
        )}

        {error && (
          <Alert tone="err" icon="alert-octagon">
            {error}
          </Alert>
        )}
      </div>
    </Modal>
  );
}
