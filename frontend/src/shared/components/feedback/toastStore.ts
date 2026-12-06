import { TOAST_DURATION_MS } from '@/config/constants';
import type { AlertTone } from '@/shared/types/tone';

// فروشگاه کوچک پیام‌های کوتاه، بیرون از Redux.
// دلیل: هر toast می‌تواند یک اقدام (callback) داشته باشد — «بازگردانی»، «تلاش دوباره» —
// و تابع در state ردیفِ Redux سریالایز نمی‌شود.
//
// رفتار: پایین صفحه وسط · همهٔ پیام‌ها (از جمله خطاها) پس از ۵ ثانیه خودکار بسته می‌شوند
// (مگر صریحاً `sticky: true` داده شود) و دکمهٔ بستن فوری دارند.

export interface ToastAction {
  label: string;
  onClick: () => void;
}

export interface ToastItem {
  id: string;
  tone: AlertTone;
  message: string;
  action?: ToastAction;
  /** اگر true، خودکار بسته نمی‌شود و فقط با کلیک بسته می‌شود. */
  sticky: boolean;
}

export interface ToastOptions {
  action?: ToastAction;
  sticky?: boolean;
  durationMs?: number;
}

type Listener = () => void;

const MAX_TOASTS = 4;

let items: ToastItem[] = [];
const listeners = new Set<Listener>();
const timers = new Map<string, ReturnType<typeof setTimeout>>();
let counter = 0;

function emit(): void {
  listeners.forEach((listener) => listener());
}

function scheduleDismiss(id: string, sticky: boolean, durationMs?: number): void {
  const existing = timers.get(id);
  if (existing) {
    clearTimeout(existing);
    timers.delete(id);
  }
  if (!sticky) {
    const duration = durationMs ?? TOAST_DURATION_MS;
    timers.set(
      id,
      setTimeout(() => dismiss(id), duration),
    );
  }
}

function push(tone: AlertTone, message: string, options?: ToastOptions): string {
  const sticky = options?.sticky ?? false;

  // جلوگیری از نمایش دوبارهٔ یک پیام هم‌زمان (مثلاً خطای مشترک میان‌افزار و catch صفحه)
  const duplicate = items.find((item) => item.tone === tone && item.message === message);
  if (duplicate) {
    items = items.map((item) =>
      item.id === duplicate.id
        ? { ...item, action: options?.action ?? item.action, sticky }
        : item,
    );
    scheduleDismiss(duplicate.id, sticky, options?.durationMs);
    emit();
    return duplicate.id;
  }

  if (items.length >= MAX_TOASTS) {
    const evicted = items.slice(0, items.length - (MAX_TOASTS - 1));
    for (const old of evicted) {
      const oldTimer = timers.get(old.id);
      if (oldTimer) {
        clearTimeout(oldTimer);
        timers.delete(old.id);
      }
    }
    items = items.slice(items.length - (MAX_TOASTS - 1));
  }

  const id = `toast-${++counter}`;
  items = [...items, { id, tone, message, action: options?.action, sticky }];
  scheduleDismiss(id, sticky, options?.durationMs);
  emit();

  return id;
}

export function dismiss(id: string): void {
  const timer = timers.get(id);
  if (timer) {
    clearTimeout(timer);
    timers.delete(id);
  }
  const next = items.filter((item) => item.id !== id);
  if (next.length === items.length) return;
  items = next;
  emit();
}

export function dismissAll(): void {
  timers.forEach(clearTimeout);
  timers.clear();
  if (items.length === 0) return;
  items = [];
  emit();
}

export const toast = {
  success: (message: string, options?: ToastOptions) => push('ok', message, options),
  error: (message: string, options?: ToastOptions) => push('err', message, options),
  info: (message: string, options?: ToastOptions) => push('inf', message, options),
  warning: (message: string, options?: ToastOptions) => push('wrn', message, options),
  dismiss,
  dismissAll,
};

export function subscribeToToasts(listener: Listener): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getToasts(): ToastItem[] {
  return items;
}
