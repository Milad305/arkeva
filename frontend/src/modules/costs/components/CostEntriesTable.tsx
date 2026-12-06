import { useMemo } from 'react';

import { EmptyState } from '@/shared/components/feedback/EmptyState';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { CostTypeTag } from '@/shared/components/ui/CostTypeTag';
import { DataTable, type Column } from '@/shared/components/ui/DataTable';
import { Icon } from '@/shared/components/ui/Icon';
import { IconButton } from '@/shared/components/ui/IconButton';
import { Menu, type MenuEntry } from '@/shared/components/ui/Menu';
import { Pagination } from '@/shared/components/ui/Pagination';
import type { Selection } from '@/shared/hooks/useSelection';
import { formatJalaliDate } from '@/shared/utils/date';
import { formatQuantity, toFaDigits } from '@/shared/utils/num';
import { Money } from '@/modules/cbs/components/Money';
import { COST_SOURCE_LABEL } from '../services/costFormat';
import type { CostEntryDto } from '../types';

export interface CostEntriesTableProps {
  rows: CostEntryDto[];
  total: number;
  page: number;
  pageSize: number;
  onPageChange: (page: number) => void;
  selection?: Selection<string>;
  selectedDraftCount: number;
  canPost: boolean;
  canDeleteDraft: boolean;
  canReverse: boolean;
  isBusy: boolean;
  hasFilters: boolean;
  acceptsCosts: boolean;
  canCreate: boolean;
  canImport: boolean;
  onClearFilters: () => void;
  onOpenCreate: () => void;
  onOpenImport: () => void;
  onPostSelected: () => void;
  onPostSingle: (entry: CostEntryDto) => void;
  onDeleteDraft: (entry: CostEntryDto) => void;
  onCorrectEntry: (entry: CostEntryDto) => void;
}

/**
 * جدول استاندارد دفتر هزینه‌های واقعی بر پایهٔ `DataTable` مشترک اپلیکیشن.
 */
export function CostEntriesTable({
  rows,
  total,
  page,
  pageSize,
  onPageChange,
  selection,
  selectedDraftCount,
  canPost,
  canDeleteDraft,
  canReverse,
  isBusy,
  hasFilters,
  acceptsCosts,
  canCreate,
  canImport,
  onClearFilters,
  onOpenCreate,
  onOpenImport,
  onPostSelected,
  onPostSingle,
  onDeleteDraft,
  onCorrectEntry,
}: CostEntriesTableProps) {
  const columns = useMemo<Array<Column<CostEntryDto>>>(
    () => [
      {
        key: 'costDate',
        header: 'تاریخ تحقق',
        minWidth: 120,
        render: (entry) => (
          <span className="col" style={{ gap: 2 }}>
            <span className="t-13 fw5 tx8 nowrap num">{formatJalaliDate(entry.costDate)}</span>
            {entry.periodShifted && (
              <Badge
                tone="wrn"
                size="sm"
                title="تاریخ تحقق در دورهٔ بسته بوده و اثرش از ابتدای اولین دورهٔ باز اعمال می‌شود"
              >
                پس از بستن دوره
              </Badge>
            )}
          </span>
        ),
      },
      {
        key: 'cbs',
        header: 'قلم CBS',
        minWidth: 210,
        render: (entry) => (
          <span className="col" style={{ gap: 2, maxWidth: 240 }}>
            <span className="row g6">
              <span className="mono t-xs tx6" dir="ltr">
                {entry.cbsCode || '—'}
              </span>
              {entry.costType && <CostTypeTag type={entry.costType} />}
            </span>
            <span className="t-12 tx9 trunc" title={entry.cbsTitle}>
              {entry.cbsTitle}
            </span>
          </span>
        ),
      },
      {
        key: 'description',
        header: 'شرح و طرف حساب',
        minWidth: 200,
        render: (entry) => (
          <span className="col" style={{ gap: 2, maxWidth: 250 }}>
            <span className="t-12 tx8 trunc" title={entry.description ?? undefined}>
              {entry.description || '—'}
            </span>
            {entry.counterparty && (
              <span className="t-xs tx5 trunc" title={entry.counterparty}>
                طرف حساب: {entry.counterparty}
              </span>
            )}
          </span>
        ),
      },
      {
        key: 'documentNo',
        header: 'شمارهٔ سند',
        minWidth: 110,
        render: (entry) => (
          <span className="mono t-xs tx6 nowrap" dir="ltr">
            {entry.documentNo || '—'}
          </span>
        ),
      },
      {
        key: 'quantity',
        header: 'مقدار',
        minWidth: 95,
        render: (entry) => (
          <span className="t-12 tx7 nowrap num">
            {entry.quantity !== null ? formatQuantity(entry.quantity, entry.unit) : '—'}
          </span>
        ),
      },
      {
        key: 'amount',
        header: 'مبلغ (ریال)',
        minWidth: 145,
        align: 'end',
        render: (entry) => (
          <Money
            value={entry.amount}
            className={`t-13 fw6 ${entry.amount.startsWith('-') ? 'tx-err' : 'tx9'}`}
          />
        ),
      },
      {
        key: 'source',
        header: 'منبع',
        minWidth: 120,
        render: (entry) => (
          <Badge tone="neu" size="sm">
            {COST_SOURCE_LABEL[entry.source]}
          </Badge>
        ),
      },
      {
        key: 'status',
        header: 'وضعیت',
        minWidth: 120,
        render: (entry) => {
          const isReversal = Boolean(entry.reversesEntryId);
          return (
            <span className="row g4 wrap">
              {entry.status === 'draft' ? (
                <Badge tone="wrn" size="sm" dot>
                  پیش‌نویس
                </Badge>
              ) : isReversal ? (
                <Badge tone="err" size="sm" dot>
                  برگشتی
                </Badge>
              ) : (
                <Badge tone="ok" size="sm" dot>
                  قطعی
                </Badge>
              )}
              {entry.reversed && (
                <Badge tone="neu" size="sm">
                  برگشت‌خورده
                </Badge>
              )}
            </span>
          );
        },
      },
      {
        key: 'actions',
        header: '',
        width: 44,
        align: 'end',
        render: (entry) => {
          const isDraft = entry.status === 'draft';
          const isReversal = Boolean(entry.reversesEntryId);
          const entries: MenuEntry[] = [];
          if (isDraft && canPost) {
            entries.push({
              key: 'post',
              label: 'قطعی کردن ردیف',
              icon: 'check-circle-2',
              disabled: isBusy,
              onSelect: () => onPostSingle(entry),
            });
          }
          if (isDraft && canDeleteDraft) {
            if (entries.length > 0) entries.push({ key: 'sep', separator: true });
            entries.push({
              key: 'delete',
              label: 'حذف پیش‌نویس',
              icon: 'trash-2',
              tone: 'danger',
              disabled: isBusy,
              onSelect: () => onDeleteDraft(entry),
            });
          }
          if (!isDraft && !isReversal && !entry.reversed && canReverse) {
            entries.push({
              key: 'correct',
              label: 'اصلاح یا برگشت',
              icon: 'rotate-ccw',
              disabled: isBusy,
              onSelect: () => onCorrectEntry(entry),
            });
          }
          return entries.length > 0 ? (
            <Menu
              entries={entries}
              trigger={(props) => (
                <IconButton
                  {...props}
                  icon="more-vertical"
                  size="sm"
                  label={`گزینه‌های ردیف ${entry.cbsCode}`}
                />
              )}
            />
          ) : null;
        },
      },
    ],
    [canPost, canDeleteDraft, canReverse, isBusy, onPostSingle, onDeleteDraft, onCorrectEntry],
  );

  return (
    <DataTable
      rows={rows}
      columns={columns}
      getRowId={(row) => row.id}
      minWidth={1080}
      caption="دفتر هزینه‌های واقعی"
      selection={canPost ? selection : undefined}
      isRowSelected={(row) => Boolean(selection?.isSelected(row.id))}
      rowClassName={(row) => (row.reversed ? 'muted' : undefined)}
      bulkActions={(current) => (
        <>
          <span className="row g8 t-13 fw6">
            <Icon name="check-square" size={15} />
            {`${toFaDigits(current.count)} ردیف انتخاب شد`}
          </span>
          {selectedDraftCount > 0 && (
            <AppButton
              variant="ghostOnDark"
              size="sm"
              icon="check-circle-2"
              loading={isBusy}
              onClick={onPostSelected}
            >
              {`قطعی کردن ${toFaDigits(selectedDraftCount)} پیش‌نویس`}
            </AppButton>
          )}
          <AppButton variant="ghostOnDark" size="sm" className="ms-auto" onClick={current.clear}>
            لغو انتخاب
          </AppButton>
        </>
      )}
      empty={
        <EmptyState
          icon="wallet"
          title={hasFilters ? 'هیچ ردیفی با این فیلترها پیدا نشد' : 'هنوز هزینه‌ای ثبت نشده'}
          description={
            hasFilters
              ? 'فیلترها را تغییر دهید یا پاک کنید تا همهٔ ردیف‌ها نمایش داده شوند.'
              : 'بدون هزینهٔ واقعی، شاخص‌های CPI و پیش‌بینی هزینه (EAC) محاسبه نمی‌شوند.'
          }
          actions={
            hasFilters ? (
              <AppButton variant="outline" size="sm" icon="x" onClick={onClearFilters}>
                پاک کردن فیلترها
              </AppButton>
            ) : (
              <>
                {canCreate && acceptsCosts && (
                  <AppButton variant="primary" size="sm" icon="plus" onClick={onOpenCreate}>
                    ثبت دستی هزینه
                  </AppButton>
                )}
                {canImport && acceptsCosts && (
                  <AppButton
                    variant="outline"
                    size="sm"
                    icon="file-spreadsheet"
                    onClick={onOpenImport}
                  >
                    ورود از Excel
                  </AppButton>
                )}
              </>
            )
          }
        />
      }
      footer={
        total > 0 ? (
          <Pagination
            page={page}
            pageSize={pageSize}
            total={total}
            unit="ردیف"
            onPageChange={onPageChange}
          />
        ) : undefined
      }
    />
  );
}
