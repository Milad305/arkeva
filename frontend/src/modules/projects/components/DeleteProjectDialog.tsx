import { useEffect, useState } from 'react';

import { StepUpOtpField } from '@/modules/auth/components/StepUpOtpField';
import { Alert, AppButton, IconBox, Modal, TextInput } from '@/shared/components/ui';
import type { ProjectListItemDto } from '../types';

export interface DeleteProjectDialogProps {
  project: ProjectListItemDto;
  loading?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (confirmName: string, otp: string) => void;
}

/**
 * دیالوگ حذف پروژه (W41، F02 ۸.۴، AC-PS-09).
 * هم تایپ دقیق نام پروژه و هم کد ۶ رقمی پیامکی (`POST /v1/auth/step-up` با `purpose = project.delete`) را می‌گیرد.
 */
export function DeleteProjectDialog({
  project,
  loading = false,
  error = null,
  onCancel,
  onConfirm,
}: DeleteProjectDialogProps) {
  const [typed, setTyped] = useState('');
  const [otp, setOtp] = useState('');

  useEffect(() => {
    setTyped('');
    setOtp('');
  }, [project.id]);

  const typedMatches = typed.trim() === project.name.trim();
  const otpReady = /^\d{6}$/.test(otp);

  return (
    <Modal
      isOpen
      onClose={onCancel}
      size="sm"
      showClose={false}
      dismissOnBackdrop={!loading}
      footer={
        <div className="row g8" style={{ justifyContent: 'flex-end', width: '100%' }}>
          <AppButton variant="ghost" onClick={onCancel} disabled={loading}>
            انصراف
          </AppButton>
          <AppButton
            variant="danger"
            icon="trash-2"
            loading={loading}
            disabled={!typedMatches || !otpReady}
            onClick={() => onConfirm(typed.trim(), otp)}
          >
            حذف پروژه
          </AppButton>
        </div>
      }
    >
      <div className="row ai-s g12" style={{ paddingTop: 2 }}>
        <IconBox icon="trash-2" tone="err" size="lg" />
        <div className="col" style={{ gap: 6, minWidth: 0 }}>
          <h3 className="t-16 fw6 tx9">{`پروژهٔ «${project.name}» حذف شود؟`}</h3>
          <div className="t-13 tx6 lh">
            {project.status === 'draft' ? (
              'این پیش‌نویس و همهٔ داده‌هایش فوراً حذف می‌شود.'
            ) : (
              <>
                پروژه فوراً از همهٔ فهرست‌ها پنهان می‌شود و پس از ۱۴ روز همهٔ WBS، CBS، گزارش‌ها، عکس‌ها
                و ریسک‌هایش پاک می‌شود. <strong className="tx-err">تا ۱۴ روز قابل لغو است.</strong>
              </>
            )}
          </div>
        </div>
      </div>

      <label className="fg">
        <span className="lbl t-12">برای تأیید، نام پروژه را تایپ کنید</span>
        <TextInput
          value={typed}
          disabled={loading}
          onChange={(event) => setTyped(event.target.value)}
          invalid={typed.length > 0 && !typedMatches}
          aria-label="برای تأیید، نام پروژه را تایپ کنید"
        />
        <span className={typedMatches ? 'hint ok' : 'hint'}>
          {typedMatches ? 'نام درست است.' : 'هنوز با نام یکسان نیست'}
        </span>
      </label>

      <StepUpOtpField
        purpose="project.delete"
        subjectId={project.id}
        value={otp}
        onChange={setOtp}
        disabled={loading}
      />

      {error && (
        <Alert tone="err" icon="alert-octagon">
          {error}
        </Alert>
      )}
    </Modal>
  );
}
