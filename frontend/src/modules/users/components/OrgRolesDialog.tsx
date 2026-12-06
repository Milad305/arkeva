import { useState } from 'react';
import { Link } from 'react-router-dom';

import { ROUTES } from '@/config/routes';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Modal } from '@/shared/components/ui/Modal';
import { OptionCard } from '@/shared/components/ui/SelectionControls';
import { useHasPermission } from '@/shared/hooks/useHasAccess';
import { getApiErrorMessage } from '@/shared/utils/apiError';
import type { EntityId } from '@/shared/types/api';
import { useUpdateOrgRolesMutation } from '../api/usersApi';
import type { OrgRoleRefDto, OrgUserRowDto } from '../types';

export function OrgRolePicker({
  roles,
  selectedIds,
  onToggle,
}: {
  roles: readonly OrgRoleRefDto[];
  selectedIds: readonly EntityId[];
  onToggle: (roleId: EntityId) => void;
}) {
  if (roles.length === 0) {
    return <span className="t-12 tx5">نقش قابل تخصیصی در سطح سازمان تعریف نشده است.</span>;
  }
  return (
    <div className="grid c2 rsp" style={{ gap: 8 }}>
      {roles.map((role) => (
        <OptionCard
          key={role.id}
          control="checkbox"
          title={role.name}
          description={role.isSystem ? 'نقش سیستمی در سطح سازمان' : 'نقش سفارشی سازمان (W27)'}
          selected={selectedIds.includes(role.id)}
          onSelect={() => onToggle(role.id)}
        />
      ))}
    </div>
  );
}

/**
 * مدیریت نقش‌های سطح سازمان کاربر (F01 ۵.۶؛ تصمیم 1405/09/12): هر نقش سیستمی وب یا سفارشی W27
 * که بدون نیاز به عضویت در پروژه، دسترسی‌های خود را در پنل اعمال می‌کند.
 */
export function OrgRolesDialog({
  row,
  availableOrgRoles,
  onClose,
}: {
  row: OrgUserRowDto;
  availableOrgRoles: readonly OrgRoleRefDto[];
  onClose: () => void;
}) {
  const canRoles = useHasPermission('roles.edit');
  const [selectedIds, setSelectedIds] = useState<EntityId[]>(() => row.orgRoles.map((role) => role.id));
  const [error, setError] = useState<string | null>(null);
  const [update, state] = useUpdateOrgRolesMutation();

  const toggle = (roleId: EntityId) => {
    setError(null);
    setSelectedIds((prev) => (prev.includes(roleId) ? prev.filter((id) => id !== roleId) : [...prev, roleId]));
  };

  async function submit() {
    if (!row.userId) return;
    setError(null);
    try {
      await update({ userId: row.userId, orgRoleIds: selectedIds }).unwrap();
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      title={`نقش‌های سطح سازمان — ${row.fullName}`}
      description="دسترسی‌های نقش‌های انتخاب‌شده در کل پنل (بدون نیاز به عضویت در پروژه) اعمال می‌شوند."
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose}>
            انصراف
          </AppButton>
          <AppButton variant="primary" icon="check" loading={state.isLoading} onClick={() => void submit()}>
            ذخیرهٔ نقش‌ها
          </AppButton>
        </>
      }
    >
      <div className="col g12">
        <Alert tone="inf" icon="shield-check">
          نقش‌های سفارشی ساخته‌شده در بخش «نقش‌ها و دسترسی‌ها» و نقش‌های سیستمی وب اینجا قابل تخصیص هستند.
          {canRoles && (
            <>
              {' '}
              <Link to={ROUTES.permissions} className="fw6" onClick={onClose}>
                مدیریت و ساخت نقش سفارشی
              </Link>
            </>
          )}
        </Alert>
        <OrgRolePicker roles={availableOrgRoles} selectedIds={selectedIds} onToggle={toggle} />
        {error && (
          <Alert tone="err" icon="alert-octagon">
            {error}
          </Alert>
        )}
      </div>
    </Modal>
  );
}
