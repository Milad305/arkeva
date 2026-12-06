import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';

import { ROUTES } from '@/config/routes';
import { Content } from '@/shared/components/layout/AppShell';
import { EmptyState } from '@/shared/components/feedback/EmptyState';
import { SkeletonTable } from '@/shared/components/feedback/Skeleton';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { Card, CardHeader } from '@/shared/components/ui/Card';
import { Icon } from '@/shared/components/ui/Icon';
import { Checkbox } from '@/shared/components/ui/SelectionControls';
import { SegmentedControl } from '@/shared/components/ui/Tabs';
import { TextInput } from '@/shared/components/ui/TextInput';
import { useHasPermission } from '@/shared/hooks/useHasAccess';
import { toFaDigits } from '@/shared/utils/num';
import type { EntityId } from '@/shared/types/api';
import { useProjectContext } from '@/modules/projects/layout/ProjectShell';
import { parseNumber } from '@/modules/plan/services/parseNumber';
import { Money } from '@/modules/cbs/components/Money';
import {
  useApplyAutoMatchLinksMutation,
  useGetDraftLinksQuery,
  usePreviewAutoMatchLinksMutation,
} from '../api/linksApi';
import type {
  AutoMatchApplyLinkInput,
  AutoMatchCbsCandidateDto,
  AutoMatchOptions,
  AutoMatchPreviewDto,
  AutoMatchScope,
  AutoMatchWbsCandidateDto,
} from '../types';
import type { PickerOption } from '../components/auto-match/AutoMatchPicker';
import {
  MatchedPairsTable,
  UnmatchedCbsTable,
  UnmatchedWbsTable,
  type EditableMatchRow,
} from '../components/auto-match/AutoMatchTables';

type ActiveTab = 'matched' | 'unmatched_wbs' | 'unmatched_cbs';

const DEFAULT_OPTIONS: AutoMatchOptions = {
  scope: 'unlinked_only',
  matchExactCode: true,
  matchPrefixedCode: true,
  matchPathAndTitle: true,
  matchUniqueTitle: true,
};

const toDigits = (text: string) =>
  text.replace(/[۰-۹]/g, (ch) => String('۰۱۲۳۴۵۶۷۸۹'.indexOf(ch))).replace(/[^\d]/g, '');

function defaultValueForCbs(cbs: AutoMatchCbsCandidateDto | undefined): { valueText: string; useRemaining: boolean } {
  if (!cbs) return { valueText: '', useRemaining: true };
  if (cbs.pricingMode === 'unit_rate') {
    const qty = cbs.remainingQuantity;
    return {
      valueText: qty && qty > 0 ? toFaDigits(String(qty)).replace('.', '٫') : '',
      useRemaining: true,
    };
  }
  return {
    valueText: cbs.unallocated && BigInt(cbs.unallocated) > 0n ? cbs.unallocated : '',
    useRemaining: true,
  };
}

/**
 * صفحهٔ «اتصال خودکار و تطبیق WBS ↔ CBS» زیر منوی اتصالات (W15).
 * پیشنهادها، بودجه‌ها و اعتبارسنجی V-08 سمت سرور اجرا می‌شوند و کاربر پیش از ثبت
 * می‌تواند موارد را بررسی، فیلتر، جابه‌جا یا دستی تطبیق دهد.
 */
export default function LinksAutoMatchPage() {
  const { project } = useProjectContext();
  const navigate = useNavigate();
  const canViewAmounts = useHasPermission('cbs.view_amounts');

  const draftQuery = useGetDraftLinksQuery(project.id);
  const [runPreview, previewState] = usePreviewAutoMatchLinksMutation();
  const [applyMatches, applyState] = useApplyAutoMatchLinksMutation();

  const [options, setOptions] = useState<AutoMatchOptions>(DEFAULT_OPTIONS);
  const [preview, setPreview] = useState<AutoMatchPreviewDto | null>(null);
  const [rows, setRows] = useState<EditableMatchRow[]>([]);
  const [tab, setTab] = useState<ActiveTab>('matched');
  const [search, setSearch] = useState('');
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const draftRevision = draftQuery.data?.draftRevision;

  const fetchPreview = useCallback(
    async (revision: number, nextOptions: AutoMatchOptions) => {
      setErrorMsg(null);
      try {
        const result = await runPreview({
          projectId: project.id,
          draftRevision: revision,
          options: nextOptions,
        }).unwrap();
        setPreview(result);
        setRows(
          result.matches.map((m) => ({
            key: `${m.wbsItemId}:${m.cbsItemId}`,
            selected: true,
            wbsItemId: m.wbsItemId,
            wbsCode: m.wbsCode,
            wbsTitle: m.wbsTitle,
            wbsPath: m.wbsPath,
            cbsItemId: m.cbsItemId,
            reason: m.reason,
            confidence: m.confidence,
            valueText:
              m.pricingMode === 'unit_rate'
                ? m.quantity != null
                  ? toFaDigits(String(m.quantity)).replace('.', '٫')
                  : ''
                : (m.amount ?? ''),
            useRemaining: true,
          })),
        );
      } catch (err) {
        const msg =
          typeof err === 'object' && err && 'message' in err && typeof err.message === 'string'
            ? err.message
            : 'بارگذاری پیشنهادهای اتصال خودکار ناموفق بود.';
        setErrorMsg(msg);
      }
    },
    [project.id, runPreview],
  );

  useEffect(() => {
    if (draftRevision === undefined) return;
    void fetchPreview(draftRevision, options);
  }, [draftRevision, options, fetchPreview]);

  const cbsById = useMemo(
    () => new Map((preview?.availableCbs ?? []).map((item) => [item.id, item])),
    [preview?.availableCbs],
  );

  const cbsOptions: PickerOption[] = useMemo(
    () =>
      (preview?.availableCbs ?? []).map((c) => ({
        id: c.id,
        code: c.code,
        title: c.title,
        path: c.path,
        meta: c.pricingMode === 'lump_sum' ? 'مقطوع' : (c.unit ?? undefined),
      })),
    [preview?.availableCbs],
  );

  const matchedWbsIds = useMemo(() => new Set(rows.map((r) => r.wbsItemId)), [rows]);
  const matchedCbsIds = useMemo(() => new Set(rows.map((r) => r.cbsItemId)), [rows]);

  const remainingUnmatchedWbs = useMemo(
    () => (preview?.unmatchedWbs ?? []).filter((w) => !matchedWbsIds.has(w.id)),
    [preview?.unmatchedWbs, matchedWbsIds],
  );

  const remainingUnmatchedCbs = useMemo(
    () => (preview?.unmatchedCbs ?? []).filter((c) => !matchedCbsIds.has(c.id)),
    [preview?.unmatchedCbs, matchedCbsIds],
  );

  const unmatchedWbsOptions: PickerOption[] = useMemo(
    () =>
      remainingUnmatchedWbs.map((w) => ({
        id: w.id,
        code: w.code,
        title: w.title,
        path: w.path,
      })),
    [remainingUnmatchedWbs],
  );

  const selectedRows = useMemo(() => rows.filter((r) => r.selected), [rows]);

  function handlePairManual(wbs: AutoMatchWbsCandidateDto, cbsItemId: EntityId) {
    const cbs = cbsById.get(cbsItemId);
    const def = defaultValueForCbs(cbs);
    setRows((prev) => [
      {
        key: `manual:${wbs.id}:${cbsItemId}:${Date.now()}`,
        selected: true,
        wbsItemId: wbs.id,
        wbsCode: wbs.code,
        wbsTitle: wbs.title,
        wbsPath: wbs.path,
        cbsItemId,
        reason: 'manual',
        confidence: 'high',
        valueText: def.valueText,
        useRemaining: def.useRemaining,
      },
      ...prev,
    ]);
  }

  function handlePairFromCbs(cbs: AutoMatchCbsCandidateDto, wbsItemId: EntityId) {
    const wbs = remainingUnmatchedWbs.find((w) => w.id === wbsItemId);
    if (!wbs) return;
    handlePairManual(wbs, cbs.id);
  }

  async function handleApply() {
    if (!preview || selectedRows.length === 0) return;
    setErrorMsg(null);
    const payload: AutoMatchApplyLinkInput[] = selectedRows.map((row) => {
      const cbs = cbsById.get(row.cbsItemId);
      if (row.useRemaining && (!canViewAmounts || !row.valueText.trim())) {
        return { wbsItemId: row.wbsItemId, cbsItemId: row.cbsItemId, useRemaining: true };
      }
      if (cbs?.pricingMode === 'unit_rate') {
        const qty = parseNumber(row.valueText);
        return qty && qty > 0
          ? { wbsItemId: row.wbsItemId, cbsItemId: row.cbsItemId, quantity: qty }
          : { wbsItemId: row.wbsItemId, cbsItemId: row.cbsItemId, useRemaining: true };
      }
      const digits = toDigits(row.valueText);
      return digits && BigInt(digits) > 0n
        ? { wbsItemId: row.wbsItemId, cbsItemId: row.cbsItemId, amount: digits }
        : { wbsItemId: row.wbsItemId, cbsItemId: row.cbsItemId, useRemaining: true };
    });

    try {
      await applyMatches({
        projectId: project.id,
        draftRevision: preview.draftRevision,
        scope: options.scope,
        links: payload,
      }).unwrap();
      navigate(ROUTES.links(project.id));
    } catch (err) {
      const msg =
        typeof err === 'object' && err && 'message' in err && typeof err.message === 'string'
          ? err.message
          : 'ثبت اتصال‌ها انجام نشد. لطفاً مقادیر یا سقف بودجه (V-08) را بررسی کنید.';
      setErrorMsg(msg);
    }
  }

  if (draftQuery.isLoading) {
    return (
      <Content>
        <SkeletonTable rows={8} />
      </Content>
    );
  }

  if (draftQuery.isError || !draftQuery.data) {
    return (
      <Content>
        <EmptyState
          inCard
          icon="server"
          title="نسخهٔ کاری اتصالات بارگذاری نشد"
          description="لطفاً دوباره تلاش کنید."
          actions={
            <AppButton variant="primary" size="sm" icon="refresh-cw" onClick={() => void draftQuery.refetch()}>
              تلاش دوباره
            </AppButton>
          }
        />
      </Content>
    );
  }

  const updateRule = (field: keyof Omit<AutoMatchOptions, 'scope'>, checked: boolean) =>
    setOptions((prev) => ({ ...prev, [field]: checked }));

  return (
    <Content>
      <div className="col g14">
        <div className="row between wrap g12">
          <div className="col g4">
            <Link to={ROUTES.links(project.id)} className="row g4 t-sm tx5" style={{ width: 'fit-content' }}>
              <Icon name="arrow-right" size={14} />
              بازگشت به اتصالات WBS ↔ CBS
            </Link>
            <h1 className="h-t2">اتصال خودکار و تطبیق WBS ↔ CBS</h1>
            <span className="t-12 tx6">
              سرور فعالیت‌های برگ WBS و اقلام برگ CBS را با هم تطبیق می‌دهد؛ پیش از ثبت می‌توانید هر
              ردیف را بررسی، تغییر یا دستی جفت کنید.
            </span>
          </div>
          <div className="row wrap g8">
            <AppButton
              variant="outline"
              size="sm"
              icon="refresh-cw"
              disabled={previewState.isLoading || draftRevision === undefined}
              onClick={() => draftRevision !== undefined && void fetchPreview(draftRevision, options)}
            >
              بازتحلیل خودکار
            </AppButton>
            <AppButton
              variant="primary"
              size="sm"
              icon="check"
              loading={applyState.isLoading}
              disabled={selectedRows.length === 0 || previewState.isLoading}
              onClick={() => void handleApply()}
            >
              ثبت {toFaDigits(selectedRows.length)} اتصال در نسخهٔ کاری
            </AppButton>
          </div>
        </div>

        <Card>
          <CardHeader
            title="تنظیمات تطابق خودکار (سمت سرور)"
            icon="sliders-horizontal"
            subtitle="با تغییر هر گزینه، پیشنهادها دوباره توسط سرور محاسبه می‌شوند"
          />
          <div className="col g12" style={{ padding: '14px 18px' }}>
            <div className="row wrap between g12">
              <div className="col g4">
                <span className="t-12 fw5 tx8">محدودهٔ بررسی</span>
                <SegmentedControl
                  activeKey={options.scope}
                  onChange={(key) => setOptions((prev) => ({ ...prev, scope: key as AutoMatchScope }))}
                  items={[
                    { key: 'unlinked_only', label: 'فقط فعالیت‌ها و اقلام متصل‌نشده' },
                    { key: 'replace_all', label: 'بازسازی کامل همهٔ اتصالات' },
                  ]}
                />
              </div>
              {options.scope === 'replace_all' && (
                <Badge tone="wrn" icon="alert-triangle">
                  همهٔ اتصال‌های قبلی نسخهٔ کاری با فهرست تأییدشده جایگزین می‌شوند
                </Badge>
              )}
            </div>
            <div className="row wrap g16 t-12 tx8">
              <Checkbox
                checked={options.matchExactCode}
                onChange={(e) => updateRule('matchExactCode', e.target.checked)}
                label={
                  <span>
                    تطابق دقیق کد (<span className="mono" dir="ltr">1.1.1.1 ↔ 1.1.1.1</span>)
                  </span>
                }
              />
              <Checkbox
                checked={options.matchPrefixedCode}
                onChange={(e) => updateRule('matchPrefixedCode', e.target.checked)}
                label={
                  <span>
                    تطابق کد با پیشوند CBS (<span className="mono" dir="ltr">CBS-1.1.1.1 ↔ 1.1.1.1</span>)
                  </span>
                }
              />
              <Checkbox
                checked={options.matchPathAndTitle}
                onChange={(e) => updateRule('matchPathAndTitle', e.target.checked)}
                label="تطابق عنوان و مسیر والد"
              />
              <Checkbox
                checked={options.matchUniqueTitle}
                onChange={(e) => updateRule('matchUniqueTitle', e.target.checked)}
                label="تطابق عنوان یکتا"
              />
            </div>
          </div>
        </Card>

        {errorMsg && (
          <Alert tone="err" icon="alert-octagon">
            {errorMsg}
          </Alert>
        )}

        {previewState.isLoading && !preview ? (
          <SkeletonTable rows={8} />
        ) : preview ? (
          <>
            <Card style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(170px, 1fr))' }}>
              <StatCell
                label="اتصال‌های آمادهٔ ثبت"
                value={toFaDigits(selectedRows.length)}
                sub={`از ${toFaDigits(preview.summary.totalLinkableWbs)} فعالیت برگ`}
              />
              <StatCell
                label="فعالیت‌های WBS تطبیق‌نیافته"
                value={toFaDigits(remainingUnmatchedWbs.length)}
                sub="قابل تطبیق دستی در تب دوم"
              />
              <StatCell
                label="اقلام CBS تخصیص‌نیافته"
                value={toFaDigits(remainingUnmatchedCbs.length)}
                sub={`از ${toFaDigits(preview.summary.totalCbsLeaves)} قلم برگ CBS`}
              />
              {canViewAmounts && (
                <StatCell
                  label="BAC پیش‌بینی‌شده (سرور)"
                  value={<Money value={preview.summary.projectedBac} className="stat-v" />}
                  sub={
                    preview.summary.cbsBudgetTotal ? (
                      <>
                        بودجهٔ کل CBS: <Money value={preview.summary.cbsBudgetTotal} short />
                      </>
                    ) : undefined
                  }
                />
              )}
            </Card>

            {preview.checks.length > 0 && (
              <div className="col g8">
                {preview.checks.map((check) => (
                  <Alert
                    key={check.id}
                    tone={check.severity === 'error' ? 'err' : check.severity === 'warning' ? 'wrn' : 'ok'}
                    icon={
                      check.severity === 'error'
                        ? 'alert-octagon'
                        : check.severity === 'warning'
                          ? 'alert-triangle'
                          : 'check-circle-2'
                    }
                  >
                    <span className="row between wrap g8">
                      <span>
                        <strong>{check.title}:</strong> {check.detail}
                      </span>
                      <Badge size="sm" tone={check.severity === 'error' ? 'err' : check.severity === 'warning' ? 'wrn' : 'ok'}>
                        {check.rule}
                      </Badge>
                    </span>
                  </Alert>
                ))}
              </div>
            )}

            <Card overflowVisible>
              <div
                className="row between wrap g10"
                style={{ padding: '12px 16px', borderBottom: '1px solid #F4F4F5' }}
              >
                <SegmentedControl
                  activeKey={tab}
                  onChange={(key) => setTab(key as ActiveTab)}
                  items={[
                    { key: 'matched', label: `تطابق‌ها (${toFaDigits(rows.length)})` },
                    {
                      key: 'unmatched_wbs',
                      label: `فعالیت‌های تطبیق‌نیافته (${toFaDigits(remainingUnmatchedWbs.length)})`,
                    },
                    {
                      key: 'unmatched_cbs',
                      label: `اقلام CBS تخصیص‌نیافته (${toFaDigits(remainingUnmatchedCbs.length)})`,
                    },
                  ]}
                />
                <div style={{ width: 280, maxWidth: '100%' }}>
                  <TextInput
                    size="sm"
                    icon="search"
                    placeholder="جست‌وجو بر اساس کد، عنوان یا مسیر…"
                    value={search}
                    onChange={(e) => setSearch(e.target.value)}
                  />
                </div>
              </div>

              {tab === 'matched' && (
                <MatchedPairsTable
                  rows={rows}
                  cbsById={cbsById}
                  cbsOptions={cbsOptions}
                  search={search}
                  canViewAmounts={canViewAmounts}
                  onToggle={(key) =>
                    setRows((prev) => prev.map((r) => (r.key === key ? { ...r, selected: !r.selected } : r)))
                  }
                  onToggleMany={(keys, selected) => {
                    const set = new Set(keys);
                    setRows((prev) => prev.map((r) => (set.has(r.key) ? { ...r, selected } : r)));
                  }}
                  onChangeCbs={(key, nextCbsId) => {
                    const nextCbs = cbsById.get(nextCbsId);
                    const def = defaultValueForCbs(nextCbs);
                    setRows((prev) =>
                      prev.map((r) =>
                        r.key === key
                          ? {
                              ...r,
                              cbsItemId: nextCbsId,
                              reason: 'manual',
                              valueText: def.valueText,
                              useRemaining: def.useRemaining,
                            }
                          : r,
                      ),
                    );
                  }}
                  onChangeValue={(key, nextValue) =>
                    setRows((prev) =>
                      prev.map((r) => (r.key === key ? { ...r, valueText: nextValue, useRemaining: false } : r)),
                    )
                  }
                  onRemove={(key) => setRows((prev) => prev.filter((r) => r.key !== key))}
                />
              )}

              {tab === 'unmatched_wbs' && (
                <UnmatchedWbsTable
                  items={remainingUnmatchedWbs}
                  cbsOptions={cbsOptions}
                  search={search}
                  onPair={handlePairManual}
                />
              )}

              {tab === 'unmatched_cbs' && (
                <UnmatchedCbsTable
                  items={remainingUnmatchedCbs}
                  wbsOptions={unmatchedWbsOptions}
                  search={search}
                  canViewAmounts={canViewAmounts}
                  onPair={handlePairFromCbs}
                />
              )}
            </Card>
          </>
        ) : null}
      </div>
    </Content>
  );
}

function StatCell({
  label,
  value,
  sub,
}: {
  label: string;
  value: React.ReactNode;
  sub?: React.ReactNode;
}) {
  return (
    <div className="col g4" style={{ padding: '14px 18px', borderInlineEnd: '1px solid #F4F4F5' }}>
      <span className="t-sm tx5">{label}</span>
      <span className="stat-v">{value}</span>
      {sub && <span className="t-xs tx5">{sub}</span>}
    </div>
  );
}
