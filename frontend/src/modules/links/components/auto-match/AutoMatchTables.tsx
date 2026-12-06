import { useMemo, useState } from 'react';

import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { CostTypeTag } from '@/shared/components/ui/CostTypeTag';
import { MoneyInput } from '@/shared/components/ui/MoneyInput';
import { TextInput } from '@/shared/components/ui/TextInput';
import { formatQuantity, toFaDigits } from '@/shared/utils/num';
import type { EntityId, RialAmount } from '@/shared/types/api';
import { Money } from '@/modules/cbs/components/Money';
import type {
  AutoMatchCbsCandidateDto,
  AutoMatchReason,
  AutoMatchWbsCandidateDto,
} from '../../types';
import { AutoMatchPicker, type PickerOption } from './AutoMatchPicker';

export interface EditableMatchRow {
  key: string;
  selected: boolean;
  wbsItemId: EntityId;
  wbsCode: string;
  wbsTitle: string;
  wbsPath: string;
  cbsItemId: EntityId;
  reason: AutoMatchReason | 'manual';
  confidence: 'high' | 'medium';
  /** متن مقدار برای `unit_rate` یا رشتهٔ عددی ریال برای `lump_sum`. */
  valueText: string;
  /** اگر کاربر مقدار را تغییر نداده و دسترسی مبلغ ندارد، سرور مانده را می‌گذارد. */
  useRemaining: boolean;
}

const PAGE_SIZE = 50;

const REASON_META: Record<
  AutoMatchReason | 'manual',
  { label: string; tone: 'ok' | 'pri' | 'wrn' | 'neu' }
> = {
  exact_code: { label: 'تطابق دقیق کد', tone: 'ok' },
  prefixed_code: { label: 'کد با پیشوند CBS', tone: 'ok' },
  path_and_title: { label: 'مسیر و عنوان', tone: 'pri' },
  unique_title: { label: 'عنوان یکتا', tone: 'wrn' },
  manual: { label: 'تطبیق دستی', tone: 'neu' },
};

const norm = (s: string) => s.trim().toLowerCase().replace(/ي/g, 'ی').replace(/ك/g, 'ک');

function Pager({
  page,
  totalPages,
  totalItems,
  onChange,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
  onChange: (next: number) => void;
}) {
  if (totalPages <= 1) return null;
  const start = page * PAGE_SIZE + 1;
  const end = Math.min(totalItems, (page + 1) * PAGE_SIZE);
  return (
    <div
      className="row between wrap g8"
      style={{ padding: '10px 16px', borderTop: '1px solid #F4F4F5', background: '#FAFAFA' }}
    >
      <span className="t-xs tx5">
        نمایش {toFaDigits(start)} تا {toFaDigits(end)} از {toFaDigits(totalItems)} ردیف
      </span>
      <span className="row g6">
        <AppButton
          size="xs"
          variant="outline"
          disabled={page === 0}
          onClick={() => onChange(page - 1)}
        >
          قبلی
        </AppButton>
        <span className="t-xs tx7">
          صفحه {toFaDigits(page + 1)} از {toFaDigits(totalPages)}
        </span>
        <AppButton
          size="xs"
          variant="outline"
          disabled={page >= totalPages - 1}
          onClick={() => onChange(page + 1)}
        >
          بعدی
        </AppButton>
      </span>
    </div>
  );
}

export function MatchedPairsTable({
  rows,
  cbsById,
  cbsOptions,
  search,
  canViewAmounts,
  onToggle,
  onToggleMany,
  onChangeCbs,
  onChangeValue,
  onRemove,
}: {
  rows: EditableMatchRow[];
  cbsById: ReadonlyMap<EntityId, AutoMatchCbsCandidateDto>;
  cbsOptions: PickerOption[];
  search: string;
  canViewAmounts: boolean;
  onToggle: (key: string) => void;
  onToggleMany: (keys: string[], selected: boolean) => void;
  onChangeCbs: (key: string, nextCbsId: EntityId) => void;
  onChangeValue: (key: string, nextValue: string) => void;
  onRemove: (key: string) => void;
}) {
  const [page, setPage] = useState(0);

  const filtered = useMemo(() => {
    const term = norm(search);
    if (!term) return rows;
    return rows.filter((row) => {
      const cbs = cbsById.get(row.cbsItemId);
      return (
        norm(row.wbsTitle).includes(term) ||
        row.wbsCode.toLowerCase().includes(term) ||
        norm(row.wbsPath).includes(term) ||
        (cbs && (norm(cbs.title).includes(term) || cbs.code.toLowerCase().includes(term)))
      );
    });
  }, [rows, cbsById, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);
  const allFilteredSelected = filtered.length > 0 && filtered.every((r) => r.selected);

  if (filtered.length === 0) {
    return (
      <div className="t-13 tx6" style={{ padding: '24px 18px', textAlign: 'center' }}>
        {rows.length === 0
          ? 'هنوز هیچ اتصالی در فهرست نیست. از تب «فعالیت‌های تطبیق‌نیافته» می‌توانید دستی تطبیق دهید.'
          : 'ردیفی با این عبارت جست‌وجو پیدا نشد.'}
      </div>
    );
  }

  return (
    <>
      <div className="row between wrap g8" style={{ padding: '8px 16px', background: '#F8FAFD', borderBottom: '1px solid #F4F4F5' }}>
        <span className="t-xs tx6">
          {toFaDigits(filtered.filter((r) => r.selected).length)} از {toFaDigits(filtered.length)} ردیف
          انتخاب شده است
        </span>
        <span className="row g6">
          <AppButton
            size="xs"
            variant="ghost"
            onClick={() => onToggleMany(filtered.map((r) => r.key), !allFilteredSelected)}
          >
            {allFilteredSelected ? 'لغو انتخاب همهٔ این فهرست' : 'انتخاب همهٔ این فهرست'}
          </AppButton>
        </span>
      </div>
      <div style={{ overflowX: 'auto' }}>
        <table className="tbl" style={{ minWidth: 940 }}>
          <thead>
            <tr>
              <th style={{ width: 42 }}>ثبت</th>
              <th>فعالیت WBS</th>
              <th style={{ width: 132 }}>نوع تطابق</th>
              <th style={{ width: 300 }}>قلم CBS متناظر (قابل تغییر)</th>
              <th style={{ width: 190 }}>مقدار / مبلغ تخصیص</th>
              <th style={{ width: 48 }} />
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row) => {
              const cbs = cbsById.get(row.cbsItemId);
              const meta = REASON_META[row.reason];
              const isLump = cbs?.pricingMode === 'lump_sum';
              return (
                <tr key={row.key} style={{ opacity: row.selected ? 1 : 0.55 }}>
                  <td>
                    <input
                      type="checkbox"
                      aria-label={`انتخاب اتصال ${row.wbsCode}`}
                      checked={row.selected}
                      onChange={() => onToggle(row.key)}
                    />
                  </td>
                  <td>
                    <div className="col g2">
                      <span className="row g6">
                        <span className="mono t-xs tx5" dir="ltr">
                          {row.wbsCode}
                        </span>
                        <span className="t-12 fw5 tx9">{row.wbsTitle}</span>
                      </span>
                      {row.wbsPath && <span className="t-xs tx5">{row.wbsPath}</span>}
                    </div>
                  </td>
                  <td>
                    <Badge size="sm" tone={meta.tone}>
                      {meta.label}
                    </Badge>
                  </td>
                  <td>
                    <div className="col g4">
                      <AutoMatchPicker
                        options={cbsOptions}
                        value={row.cbsItemId}
                        placeholder="انتخاب قلم CBS…"
                        ariaLabel={`قلم CBS برای ${row.wbsTitle}`}
                        onChange={(nextId) => onChangeCbs(row.key, nextId)}
                        width={280}
                      />
                      {cbs && (
                        <span className="row g6 t-xs tx5">
                          <CostTypeTag type={cbs.costType} compact />
                          {canViewAmounts && cbs.budget && (
                            <span>
                              بودجه: <Money value={cbs.budget} short />
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                  </td>
                  <td>
                    {isLump ? (
                      canViewAmounts ? (
                        <div className="row g4 nowrap">
                          <MoneyInput
                            size="sm"
                            aria-label={`مبلغ اتصال ${row.wbsCode}`}
                            value={row.valueText || null}
                            onValueChange={(next) => onChangeValue(row.key, next ?? '')}
                            style={{ width: 148 }}
                          />
                          <span className="t-xs tx5">ریال</span>
                        </div>
                      ) : (
                        <span className="t-xs tx5">کل مانده (محاسبهٔ سرور)</span>
                      )
                    ) : (
                      <div className="row g4 nowrap">
                        <TextInput
                          size="sm"
                          aria-label={`مقدار اتصال ${row.wbsCode}`}
                          value={row.valueText}
                          onChange={(event) => onChangeValue(row.key, event.target.value)}
                          style={{ width: 108 }}
                        />
                        <span className="t-xs tx5">{cbs?.unit ?? ''}</span>
                      </div>
                    )}
                  </td>
                  <td>
                    {row.reason === 'manual' && (
                      <AppButton
                        size="xs"
                        variant="ghost"
                        icon="x"
                        title="حذف این تطبیق دستی"
                        onClick={() => onRemove(row.key)}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <Pager page={safePage} totalPages={totalPages} totalItems={filtered.length} onChange={setPage} />
    </>
  );
}

export function UnmatchedWbsTable({
  items,
  cbsOptions,
  search,
  onPair,
}: {
  items: AutoMatchWbsCandidateDto[];
  cbsOptions: PickerOption[];
  search: string;
  onPair: (wbs: AutoMatchWbsCandidateDto, cbsItemId: EntityId) => void;
}) {
  const [page, setPage] = useState(0);
  const filtered = useMemo(() => {
    const term = norm(search);
    if (!term) return items;
    return items.filter(
      (item) =>
        norm(item.title).includes(term) ||
        item.code.toLowerCase().includes(term) ||
        norm(item.path).includes(term),
    );
  }, [items, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  if (filtered.length === 0) {
    return (
      <div className="t-13 tx6" style={{ padding: '24px 18px', textAlign: 'center' }}>
        {items.length === 0
          ? 'همهٔ فعالیت‌های برگ WBS دارای تطابق هستند.'
          : 'فعالیتی با این عبارت جست‌وجو پیدا نشد.'}
      </div>
    );
  }

  return (
    <>
      <div style={{ overflowX: 'auto' }}>
        <table className="tbl" style={{ minWidth: 740 }}>
          <thead>
            <tr>
              <th>فعالیت WBS بدون تطابق</th>
              <th style={{ width: 120 }}>وزن در پروژه</th>
              <th style={{ width: 310 }}>انتخاب دستی قلم CBS</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((item) => (
              <tr key={item.id}>
                <td>
                  <div className="col g2">
                    <span className="row g6">
                      <span className="mono t-xs tx5" dir="ltr">
                        {item.code}
                      </span>
                      <span className="t-12 fw5 tx9">{item.title}</span>
                    </span>
                    {item.path && <span className="t-xs tx5">{item.path}</span>}
                  </div>
                </td>
                <td className="t-12 tx6">{toFaDigits(item.weightInProject.toFixed(2))}٪</td>
                <td>
                  <AutoMatchPicker
                    options={cbsOptions}
                    value={null}
                    placeholder="جست‌وجو و انتخاب قلم CBS…"
                    ariaLabel={`انتخاب قلم CBS برای ${item.title}`}
                    onChange={(cbsId) => onPair(item, cbsId)}
                    width={290}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={safePage} totalPages={totalPages} totalItems={filtered.length} onChange={setPage} />
    </>
  );
}

export function UnmatchedCbsTable({
  items,
  wbsOptions,
  search,
  canViewAmounts,
  onPair,
}: {
  items: AutoMatchCbsCandidateDto[];
  wbsOptions: PickerOption[];
  search: string;
  canViewAmounts: boolean;
  onPair: (cbs: AutoMatchCbsCandidateDto, wbsItemId: EntityId) => void;
}) {
  const [page, setPage] = useState(0);
  const filtered = useMemo(() => {
    const term = norm(search);
    if (!term) return items;
    return items.filter(
      (item) =>
        norm(item.title).includes(term) ||
        item.code.toLowerCase().includes(term) ||
        norm(item.path).includes(term),
    );
  }, [items, search]);

  const totalPages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const safePage = Math.min(page, totalPages - 1);
  const pageRows = filtered.slice(safePage * PAGE_SIZE, (safePage + 1) * PAGE_SIZE);

  if (filtered.length === 0) {
    return (
      <div className="t-13 tx6" style={{ padding: '24px 18px', textAlign: 'center' }}>
        {items.length === 0
          ? 'همهٔ اقلام برگ CBS دارای تطابق هستند.'
          : 'قلم CBS با این عبارت جست‌وجو پیدا نشد.'}
      </div>
    );
  }

  return (
    <>
      <div style={{ overflowX: 'auto' }}>
        <table className="tbl" style={{ minWidth: 820 }}>
          <thead>
            <tr>
              <th>قلم CBS تخصیص‌نیافته</th>
              <th style={{ width: 120 }}>نوع هزینه</th>
              <th style={{ width: 160 }}>ماندهٔ تخصیص‌نیافته</th>
              <th style={{ width: 310 }}>انتخاب دستی فعالیت WBS</th>
            </tr>
          </thead>
          <tbody>
            {pageRows.map((item) => (
              <tr key={item.id}>
                <td>
                  <div className="col g2">
                    <span className="row g6">
                      <span className="mono t-xs tx5" dir="ltr">
                        {item.code}
                      </span>
                      <span className="t-12 fw5 tx9">{item.title}</span>
                    </span>
                    {item.path && <span className="t-xs tx5">{item.path}</span>}
                  </div>
                </td>
                <td>
                  <CostTypeTag type={item.costType} compact />
                </td>
                <td className="t-12 tx7">
                  {item.pricingMode === 'unit_rate' && item.remainingQuantity != null ? (
                    <span>{formatQuantity(item.remainingQuantity, item.unit)}</span>
                  ) : canViewAmounts && item.unallocated ? (
                    <Money value={item.unallocated as RialAmount} short />
                  ) : (
                    <span className="tx5">مقطوع</span>
                  )}
                </td>
                <td>
                  <AutoMatchPicker
                    options={wbsOptions}
                    value={null}
                    placeholder="جست‌وجو و انتخاب فعالیت WBS…"
                    ariaLabel={`انتخاب فعالیت WBS برای ${item.title}`}
                    onChange={(wbsId) => onPair(item, wbsId)}
                    width={290}
                  />
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <Pager page={safePage} totalPages={totalPages} totalItems={filtered.length} onChange={setPage} />
    </>
  );
}
