import {
  forwardRef,
  useLayoutEffect,
  useRef,
  type ChangeEvent,
  type KeyboardEvent,
} from 'react';

import { formatRialInput, normalizeRialInput } from '@/shared/utils/num';
import { TextInput, type TextInputProps } from './TextInput';

export interface MoneyInputProps
  extends Omit<
    TextInputProps,
    'value' | 'defaultValue' | 'onChange' | 'ltr' | 'type' | 'inputMode'
  > {
  /** مبلغ خام به ریال صحیح (رشتهٔ ارقام لاتین مثل `"2000000"` یا `null`). */
  value: string | null | undefined;
  /** خروجی نرمال‌شده به ریال صحیح لاتین (`"2000000"`) یا `null` هنگام خالی شدن فیلد. */
  onValueChange: (rial: string | null) => void;
}

const DIGIT_RE = /[0-9۰-۹٠-٩]/;
const isSeparator = (ch: string | undefined) => ch === ',' || ch === '٬';

function countDigits(text: string): number {
  let count = 0;
  for (const ch of text) {
    if (DIGIT_RE.test(ch)) count += 1;
  }
  return count;
}

function caretAfterDigits(formatted: string, digitCount: number): number {
  if (digitCount <= 0) return 0;
  let seen = 0;
  for (let i = 0; i < formatted.length; i += 1) {
    if (DIGIT_RE.test(formatted[i]!)) {
      seen += 1;
      if (seen === digitCount) return i + 1;
    }
  }
  return formatted.length;
}

/**
 * ورودی مبلغ ریالی با جداکنندهٔ سه‌رقمی هزارگان زنده (مثلاً `۲٬۰۰۰٬۰۰۰` یا `2,000,000`).
 * همیشه ریال صحیح (C02) تولید می‌کند و جای مکان‌نما را هنگام تایپ یا حذف وسط عدد حفظ می‌کند.
 */
export const MoneyInput = forwardRef<HTMLInputElement, MoneyInputProps>(function MoneyInput(
  { value, onValueChange, onKeyDown, ...rest },
  forwardedRef,
) {
  const innerRef = useRef<HTMLInputElement | null>(null);
  const pendingDigitCaret = useRef<number | null>(null);
  const displayValue = formatRialInput(value);

  useLayoutEffect(() => {
    const targetDigits = pendingDigitCaret.current;
    pendingDigitCaret.current = null;
    if (targetDigits === null || !innerRef.current) return;
    if (document.activeElement !== innerRef.current) return;
    const pos = caretAfterDigits(displayValue, targetDigits);
    innerRef.current.setSelectionRange(pos, pos);
  }, [displayValue]);

  function applyRaw(rawText: string, rawCaret: number) {
    const totalRawDigits = countDigits(rawText);
    const digitsBeforeCaret = countDigits(rawText.slice(0, rawCaret));
    const normalized = normalizeRialInput(rawText);
    const strippedZeros = totalRawDigits - (normalized?.length ?? 0);
    pendingDigitCaret.current = Math.max(0, digitsBeforeCaret - Math.max(0, strippedZeros));
    onValueChange(normalized);
  }

  function handleChange(event: ChangeEvent<HTMLInputElement>) {
    const rawText = event.target.value;
    const caret = event.target.selectionStart ?? rawText.length;
    applyRaw(rawText, caret);
  }

  function handleKeyDown(event: KeyboardEvent<HTMLInputElement>) {
    const input = event.currentTarget;
    const start = input.selectionStart;
    const end = input.selectionEnd;

    if (
      event.key === 'Backspace' &&
      start !== null &&
      start === end &&
      start > 1 &&
      isSeparator(displayValue[start - 1])
    ) {
      event.preventDefault();
      const nextRaw = displayValue.slice(0, start - 2) + displayValue.slice(start);
      applyRaw(nextRaw, start - 2);
      return;
    }

    if (
      event.key === 'Delete' &&
      start !== null &&
      start === end &&
      start < displayValue.length - 1 &&
      isSeparator(displayValue[start])
    ) {
      event.preventDefault();
      const nextRaw = displayValue.slice(0, start) + displayValue.slice(start + 2);
      applyRaw(nextRaw, start);
      return;
    }

    onKeyDown?.(event);
  }

  return (
    <TextInput
      {...rest}
      ref={(node) => {
        innerRef.current = node;
        if (typeof forwardedRef === 'function') forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      }}
      type="text"
      inputMode="numeric"
      ltr
      value={displayValue}
      onChange={handleChange}
      onKeyDown={handleKeyDown}
    />
  );
});
