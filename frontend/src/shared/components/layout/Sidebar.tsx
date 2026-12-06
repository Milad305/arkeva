import { NavLink, Link, useMatch } from 'react-router-dom';

import { ROUTES } from '@/config/routes';
import type { Permission } from '@/config/permissions';
import { cn } from '@/shared/utils/cn';
import { toFaDigits } from '@/shared/utils/num';
import { useHasAccess } from '@/shared/hooks/useHasAccess';
import { Icon, type IconName } from '@/shared/components/ui/Icon';
import { BrandMark } from './BrandMark';

export interface SidebarCounts {
  projects?: number;
  reports?: number;
  risks?: number;
}

interface NavEntry {
  to: string;
  label: string;
  icon: IconName;
  /** کلید شمارندهٔ زندهٔ کنار آیتم. */
  countKey?: keyof SidebarCounts;
  /** کلاس tone شمارنده — `w` برای کهربایی. */
  countTone?: 'w';
  permissions?: Permission[];
}

const MAIN_NAV: NavEntry[] = [
  { to: ROUTES.dashboard, label: 'داشبورد', icon: 'layout-dashboard' },
  { to: ROUTES.projects, label: 'پروژه‌ها', icon: 'folder-kanban', countKey: 'projects' },
  { to: ROUTES.templates, label: 'ساختار WBS / CBS', icon: 'git-branch', permissions: ['wbs.view'] },
  {
    to: ROUTES.reports,
    label: 'گزارش‌های فیلد',
    icon: 'clipboard-check',
    countKey: 'reports',
    countTone: 'w',
    permissions: ['report.view'],
  },
  { to: ROUTES.risks, label: 'ریسک‌ها', icon: 'shield-alert', countKey: 'risks', permissions: ['risk.view'] },
  { to: ROUTES.users, label: 'کاربران و نقش‌ها', icon: 'users', permissions: ['users.invite'] },
  {
    to: ROUTES.managementReports,
    label: 'گزارش‌های مدیریتی',
    icon: 'bar-chart-3',
    permissions: ['charts.view'],
  },
];

export interface SidebarProps {
  organization: { name: string; initials: string; activeProjectCount: number };
  user: { fullName: string; initials: string; jobTitle: string; avatarTone: string };
  counts?: SidebarCounts;
  collapsed?: boolean;
  onToggleCollapse?: () => void;
  onSwitchOrganization?: () => void;
}

/**
 * نوار کناری — `.sb` در kit.css.
 *
 * عرض ثابتی روی خودش ندارد؛ عرض از `.sb-slot` در پوستهٔ اپ می‌آید
 * (`flex: 1 1 224px`) تا در عرض کم بتواند wrap شود.
 */
export function Sidebar({
  organization,
  user,
  counts,
  collapsed = false,
  onToggleCollapse,
  onSwitchOrganization,
}: SidebarProps) {
  const projectMatch = useMatch('/projects/:projectId/*');
  const activeProjectId =
    projectMatch?.params.projectId && projectMatch.params.projectId !== 'new'
      ? projectMatch.params.projectId
      : null;
  const canEditProjectSettings = useHasAccess(['project.settings.edit']);

  const systemNav: NavEntry[] = [
    {
      to: activeProjectId && canEditProjectSettings ? ROUTES.projectSettings(activeProjectId) : ROUTES.account,
      label: 'تنظیمات',
      icon: 'settings',
    },
    {
      to: ROUTES.orgCalendar,
      label: 'تقویم رسمی سازمان',
      icon: 'calendar-days',
      permissions: ['org.settings'],
    },
    { to: ROUTES.help, label: 'راهنما و پشتیبانی', icon: 'life-buoy' },
  ];

  const toggleLabel = collapsed ? 'باز کردن نوار کناری' : 'بستن نوار کناری';

  return (
    <div className={cn('sb', collapsed && 'is-collapsed')} style={{ width: '100%', minHeight: '100%' }}>
      <div className="sb-brand">
        <BrandMark size="md" />
        {!collapsed && (
          <div className="brand-t">
            <strong>آرکبان</strong>
            <small>پنل مدیریت پیشرفت</small>
          </div>
        )}
        {onToggleCollapse && (
          <button
            type="button"
            className="ibtn sm sb-toggle"
            aria-label={toggleLabel}
            aria-expanded={!collapsed}
            title={toggleLabel}
            onClick={onToggleCollapse}
          >
            <Icon name={collapsed ? 'panel-right-open' : 'panel-right-close'} size={16} />
          </button>
        )}
      </div>

      <button
        className="sb-org"
        type="button"
        aria-label={collapsed ? `تغییر سازمان — ${organization.name}` : 'تغییر سازمان'}
        title={collapsed ? `${organization.name} (${toFaDigits(organization.activeProjectCount)} پروژه فعال)` : undefined}
        onClick={onSwitchOrganization}
      >
        <span className="org-mark">{organization.initials}</span>
        {!collapsed && (
          <>
            <span className="col grow" style={{ lineHeight: 1.3, minWidth: 0 }}>
              <strong className="t-13 fw6 trunc">{organization.name}</strong>
              <small className="t-xs tx5">
                {`${toFaDigits(organization.activeProjectCount)} پروژه فعال`}
              </small>
            </span>
            <span className="tx5" style={{ display: 'inline-flex' }}>
              <Icon name="chevrons-up-down" size={14} />
            </span>
          </>
        )}
      </button>

      <div className="sb-sec" aria-hidden={collapsed || undefined}>
        {collapsed ? '' : 'منوی اصلی'}
      </div>
      <NavSection entries={MAIN_NAV} counts={counts} label="منوی اصلی" collapsed={collapsed} />

      <div className="sb-sec" aria-hidden={collapsed || undefined}>
        {collapsed ? '' : 'سیستم'}
      </div>
      <NavSection entries={systemNav} counts={counts} label="سیستم" collapsed={collapsed} />

      <Link
        className="sb-user"
        to={ROUTES.account}
        aria-label={collapsed ? user.fullName : undefined}
        title={collapsed ? `${user.fullName} — ${user.jobTitle}` : undefined}
      >
        <span className={cn('av m', user.avatarTone)}>{user.initials}</span>
        {!collapsed && (
          <>
            <span className="col grow" style={{ lineHeight: 1.3, minWidth: 0 }}>
              <strong className="t-13 fw6 trunc">{user.fullName}</strong>
              <small className="t-xs tx5 trunc">{user.jobTitle}</small>
            </span>
            <span className="tx5" style={{ display: 'inline-flex' }}>
              <Icon name="more-vertical" size={14} />
            </span>
          </>
        )}
      </Link>
    </div>
  );
}

function NavSection({
  entries,
  counts,
  label,
  collapsed,
}: {
  entries: NavEntry[];
  counts?: SidebarCounts;
  label: string;
  collapsed: boolean;
}) {
  return (
    <nav className="sb-nav" aria-label={label}>
      {entries.map((entry) => (
        <NavEntryLink key={`${entry.to}-${entry.label}`} entry={entry} counts={counts} collapsed={collapsed} />
      ))}
    </nav>
  );
}

function NavEntryLink({
  entry,
  counts,
  collapsed,
}: {
  entry: NavEntry;
  counts?: SidebarCounts;
  collapsed: boolean;
}) {
  const allowed = useHasAccess(entry.permissions ?? []);
  if (!allowed) return null;

  const count = entry.countKey ? counts?.[entry.countKey] : undefined;
  const hasCount = count !== undefined && count > 0;
  const titleText = collapsed
    ? hasCount
      ? `${entry.label} (${toFaDigits(count)})`
      : entry.label
    : undefined;

  return (
    <NavLink
      to={entry.to}
      className={({ isActive }) => cn('nav-a', isActive && 'on')}
      aria-label={collapsed ? entry.label : undefined}
      title={titleText}
    >
      <Icon name={entry.icon} size={16} />
      {!collapsed && <span className="trunc">{entry.label}</span>}
      {hasCount && (
        <span className={cn('cnt', entry.countTone)}>{toFaDigits(count)}</span>
      )}
    </NavLink>
  );
}
