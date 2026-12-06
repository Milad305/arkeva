import { useMemo, useState } from 'react';

import { useProjectContext } from '@/modules/projects/layout/ProjectShell';
import { useGetAreasQuery, useSaveAreasMutation } from '@/modules/settings/api/settingsApi';
import type { AreaDto, WbsRouteNodeDto } from '@/modules/settings/types';
import { EmptyState } from '@/shared/components/feedback/EmptyState';
import { SkeletonTable } from '@/shared/components/feedback/Skeleton';
import { toast } from '@/shared/components/feedback/toastStore';
import { Content } from '@/shared/components/layout/AppShell';
import { PageHead } from '@/shared/components/ui/PageHead';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Card } from '@/shared/components/ui/Card';
import { Icon } from '@/shared/components/ui/Icon';
import { IconButton } from '@/shared/components/ui/IconButton';
import { KpiCard } from '@/shared/components/ui/KpiCard';
import { Select } from '@/shared/components/ui/Select';
import { TextInput } from '@/shared/components/ui/TextInput';
import { useHasPermission } from '@/shared/hooks/useHasAccess';
import type { EntityId } from '@/shared/types/api';
import { getApiErrorMessage } from '@/shared/utils/apiError';
import { toFaDigits } from '@/shared/utils/num';
import { ApprovalRoutesTree } from '../components/ApprovalRoutesTree';
import { TeamTabs } from '../components/TeamTabs';

interface DraftState {
  areas: AreaDto[];
  fallbackApproverId: EntityId;
}

/** محاسبهٔ زندهٔ پوشش برگ‌ها روی پیش‌نویس ویرایش (عدد رسمی پس از ذخیره از سرور می‌آید). */
function previewCoverage(items: readonly WbsRouteNodeDto[], areas: readonly AreaDto[]) {
  const byId = new Map(items.map((item) => [item.id, item]));
  const direct = new Map(areas.flatMap((area, index) => area.rootIds.map((id) => [id, index] as const)));
  const counts = areas.map(() => 0);
  let total = 0;
  let unrouted = 0;

  for (const item of items) {
    if (!item.isLeaf || item.isMilestone) continue;
    total += 1;
    let cur: WbsRouteNodeDto | undefined = item;
    let owner: number | undefined;
    while (cur) {
      const hit = direct.get(cur.id);
      if (hit !== undefined) {
        owner = hit;
        break;
      }
      cur = cur.parentId ? byId.get(cur.parentId) : undefined;
    }
    if (owner !== undefined) counts[owner] = (counts[owner] ?? 0) + 1;
    else unrouted += 1;
  }

  return { total, unrouted, covered: total - unrouted, counts };
}

/**
 * حوزه‌های نظارت و تعیین ناظران (بخش تیم پروژه).
 * نمایش درخت کامل WBS با جستجو، ارث‌بری از والد و پشتیبانی از نظارت منطقه‌ای و تخصصی.
 */
export default function ApprovalRoutesPage() {
  const { project } = useProjectContext();
  const canManage = useHasPermission('approval_routes.manage') && project.status !== 'archived' && project.status !== 'completed';
  const canAssign = useHasPermission('assignment.manage');
  const query = useGetAreasQuery(project.id);
  const [saveAreas, saveState] = useSaveAreasMutation();

  const serverDraft = useMemo<DraftState | null>(() => {
    if (!query.data) return null;
    return {
      areas: query.data.areas.map(({ id, areaName, rootIds, reviewerUserId }) => ({
        id,
        areaName,
        rootIds: [...rootIds],
        reviewerUserId,
      })),
      fallbackApproverId: query.data.fallbackApproverId,
    };
  }, [query.data]);

  const [edited, setEdited] = useState<DraftState | null>(null);
  const [selectedIndex, setSelectedIndex] = useState<number | null>(0);
  const [saveError, setSaveError] = useState<string | null>(null);

  const draft = edited ?? serverDraft;
  const dirty = edited !== null;

  const wbsItems = useMemo<WbsRouteNodeDto[]>(() => {
    if (query.data?.wbsItems) return query.data.wbsItems;
    return (query.data?.wbsRoots ?? []).map((root) => ({
      ...root,
      parentId: null,
      isLeaf: false,
      isMilestone: false,
    }));
  }, [query.data]);

  const activeIndex =
    draft && draft.areas.length > 0
      ? selectedIndex !== null && selectedIndex < draft.areas.length
        ? selectedIndex
        : 0
      : null;

  const reviewerNames = useMemo(
    () => new Map((query.data?.reviewers ?? []).map((reviewer) => [reviewer.userId, reviewer.fullName])),
    [query.data?.reviewers],
  );

  const reviewerOptions = useMemo(
    () => [
      { value: '', label: 'بدون ناظر (ارسال به جایگزین)' },
      ...(query.data?.reviewers ?? []).map((entry) => ({
        value: entry.userId,
        label: `${entry.fullName}${entry.isManager ? ' · مدیر پروژه' : ''}`,
      })),
    ],
    [query.data?.reviewers],
  );

  const memberOptions = useMemo(
    () =>
      (query.data?.members ?? query.data?.reviewers ?? []).map((entry) => ({
        value: entry.userId,
        label: `${entry.fullName}${entry.isManager ? ' · مدیر پروژه' : ''}`,
      })),
    [query.data?.members, query.data?.reviewers],
  );

  const coverage = useMemo(
    () => (draft ? previewCoverage(wbsItems, draft.areas) : { total: 0, unrouted: 0, covered: 0, counts: [] }),
    [wbsItems, draft],
  );

  const mutateDraft = (updater: (current: DraftState) => DraftState) => {
    if (!draft) return;
    setSaveError(null);
    setEdited(updater(draft));
  };

  const addArea = () => {
    if (!draft) return;
    const nextIndex = draft.areas.length;
    mutateDraft((current) => ({
      ...current,
      areas: [...current.areas, { id: null, areaName: '', rootIds: [], reviewerUserId: null }],
    }));
    setSelectedIndex(nextIndex);
  };

  const updateArea = (index: number, patch: Partial<AreaDto>) =>
    mutateDraft((current) => ({
      ...current,
      areas: current.areas.map((area, pos) => (pos === index ? { ...area, ...patch } : area)),
    }));

  const removeArea = (index: number) => {
    mutateDraft((current) => ({
      ...current,
      areas: current.areas.filter((_, pos) => pos !== index),
    }));
    setSelectedIndex((prev) => {
      if (prev === null) return null;
      if (prev === index) return Math.max(0, index - 1);
      return prev > index ? prev - 1 : prev;
    });
  };

  const toggleNode = (nodeId: EntityId) => {
    if (activeIndex === null) return;
    mutateDraft((current) => {
      const mine = current.areas[activeIndex]?.rootIds.includes(nodeId) ?? false;
      return {
        ...current,
        areas: current.areas.map((area, pos) => ({
          ...area,
          rootIds:
            pos === activeIndex
              ? mine
                ? area.rootIds.filter((id) => id !== nodeId)
                : [...area.rootIds, nodeId]
              : area.rootIds.filter((id) => id !== nodeId),
        })),
      };
    });
  };

  const bulkAssignNodes = (nodeIds: readonly EntityId[], assign: boolean) => {
    if (activeIndex === null || nodeIds.length === 0) return;
    const targetSet = new Set(nodeIds);
    mutateDraft((current) => ({
      ...current,
      areas: current.areas.map((area, pos) => {
        if (pos !== activeIndex) {
          return assign ? { ...area, rootIds: area.rootIds.filter((id) => !targetSet.has(id)) } : area;
        }
        if (!assign) return { ...area, rootIds: area.rootIds.filter((id) => !targetSet.has(id)) };
        const merged = new Set(area.rootIds);
        for (const id of nodeIds) merged.add(id);
        return { ...area, rootIds: [...merged] };
      }),
    }));
  };

  async function handleSave() {
    if (!draft) return;
    const emptyName = draft.areas.findIndex((area) => !area.areaName.trim());
    if (emptyName !== -1) {
      setSelectedIndex(emptyName);
      setSaveError('نام همهٔ حوزه‌های نظارت را بنویسید.');
      return;
    }
    const emptyRoots = draft.areas.findIndex((area) => area.rootIds.length === 0);
    if (emptyRoots !== -1) {
      setSelectedIndex(emptyRoots);
      setSaveError(`حوزهٔ «${draft.areas[emptyRoots]?.areaName.trim()}» هنوز هیچ بخشی از WBS ندارد.`);
      return;
    }
    setSaveError(null);
    try {
      await saveAreas({
        projectId: project.id,
        areas: draft.areas,
        fallbackApproverId: draft.fallbackApproverId,
      }).unwrap();
      setEdited(null);
      toast.success('حوزه‌های نظارت و ناظران با موفقیت ذخیره شدند.');
    } catch (cause) {
      setSaveError(getApiErrorMessage(cause));
    }
  }

  return (
    <Content>
      <TeamTabs projectId={project.id} active="approval-routes" showAssignment={canAssign} />
      <PageHead
        title="حوزه‌های نظارت و تعیین ناظران"
        subtitle="هر بخش از درخت WBS را به یک حوزه و ناظر بسپارید؛ گزارش‌های کارگاه به‌صورت خودکار برای تأیید مرحلهٔ اول به ناظر همان حوزه می‌رسند."
        actions={
          canManage && (
            <>
              {dirty && (
                <AppButton variant="ghost" onClick={() => { setEdited(null); setSaveError(null); }}>
                  لغو تغییرات
                </AppButton>
              )}
              <AppButton variant="outline" icon="plus" onClick={addArea}>
                حوزهٔ جدید
              </AppButton>
              <AppButton
                variant="primary"
                icon="save"
                disabled={!dirty}
                loading={saveState.isLoading}
                onClick={() => void handleSave()}
              >
                ذخیرهٔ حوزه‌ها
              </AppButton>
            </>
          )
        }
      />

      {query.isLoading || !draft ? (
        <SkeletonTable rows={8} />
      ) : query.isError ? (
        <EmptyState
          inCard
          icon="server"
          title="حوزه‌های نظارت بارگذاری نشد"
          description="چند لحظهٔ دیگر دوباره امتحان کنید."
          actions={
            <AppButton size="sm" variant="primary" icon="refresh-cw" onClick={() => void query.refetch()}>
              تلاش دوباره
            </AppButton>
          }
        />
      ) : (
        <div className="col g16">
          <div className="grid c4 rsp" style={{ gap: 12 }}>
            <KpiCard label="کل فعالیت‌های قابل گزارش" icon="folder-tree" tone="pri" value={toFaDigits(coverage.total)} />
            <KpiCard label="دارای ناظر حوزه" icon="user-check" tone="ok" value={toFaDigits(coverage.covered)} />
            <KpiCard
              label="بدون ناظر حوزه"
              icon="alert-triangle"
              tone={coverage.unrouted > 0 ? 'wrn' : 'neu'}
              value={toFaDigits(coverage.unrouted)}
              hint={coverage.unrouted > 0 ? 'به تأییدکنندهٔ جایگزین می‌رسد' : 'پوشش کامل'}
            />
            <KpiCard label="حوزه‌های تعریف‌شده" icon="layers" tone="inf" value={toFaDigits(draft.areas.length)} />
          </div>

          {coverage.unrouted > 0 && (
            <Alert tone="wrn" icon="alert-triangle">
              {`گزارش‌های ${toFaDigits(coverage.unrouted)} فعالیت ناظر حوزه ندارند و به تأییدکنندهٔ جایگزین می‌رسند (AL-STR-06).`}
            </Alert>
          )}

          {saveError && (
            <Alert tone="err" icon="alert-octagon">
              {saveError}
            </Alert>
          )}

          <div className="row wrap g16" style={{ alignItems: 'flex-start' }}>
            <div className="col g12" style={{ width: 370, maxWidth: '100%', flexShrink: 0 }}>
              <Card style={{ padding: 14 }} className="col g10">
                <div className="row between" style={{ alignItems: 'center' }}>
                  <span className="t-14 fw6 tx9">حوزه‌های نظارت</span>
                  {canManage && (
                    <AppButton size="xs" variant="outline" icon="plus" onClick={addArea}>
                      افزودن حوزه
                    </AppButton>
                  )}
                </div>

                {draft.areas.length === 0 ? (
                  <div className="col g8" style={{ padding: '16px 8px', textAlign: 'center' }}>
                    <span className="t-13 tx6">هنوز حوزه‌ای ساخته نشده است.</span>
                    {canManage && (
                      <AppButton size="sm" variant="primary" icon="plus" onClick={addArea}>
                        ساخت نخستین حوزهٔ نظارت
                      </AppButton>
                    )}
                  </div>
                ) : (
                  <div className="col g8">
                    {draft.areas.map((area, index) => {
                      const active = index === activeIndex;
                      const leafCount = coverage.counts[index] ?? 0;
                      return (
                        <div
                          key={area.id ?? `new-${index}`}
                          className="col g8"
                          onFocusCapture={() => setSelectedIndex(index)}
                          style={{
                            border: active ? '1.5px solid #1E3A5F' : '1px solid #E4E4E7',
                            background: active ? '#F7FAFC' : '#FFFFFF',
                            borderRadius: 10,
                            padding: 10,
                          }}
                        >
                          <div className="row g6" style={{ alignItems: 'center' }}>
                            <TextInput
                              size="sm"
                              aria-label="نام حوزه"
                              placeholder="مثلاً «سازه بلوک ۱ تا ۱۰» یا «تأسیسات»"
                              value={area.areaName}
                              disabled={!canManage}
                              invalid={!area.areaName.trim()}
                              onChange={(event) => updateArea(index, { areaName: event.target.value })}
                              style={{ flex: 1 }}
                            />
                            {canManage && (
                              <IconButton
                                icon="trash-2"
                                size="sm"
                                label={`حذف حوزهٔ ${area.areaName || index + 1}`}
                                onClick={() => removeArea(index)}
                              />
                            )}
                          </div>
                          <Select
                            size="sm"
                            label={`ناظر حوزهٔ ${area.areaName || index + 1}`}
                            options={reviewerOptions}
                            value={area.reviewerUserId ?? ''}
                            disabled={!canManage}
                            onChange={(next) => updateArea(index, { reviewerUserId: next || null })}
                            width="100%"
                          />
                          <div className="row between wrap g6 t-xs tx5" style={{ alignItems: 'center' }}>
                            <span>{`${toFaDigits(area.rootIds.length)} گره · ${toFaDigits(leafCount)} فعالیت`}</span>
                            <AppButton
                              size="xs"
                              variant={active ? 'primary' : 'outline'}
                              onClick={() => setSelectedIndex(index)}
                            >
                              {active ? 'در حال انتخاب روی درخت' : 'انتخاب بخش‌ها'}
                            </AppButton>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Card>

              <Card style={{ padding: 14 }} className="col g8">
                <div className="row g8" style={{ alignItems: 'center' }}>
                  <Icon name="shield" size={16} className="tx-pri" />
                  <span className="t-13 fw6 tx9">تأییدکنندهٔ جایگزین</span>
                </div>
                <span className="t-12 tx5 lh">
                  در غیاب ناظر، تأخیر بیش از مهلت یا برای فعالیت‌هایی که حوزه ندارند، گزارش‌ها به این شخص می‌رسند.
                </span>
                <Select
                  size="sm"
                  label="تأییدکنندهٔ جایگزین"
                  options={memberOptions}
                  value={draft.fallbackApproverId}
                  disabled={!canManage}
                  onChange={(fallbackApproverId) => mutateDraft((current) => ({ ...current, fallbackApproverId }))}
                  width="100%"
                />
              </Card>
            </div>

            <div className="grow" style={{ minWidth: 320 }}>
              <ApprovalRoutesTree
                items={wbsItems}
                areas={draft.areas}
                reviewerNames={reviewerNames}
                activeAreaIndex={activeIndex}
                canManage={canManage}
                onToggleNode={toggleNode}
                onBulkAssignNodes={bulkAssignNodes}
              />
            </div>
          </div>
        </div>
      )}
    </Content>
  );
}
