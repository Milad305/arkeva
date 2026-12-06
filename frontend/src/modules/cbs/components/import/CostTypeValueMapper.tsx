import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { Select, type SelectOption } from '@/shared/components/ui/Select';
import { COST_TYPE_LABELS, type CostType } from '@/shared/types/tone';
import { toFaDigits } from '@/shared/utils/num';
import type { InspectedColumnDto } from '../../types/draft';

const USE_DEFAULT = '__default__';

export interface CostTypeValueMapperProps {
  column: InspectedColumnDto;
  resolvedCostTypes: Record<string, CostType>;
  costTypeMapping: Record<string, CostType>;
  defaultCostType: CostType | null;
  onChange: (rawValue: string, target: CostType | null) => void;
  onBulkAssignUnknown: (target: CostType) => void;
}

const TARGET_OPTIONS: SelectOption[] = [
  { value: USE_DEFAULT, label: '— استفاده از پیش‌فرض (برای سرگروه‌ها الزامی نیست) —' },
  ...(Object.entries(COST_TYPE_LABELS) as Array<[CostType, string]>).map(([code, label]) => ({
    value: code,
    label,
  })),
];

/**
 * تطبیق مقادیر یکتای ستون «نوع هزینه» فایل اکسل (مثل «عملیات سازه‌ای» یا «تأسیسات (MEP)»)
 * با ۷ نوع هزینهٔ استاندارد پروژه‌یار (cbs.md ۱۰؛ تصمیم 1405/09/13).
 */
export function CostTypeValueMapper({
  column,
  resolvedCostTypes,
  costTypeMapping,
  defaultCostType,
  onChange,
  onBulkAssignUnknown,
}: CostTypeValueMapperProps) {
  const values = column.distinctValues ?? [];
  if (values.length === 0) return null;

  const unknownValues = values.filter((val) => !resolvedCostTypes[val]);
  if (unknownValues.length === 0) return null;

  const unresolvedCount = unknownValues.filter((val) => !costTypeMapping[val]).length;

  return (
    <div className="box col g12" style={{ padding: '12px 14px', background: 'var(--bg-subtle, var(--s0))' }}>
      <div className="row between wrap g8">
        <div className="col g2">
          <span className="t-13 fw6 tx8">تطبیق مقادیر ستون «{column.header}» با انواع هزینهٔ پروژه‌یار</span>
          <span className="t-xs tx5">
            {toFaDigits(unknownValues.length)} مقدار در این ستون با ۷ نوع هزینهٔ استاندارد پروژه‌یار تفاوت دارد. برای هر مقدار، معادل آن را انتخاب کنید (ردیف‌های سرگروه مانند «خلاصه ساختار» نیازی به انتخاب ندارند).
          </span>
        </div>
        {unresolvedCount > 0 && (
          <div className="row wrap g6">
            <AppButton variant="outline" size="xs" onClick={() => onBulkAssignUnknown('subcontract')}>
              تنظیم همه روی «پیمانکار جزء»
            </AppButton>
            <AppButton variant="outline" size="xs" onClick={() => onBulkAssignUnknown('other')}>
              تنظیم همه روی «سایر»
            </AppButton>
          </div>
        )}
      </div>

      {unresolvedCount > 0 && !defaultCostType && (
        <Alert tone="inf" icon="info">
          اگر مقدار هر ردیف برگ را مشخص نکنید (و پیش‌فرض هم خالی باشد)، آن ردیف‌ها در گام بعد خطای نوع هزینه می‌گیرند.
        </Alert>
      )}

      <div className="col g8">
        {values.map((raw) => {
          const autoResolved = resolvedCostTypes[raw];
          const manual = costTypeMapping[raw];
          const current = manual ?? autoResolved ?? USE_DEFAULT;
          const isAuto = !manual && Boolean(autoResolved);
          return (
            <div key={raw} className="row between wrap g10" style={{ padding: '6px 8px', borderRadius: 8, background: 'var(--s1, #fff)' }}>
              <div className="row g8" style={{ minWidth: 200 }}>
                <span className="t-13 fw6 tx8">{raw}</span>
                {isAuto ? (
                  <Badge tone="ok">خودکار</Badge>
                ) : manual ? (
                  <Badge tone="inf">تطبیق‌شده</Badge>
                ) : (
                  <Badge tone="wrn">ناشناخته</Badge>
                )}
              </div>
              <div style={{ minWidth: 260, flex: '0 1 320px' }}>
                <Select
                  value={current}
                  onChange={(val) => onChange(raw, val === USE_DEFAULT ? null : (val as CostType))}
                  options={TARGET_OPTIONS}
                  aria-label={`نوع هزینه معادل ${raw}`}
                />
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
