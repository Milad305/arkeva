import { useMemo, useState } from 'react';

import { toast } from '@/shared/components/feedback/toastStore';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { DatePickerInput } from '@/shared/components/ui/DatePickerInput';
import { FormField } from '@/shared/components/ui/FormField';
import { Modal } from '@/shared/components/ui/Modal';
import { MoneyInput } from '@/shared/components/ui/MoneyInput';
import { Select, type SelectOption } from '@/shared/components/ui/Select';
import { TextArea, TextInput } from '@/shared/components/ui/TextInput';
import type { EntityId } from '@/shared/types/api';
import { getApiErrorMessage } from '@/shared/utils/apiError';
import { todayIso } from '@/shared/utils/date';
import { toFaDigits } from '@/shared/utils/num';
import type { CbsItemDto } from '@/modules/cbs/types';
import { useCreateCostEntryMutation } from '../api/costLedgerApi';
import { sanitizeDecimalInput } from '../services/costFormat';
import type { CostSource } from '../types';

export interface CreateCostEntryDialogProps {
  projectId: EntityId;
  leaves: CbsItemDto[];
  initialCbsItemId?: EntityId | null;
  canPost: boolean;
  onClose: () => void;
}

const MANUAL_SOURCE_OPTIONS: Array<SelectOption<CostSource>> = [
  { value: 'manual', label: 'ثبت دستی' },
  { value: 'subcontractor_statement', label: 'صورت‌وضعیت پیمانکار جزء' },
];

/**
 * دیالوگ ثبت دستی ردیف هزینهٔ واقعی (`POST /projects/:pid/cost-entries` — F06 §۸).
 */
export function CreateCostEntryDialog({
  projectId,
  leaves,
  initialCbsItemId,
  canPost,
  onClose,
}: CreateCostEntryDialogProps) {
  const [search, setSearch] = useState('');
  const [cbsItemId, setCbsItemId] = useState<EntityId>(
    initialCbsItemId && leaves.some((l) => l.id === initialCbsItemId)
      ? initialCbsItemId
      : (leaves[0]?.id ?? ''),
  );
  const [costDate, setCostDate] = useState<string | null>(todayIso());
  const [amount, setAmount] = useState<string | null>(null);
  const [quantity, setQuantity] = useState('');
  const [source, setSource] = useState<CostSource>('manual');
  const [documentNo, setDocumentNo] = useState('');
  const [counterparty, setCounterparty] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submittingMode, setSubmittingMode] = useState<'post' | 'draft' | null>(null);

  const [createEntry, state] = useCreateCostEntryMutation();

  const selectedLeaf = useMemo(
    () => leaves.find((leaf) => leaf.id === cbsItemId) ?? null,
    [leaves, cbsItemId],
  );

  const filteredLeaves = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return leaves;
    return leaves.filter(
      (leaf) => leaf.code.toLowerCase().includes(q) || leaf.title.toLowerCase().includes(q),
    );
  }, [leaves, search]);

  const leafOptions = useMemo<Array<SelectOption<EntityId>>>(
    () =>
      filteredLeaves.map((leaf) => ({
        value: leaf.id,
        label: `${leaf.code} — ${leaf.title}`,
      })),
    [filteredLeaves],
  );

  const isUnitRate = selectedLeaf?.pricingMode === 'unit_rate';
  const today = todayIso();

  async function submit(post: boolean) {
    setError(null);
    if (!cbsItemId) {
      setError('ابتدا یک قلم برگ CBS انتخاب کنید.');
      return;
    }
    if (!costDate) {
      setError('تاریخ تحقق هزینه را وارد کنید.');
      return;
    }
    if (costDate > today) {
      setError('تاریخ تحقق نمی‌تواند در آینده باشد.');
      return;
    }
    if (!amount || amount === '0') {
      setError('مبلغ هزینه باید عدد صحیح مثبت (ریال) باشد.');
      return;
    }
    const cleanQty = isUnitRate ? sanitizeDecimalInput(quantity) : '';
    if (isUnitRate && cleanQty && Number(cleanQty) <= 0) {
      setError('مقدار مصرف باید بزرگ‌تر از صفر باشد.');
      return;
    }

    setSubmittingMode(post ? 'post' : 'draft');
    try {
      const result = await createEntry({
        projectId,
        cbsItemId,
        costDate,
        amount,
        quantity: isUnitRate && cleanQty ? cleanQty : null,
        source,
        documentNo: documentNo.trim() || null,
        counterparty: counterparty.trim() || null,
        description: description.trim() || null,
        post,
      }).unwrap();
      if (result.duplicate) {
        toast.info('این ردیف پیش‌تر ثبت شده بود و تکراری در نظر گرفته شد.');
      } else {
        toast.success(
          post
            ? 'هزینه ثبت و قطعی شد و در AC پروژه اعمال می‌شود.'
            : 'هزینه به‌صورت پیش‌نویس ذخیره شد.',
        );
      }
      onClose();
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    } finally {
      setSubmittingMode(null);
    }
  }

  return (
    <Modal
      isOpen
      onClose={onClose}
      size="md"
      title="ثبت هزینهٔ واقعی"
      description="هزینه روی یک برگ فعال CBS ثبت می‌شود. فقط ردیف‌های قطعی در هزینهٔ واقعی (AC) و شاخص CPI شمرده می‌شوند."
      footer={
        <>
          <AppButton variant="ghost" onClick={onClose} disabled={state.isLoading}>
            انصراف
          </AppButton>
          <AppButton
            variant="outline"
            icon="save"
            loading={state.isLoading && submittingMode === 'draft'}
            disabled={state.isLoading || leaves.length === 0}
            onClick={() => void submit(false)}
          >
            ذخیرهٔ پیش‌نویس
          </AppButton>
          {canPost && (
            <AppButton
              variant="primary"
              icon="check-circle-2"
              loading={state.isLoading && submittingMode === 'post'}
              disabled={state.isLoading || leaves.length === 0}
              onClick={() => void submit(true)}
            >
              ذخیره و قطعی
            </AppButton>
          )}
        </>
      }
    >
      <div className="col g14">
        {leaves.length === 0 && (
          <Alert tone="wrn">
            هیچ برگ فعالی در CBS این پروژه وجود ندارد. ابتدا در بخش CBS اقلام هزینه را تعریف کنید.
          </Alert>
        )}

        <FormField label="قلم هزینه (برگ CBS)" required>
          <div className="col g6">
            {leaves.length > 10 && (
              <TextInput
                size="sm"
                icon="search"
                type="search"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="جستجو در کد یا عنوان قلم CBS..."
                aria-label="جستجوی قلم CBS"
              />
            )}
            <Select
              options={leafOptions}
              value={cbsItemId || null}
              onChange={setCbsItemId}
              placeholder="انتخاب برگ CBS"
              disabled={leaves.length === 0}
              width="100%"
            />
            {selectedLeaf && (
              <div className="row g8 wrap t-xs tx5">
                <Badge tone="neu" size="sm">
                  {isUnitRate ? 'مقداری (نرخ واحد)' : 'مقطوع'}
                </Badge>
                {selectedLeaf.unit && <span>واحد: {selectedLeaf.unit}</span>}
                {leaves.length > 10 && search.trim() && (
                  <span>{toFaDigits(filteredLeaves.length)} قلم یافت شد</span>
                )}
              </div>
            )}
          </div>
        </FormField>

        <div className="grid c2 rsp g12">
          <FormField
            label="تاریخ تحقق"
            required
            hint="مصالح: تحویل به کارگاه · نیرو/ماشین‌آلات و پیمانکار جزء: آخرین روز دوره"
          >
            <div className="row g6">
              <div style={{ flex: 1 }}>
                <DatePickerInput
                  value={costDate}
                  onChange={setCostDate}
                  placeholder="انتخاب تاریخ"
                />
              </div>
              <AppButton
                size="sm"
                variant="outline"
                onClick={() => setCostDate(today)}
                disabled={costDate === today}
              >
                امروز
              </AppButton>
            </div>
          </FormField>

          <FormField label="مبلغ (ریال)" required>
            <MoneyInput
              value={amount}
              onValueChange={setAmount}
              placeholder="مثلاً ۲۵۰٬۰۰۰٬۰۰۰"
            />
          </FormField>
        </div>

        <div className="grid c2 rsp g12">
          {isUnitRate ? (
            <FormField
              label={`مقدار مصرف (${selectedLeaf?.unit ?? 'واحد قلم'})`}
              hint="اختیاری — برای گزارش مازاد مصرف"
            >
              <TextInput
                value={quantity}
                onChange={(e) => setQuantity(e.target.value)}
                placeholder="مثلاً ۱۲٫۵"
                inputMode="decimal"
                ltr
              />
            </FormField>
          ) : (
            <FormField label="منبع ثبت">
              <Select
                options={MANUAL_SOURCE_OPTIONS}
                value={source}
                onChange={setSource}
                width="100%"
              />
            </FormField>
          )}

          <FormField label="شمارهٔ سند / فاکتور">
            <TextInput
              value={documentNo}
              onChange={(e) => setDocumentNo(e.target.value)}
              placeholder="مثلاً INV-1405-042"
              ltr
            />
          </FormField>
        </div>

        {isUnitRate && (
          <FormField label="منبع ثبت">
            <Select
              options={MANUAL_SOURCE_OPTIONS}
              value={source}
              onChange={setSource}
              width="100%"
            />
          </FormField>
        )}

        <FormField label="طرف حساب (تأمین‌کننده یا پیمانکار جزء)">
          <TextInput
            value={counterparty}
            onChange={(e) => setCounterparty(e.target.value)}
            placeholder="نام شرکت یا شخص"
          />
        </FormField>

        <FormField label="شرح">
          <TextArea
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="توضیح مختصر دربارهٔ فاکتور یا بابت هزینه"
          />
        </FormField>

        {error && <Alert tone="err">{error}</Alert>}
      </div>
    </Modal>
  );
}
