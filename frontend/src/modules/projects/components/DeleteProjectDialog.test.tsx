import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { ProjectListItemDto } from '../types';
import { DeleteProjectDialog } from './DeleteProjectDialog';

const requestStepUpMock = vi.fn();

vi.mock('@/modules/auth/api/authApi', () => ({
  useRequestStepUpMutation: () => [requestStepUpMock, { isLoading: false }],
}));

const DRAFT_PROJECT: ProjectListItemDto = {
  id: '01950000-0000-7000-8000-000000000001',
  code: 'PRJ-1405-001',
  name: 'ساختمان ستاره',
  clientName: 'میلاد حاجیلو',
  projectTypeId: '01950000-0000-7000-8000-000000000010',
  projectTypeName: 'ساختمانی',
  status: 'draft',
  manager: { id: '01950000-0000-7000-8000-000000000020', fullName: 'مدیر پروژه' },
  memberPreview: [],
  memberCount: 1,
  plannedFinish: '2027-03-20',
  mspLinked: false,
  progress: null,
  atRisk: false,
  wizardIncomplete: false,
  imageKey: null,
  imageUrl: null,
};

beforeEach(() => {
  requestStepUpMock.mockReset();
  requestStepUpMock.mockReturnValue({
    unwrap: () =>
      Promise.resolve({
        maskedMobile: '0912***4567',
        expiresInSec: 300,
        resendAfterSec: 60,
      }),
  });
});

afterEach(cleanup);

describe('DeleteProjectDialog (AC-PS-09)', () => {
  it('requests step-up OTP on open and requires both exact name and 6-digit OTP', async () => {
    const onConfirm = vi.fn();
    render(<DeleteProjectDialog project={DRAFT_PROJECT} onCancel={vi.fn()} onConfirm={onConfirm} />);

    await waitFor(() => {
      expect(requestStepUpMock).toHaveBeenCalledTimes(1);
    });
    expect(requestStepUpMock).toHaveBeenCalledWith({
      purpose: 'project.delete',
      subjectId: DRAFT_PROJECT.id,
    });
    expect(await screen.findByText(/0912\*\*\*4567/)).toBeTruthy();

    const submit = screen.getByRole('button', { name: 'حذف پروژه' }) as HTMLButtonElement;
    expect(submit.disabled).toBe(true);

    const nameInput = screen.getByLabelText('برای تأیید، نام پروژه را تایپ کنید');
    fireEvent.change(nameInput, { target: { value: 'ساختمان ستاره' } });
    // بدون کد ۶ رقمی همچنان غیرفعال است
    expect(submit.disabled).toBe(true);

    const otpInput = screen.getByLabelText('کد ۶ رقمی پیامک');
    fireEvent.change(otpInput, { target: { value: '۱۲۳۴۵۶' } });
    expect(submit.disabled).toBe(false);

    fireEvent.click(submit);
    expect(onConfirm).toHaveBeenCalledWith('ساختمان ستاره', '123456');
  });

  it('keeps OTP usable when step-up returns OTP_RESEND_TOO_SOON', async () => {
    requestStepUpMock.mockReturnValue({
      unwrap: () =>
        Promise.reject({
          status: 429,
          data: {
            code: 'OTP_RESEND_TOO_SOON',
            message: 'لطفاً ۴۵ ثانیه صبر کنید.',
            details: { retryAfterSec: 45 },
            traceId: 'ERR-1234-56',
            retryable: true,
          },
        }),
    });

    const onConfirm = vi.fn();
    render(<DeleteProjectDialog project={DRAFT_PROJECT} onCancel={vi.fn()} onConfirm={onConfirm} />);

    expect(await screen.findByText(/کد قبلی هنوز معتبر است/)).toBeTruthy();
    expect(screen.getByText(/۴۵ ثانیه/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('برای تأیید، نام پروژه را تایپ کنید'), {
      target: { value: 'ساختمان ستاره' },
    });
    fireEvent.change(screen.getByLabelText('کد ۶ رقمی پیامک'), {
      target: { value: '654321' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'حذف پروژه' }));
    expect(onConfirm).toHaveBeenCalledWith('ساختمان ستاره', '654321');
  });
});
