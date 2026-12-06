import { useMemo, useState } from 'react';

import { toast } from '@/shared/components/feedback/toastStore';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Card } from '@/shared/components/ui/Card';
import { DatePickerInput } from '@/shared/components/ui/DatePickerInput';
import { FormField } from '@/shared/components/ui/FormField';
import { Modal } from '@/shared/components/ui/Modal';
import { MoneyInput } from '@/shared/components/ui/MoneyInput';
import { Select, type SelectOption } from '@/shared/components/ui/Select';
import { TextInput } from '@/shared/components/ui/TextInput';
import type { EntityId } from '@/shared/types/api';
import { getApiErrorMessage } from '@/shared/utils/apiError';
import { formatJalaliDate, todayIso } from '@/shared/utils/date';
import { Money } from '@/modules/cbs/components/Money';
import type { CbsItemDto } from '@/modules/cbs/types';
import { useCorrectCostEntryMutation } from '../api/costLedgerApi';
import { sanitizeDecimalInput } from '../services/costFormat';
import type { CostEntryDto } from '../types';

export interface CorrectCostEntryDialogProps {
  projectId: EntityId;
  entry: CostEntryDto;
  leaves: CbsItemDto[];
  onClose: () => void;
}

/**
 * دیالوگ اصلاح یا برگشت ردیف هزینهٔ قطعی (`POST /projects/:pid/cost-entries/:id/correct` — F06 §۵.۲).
 */
export function CorrectCostEntryDialog({
  projectId,
  entry,
  leaves,
  onClose,
}: CorrectCostEntryDialogProps) {
  const [mode, setMode] = useState<'replace' | 'reverse_only'>('replace');
  const [reason, setReason] = useState('');
  const [cbsItemId, setCbsItemId] = useState<EntityId>(entry.cbsItemId);
  const [costDate, setCostDate] = useState<string | null>(entry.costDate);
  const [amount, setAmount] = useState<string | null>(entry.amount.replace(/^-/, ''));
  const [quantity, setQuantity] = useState<string>(entry.quantity !== null ? String(entry.quantity) : '');
  const [documentNo, setDocumentNo] = useState<string>(entry.documentNo ?? '');
  const [counterparty, setCounterparty] = useState<string>(entry.counterparty ?? '');
  const [description, setDescription] = useState<string>(entry.description ?? '');
  const [error, setError] = useState<string | null>(null);

  const [correctEntry, state] = useCorrectCostEntryMutation();

  const leafOptions = useMemo<Array<SelectOption<EntityId>>>(
    () => leaves.map((leaf) => ({ value: leaf.id, label: `${leaf.code} — ${leaf.title}` })),
    [leaves],
  );

  const selectedLeaf = useMemo(
    () => leaves.find((leaf) => leaf.id === cbsItemId) ?? null,
    [leaves, cbsItemId],
  );
  const isUnitRate = selectedLeaf?.pricingMode === 'unit_rate';

  const originalAmount = BigInt(entry.amount);
  const reversalAmount = (-originalAmount).toString();
  const replacementAmount = mode === 'replace' && amount ? BigInt(amount) : 0n;
  const netDelta = (replacementAmount - originalAmount).toString();

  async function submit() {
    setError(null);
    if (reason.trim().length < 3) {
      setError('دلیل اصلاح یا برگشت را بنویسید (حداقل ۳ نویسه).');
      return;
    }
    if (mode === 'replace') {
      if (!cbsItemId) {
        setError('قلم CBS جایگزین را انتخاب کنید.');
        return;
      }
      if (!costDate || costDate > todayIso()) {
        setError('تاریخ تحقق جایگزین نامعتبر است.');
        return;
      }
      if (!amount || amount === '0') {
        setError('مبلغ جایگزین باید عدد صحیح مثبت (ریال) باشد.');
        return;
      }
    }

    const cleanQty = isUnitRate ? sanitizeDecimalInput(quantity) : '';
    try {
      await correctEntry({
        projectId,
        entryId: entry.id,
        reason: reason.trim(),
        replacement:
          mode === 'replace'
            ? {
                cbsItemId,
                costDate: costDate as string,
                amount: amount as string,
                quantity: isUnitRate && cleanQty ? cleanQty : null,
                documentNo: documentNo.trim() || null,
                counterparty: counterparty.trim() || null,
                description: description.trim() || null,
              }
            : null,
      }).unwrap();
      toast.success(
        mode === 'replace'
          ? 'ردیف اصلی برگشت خورد و ردیف اصلاح‌شده ثبت شد.'
          : 'ردیف برگشتی ثبت شد و اثر ردیف اصلی خنثی گردید.',
      );
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="md"
      title="اصلاح یا برگشت ردیف قطعی"
      description="ردیف‌های قطعی برای حفظ سابقهٔ مالی ویرایش یا حذف نمی‌شوند. با این عمل یک ردیف برگشتی منفی و در صورت نیاز ردیف جایگزین درست ثبت می‌شود."
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose} disabled={state.isLoading}>
            انصراف
          </AppButton>
          <AppButton
            variant="primary"
            icon="rotate-ccw"
            loading={state.isLoading}
            onClick={() => void submit()}
          >
            {mode === 'replace' ? 'ثبت برگشت و ردیف جایگزین' : 'ثبت برگشت (خنثی‌سازی)'}
          </AppButton>
        </>
      }
    >
      <div className="col g14">
        <Card style={{ padding: '10px 12px', background: '#FAFAFA' }}>
          <div className="row between wrap g8 t-12">
            <span className="tx7">
              ردیف اصلی: <strong className="mono" dir="ltr">{entry.cbsCode}</strong> — {entry.cbsTitle}
            </span>
            <span className="tx5">{formatJalaliDate(entry.costDate)}</span>
          </div>
          <div className="row between wrap g8 t-sm" style={{ marginTop: 6 }}>
            <span className="tx5">مبلغ اصلی:</span>
            <Money value={entry.amount} className="fw6 tx9" />
          </div>
        </Card>

        <FormField label="نوع عملیات">
          <div className="row g8 wrap">
            <AppButton
              size="sm"
              variant={mode === 'replace' ? 'primary' : 'outline'}
              onClick={() => setMode('replace')}
            >
              اصلاح با ردیف جایگزین
            </AppButton>
            <AppButton
              size="sm"
              variant={mode === 'reverse_only' ? 'primary' : 'outline'}
              onClick={() => setMode('reverse_only')}
            >
              فقط برگشت (بدون جایگزین)
            </AppButton>
          </div>
        </FormField>

        <FormField label="دلیل اصلاح / برگشت" required>
          <TextInput
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            placeholder="مثلاً: مبلغ فاکتور با یک صفر اضافه وارد شده بود"
          />
        </FormField>

        {mode === 'replace' && (
          <div className="col g12">
            <FormField label="قلم هزینه (برگ CBS)" required>
              <Select
                options={leafOptions}
                value={cbsItemId}
                onChange={setCbsItemId}
                width="100%"
              />
            </FormField>

            <div className="grid c2 rsp g12">
              <FormField label="تاریخ تحقق درست" required>
                <DatePickerInput value={costDate} onChange={setCostDate} />
              </FormField>
              <FormField label="مبلغ درست (ریال)" required>
                <MoneyInput value={amount} onValueChange={setAmount} />
              </FormField>
            </div>

            <div className="grid c2 rsp g12">
              {isUnitRate && (
                <FormField label={`مقدار (${selectedLeaf?.unit ?? 'واحد'})`}>
                  <TextInput
                    value={quantity}
                    onChange={(e) => setQuantity(e.target.value)}
                    inputMode="decimal"
                    ltr
                  />
                </FormField>
              )}
              <FormField label="شمارهٔ سند">
                <TextInput
                  value={documentNo}
                  onChange={(e) => setDocumentNo(e.target.value)}
                  ltr
                />
              </FormField>
              <FormField label="طرف حساب">
                <TextInput
                  value={counterparty}
                  onChange={(e) => setCounterparty(e.target.value)}
                />
              </FormField>
            </div>

            <FormField label="شرح">
              <TextInput value={description} onChange={(e) => setDescription(e.target.value)} />
            </FormField>
          </div>
        )}

        <Card style={{ padding: '10px 12px', background: '#F8FAFC', borderColor: '#E2E8F0' }}>
          <div className="t-xs fw6 tx7" style={{ marginBottom: 6 }}>
            پیش‌نمایش اثر روی هزینهٔ واقعی (AC)
          </div>
          <div className="col g4 t-12">
            <div className="row between">
              <span className="tx6">۱. ردیف برگشتی (خنثی‌سازی ردیف اصلی):</span>
              <Money value={reversalAmount} className="tx-err fw5" />
            </div>
            {mode === 'replace' && (
              <div className="row between">
                <span className="tx6">۲. ردیف جایگزین جدید:</span>
                <Money value={amount ?? '0'} className="tx-ok fw5" />
              </div>
            )}
            <div
              className="row between fw6"
              style={{ borderTop: '1px solid #E2E8F0', paddingTop: 6, marginTop: 4 }}
            >
              <span>تغییر خالص AC:</span>
              <Money value={netDelta} className="tx9" />
            </div>
          </div>
        </Card>

        {error && <Alert tone="err">{error}</Alert>}
      </div>
    </Modal>
  );
}
