import { ROUTES } from '@/config/routes';
import { SegmentedControl } from '@/shared/components/ui/Tabs';
import type { EntityId } from '@/shared/types/api';

/** سوئیچ «اعضا / تخصیص فعالیت‌ها / حوزه‌های نظارت» بالای صفحات بخش تیم پروژه. */
export function TeamTabs({
  projectId,
  active,
  showAssignment,
}: {
  projectId: EntityId;
  active: 'members' | 'assignment' | 'approval-routes';
  showAssignment: boolean;
}) {
  return (
    <div className="row wrap g10" style={{ marginBottom: 16 }}>
      <SegmentedControl
        emphasis
        activeKey={active}
        items={[
          { key: 'members', label: 'اعضا', icon: 'users', to: ROUTES.members(projectId) },
          ...(showAssignment
            ? [
                {
                  key: 'assignment',
                  label: 'تخصیص فعالیت‌ها',
                  icon: 'list-checks' as const,
                  to: ROUTES.assignment(projectId),
                },
              ]
            : []),
          {
            key: 'approval-routes',
            label: 'حوزه‌های نظارت',
            icon: 'user-check',
            to: ROUTES.approvalRoutes(projectId),
          },
        ]}
      />
      <span className="t-12 tx5">مدیریت اعضا، سپردن فعالیت‌ها به سرپرستان و تعیین ناظران حوزه‌ها</span>
    </div>
  );
}
