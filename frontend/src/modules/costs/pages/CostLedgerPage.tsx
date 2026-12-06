import { useEffect, useMemo, useState } from 'react';
import { useSearchParams } from 'react-router-dom';

import { EmptyState } from '@/shared/components/feedback/EmptyState';
import { SkeletonTable } from '@/shared/components/feedback/Skeleton';
import { toast } from '@/shared/components/feedback/toastStore';
import { Content } from '@/shared/components/layout/AppShell';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Card } from '@/shared/components/ui/Card';
import { ConfirmDialog } from '@/shared/components/ui/ConfirmDialog';
import { DatePickerInput } from '@/shared/components/ui/DatePickerInput';
import { Stat, StatStrip } from '@/shared/components/ui/KpiCard';
import { PageHead } from '@/shared/components/ui/PageHead';
import { Select, type SelectOption } from '@/shared/components/ui/Select';
import { TextInput } from '@/shared/components/ui/TextInput';
import { useHasPermission } from '@/shared/hooks/useHasAccess';
import { useSelection } from '@/shared/hooks/useSelection';
import type { EntityId } from '@/shared/types/api';
import type { CostType } from '@/shared/types/tone';
import { getApiErrorMessage } from '@/shared/utils/apiError';
import { formatJalaliDate } from '@/shared/utils/date';
import { toFaDigits } from '@/shared/utils/num';
import { useGetCbsTreeQuery } from '@/modules/cbs/api/cbsApi';
import { CostsCutoffDialog } from '@/modules/cbs/components/CostsCutoffDialog';
import { Money } from '@/modules/cbs/components/Money';
import { useProjectContext } from '@/modules/projects/layout/ProjectShell';
import {
  useDeleteCostDraftMutation,
  useGetCostEntriesQuery,
  usePostCostEntriesMutation,
} from '../api/costLedgerApi';
import { CorrectCostEntryDialog } from '../components/CorrectCostEntryDialog';
import { CostEntriesTable } from '../components/CostEntriesTable';
import { CostImportDialog } from '../components/CostImportDialog';
import { CreateCostEntryDialog } from '../components/CreateCostEntryDialog';
import { COST_SOURCE_LABEL, COST_TYPE_OPTIONS } from '../services/costFormat';
import type { CostEntriesFilter, CostEntryDto, CostEntryStatus, CostSource } from '../types';

const NO_ENTRIES: CostEntryDto[] = [];
const PAGE_SIZE = 25;

/**
 * F06 — دفتر هزینه‌های واقعی (AC) (`design/features/cost-ledger.md` §۸).
 * مطابق الگوی یکپارچهٔ صفحه‌های جدول‌دار اپلیکیشن (`StatStrip` + `Card` + نوار فیلتر `Select`/`TextInput` + `DataTable`).
 */
export default function CostLedgerPage() {
  const { project } = useProjectContext();
  const [searchParams, setSearchParams] = useSearchParams();

  const initialCbsItem = searchParams.get('cbsItem') ?? undefined;
  const openCreateFromUrl = searchParams.get('new') === '1';

  const canCreate = useHasPermission('cost.create');
  const canPost = useHasPermission('cost.post');
  const canReverse = useHasPermission('cost.reverse');
  const canImport = useHasPermission('cost.import');
  const canSetCutoff = useHasPermission('cost.set_cutoff');

  const acceptsCosts = project.status !== 'draft' && project.status !== 'archived';

  const [filter, setFilter] = useState<CostEntriesFilter>(() => ({
    ...(initialCbsItem ? { cbsItemId: initialCbsItem } : {}),
  }));
  const [page, setPage] = useState(1);
  const [createOpen, setCreateOpen] = useState(openCreateFromUrl && canCreate && acceptsCosts);
  const [importOpen, setImportOpen] = useState(false);
  const [cutoffOpen, setCutoffOpen] = useState(false);
  const [correctingEntry, setCorrectingEntry] = useState<CostEntryDto | null>(null);
  const [deletingDraft, setDeletingDraft] = useState<CostEntryDto | null>(null);

  const entriesQuery = useGetCostEntriesQuery({ projectId: project.id, filter });
  const cbsTreeQuery = useGetCbsTreeQuery(project.id);
  const [postEntries, postState] = usePostCostEntriesMutation();
  const [deleteDraft, deleteState] = useDeleteCostDraftMutation();

  const leaves = useMemo(
    () => (cbsTreeQuery.data?.items ?? []).filter((item) => item.isLeaf),
    [cbsTreeQuery.data],
  );

  const entries = entriesQuery.data?.entries ?? NO_ENTRIES;
  const totals = entriesQuery.data?.totals;
  const costsCompleteThrough =
    entriesQuery.data?.costsCompleteThrough ?? project.costsCompleteThrough;

  const paged = useMemo(
    () => entries.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE),
    [entries, page],
  );
  const selection = useSelection(paged.map((row) => row.id));

  const selectedDraftIds = useMemo(
    () =>
      entries
        .filter((row) => row.status === 'draft' && selection.isSelected(row.id))
        .map((row) => row.id),
    [entries, selection],
  );

  useEffect(() => {
    setPage(1);
  }, [filter]);

  const filteredSum = useMemo(
    () => entries.reduce((sum, row) => sum + BigInt(row.amount), 0n).toString(),
    [entries],
  );

  const hasFilters = Boolean(
    filter.cbsItemId ||
      filter.costType ||
      filter.status ||
      filter.source ||
      filter.counterparty?.trim() ||
      filter.from ||
      filter.to,
  );

  const cbsOptions = useMemo<Array<SelectOption<string>>>(
    () => [
      { value: 'all', label: 'قلم CBS: همه' },
      ...leaves.map((leaf) => ({ value: leaf.id, label: `${leaf.code} — ${leaf.title}` })),
    ],
    [leaves],
  );

  const costTypeOptions = useMemo<Array<SelectOption<string>>>(
    () => [
      { value: 'all', label: 'نوع هزینه: همه' },
      ...COST_TYPE_OPTIONS.map((opt) => ({ value: opt.value, label: opt.label })),
    ],
    [],
  );

  const statusOptions: Array<SelectOption<'all' | CostEntryStatus>> = [
    { value: 'all', label: 'وضعیت: همه' },
    { value: 'posted', label: 'قطعی' },
    { value: 'draft', label: 'پیش‌نویس' },
  ];

  const sourceOptions = useMemo<Array<SelectOption<'all' | CostSource>>>(
    () => [
      { value: 'all', label: 'منبع: همه' },
      ...(Object.keys(COST_SOURCE_LABEL) as CostSource[]).map((key) => ({
        value: key,
        label: COST_SOURCE_LABEL[key],
      })),
    ],
    [],
  );

  function clearFilters() {
    setFilter({});
    selection.clear();
    if (searchParams.has('cbsItem') || searchParams.has('new')) {
      setSearchParams({}, { replace: true });
    }
  }

  function closeCreateDialog() {
    setCreateOpen(false);
    if (searchParams.has('new')) {
      const next = new URLSearchParams(searchParams);
      next.delete('new');
      setSearchParams(next, { replace: true });
    }
  }

  async function handlePostIds(ids: EntityId[]) {
    if (ids.length === 0) return;
    try {
      const result = await postEntries({ projectId: project.id, ids }).unwrap();
      selection.clear();
      toast.success(`${toFaDigits(result.posted)} ردیف قطعی شد و در AC پروژه اعمال گردید.`);
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    }
  }

  async function confirmDeleteDraft() {
    if (!deletingDraft) return;
    try {
      await deleteDraft({ projectId: project.id, entryId: deletingDraft.id }).unwrap();
      selection.clear();
      setDeletingDraft(null);
      toast.success('پیش‌نویس حذف شد.');
    } catch (cause) {
      toast.error(getApiErrorMessage(cause));
    }
  }

  const isBusy = postState.isLoading || deleteState.isLoading;

  return (
    <Content>
      <PageHead
        title="دفتر هزینه‌های واقعی"
        subtitle="ثبت هزینه‌های تحقق‌یافته روی برگ‌های CBS برای محاسبهٔ هزینهٔ واقعی (AC)، CPI و پیش‌بینی هزینه (EAC)"
        actions={
          <>
            {canSetCutoff && project.status !== 'archived' && (
              <AppButton variant="ghost" icon="calendar" onClick={() => setCutoffOpen(true)}>
                {costsCompleteThrough
                  ? `کامل تا ${formatJalaliDate(costsCompleteThrough)}`
                  : 'تاریخ کامل بودن هزینه‌ها'}
              </AppButton>
            )}
            {canImport && acceptsCosts && (
              <AppButton
                variant="outline"
                icon="file-spreadsheet"
                onClick={() => setImportOpen(true)}
              >
                ورود از Excel
              </AppButton>
            )}
            {canCreate && acceptsCosts && (
              <AppButton variant="primary" icon="plus" onClick={() => setCreateOpen(true)}>
                ثبت هزینه
              </AppButton>
            )}
          </>
        }
      />

      {!acceptsCosts && (
        <Alert tone="wrn" className="mb16">
          {project.status === 'draft'
            ? 'این پروژه هنوز در وضعیت پیش‌نویس است. ثبت هزینهٔ واقعی پس از فعال‌سازی پروژه امکان‌پذیر می‌شود.'
            : 'این پروژه بایگانی شده است و امکان ثبت یا تغییر هزینه‌ها وجود ندارد.'}
        </Alert>
      )}

      {entriesQuery.isLoading ? (
        <SkeletonTable rows={10} />
      ) : entriesQuery.isError ? (
        <EmptyState
          inCard
          icon="server"
          title="دفتر هزینه‌ها بارگذاری نشد"
          description={getApiErrorMessage(entriesQuery.error)}
          actions={
            <AppButton
              size="sm"
              variant="primary"
              icon="refresh-cw"
              onClick={() => void entriesQuery.refetch()}
            >
              تلاش دوباره
            </AppButton>
          }
        />
      ) : (
        <>
          <StatStrip columns={4} style={{ marginBottom: 16 }}>
            <Stat
              label="جمع هزینهٔ واقعی قطعی (AC)"
              value={totals ? <Money value={totals.postedAc} /> : '—'}
              hint="مبنای محاسبهٔ CPI و EAC پروژه"
            />
            <Stat
              label="تاریخ کامل بودن هزینه‌ها"
              value={
                costsCompleteThrough ? (
                  formatJalaliDate(costsCompleteThrough)
                ) : (
                  <span className="tx-wrn">تعیین نشده</span>
                )
              }
              hint={
                canSetCutoff && project.status !== 'archived' ? (
                  <button
                    type="button"
                    className="link t-sm"
                    onClick={() => setCutoffOpen(true)}
                  >
                    به‌روزرسانی تاریخ
                  </button>
                ) : (
                  'شاخص‌های هزینه تا این تاریخ محاسبه می‌شوند'
                )
              }
            />
            <Stat
              label="پیش‌نویس‌های منتظر قطعی‌سازی"
              value={totals ? <Money value={totals.draftAmount} /> : '—'}
              valueClassName={totals && totals.draftCount > 0 ? 'tx-wrn' : undefined}
              hint={
                totals && totals.draftCount > 0
                  ? `${toFaDigits(totals.draftCount)} ردیف پیش‌نویس هنوز وارد AC نشده است`
                  : 'پیش‌نویسی در انتظار نیست'
              }
            />
            <Stat
              label={hasFilters ? 'جمع ردیف‌های فیلترشده' : 'تعداد کل ردیف‌ها'}
              value={hasFilters ? <Money value={filteredSum} /> : `${toFaDigits(entries.length)} ردیف`}
              hint={
                hasFilters
                  ? `${toFaDigits(entries.length)} ردیف مطابق فیلتر فعال`
                  : 'شامل ردیف‌های قطعی، برگشتی و پیش‌نویس'
              }
            />
          </StatStrip>

          <Card overflowVisible>
            <div
              className="row g8 wrap"
              style={{ padding: '12px 14px', borderBottom: '1px solid #F4F4F5' }}
            >
              <TextInput
                size="sm"
                icon="search"
                type="search"
                value={filter.counterparty ?? ''}
                onChange={(e) =>
                  setFilter((prev) => ({
                    ...prev,
                    counterparty: e.target.value || undefined,
                  }))
                }
                placeholder="جستجوی طرف حساب..."
                aria-label="جستجوی طرف حساب"
                style={{ width: 200, maxWidth: '100%' }}
              />
              <Select
                size="sm"
                label="فیلتر قلم CBS"
                options={cbsOptions}
                value={filter.cbsItemId ?? 'all'}
                onChange={(value) =>
                  setFilter((prev) => ({
                    ...prev,
                    cbsItemId: value === 'all' ? undefined : value,
                  }))
                }
                width={200}
              />
              <Select
                size="sm"
                label="فیلتر نوع هزینه"
                options={costTypeOptions}
                value={filter.costType ?? 'all'}
                onChange={(value) =>
                  setFilter((prev) => ({
                    ...prev,
                    costType: value === 'all' ? undefined : (value as CostType),
                  }))
                }
                width={150}
              />
              <Select
                size="sm"
                label="فیلتر وضعیت"
                options={statusOptions}
                value={filter.status ?? 'all'}
                onChange={(value) =>
                  setFilter((prev) => ({
                    ...prev,
                    status: value === 'all' ? undefined : value,
                  }))
                }
                width={130}
              />
              <Select
                size="sm"
                label="فیلتر منبع"
                options={sourceOptions}
                value={filter.source ?? 'all'}
                onChange={(value) =>
                  setFilter((prev) => ({
                    ...prev,
                    source: value === 'all' ? undefined : value,
                  }))
                }
                width={165}
              />
              <div style={{ width: 136 }}>
                <DatePickerInput
                  size="sm"
                  value={filter.from ?? null}
                  onChange={(value) =>
                    setFilter((prev) => ({ ...prev, from: value ?? undefined }))
                  }
                  placeholder="از تاریخ"
                />
              </div>
              <div style={{ width: 136 }}>
                <DatePickerInput
                  size="sm"
                  value={filter.to ?? null}
                  onChange={(value) => setFilter((prev) => ({ ...prev, to: value ?? undefined }))}
                  placeholder="تا تاریخ"
                />
              </div>
              {hasFilters && (
                <AppButton size="sm" variant="ghost" icon="x" onClick={clearFilters}>
                  پاک کردن
                </AppButton>
              )}
              <span className="ms-auto t-12 tx5">مرتب‌سازی: جدیدترین تاریخ تحقق</span>
            </div>

            <CostEntriesTable
              rows={paged}
              total={entries.length}
              page={page}
              pageSize={PAGE_SIZE}
              onPageChange={setPage}
              selection={selection}
              selectedDraftCount={selectedDraftIds.length}
              canPost={canPost && acceptsCosts}
              canDeleteDraft={canCreate && acceptsCosts}
              canReverse={canReverse && acceptsCosts}
              isBusy={isBusy}
              hasFilters={hasFilters}
              acceptsCosts={acceptsCosts}
              canCreate={canCreate}
              canImport={canImport}
              onClearFilters={clearFilters}
              onOpenCreate={() => setCreateOpen(true)}
              onOpenImport={() => setImportOpen(true)}
              onPostSelected={() => void handlePostIds(selectedDraftIds)}
              onPostSingle={(entry) => void handlePostIds([entry.id])}
              onDeleteDraft={(entry) => setDeletingDraft(entry)}
              onCorrectEntry={(entry) => setCorrectingEntry(entry)}
            />
          </Card>
        </>
      )}

      {createOpen && (
        <CreateCostEntryDialog
          projectId={project.id}
          leaves={leaves}
          initialCbsItemId={filter.cbsItemId ?? initialCbsItem}
          canPost={canPost}
          onClose={closeCreateDialog}
        />
      )}

      {importOpen && (
        <CostImportDialog
          projectId={project.id}
          projectCode={project.code}
          sampleLeaf={leaves[0]}
          canPost={canPost}
          onClose={() => setImportOpen(false)}
        />
      )}

      {cutoffOpen && (
        <CostsCutoffDialog
          projectId={project.id}
          currentDate={costsCompleteThrough}
          onClose={() => setCutoffOpen(false)}
        />
      )}

      {correctingEntry && (
        <CorrectCostEntryDialog
          projectId={project.id}
          entry={correctingEntry}
          leaves={leaves}
          onClose={() => setCorrectingEntry(null)}
        />
      )}

      <ConfirmDialog
        isOpen={Boolean(deletingDraft)}
        onCancel={() => setDeletingDraft(null)}
        onConfirm={() => void confirmDeleteDraft()}
        tone="danger"
        title="حذف پیش‌نویس هزینه"
        description={
          deletingDraft
            ? `پیش‌نویس قلم ${deletingDraft.cbsCode} به تاریخ ${formatJalaliDate(deletingDraft.costDate)} حذف می‌شود. این عمل قابل بازگشت نیست.`
            : undefined
        }
        confirmLabel="حذف پیش‌نویس"
        loading={deleteState.isLoading}
      />
    </Content>
  );
}
