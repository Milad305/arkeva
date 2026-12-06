import { useMemo, useState } from 'react';
import { toJalaali } from 'jalaali-js';

import {
  syncedHolidayToastMessage,
  useDeleteOrgOfficialHolidayMutation,
  useGetOrgOfficialHolidaysAdminQuery,
  useOverrideOrgOfficialHolidayMutation,
  type OfficialHolidayDto,
} from '@/shared/api/calendarApi';
import { EmptyState } from '@/shared/components/feedback/EmptyState';
import { SkeletonTable } from '@/shared/components/feedback/Skeleton';
import { toast } from '@/shared/components/feedback/toastStore';
import { Content } from '@/shared/components/layout/AppShell';
import { Topbar } from '@/shared/components/layout/Topbar';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { Card, CardBody, CardHeader } from '@/shared/components/ui/Card';
import { Chip } from '@/shared/components/ui/Chip';
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog';
import { DataTable, type Column } from '@/shared/components/ui/DataTable';
import { Stat, StatStrip } from '@/shared/components/ui/KpiCard';
import { PageHead } from '@/shared/components/ui/PageHead';
import { TextInput } from '@/shared/components/ui/TextInput';
import { formatJalaliDate, formatJalaliDateWithWeekday, todayIso } from '@/shared/utils/date';
import { toFaDigits } from '@/shared/utils/num';
import type { Tone } from '@/shared/types/tone';
import { OrgHolidayDialog, type HolidayDialogMode } from '../components/OrgHolidayDialog';

type CategoryFilter = 'all' | 'solar' | 'lunar' | 'customized';

function currentJalaliYear(): number {
  const [gy = 2026, gm = 1, gd = 1] = todayIso().split('-').map(Number);
  return toJalaali(gy, gm, gd).jy;
}

const CATEGORY_BADGE: Record<OfficialHolidayDto['category'], { label: string; tone: Tone }> = {
  solar: { label: 'خورشیدی', tone: 'pri' },
  lunar: { label: 'قمری', tone: 'inf' },
  custom: { label: 'سازمانی', tone: 'wrn' },
};

const SOURCE_BADGE: Record<OfficialHolidayDto['source'], { label: string; tone: Tone }> = {
  system: { label: 'تقویم رسمی کشور', tone: 'neu' },
  moved: { label: 'جابه‌جاشده / ویرایش‌شده', tone: 'wrn' },
  org: { label: 'افزودهٔ سازمان', tone: 'ok' },
};

/**
 * صفحهٔ مدیریت تقویم و تعطیلات رسمی سازمان (`org.settings`؛ تصمیم کاربر 1405/09/09):
 * نمایش کامل تعطیلات خورشیدی و قمری، افزودن تعطیلات اضطراری/جدید، جابه‌جایی تاریخ یا لغو و بازگردانی.
 */
export default function OrgCalendarPage() {
  const initialYear = useMemo(() => currentJalaliYear(), []);
  const [year, setYear] = useState<number>(initialYear);
  const [filter, setFilter] = useState<CategoryFilter>('all');
  const [search, setSearch] = useState('');
  const [dialog, setDialog] = useState<HolidayDialogMode | null>(null);
  const [confirmCancel, setConfirmCancel] = useState<OfficialHolidayDto | null>(null);

  const query = useGetOrgOfficialHolidaysAdminQuery(year);
  const [overrideHoliday, overrideState] = useOverrideOrgOfficialHolidayMutation();
  const [deleteOverride, deleteState] = useDeleteOrgOfficialHolidayMutation();

  const data = query.data;
  const active = useMemo(() => data?.active ?? [], [data]);
  const removed = useMemo(() => data?.removed ?? [], [data]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک');
    return active.filter((item) => {
      if (filter === 'solar' && item.category !== 'solar') return false;
      if (filter === 'lunar' && item.category !== 'lunar') return false;
      if (filter === 'customized' && item.source === 'system') return false;
      if (q && !item.title.toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک').includes(q) && !formatJalaliDate(item.date).includes(q)) {
        return false;
      }
      return true;
    });
  }, [active, filter, search]);

  const solarCount = active.filter((item) => item.category === 'solar').length;
  const lunarCount = active.filter((item) => item.category === 'lunar').length;

  async function handleCancelBase(item: OfficialHolidayDto) {
    const res = await overrideHoliday({ replacesDate: item.date, kind: 'removed' }).unwrap();
    toast.success(syncedHolidayToastMessage(`«${item.title}» از تقویم رسمی سازمان حذف شد`, res.syncedProjectsCount));
    setConfirmCancel(null);
  }

  async function handleRemoveOrRestore(id: string, isRestore: boolean) {
    const res = await deleteOverride(id).unwrap();
    toast.success(
      syncedHolidayToastMessage(
        isRestore ? 'تعطیلی به حالت پیش‌فرض تقویم کشور بازگردانده شد' : 'تعطیلی سفارشی سازمان حذف شد',
        res.syncedProjectsCount,
      ),
    );
  }

  const columns: Array<Column<OfficialHolidayDto>> = [
    {
      key: 'date',
      header: 'تاریخ و روز هفته',
      minWidth: 190,
      render: (row) => (
        <div className="col" style={{ gap: 2 }}>
          <span className="t-13 fw6 tx9">{formatJalaliDateWithWeekday(row.date)}</span>
          {row.replacesDate && row.replacesDate !== row.date && (
            <span className="t-xs tx-wrn">{`منتقل‌شده از ${formatJalaliDate(row.replacesDate)}`}</span>
          )}
        </div>
      ),
    },
    {
      key: 'title',
      header: 'مناسبت / عنوان تعطیلی',
      minWidth: 240,
      render: (row) => (
        <div className="row wrap g8">
          <span className="t-13 tx9">{row.title}</span>
          {row.tentative && (
            <Badge size="sm" tone="wrn" title="محاسبه‌شده با تقویم قمری؛ در صورت اعلام استهلال قابل جابه‌جایی است">
              قابل تنظیم با استهلال
            </Badge>
          )}
        </div>
      ),
    },
    {
      key: 'category',
      header: 'نوع',
      minWidth: 110,
      render: (row) => (
        <Badge size="sm" tone={CATEGORY_BADGE[row.category].tone}>
          {CATEGORY_BADGE[row.category].label}
        </Badge>
      ),
    },
    {
      key: 'source',
      header: 'منبع',
      minWidth: 150,
      render: (row) => (
        <Badge size="sm" tone={SOURCE_BADGE[row.source].tone}>
          {SOURCE_BADGE[row.source].label}
        </Badge>
      ),
    },
    {
      key: 'actions',
      header: 'عملیات',
      minWidth: 210,
      render: (row) => (
        <div className="row wrap g6">
          {row.source === 'system' ? (
            <>
              <AppButton size="xs" variant="outline" icon="calendar" onClick={() => setDialog({ kind: 'edit-base', holiday: row })}>
                جابه‌جایی / ویرایش
              </AppButton>
              <AppButton size="xs" variant="ghost" className="tx-err" onClick={() => setConfirmCancel(row)}>
                لغو تعطیلی
              </AppButton>
            </>
          ) : (
            <>
              <AppButton size="xs" variant="outline" icon="file-pen-line" onClick={() => setDialog({ kind: 'edit-override', holiday: row })}>
                ویرایش
              </AppButton>
              {row.id && (
                <AppButton
                  size="xs"
                  variant="ghost"
                  loading={deleteState.isLoading}
                  onClick={() => void handleRemoveOrRestore(row.id!, row.source === 'moved')}
                >
                  {row.source === 'moved' ? 'بازگردانی پیش‌فرض' : 'حذف'}
                </AppButton>
              )}
            </>
          )}
        </div>
      ),
    },
  ];

  const yearTabs = [initialYear - 1, initialYear, initialYear + 1, initialYear + 2];

  return (
    <>
      <Topbar title="تقویم و تعطیلات رسمی سازمان" icon="calendar-days" />
      <Content>
        <PageHead
          title="تقویم و تعطیلات رسمی سازمان"
          subtitle="مرجع واحد تعطیلات رسمی خورشیدی، قمری و تعطیلات اعلامی دولت برای تمام پروژه‌ها و انتخابگرهای تاریخ"
          actions={
            <div className="row wrap g8">
              <AppButton variant="outline" size="sm" icon="chevron-right" onClick={() => setYear((y) => Math.max(1380, y - 1))}>
                سال قبل
              </AppButton>
              <span className="Badge t-13 fw7 tx9" style={{ padding: '6px 12px', background: '#E5EBF3', borderRadius: 8 }}>
                {`سال ${toFaDigits(year)}`}
              </span>
              <AppButton variant="outline" size="sm" icon="chevron-left" onClick={() => setYear((y) => Math.min(1450, y + 1))}>
                سال بعد
              </AppButton>
              <AppButton
                variant="primary"
                icon="plus"
                onClick={() => setDialog({ kind: 'add', defaultDate: year === initialYear ? todayIso() : null })}
              >
                افزودن تعطیلی رسمی
              </AppButton>
            </div>
          }
        />

        <div className="col g16">
          <StatStrip>
            <Stat label={`تعطیلات رسمی فعال ${toFaDigits(year)}`} value={`${toFaDigits(active.length)} روز`} />
            <Stat label="مناسبت‌های خورشیدی" value={`${toFaDigits(solarCount)} روز`} />
            <Stat label="مناسبت‌های قمری" value={`${toFaDigits(lunarCount)} روز`} />
            <Stat label="بازنویسی‌های سازمان" value={`${toFaDigits(data?.overridesCount ?? 0)} مورد`} />
          </StatStrip>

          <Card className="row wrap between g10" style={{ padding: '10px 14px' }}>
            <div className="row wrap g6">
              {yearTabs.map((y) => (
                <Chip key={y} selected={year === y} onClick={() => setYear(y)}>
                  {toFaDigits(y)}
                </Chip>
              ))}
              <span style={{ width: 1, height: 20, background: '#E4E4E7', marginInline: 4 }} />
              {(
                [
                  ['all', 'همه'],
                  ['solar', 'خورشیدی'],
                  ['lunar', 'قمری'],
                  ['customized', 'تغییریافته / سفارشی'],
                ] as const
              ).map(([key, label]) => (
                <Chip key={key} selected={filter === key} onClick={() => setFilter(key)}>
                  {label}
                </Chip>
              ))}
            </div>
            <TextInput
              size="sm"
              icon="search"
              placeholder="جستجوی نام مناسبت یا تاریخ…"
              aria-label="جستجوی تعطیلات"
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              style={{ width: 240, maxWidth: '100%' }}
            />
          </Card>

          {query.isLoading ? (
            <SkeletonTable rows={8} />
          ) : query.isError ? (
            <EmptyState
              inCard
              icon="server"
              title="فهرست تعطیلات بارگذاری نشد"
              description="اتصال سرور را بررسی و دوباره تلاش کنید."
              actions={
                <AppButton size="sm" variant="primary" icon="refresh-cw" onClick={() => void query.refetch()}>
                  تلاش دوباره
                </AppButton>
              }
            />
          ) : (
            <Card>
              <DataTable
                rows={filtered}
                columns={columns}
                getRowId={(row) => `${row.date}-${row.source}`}
                minWidth={780}
                caption={`تعطیلات رسمی سال ${toFaDigits(year)}`}
                empty={<span className="t-13 tx6">موردی با این فیلتر پیدا نشد.</span>}
              />
            </Card>
          )}

          {removed.length > 0 && (
            <Card>
              <CardHeader
                icon="archive-restore"
                title={`تعطیلات پایهٔ لغوشده در سال ${toFaDigits(year)} (${toFaDigits(removed.length)})`}
                subtitle="این روزها در تقویم پایهٔ کشور تعطیل بوده‌اند اما برای سازمان شما کاری اعلام شده‌اند"
              />
              <CardBody className="col g8">
                {removed.map((item) => (
                  <div
                    key={item.id}
                    className="row wrap between g10"
                    style={{ padding: '8px 12px', border: '1px solid #E4E4E7', borderRadius: 8 }}
                  >
                    <div className="row wrap g10">
                      <span className="t-13 fw6 tx7">{formatJalaliDateWithWeekday(item.date)}</span>
                      <span className="t-13 tx6">{item.title}</span>
                    </div>
                    <AppButton
                      size="xs"
                      variant="outline"
                      icon="archive-restore"
                      loading={deleteState.isLoading}
                      onClick={() => void handleRemoveOrRestore(item.id, true)}
                    >
                      بازگردانی به تقویم رسمی
                    </AppButton>
                  </div>
                ))}
              </CardBody>
            </Card>
          )}

          <Alert tone="inf" icon="info">
            هر تغییر در این صفحه بی‌درنگ روی انتخابگرهای تاریخ و پروژه‌های فعال و پیش‌نویس اعمال می‌شود و روزهای کاری، پیش‌بینی پایان و منحنی S دوره‌های باز بازمحاسبه می‌گردد. نسخه‌های بسته‌شدهٔ برنامه (`PlanVersionCurve`) و پروژه‌های بایگانی‌شده دست‌نخورده می‌مانند.
          </Alert>
        </div>
      </Content>

      {dialog && <OrgHolidayDialog mode={dialog} onClose={() => setDialog(null)} />}

      {confirmCancel && (
        <ConfirmDialog
          isOpen
          onCancel={() => setConfirmCancel(null)}
          onConfirm={() => void handleCancelBase(confirmCancel)}
          loading={overrideState.isLoading}
          tone="danger"
          title="لغو تعطیلی رسمی در سازمان"
          description={`آیا مطمئنید «${confirmCancel.title}» (${formatJalaliDate(confirmCancel.date)}) در تقویم سازمان روز کاری محسوب شود؟ هر زمان بخواهید می‌توانید آن را به حالت پیش‌فرض بازگردانید.`}
          confirmLabel="لغو تعطیلی و همگام‌سازی"
        />
      )}
    </>
  );
}
