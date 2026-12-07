import { describe, expect, it } from 'vitest';
import { getApiErrorMessage } from './apiError';

describe('getApiErrorMessage', () => {
  it('returns server message when standard API error payload is present', () => {
    const error = {
      status: 413,
      data: {
        code: 'UPLOAD_INVALID',
        message: 'حجم تصویر بیش از ۲ مگابایت است؛ تصویر کوچک‌تری انتخاب کنید.',
        traceId: 'ERR-1234-56',
        retryable: false,
      },
    };
    expect(getApiErrorMessage(error)).toBe('حجم تصویر بیش از ۲ مگابایت است؛ تصویر کوچک‌تری انتخاب کنید.');
  });

  it('returns clear 413 message when proxy returns HTML (PARSING_ERROR)', () => {
    const error = {
      status: 'PARSING_ERROR',
      originalStatus: 413,
      data: '<html><head><title>413 Request Entity Too Large</title></head></html>',
      error: 'SyntaxError: Unexpected token < in JSON',
    };
    expect(getApiErrorMessage(error)).toBe('حجم فایل ارسالی بیش از حد مجاز سرور است. فایل کوچک‌تری انتخاب کنید.');
  });

  it('returns clear 413 message when numeric status is 413 without JSON body', () => {
    expect(getApiErrorMessage({ status: 413, data: '' })).toBe(
      'حجم فایل ارسالی بیش از حد مجاز سرور است. فایل کوچک‌تری انتخاب کنید.',
    );
  });

  it('returns clear network error message for FETCH_ERROR', () => {
    expect(getApiErrorMessage({ status: 'FETCH_ERROR', error: 'TypeError: Failed to fetch' })).toBe(
      'ارتباط با سرور برقرار نشد. اتصال اینترنت را بررسی کنید و دوباره تلاش کنید.',
    );
  });

  it('falls back to default message for unknown errors', () => {
    expect(getApiErrorMessage(new Error('unknown'))).toBe('انجام نشد. دوباره تلاش کنید.');
  });
});
