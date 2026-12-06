import { useMemo, useState } from 'react';

import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { Card, CardBody, CardHeader } from '@/shared/components/ui/Card';
import { DataTable, type Column } from '@/shared/components/ui/DataTable';
import { Icon } from '@/shared/components/ui/Icon';
import { Stat, StatStrip } from '@/shared/components/ui/KpiCard';
import { Checkbox } from '@/shared/components/ui/SelectionControls';
import { SegmentedControl } from '@/shared/components/ui/Tabs';
import { COST_TYPE_LABELS } from '@/shared/types/tone';
import { formatQuantity, toFaDigits } from '@/shared/utils/num';
import { Money } from '../Money';
import type { CbsImportLinkRowDto, CbsImportPreviewDto, CbsImportRowDto, ImportHealthCheckDto } from '../../types/draft';

export interface CbsImportStep3Props {
  preview: CbsImportPreviewDto;
  confirmLoading: boolean;
  error: string | null;
  onBack: () => void;
  onConfirm: () => void;
}

const CHECK_TONE: Record<ImportHealthCheckDto['severity'], 'ok' | 'wrn' | 'err'> = {
  ok: 'ok',
  warning: 'wrn',
  error: 'err',
};

const CHECK_ICON: Record<ImportHealthCheckDto['severity'], 'check-circle-2' | 'alert-triangle' | 'alert-octagon'> = {
  ok: 'check-circle-2',
  warning: 'alert-triangle',
  error: 'alert-octagon',
};

const CBS_PREVIEW_COLUMNS: Array<Column<CbsImportRowDto>> = [
  {
    key: 'row',
    header: 'ردیف',
    width: 62,
    render: (row) => (row.autoCreated ? <Badge tone="inf">خودکار</Badge> : <span className="t-12 tx5">{toFaDigits(row.row)}</span>),
  },
  {
    key: 'code',
    header: 'کد (درختی)',
    minWidth: 135,
    render: (row) => (
      <span className="mono t-12" dir="ltr" style={{ paddingInlineStart: Math.max(0, row.depth - 1) * 14, display: 'inline-block' }}>
        {row.code || '—'}
      </span>
    ),
  },
  {
    key: 'title',
    header: 'عنوان',
    minWidth: 190,
    render: (row) => (
      <span className={row.isGroup ? 't-12 fw6' : 't-12'} style={{ paddingInlineStart: Math.max(0, row.depth - 1) * 12, display: 'inline-block' }}>
        {row.title || '—'}
      </span>
    ),
  },
  {
    key: 'type',
    header: 'نوع هزینه',
    minWidth: 115,
    render: (row) => <span className="t-12">{row.costType ? COST_TYPE_LABELS[row.costType] : '—'}</span>,
  },
  {
    key: 'estimate',
    header: 'برآورد',
    minWidth: 110,
    render: (row) => (
      <span className="t-12">
        {row.isGroup ? 'سرگروه' : row.pricing === 'lump_sum' ? 'مقطوع' : formatQuantity(row.qty, row.unit)}
      </span>
    ),
  },
  {
    key: 'budget',
    header: 'بودجه (سرور)',
    minWidth: 115,
    render: (row) => (row.budget ? <Money value={row.budget} short /> : <span className="tx5">—</span>),
  },
  {
    key: 'status',
    header: 'وضعیت و کنترل‌ها',
    minWidth: 220,
    render: (row) => {
      if (row.errors.length > 0) return <span className="t-12 tx-err">{row.errors.join(' ')}</span>;
      if (row.warnings.length > 0) return <span className="t-12 tx-wrn">{row.warnings.join(' ')}</span>;
      return <span className="t-12 tx-ok">سالم و آماده</span>;
    },
  },
];

const LINK_PREVIEW_COLUMNS: Array<Column<CbsImportLinkRowDto>> = [
  {
    key: 'row',
    header: 'ردیف / منبع',
    width: 105,
    render: (row) => (
      <span className="col g2">
        <span className="t-12 tx5">ردیف {toFaDigits(row.row)}</span>
        <span className="t-xs tx5">{row.source === 'cbs_sheet' ? 'برگهٔ CBS' : 'برگهٔ اتصالات'}</span>
      </span>
    ),
  },
  {
    key: 'wbs',
    header: 'فعالیت WBS',
    minWidth: 180,
    render: (row) => (
      <span className="col g2">
        <span className="mono t-xs tx5" dir="ltr">
          {row.wbsCode || '—'}
        </span>
        <span className="t-12">{row.wbsTitle ?? 'یافت نشد'}</span>
      </span>
    ),
  },
  {
    key: 'cbs',
    header: 'قلم CBS',
    minWidth: 180,
    render: (row) => (
      <span className="col g2">
        <span className="mono t-xs tx5" dir="ltr">
          {row.cbsCode || '—'}
        </span>
        <span className="t-12">{row.cbsTitle ?? 'یافت نشد'}</span>
      </span>
    ),
  },
  {
    key: 'value',
    header: 'مقدار / مبلغ اتصال',
    minWidth: 120,
    render: (row) => (row.amount ? <Money value={row.amount} short /> : <span className="t-12">{formatQuantity(row.quantity, null)}</span>),
  },
  {
    key: 'subBudget',
    header: 'زیربودجه (سرور)',
    minWidth: 115,
    render: (row) => (row.subBudget ? <Money value={row.subBudget} short /> : <span className="tx5">—</span>),
  },
  {
    key: 'status',
    header: 'وضعیت',
    minWidth: 210,
    render: (row) => {
      if (row.errors.length > 0) return <span className="t-12 tx-err">{row.errors.join(' ')}</span>;
      if (row.warnings.length > 0) return <span className="t-12 tx-wrn">{row.warnings.join(' ')}</span>;
      return <span className="t-12 tx-ok">آماده</span>;
    },
  },
];

export function CbsImportStep3({ preview, confirmLoading, error, onBack, onConfirm }: CbsImportStep3Props) {
  const [tab, setTab] = useState<'cbs' | 'links'>('cbs');
  const [onlyIssues, setOnlyIssues] = useState(false);

  const visibleCbsRows = useMemo(
    () => (onlyIssues ? preview.rows.filter((r) => r.errors.length > 0 || r.warnings.length > 0) : preview.rows),
    [preview.rows, onlyIssues],
  );
  const visibleLinkRows = useMemo(
    () => (onlyIssues ? preview.links.filter((r) => r.errors.length > 0 || r.warnings.length > 0) : preview.links),
    [preview.links, onlyIssues],
  );

  return (
    <div className="col g16">
      <Card>
        <CardHeader
          title="۳. نتیجهٔ کنترل سلامت CBS و پیش‌نمایش نهایی"
          subtitle={`برگهٔ «${preview.sheetName}»${preview.linkSheetName ? ` + برگهٔ اتصالات «${preview.linkSheetName}»` : ''} · ورود به‌صورت «همه یا هیچ» انجام می‌شود.`}
          action={
            preview.errorCount > 0 ? (
              <Badge tone="err">{toFaDigits(preview.errorCount)} خطای مسدودکننده</Badge>
            ) : (
              <Badge tone="ok">بدون خطای مسدودکننده — آمادهٔ ثبت</Badge>
            )
          }
        />
        <CardBody className="col g14">
          <StatStrip>
            <Stat label="کل اقلام CBS" value={toFaDigits(preview.itemCount)} />
            <Stat label="اقلام برگ قیمت‌دار" value={toFaDigits(preview.leafCount)} />
            <Stat label="سرگروه‌ها" value={toFaDigits(preview.groupCount)} />
            <Stat label="اتصالات WBS ↔ CBS" value={toFaDigits(preview.linkCount)} />
            <Stat label="بودجهٔ کل (محاسبهٔ سرور)" value={preview.budgetTotal !== null ? <Money value={preview.budgetTotal} short /> : '—'} />
            <Stat
              label="جمع زیربودجهٔ اتصالات (BAC)"
              value={preview.linkedBudgetTotal !== null ? <Money value={preview.linkedBudgetTotal} short /> : '—'}
            />
          </StatStrip>

          <div className="col g8">
            <span className="t-13 fw6 tx8">چک‌لیست کنترل‌های سلامت ساختار و بودجه</span>
            <div className="col g8">
              {preview.checks.map((check) => (
                <div
                  key={check.id}
                  className="box row between wrap g10"
                  style={{
                    padding: '10px 12px',
                    borderColor:
                      check.severity === 'error'
                        ? 'var(--err-300, #fca5a5)'
                        : check.severity === 'warning'
                          ? 'var(--wrn-300, #fcd34d)'
                          : undefined,
                  }}
                >
                  <div className="row g10" style={{ alignItems: 'flex-start', minWidth: 0, flex: 1 }}>
                    <Icon
                      name={CHECK_ICON[check.severity]}
                      size={16}
                      className={check.severity === 'error' ? 'tx-err' : check.severity === 'warning' ? 'tx-wrn' : 'tx-ok'}
                    />
                    <div className="col g2" style={{ minWidth: 0 }}>
                      <span className="t-13 fw6">{check.title}</span>
                      <span className="t-12 tx6">{check.detail}</span>
                    </div>
                  </div>
                  <Badge tone={CHECK_TONE[check.severity]}>{check.rule}</Badge>
                </div>
              ))}
            </div>
          </div>
        </CardBody>
      </Card>

      <Card>
        <CardHeader
          title="پیش‌نمایش جزئیات ردیف‌ها"
          action={
            <div className="row wrap g12" style={{ alignItems: 'center' }}>
              <Checkbox checked={onlyIssues} onChange={(e) => setOnlyIssues(e.target.checked)} label="فقط ردیف‌های دارای خطا یا هشدار" />
              <SegmentedControl
                activeKey={tab}
                onChange={(val) => setTab(val as 'cbs' | 'links')}
                items={[
                  { key: 'cbs', label: `اقلام CBS (${toFaDigits(preview.rows.length)})` },
                  { key: 'links', label: `اتصالات WBS (${toFaDigits(preview.links.length)})` },
                ]}
              />
            </div>
          }
        />
        <CardBody>
          {tab === 'cbs' ? (
            <div className="box" style={{ padding: 0, maxHeight: 420, overflow: 'auto' }}>
              <DataTable
                rows={visibleCbsRows}
                columns={CBS_PREVIEW_COLUMNS}
                getRowId={(r) => `${r.autoCreated ? 'auto' : r.row}-${r.code}`}
                minWidth={920}
                caption="پیش‌نمایش اقلام CBS"
                empty={onlyIssues ? 'هیچ ردیف خطادار یا هشدارداری وجود ندارد.' : 'ردیفی برای نمایش نیست.'}
              />
            </div>
          ) : (
            <div className="box" style={{ padding: 0, maxHeight: 420, overflow: 'auto' }}>
              <DataTable
                rows={visibleLinkRows}
                columns={LINK_PREVIEW_COLUMNS}
                getRowId={(r) => `${r.source}-${r.row}-${r.wbsCode}-${r.cbsCode}`}
                minWidth={860}
                caption="پیش‌نمایش اتصالات WBS–CBS"
                empty={
                  preview.links.length === 0
                    ? 'هیچ اتصالی در این فایل انتخاب یا شناسایی نشده است.'
                    : 'هیچ اتصال خطادار یا هشدارداری وجود ندارد.'
                }
              />
            </div>
          )}
        </CardBody>
      </Card>

      {error && (
        <Alert tone="err" icon="alert-octagon">
          {error}
        </Alert>
      )}

      <div className="row between wrap g8">
        <AppButton variant="outline" icon="arrow-right" onClick={onBack} disabled={confirmLoading}>
          بازگشت و اصلاح تطبیق ستون‌ها
        </AppButton>
        <AppButton
          variant="primary"
          icon="check"
          disabled={preview.errorCount > 0}
          loading={confirmLoading}
          onClick={onConfirm}
        >
          {preview.linkCount > 0
            ? `ثبت ${toFaDigits(preview.itemCount)} قلم و ${toFaDigits(preview.linkCount)} اتصال در نسخهٔ کاری`
            : `ثبت ${toFaDigits(preview.itemCount)} قلم در نسخهٔ کاری`}
        </AppButton>
      </div>
    </div>
  );
}
