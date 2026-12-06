import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { dismiss, dismissAll, getToasts, toast } from './toastStore';

describe('toastStore', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    dismissAll();
  });

  afterEach(() => {
    dismissAll();
    vi.useRealTimers();
  });

  it('auto-dismisses error toasts after default duration (not stuck forever)', () => {
    toast.error('خطای شبکه رخ داد.');
    expect(getToasts()).toHaveLength(1);
    expect(getToasts()[0]?.sticky).toBe(false);

    vi.advanceTimersByTime(5000);
    expect(getToasts()).toHaveLength(0);
  });

  it('deduplicates identical concurrent error toasts and resets timer', () => {
    const id1 = toast.error('درخواست ناموفق بود.');
    vi.advanceTimersByTime(3000);
    const id2 = toast.error('درخواست ناموفق بود.');

    expect(id2).toBe(id1);
    expect(getToasts()).toHaveLength(1);

    // 3s more (total 6s, 3s since refresh) -> still visible
    vi.advanceTimersByTime(3000);
    expect(getToasts()).toHaveLength(1);

    // 2s more (5s since refresh) -> dismissed
    vi.advanceTimersByTime(2000);
    expect(getToasts()).toHaveLength(0);
  });

  it('supports manual dismiss and explicit sticky option', () => {
    const id = toast.error('نیازمند اقدام دستی', { sticky: true });
    vi.advanceTimersByTime(10000);
    expect(getToasts()).toHaveLength(1);

    dismiss(id);
    expect(getToasts()).toHaveLength(0);
  });
});
