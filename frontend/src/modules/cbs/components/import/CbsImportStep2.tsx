import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { Card, CardBody, CardHeader } from '@/shared/components/ui/Card';
import { DataTable, type Column } from '@/shared/components/ui/DataTable';
import { Select, type SelectOption } from '@/shared/components/ui/Select';
import { SegmentedControl } from '@/shared/components/ui/Tabs';
import { COST_TYPE_LABELS, type CostType } from '@/shared/types/tone';
import { toFaDigits } from '@/shared/utils/num';
import { CostTypeValueMapper } from './CostTypeValueMapper';
import type {
  CbsColumnMapping,
  CbsFieldKey,
  InspectedSheetDto,
  LinkColumnMapping,
  LinkFieldKey,
  MissingParentPolicy,
} from '../../types/draft';

interface FieldDescriptor<K extends string> {
  key: K;
  label: string;
  hint: string;
  required?: boolean;
  group: 'core' | 'pricing' | 'link';
}

const CBS_FIELDS: Array<FieldDescriptor<CbsFieldKey>> = [
  { key: 'code', label: 'کد قلم CBS', hint: 'سلسله‌مراتب (مثل C.1.1) از روی کد یا کد والد ساخته می‌شود.', required: true, group: 'core' },
  { key: 'title', label: 'عنوان / شرح قلم', hint: 'نام نمایشی سرگروه یا قلم هزینه.', required: true, group: 'core' },
  { key: 'parentCode', label: 'کد والد (اختیاری)', hint: 'در صورت نبود، از پیشوند کد (C.1.1 ← C.1) تشخیص داده می‌شود.', group: 'core' },
  { key: 'costType', label: 'نوع هزینه', hint: 'مصالح، نیروی انسانی، ماشین‌آلات، حمل، پیمانکار جزء، بالاسری، سایر.', group: 'core' },
  { key: 'pricing', label: 'شیوهٔ قیمت', hint: '«نرخ واحد» یا «مقطوع» (اگر خالی باشد خودکار استنباط می‌شود).', group: 'pricing' },
  { key: 'unit', label: 'واحد اندازه‌گیری', hint: 'برای اقلام نرخ واحد الزامی است (مثل مترمکعب، تن، عدد).', group: 'pricing' },
  { key: 'qty', label: 'مقدار برآوردی', hint: 'عدد بزرگ‌تر از صفر با حداکثر ۴ رقم اعشار.', group: 'pricing' },
  { key: 'rate', label: 'نرخ واحد (ریال)', hint: 'عدد صحیح مثبت به ریال.', group: 'pricing' },
  { key: 'lump', label: 'مبلغ مقطوع (ریال)', hint: 'برای اقلام مقطوع به ریال.', group: 'pricing' },
  { key: 'fileBudget', label: 'مبلغ کل فایل (کنترلی)', hint: 'صرفاً با بودجهٔ محاسبه‌شدهٔ سرور مقایسه و اختلافش هشدار داده می‌شود.', group: 'pricing' },
  { key: 'supplier', label: 'توضیح یا تأمین‌کننده', hint: 'یادداشت اختیاری روی قلم.', group: 'core' },
  { key: 'wbsCode', label: 'کد WBS متصل (اختیاری)', hint: 'برای اتصال مستقیم این قلم CBS به یک فعالیت برگ WBS.', group: 'link' },
  { key: 'linkQty', label: 'مقدار اتصال WBS', hint: 'اگر خالی و تک‌اتصاله باشد، کل مقدار برآوردی تخصیص می‌یابد.', group: 'link' },
  { key: 'linkAmount', label: 'مبلغ اتصال WBS (ریال)', hint: 'برای قلم مقطوع؛ اگر خالی و تک‌اتصاله باشد، کل مبلغ مقطوع تخصیص می‌یابد.', group: 'link' },
];

const LINK_FIELDS: Array<FieldDescriptor<LinkFieldKey>> = [
  { key: 'wbsCode', label: 'کد WBS فعالیت', hint: 'باید کد یک فعالیت برگ و غیرنقطه‌عطف در پروژه باشد.', required: true, group: 'link' },
  { key: 'cbsCode', label: 'کد قلم CBS', hint: 'می‌تواند به اقلام همین فایل یا اقلام موجود نسخهٔ کاری اشاره کند.', required: true, group: 'link' },
  { key: 'qty', label: 'مقدار تخصیص (نرخ واحد)', hint: 'برای اقلام نرخ واحد؛ خالی برای قلم تک‌اتصاله یعنی کل برآورد.', group: 'link' },
  { key: 'amount', label: 'مبلغ تخصیص (مقطوع · ریال)', hint: 'برای اقلام مقطوع به ریال.', group: 'link' },
];

const UNMAPPED = '__none__';

export interface CbsImportStep2Props {
  cbsSheet: InspectedSheetDto;
  mapping: CbsColumnMapping;
  defaultCostType: CostType | null;
  costTypeMapping: Record<string, CostType>;
  missingParentPolicy: MissingParentPolicy;
  includeLinks: boolean;
  linkSheet: InspectedSheetDto | null;
  linkHeaderRow: number;
  linkMapping: LinkColumnMapping;
  previewLoading: boolean;
  error: string | null;
  onMappingChange: (key: CbsFieldKey, colIndex: number | null) => void;
  onResetAutoMapping: () => void;
  onDefaultCostTypeChange: (value: CostType | null) => void;
  onCostTypeValueMapChange: (rawValue: string, target: CostType | null) => void;
  onBulkAssignUnknownCostTypes: (target: CostType) => void;
  onMissingParentPolicyChange: (policy: MissingParentPolicy) => void;
  onLinkHeaderRowChange: (rowNumber: number) => void;
  onLinkMappingChange: (key: LinkFieldKey, colIndex: number | null) => void;
  onBack: () => void;
  onNext: () => void;
}

export function CbsImportStep2({
  cbsSheet,
  mapping,
  defaultCostType,
  costTypeMapping,
  missingParentPolicy,
  includeLinks,
  linkSheet,
  linkHeaderRow,
  linkMapping,
  previewLoading,
  error,
  onMappingChange,
  onResetAutoMapping,
  onDefaultCostTypeChange,
  onCostTypeValueMapChange,
  onBulkAssignUnknownCostTypes,
  onMissingParentPolicyChange,
  onLinkHeaderRowChange,
  onLinkMappingChange,
  onBack,
  onNext,
}: CbsImportStep2Props) {
  const mappedCostTypeCol =
    mapping.costType != null ? cbsSheet.columns.find((col) => col.index === mapping.costType) ?? null : null;
  const cbsColOptions: SelectOption[] = [
    { value: UNMAPPED, label: '— تطبیق‌نشده (نادیده بگیر) —' },
    ...cbsSheet.columns.map((col) => ({
      value: String(col.index),
      label: `ستون ${col.letter} · ${col.header}`,
    })),
  ];

  const visibleCbsFields = includeLinks ? CBS_FIELDS : CBS_FIELDS.filter((f) => f.group !== 'link');
  const missingRequiredCbs = mapping.code == null || mapping.title == null;
  const missingRequiredLinks = linkSheet != null && (linkMapping.wbsCode == null || linkMapping.cbsCode == null);

  const cbsColumns: Array<Column<FieldDescriptor<CbsFieldKey>>> = [
    {
      key: 'field',
      header: 'فیلد پروژه‌یار',
      minWidth: 210,
      render: (field) => (
        <div className="col g2">
          <span className="t-13 fw6">
            {field.label}
            {field.required && <span className="tx-err"> *</span>}
          </span>
          <span className="t-xs tx5">{field.hint}</span>
        </div>
      ),
    },
    {
      key: 'source',
      header: 'ستون متناظر در فایل اکسل',
      minWidth: 240,
      render: (field) => {
        const current = mapping[field.key];
        return (
          <Select
            value={current == null ? UNMAPPED : String(current)}
            onChange={(val) => onMappingChange(field.key, val === UNMAPPED ? null : Number(val))}
            options={cbsColOptions}
            aria-label={`ستون فایل برای ${field.label}`}
          />
        );
      },
    },
    {
      key: 'samples',
      header: 'نمونهٔ مقادیر در فایل',
      minWidth: 210,
      render: (field) => {
        const idx = mapping[field.key];
        const col = idx != null ? cbsSheet.columns.find((c) => c.index === idx) : null;
        if (!col) return <span className="t-12 tx5">—</span>;
        return col.samples.length > 0 ? (
          <span className="t-12 tx7">{col.samples.join(' ، ')}</span>
        ) : (
          <span className="t-12 tx5">خالی در ردیف‌های نخست</span>
        );
      },
    },
    {
      key: 'status',
      header: 'وضعیت',
      width: 110,
      render: (field) => {
        const idx = mapping[field.key];
        const suggested = cbsSheet.suggestedCbsMapping[field.key];
        if (idx == null) return <Badge tone={field.required ? 'err' : 'neu'}>{field.required ? 'الزامی' : 'اختیاری'}</Badge>;
        return <Badge tone={idx === suggested ? 'ok' : 'inf'}>{idx === suggested ? 'خودکار' : 'دستی'}</Badge>;
      },
    },
  ];

  const costTypeOptions: SelectOption[] = [
    { value: '', label: 'بدون پیش‌فرض (ردیف بدون نوع هزینه خطا بگیرد)' },
    ...(Object.entries(COST_TYPE_LABELS) as Array<[CostType, string]>).map(([code, label]) => ({
      value: code,
      label: `پیش‌فرض: ${label}`,
    })),
  ];

  const linkColOptions: SelectOption[] = [
    { value: UNMAPPED, label: '— تطبیق‌نشده —' },
    ...(linkSheet?.columns ?? []).map((col) => ({
      value: String(col.index),
      label: `ستون ${col.letter} · ${col.header}`,
    })),
  ];

  const linkColumns: Array<Column<FieldDescriptor<LinkFieldKey>>> = [
    {
      key: 'field',
      header: 'فیلد اتصال WBS–CBS',
      minWidth: 200,
      render: (field) => (
        <div className="col g2">
          <span className="t-13 fw6">
            {field.label}
            {field.required && <span className="tx-err"> *</span>}
          </span>
          <span className="t-xs tx5">{field.hint}</span>
        </div>
      ),
    },
    {
      key: 'source',
      header: 'ستون متناظر در برگهٔ اتصالات',
      minWidth: 230,
      render: (field) => {
        const current = linkMapping[field.key];
        return (
          <Select
            value={current == null ? UNMAPPED : String(current)}
            onChange={(val) => onLinkMappingChange(field.key, val === UNMAPPED ? null : Number(val))}
            options={linkColOptions}
            aria-label={`ستون فایل اتصالات برای ${field.label}`}
          />
        );
      },
    },
    {
      key: 'samples',
      header: 'نمونهٔ مقادیر',
      minWidth: 200,
      render: (field) => {
        const idx = linkMapping[field.key];
        const col = idx != null ? linkSheet?.columns.find((c) => c.index === idx) : null;
        return col && col.samples.length > 0 ? <span className="t-12 tx7">{col.samples.join(' ، ')}</span> : <span className="t-12 tx5">—</span>;
      },
    },
  ];

  return (
    <div className="col g16">
      <Card>
        <CardHeader
          title={`۲. تطبیق ستون‌های برگهٔ «${cbsSheet.name}»`}
          subtitle="ستون‌های فایل اکسل خود را با فیلدهای استاندارد پروژه‌یار تطبیق دهید. بودجهٔ هر برگ همیشه سمت سرور محاسبه می‌شود."
          action={
            <AppButton variant="ghost" size="sm" icon="refresh-cw" onClick={onResetAutoMapping}>
              بازنشانی به تشخیص خودکار
            </AppButton>
          }
        />
        <CardBody className="col g14">
          <div className="box" style={{ padding: 0, overflow: 'auto' }}>
            <DataTable
              rows={visibleCbsFields}
              columns={cbsColumns}
              getRowId={(f) => f.key}
              minWidth={760}
              caption="جدول تطبیق ستون‌های CBS"
            />
          </div>

          <div className="g2 g12" style={{ paddingTop: 4 }}>
            <div className="col g6">
              <span className="t-12 fw6 tx7">برخورد با سرگروه میانی غایب (مثل C.1.1 بدون C.1)</span>
              <SegmentedControl
                activeKey={missingParentPolicy}
                onChange={(val) => onMissingParentPolicyChange(val as MissingParentPolicy)}
                items={[
                  { key: 'auto_create', label: 'ساخت خودکار سرگروه میانی' },
                  { key: 'error', label: 'توقف با خطای مسدودکننده' },
                ]}
              />
              <span className="t-xs tx5">در حالت خودکار، سرگروه‌های میانی ساخته‌شده در گام بعد با نشان هشدار شفاف نمایش داده می‌شوند.</span>
            </div>
            <div className="col g6">
              <span className="t-12 fw6 tx7">نوع هزینهٔ پیش‌فرض (برای ردیف‌های خالی یا تطبیق‌نشده)</span>
              <Select
                value={defaultCostType ?? ''}
                onChange={(val) => onDefaultCostTypeChange((val || null) as CostType | null)}
                options={costTypeOptions}
                aria-label="نوع هزینه پیش‌فرض"
              />
              <span className="t-xs tx5">برای ردیف‌های برگ بدون نوع هزینه یا با مقدار ناشناخته به‌کار می‌رود (در ویرایش CBS قابل تغییر است).</span>
            </div>
          </div>

          {mappedCostTypeCol && (
            <CostTypeValueMapper
              column={mappedCostTypeCol}
              resolvedCostTypes={cbsSheet.resolvedCostTypes ?? {}}
              costTypeMapping={costTypeMapping}
              defaultCostType={defaultCostType}
              onChange={onCostTypeValueMapChange}
              onBulkAssignUnknown={onBulkAssignUnknownCostTypes}
            />
          )}
        </CardBody>
      </Card>

      {includeLinks && linkSheet && (
        <Card>
          <CardHeader
            title={`تطبیق ستون‌های برگهٔ اتصالات «${linkSheet.name}»`}
            subtitle="اتصالات شناسایی‌شده در این برگه هم‌زمان با اقلام CBS در یک ذخیرهٔ یکپارچه ثبت می‌شوند."
            action={
              <div style={{ minWidth: 220 }}>
                <Select
                  value={String(linkHeaderRow)}
                  onChange={(val) => onLinkHeaderRowChange(Number(val))}
                  options={linkSheet.headerCandidates.map((c) => ({
                    value: String(c.rowNumber),
                    label: `سرستون: ردیف ${toFaDigits(c.rowNumber)}`,
                  }))}
                  aria-label="ردیف سرستون برگهٔ اتصالات"
                />
              </div>
            }
          />
          <CardBody>
            <div className="box" style={{ padding: 0, overflow: 'auto' }}>
              <DataTable
                rows={LINK_FIELDS}
                columns={linkColumns}
                getRowId={(f) => f.key}
                minWidth={680}
                caption="جدول تطبیق ستون‌های اتصالات WBS–CBS"
              />
            </div>
          </CardBody>
        </Card>
      )}

      {error && (
        <Alert tone="err" icon="alert-octagon">
          {error}
        </Alert>
      )}

      <div className="row between g8">
        <AppButton variant="outline" icon="arrow-right" onClick={onBack} disabled={previewLoading}>
          بازگشت به انتخاب برگه
        </AppButton>
        <AppButton
          variant="primary"
          icon="shield-check"
          loading={previewLoading}
          disabled={missingRequiredCbs || missingRequiredLinks}
          onClick={onNext}
        >
          مرحلهٔ بعد: پیش‌نمایش و کنترل سلامت CBS
        </AppButton>
      </div>
    </div>
  );
}
