import { useMemo, useState } from 'react';

import { toast } from '@/shared/components/feedback/toastStore';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { Card } from '@/shared/components/ui/Card';
import { DataTable, type Column } from '@/shared/components/ui/DataTable';
import { Dropzone } from '@/shared/components/ui/Dropzone';
import { Icon } from '@/shared/components/ui/Icon';
import { Stat, StatStrip } from '@/shared/components/ui/KpiCard';
import { Modal } from '@/shared/components/ui/Modal';
import type { EntityId } from '@/shared/types/api';
import { getApiErrorMessage } from '@/shared/utils/apiError';
import { formatJalaliDate } from '@/shared/utils/date';
import { toFaDigits } from '@/shared/utils/num';
import { Money } from '@/modules/cbs/components/Money';
import type { CbsItemDto } from '@/modules/cbs/types';
import {
  useImportCostBatchMutation,
  usePostCostBatchMutation,
  usePreviewCostImportMutation,
} from '../api/costLedgerApi';
import {
  downloadCostImportErrors,
  downloadCostImportTemplate,
} from '../services/costFormat';
import type { CostImportBatchDto, CostImportRowDto } from '../types';

export interface CostImportDialogProps {
  projectId: EntityId;
  projectCode: string;
  sampleLeaf?: CbsItemDto;
  canPost: boolean;
  onClose: () => void;
}

/**
 * دیالوگ ۳ مرحله‌ای ورود گروهی هزینه‌های واقعی از Excel/CSV (F06 §۶).
 */
export function CostImportDialog({
  projectId,
  projectCode,
  sampleLeaf,
  canPost,
  onClose,
}: CostImportDialogProps) {
  const [batch, setBatch] = useState<CostImportBatchDto | null>(null);
  const [importedCount, setImportedCount] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);

  const [previewImport, previewState] = usePreviewCostImportMutation();
  const [importBatch, importState] = useImportCostBatchMutation();
  const [postBatch, postState] = usePostCostBatchMutation();

  const okCount = batch ? batch.rowCount - batch.errorCount - batch.skippedDuplicateCount : 0;

  async function handleFiles(files: File[]) {
    const file = files[0];
    if (!file) return;
    setError(null);
    setImportedCount(null);
    try {
      const result = await previewImport({ projectId, file }).unwrap();
      setBatch(result);
    } catch (cause) {
      setBatch(null);
      setError(getApiErrorMessage(cause));
    }
  }

  async function handleImportDrafts() {
    if (!batch) return;
    setError(null);
    try {
      const result = await importBatch({ projectId, batchId: batch.batchId }).unwrap();
      setBatch(result);
      const count = result.imported ?? okCount;
      setImportedCount(count);
      toast.success(`${toFaDigits(count)} ردیف سالم به‌صورت پیش‌نویس وارد دفتر هزینه شد.`);
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  async function handlePostBatch() {
    if (!batch) return;
    setError(null);
    try {
      const result = await postBatch({ projectId, batchId: batch.batchId }).unwrap();
      toast.success(`${toFaDigits(result.posted)} ردیف قطعی شد و در AC پروژه اعمال گردید.`);
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  const columns = useMemo<Array<Column<CostImportRowDto>>>(
    () => [
      {
        key: 'row',
        header: 'ردیف',
        width: 56,
        render: (row) => <span className="t-xs tx5 num">{toFaDigits(row.row)}</span>,
      },
      {
        key: 'cbsCode',
        header: 'قلم CBS',
        minWidth: 96,
        render: (row) => (
          <span className="mono t-xs" dir="ltr">
            {row.cbsCode || '—'}
          </span>
        ),
      },
      {
        key: 'costDate',
        header: 'تاریخ تحقق',
        minWidth: 100,
        render: (row) => (
          <span className="t-xs nowrap">
            {row.costDate ? formatJalaliDate(row.costDate) : '—'}
          </span>
        ),
      },
      {
        key: 'amount',
        header: 'مبلغ (ریال)',
        minWidth: 130,
        align: 'end',
        render: (row) => (row.amount ? <Money value={row.amount} className="t-xs fw5" /> : '—'),
      },
      {
        key: 'status',
        header: 'وضعیت / پیام',
        minWidth: 200,
        render: (row) =>
          row.status === 'ok' ? (
            <Badge tone="ok" size="sm">
              سالم
            </Badge>
          ) : row.status === 'duplicate' ? (
            <Badge tone="neu" size="sm">
              تکراری
            </Badge>
          ) : (
            <span className="tx-err row g4 t-xs">
              <Icon name="circle-alert" size={12} />
              {row.errors.join(' · ')}
            </span>
          ),
      },
    ],
    [],
  );

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="lg"
      title="ورود گروهی هزینه‌های واقعی از Excel / CSV"
      description="ردیف‌های سالم ابتدا به‌صورت پیش‌نویس وارد می‌شوند و سپس با یک کلیک قطعی می‌گردند. ردیف‌های تکراری خودکار نادیده گرفته می‌شوند."
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose}>
            {importedCount !== null ? 'بستن و بازبینی در دفتر' : 'انصراف'}
          </AppButton>
          {batch && batch.status === 'previewed' && okCount > 0 && (
            <AppButton
              variant="primary"
              icon="upload"
              loading={importState.isLoading}
              onClick={() => void handleImportDrafts()}
            >
              ورود {toFaDigits(okCount)} ردیف سالم (پیش‌نویس)
            </AppButton>
          )}
          {batch && batch.status === 'imported' && canPost && (importedCount ?? 0) > 0 && (
            <AppButton
              variant="primary"
              icon="check-circle-2"
              loading={postState.isLoading}
              onClick={() => void handlePostBatch()}
            >
              قطعی کردن همهٔ ردیف‌های این دسته
            </AppButton>
          )}
        </>
      }
    >
      <div className="col g14">
        {!batch ? (
          <Dropzone
            accept=".xlsx,.xls,.csv"
            icon="file-spreadsheet"
            disabled={previewState.isLoading}
            onFiles={(files) => void handleFiles(files)}
            title={previewState.isLoading ? 'در حال بررسی فایل...' : 'فایل Excel یا CSV هزینه‌ها را اینجا رها کنید'}
            description="ستون‌های الزامی: «کد قلم CBS»، «تاریخ تحقق» (شمسی یا میلادی) و «مبلغ (ریال)»"
            hint="حداکثر ۱۰ مگابایت و ۲۰٬۰۰۰ ردیف · ستون‌های اختیاری: مقدار، شمارهٔ سند، طرف حساب، شرح، شناسهٔ ردیف، منبع"
            footer={
              <AppButton
                variant="outline"
                size="sm"
                icon="download"
                onClick={() => downloadCostImportTemplate(projectCode, sampleLeaf)}
              >
                دانلود قالب استاندارد
              </AppButton>
            }
          />
        ) : (
          <>
            <div className="row between wrap g10">
              <span className="row g8 t-12 tx7">
                <Icon name="file-spreadsheet" size={15} />
                <span className="mono" dir="ltr">
                  {batch.fileName}
                </span>
              </span>
              <div className="row g8">
                {batch.errorCount > 0 && (
                  <AppButton
                    size="sm"
                    variant="outline"
                    icon="file-down"
                    onClick={() => downloadCostImportErrors(batch.fileName, batch.rows)}
                  >
                    دانلود خطاها ({toFaDigits(batch.errorCount)})
                  </AppButton>
                )}
                <AppButton
                  size="sm"
                  variant="ghost"
                  icon="refresh-cw"
                  onClick={() => {
                    setBatch(null);
                    setImportedCount(null);
                    setError(null);
                  }}
                >
                  انتخاب فایل دیگر
                </AppButton>
              </div>
            </div>

            <StatStrip columns={4}>
              <Stat label="کل ردیف‌ها" value={toFaDigits(batch.rowCount)} />
              <Stat label="سالم" value={toFaDigits(okCount)} valueClassName="tx-ok" hint={<Money value={batch.totalAmount} />} />
              <Stat label="خطادار" value={toFaDigits(batch.errorCount)} valueClassName={batch.errorCount > 0 ? 'tx-err' : undefined} />
              <Stat label="تکراری (نادیده)" value={toFaDigits(batch.skippedDuplicateCount)} />
            </StatStrip>

            {batch.status === 'imported' && (
              <Alert tone="ok">
                <strong>{toFaDigits(importedCount ?? okCount)} ردیف</strong> به‌صورت پیش‌نویس وارد دفتر هزینه شد.
                {canPost
                  ? ' می‌توانید همین حالا همهٔ این دسته را قطعی کنید تا در AC محاسبه شوند، یا دیالوگ را ببندید و ابتدا در جدول بازبینی کنید.'
                  : ' برای اعمال در AC، کاربر دارای مجوز قطعی‌سازی باید این پیش‌نویس‌ها را قطعی کند.'}
              </Alert>
            )}

            {batch.totalsByItem.length > 0 && (
              <div className="col g6">
                <div className="t-xs fw6 tx6">جمع مبلغ سالم به تفکیک قلم CBS</div>
                <div className="row wrap g6">
                  {batch.totalsByItem.slice(0, 12).map((item) => (
                    <Badge key={item.cbsCode} tone="neu" size="sm">
                      <span className="mono" dir="ltr">
                        {item.cbsCode}
                      </span>
                      : <Money value={item.amount} />
                    </Badge>
                  ))}
                  {batch.totalsByItem.length > 12 && (
                    <span className="t-xs tx5">
                      و {toFaDigits(batch.totalsByItem.length - 12)} قلم دیگر
                    </span>
                  )}
                </div>
              </div>
            )}

            <Card>
              <div style={{ maxHeight: 260, overflowY: 'auto' }}>
                <DataTable
                  rows={batch.rows.slice(0, 100)}
                  columns={columns}
                  getRowId={(row) => String(row.row)}
                  minWidth={620}
                  caption="پیش‌نمایش ورود هزینه"
                  footer={
                    batch.rows.length > 100 ? (
                      <div className="t-xs tx5" style={{ padding: '8px 12px', textAlign: 'center' }}>
                        نمایش ۱۰۰ ردیف اول از {toFaDigits(batch.rows.length)} ردیف
                      </div>
                    ) : undefined
                  }
                />
              </div>
            </Card>
          </>
        )}

        {error && <Alert tone="err">{error}</Alert>}
      </div>
    </Modal>
  );
}
