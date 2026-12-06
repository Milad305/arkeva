import type { ApiErrorResponse } from '@/shared/types/api';

/**
 * استخراج خطای استاندارد از هر چیزی که RTK Query برمی‌گرداند.
 *
 * قالب خطا در `CLAUDE.md` بخش ۴ تعریف شده: `{code, message(fa), details?, traceId, retryable}`.
 */
export function getApiError(error: unknown): ApiErrorResponse | null {
  if (!error || typeof error !== 'object') return null;

  const data = 'data' in error ? (error as { data: unknown }).data : null;
  if (!data || typeof data !== 'object') return null;
  if (!('message' in data)) return null;

  const payload = data as Partial<ApiErrorResponse>;

  return {
    code: payload.code ?? 'unknown',
    message: String(payload.message),
    details: payload.details,
    traceId: payload.traceId ?? '',
    retryable: payload.retryable ?? false,
  };
}

interface ApiFieldIssue {
  field?: unknown;
  message?: unknown;
}

/** نگاشت خطاهای سطح فیلد در `details.fields` به `{ [field]: message }` برای نمایش زیر فیلدهای فرم. */
export function getApiFieldErrors(error: unknown): Record<string, string> {
  const fields = getApiError(error)?.details?.fields;
  if (!Array.isArray(fields)) return {};
  const map: Record<string, string> = {};
  for (const item of fields) {
    if (!item || typeof item !== 'object') continue;
    const { field, message } = item as ApiFieldIssue;
    if (typeof field === 'string' && field.trim() && typeof message === 'string' && message.trim() && !(field in map)) {
      map[field] = message.trim();
    }
  }
  return map;
}

function extractDetailMessages(details?: Record<string, unknown>): string[] {
  if (!details) return [];
  const messages: string[] = [];
  const push = (text: string) => {
    const clean = text.trim();
    if (clean && !messages.includes(clean)) messages.push(clean);
  };

  if (Array.isArray(details.fields)) {
    for (const item of details.fields) {
      if (!item || typeof item !== 'object') continue;
      const { field, message } = item as ApiFieldIssue;
      if (typeof message !== 'string' || !message.trim()) continue;
      const cleanMsg = message.trim();
      if (typeof field === 'string' && field.trim() && cleanMsg.includes('پذیرفته نیست')) {
        push(`${cleanMsg} (${field.trim()})`);
      } else {
        push(cleanMsg);
      }
    }
  }

  if (Array.isArray(details.blockers)) {
    for (const item of details.blockers) {
      if (item && typeof item === 'object' && typeof (item as { message?: unknown }).message === 'string') {
        push((item as { message: string }).message);
      }
    }
  }

  if (Array.isArray(details.errors)) {
    for (const item of details.errors) {
      if (typeof item === 'string') push(item);
      else if (item && typeof item === 'object' && typeof (item as { message?: unknown }).message === 'string') {
        push((item as { message: string }).message);
      }
    }
  }

  return messages;
}

/**
 * پیام خطا با جزئیات دقیق فیلدها/مانع‌ها (در صورت وجود)، یا پیام جایگزین بدون سرزنش کاربر.
 * در `VALIDATION_FAILED` به‌جای پیام کلی «چند مورد نیاز به اصلاح دارد»، دلیل دقیق فیلدها برگردانده می‌شود.
 */
export function getApiErrorMessage(error: unknown, fallback = 'انجام نشد. دوباره تلاش کنید.'): string {
  const apiError = getApiError(error);
  if (!apiError) return fallback;
  const detailMessages = extractDetailMessages(apiError.details);
  if (detailMessages.length > 0) return detailMessages.join(' · ');
  return apiError.message || fallback;
}

/** یک مقدار عددی از `details` — مثل تعداد تلاش باقی‌مانده. */
export function getErrorDetailNumber(error: unknown, key: string): number | null {
  const value = getApiError(error)?.details?.[key];
  return typeof value === 'number' ? value : null;
}
