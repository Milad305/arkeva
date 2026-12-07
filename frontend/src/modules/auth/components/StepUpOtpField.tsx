import { useCallback, useEffect, useRef, useState } from 'react';

import { Alert, AppButton, TextInput } from '@/shared/components/ui';
import type { EntityId } from '@/shared/types/api';
import { getApiError, getApiErrorMessage, getErrorDetailNumber } from '@/shared/utils/apiError';
import { toEnDigits, toFaDigits } from '@/shared/utils/num';
import { useRequestStepUpMutation } from '../api/authApi';
import type { StepUpPurpose } from '../types';

export interface StepUpOtpFieldProps {
  purpose: StepUpPurpose;
  subjectId: EntityId;
  value: string;
  onChange: (digits: string) => void;
  disabled?: boolean;
  label?: string;
}

/**
 * فیلد کد تأیید پیامکی برای عمل‌های حساس (`POST /v1/auth/step-up` — F02 ۸.۴، F01 ۵.۷).
 * با باز شدن پنجره یک‌بار به‌طور خودکار کد می‌فرستد، شمارهٔ ماسک‌شده و تایمر ارسال دوباره را نشان می‌دهد.
 */
export function StepUpOtpField({
  purpose,
  subjectId,
  value,
  onChange,
  disabled = false,
  label = 'کد ۶ رقمی پیامک',
}: StepUpOtpFieldProps) {
  const [requestStepUp, state] = useRequestStepUpMutation();
  const [maskedMobile, setMaskedMobile] = useState<string | null>(null);
  const [expiresMin, setExpiresMin] = useState<number>(5);
  const [cooldown, setCooldown] = useState<number>(0);
  const [notice, setNotice] = useState<string | null>(null);
  const [sendError, setSendError] = useState<string | null>(null);
  const autoSentKey = useRef<string | null>(null);

  const sendCode = useCallback(async () => {
    setSendError(null);
    setNotice(null);
    try {
      const res = await requestStepUp({ purpose, subjectId }).unwrap();
      setMaskedMobile(res.maskedMobile);
      setExpiresMin(Math.max(1, Math.round(res.expiresInSec / 60)));
      setCooldown(res.resendAfterSec);
    } catch (cause) {
      const apiError = getApiError(cause);
      if (apiError?.code === 'OTP_RESEND_TOO_SOON') {
        const retrySec = getErrorDetailNumber(cause, 'retryAfterSec') ?? 60;
        setCooldown(retrySec);
        setNotice('کد قبلی هنوز معتبر است؛ همان کد را وارد کنید یا پس از پایان شمارش دوباره بفرستید.');
        return;
      }
      setSendError(getApiErrorMessage(cause));
    }
  }, [purpose, requestStepUp, subjectId]);

  useEffect(() => {
    const key = `${purpose}:${subjectId}`;
    if (autoSentKey.current === key) return;
    autoSentKey.current = key;
    void sendCode();
  }, [purpose, sendCode, subjectId]);

  useEffect(() => {
    if (cooldown <= 0) return undefined;
    const timer = window.setInterval(() => {
      setCooldown((prev) => (prev > 1 ? prev - 1 : 0));
    }, 1000);
    return () => window.clearInterval(timer);
  }, [cooldown]);

  const handleChange = (raw: string) => {
    const digits = toEnDigits(raw).replace(/\D+/g, '').slice(0, 6);
    onChange(digits);
  };

  return (
    <div className="col g8">
      <label className="fg">
        <span className="lbl t-12">
          {label} <span className="req">*</span>
        </span>
        <TextInput
          ltr
          className="mono"
          inputMode="numeric"
          autoComplete="one-time-code"
          maxLength={6}
          placeholder="123456"
          disabled={disabled}
          value={value}
          onChange={(event) => handleChange(event.target.value)}
          aria-label={label}
        />
        <span className="hint">
          {state.isLoading
            ? 'در حال ارسال کد تأیید پیامکی…'
            : maskedMobile
              ? `کد ۶ رقمی به \u2066${maskedMobile}\u2069 پیامک شد (${toFaDigits(expiresMin)} دقیقه اعتبار).`
              : notice ?? 'کد ۶ رقمی پیامک‌شده به شمارهٔ موبایل خود را وارد کنید.'}
        </span>
      </label>

      <div className="row between g8">
        <span className="t-12 tx5">
          {cooldown > 0 ? `ارسال دوباره پس از ${toFaDigits(cooldown)} ثانیه` : 'کد را دریافت نکردید؟'}
        </span>
        <AppButton
          variant="ghost"
          size="sm"
          loading={state.isLoading}
          disabled={disabled || cooldown > 0}
          onClick={() => void sendCode()}
        >
          {maskedMobile || cooldown > 0 ? 'ارسال دوبارهٔ کد' : 'ارسال کد تأیید'}
        </AppButton>
      </div>

      {sendError && (
        <Alert tone="err" icon="alert-octagon">
          {sendError}
        </Alert>
      )}
    </div>
  );
}
