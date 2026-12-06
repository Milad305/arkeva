import { Alert } from '@/shared/components/ui/Alert';
import { AppButton } from '@/shared/components/ui/AppButton';
import { Badge } from '@/shared/components/ui/Badge';
import { Card, CardBody, CardHeader } from '@/shared/components/ui/Card';
import { Dropzone } from '@/shared/components/ui/Dropzone';
import { IconBox } from '@/shared/components/ui/IconBox';
import { Stat, StatStrip } from '@/shared/components/ui/KpiCard';
import { Select, type SelectOption } from '@/shared/components/ui/Select';
import { Spinner } from '@/shared/components/ui/Spinner';
import { SegmentedControl } from '@/shared/components/ui/Tabs';
import type { EntityId } from '@/shared/types/api';
import { toFaDigits } from '@/shared/utils/num';
import type { CbsDraftItemDto, CbsImportInspectDto, CbsImportMode } from '../../types/draft';

export interface CbsImportStep1Props {
  file: File | null;
  inspect: CbsImportInspectDto | null;
  inspectLoading: boolean;
  error: string | null;
  mode: CbsImportMode;
  parentId: EntityId | null;
  groups: CbsDraftItemDto[];
  isDraftProject: boolean;
  cbsSheet: string;
  headerRow: number;
  includeLinks: boolean;
  linkSheet: string;
  onModeChange: (mode: CbsImportMode) => void;
  onParentChange: (parentId: EntityId | null) => void;
  onFileSelected: (file: File) => void;
  onResetFile: () => void;
  onCbsSheetChange: (sheetName: string) => void;
  onHeaderRowChange: (rowNumber: number) => void;
  onLinkModeChange: (includeLinks: boolean, linkSheet: string) => void;
  onDownloadTemplate: () => void;
  onNext: () => void;
}

const NONE_LINK_SHEET = '__none__';
const SAME_SHEET_ONLY = '__same__';

export function CbsImportStep1({
  file,
  inspect,
  inspectLoading,
  error,
  mode,
  parentId,
  groups,
  isDraftProject,
  cbsSheet,
  headerRow,
  includeLinks,
  linkSheet,
  onModeChange,
  onParentChange,
  onFileSelected,
  onResetFile,
  onCbsSheetChange,
  onHeaderRowChange,
  onLinkModeChange,
  onDownloadTemplate,
  onNext,
}: CbsImportStep1Props) {
  const activeSheet = inspect?.sheets.find((s) => s.name === cbsSheet) ?? inspect?.sheets[0] ?? null;

  const parentOptions: SelectOption[] = [
    { value: '', label: 'سطح اول (ریشهٔ CBS)' },
    ...groups.map((item) => ({ value: item.id, label: `${item.code} · ${item.title}` })),
  ];

  const sheetOptions: SelectOption[] = (inspect?.sheets ?? []).map((sheet) => ({
    value: sheet.name,
    label: `${sheet.name} (${toFaDigits(sheet.rowCount)} ردیف)`,
  }));

  const headerOptions: SelectOption[] = (activeSheet?.headerCandidates ?? []).map((cand) => ({
    value: String(cand.rowNumber),
    label: `ردیف ${toFaDigits(cand.rowNumber)} — ${cand.preview || 'خالی'}`,
  }));

  const otherSheets = (inspect?.sheets ?? []).filter((s) => s.name !== activeSheet?.name);
  const linkSourceValue = !includeLinks ? NONE_LINK_SHEET : linkSheet || SAME_SHEET_ONLY;
  const linkSourceOptions: SelectOption[] = [
    { value: SAME_SHEET_ONLY, label: 'فقط از ستون «کد WBS» در همین برگهٔ CBS (در صورت وجود)' },
    ...otherSheets.map((sheet) => ({
      value: sheet.name,
      label: `برگهٔ دوم «${sheet.name}» (${toFaDigits(sheet.rowCount)} ردیف) + ستون WBS`,
    })),
    { value: NONE_LINK_SHEET, label: 'بدون ورود اتصال WBS (فقط اقلام CBS)' },
  ];

  return (
    <div className="col g16">
      <Card>
        <CardHeader
          title="۱. تنظیمات مقصد و بارگذاری فایل Excel"
          subtitle="فایل‌های Excel واقعی (.xlsx) و CSV UTF-8 مستقیم خوانده می‌شوند؛ قالب دوبرگه‌ای نمونه شامل برگه‌های CBS و اتصالات است."
          action={
            <AppButton variant="outline" size="sm" icon="download" onClick={onDownloadTemplate}>
              دانلود قالب Excel (.xlsx)
            </AppButton>
          }
        />
        <CardBody className="col g14">
          <div className="g2 g12">
            <div className="col g6">
              <span className="t-12 fw6 tx7">شیوهٔ ورود به نسخهٔ کاری</span>
              <SegmentedControl
                activeKey={mode}
                onChange={(next) => onModeChange(next as CbsImportMode)}
                items={[
                  { key: 'append', label: 'افزودن به اقلام فعلی' },
                  { key: 'replace', label: 'جایگزینی کامل', disabled: !isDraftProject },
                ]}
              />
              <span className="t-xs tx5">
                {isDraftProject
                  ? 'در جایگزینی کامل همهٔ اقلام و اتصال‌های فعلی نسخهٔ کاری پاک و با فایل جدید جایگزین می‌شوند.'
                  : 'در پروژهٔ فعال جایگزینی کامل قفل است؛ ردیف‌ها به‌عنوان بازنگری بودجه افزوده می‌شوند.'}
              </span>
            </div>
            {mode === 'append' && (
              <div className="col g6">
                <span className="t-12 fw6 tx7">زیر کدام گروه افزوده شوند؟</span>
                <Select
                  value={parentId ?? ''}
                  onChange={(value) => onParentChange(value || null)}
                  options={parentOptions}
                  aria-label="گروه مقصد CBS"
                />
                <span className="t-xs tx5">ردیف‌های سطح اول فایل زیر این گروه (یا در ریشهٔ CBS) قرار می‌گیرند.</span>
              </div>
            )}
          </div>

          {!file ? (
            <Dropzone
              accept=".xlsx,.csv"
              icon="file-spreadsheet"
              title="فایل Excel (.xlsx) یا CSV اقلام CBS را اینجا رها کنید یا انتخاب نمایید"
              description="حتی اگر نام ستون‌ها متفاوت باشد، در مرحلهٔ بعد می‌توانید هر ستون فایل خودتان را با فیلدهای پروژه‌یار تطبیق دهید."
              hint="پشتیبانی از .xlsx (چندبرگه‌ای) و .csv UTF-8 · حداکثر ۲۰ مگابایت"
              onFiles={(files) => files[0] && onFileSelected(files[0])}
            />
          ) : (
            <div className="box row between wrap g12" style={{ padding: '12px 14px' }}>
              <div className="row g12" style={{ minWidth: 0 }}>
                <IconBox icon="file-spreadsheet" tone="inf" />
                <div className="col g2" style={{ minWidth: 0 }}>
                  <span className="t-14 fw6 trunc" dir="ltr">
                    {file.name}
                  </span>
                  <span className="t-12 tx5">
                    {inspect
                      ? `قالب ${inspect.format.toUpperCase()} · ${toFaDigits(inspect.sheets.length)} برگه`
                      : 'در حال بررسی ساختار فایل…'}
                  </span>
                </div>
              </div>
              <AppButton variant="outline" size="sm" icon="refresh-cw" onClick={onResetFile} disabled={inspectLoading}>
                انتخاب فایل دیگر
              </AppButton>
            </div>
          )}

          {inspectLoading && (
            <div className="row g8 t-13 tx6">
              <Spinner size={16} />
              در حال خواندن برگه‌ها و تشخیص خودکار سرستون‌ها…
            </div>
          )}

          {error && (
            <Alert tone="err" icon="alert-octagon">
              {error}
            </Alert>
          )}
        </CardBody>
      </Card>

      {inspect && activeSheet && (
        <Card>
          <CardHeader
            title="انتخاب برگهٔ CBS، ردیف سرستون و منبع اتصالات WBS"
            subtitle="اگر فایل شما چند برگه دارد یا ردیف اول آن عنوان پروژه است، از اینجا تنظیم کنید."
            action={
              <Badge tone={inspect.existingWbsLeafCount > 0 ? 'ok' : 'wrn'}>
                {toFaDigits(inspect.existingWbsLeafCount)} فعالیت برگ WBS آمادهٔ اتصال
              </Badge>
            }
          />
          <CardBody className="col g14">
            <StatStrip>
              <Stat label="برگه‌های فایل" value={toFaDigits(inspect.sheets.length)} />
              <Stat label="ردیف‌های دادهٔ برگهٔ CBS" value={toFaDigits(activeSheet.rowCount)} />
              <Stat label="ستون‌های شناسایی‌شده" value={toFaDigits(activeSheet.columns.length)} />
              <Stat label="فعالیت‌های برگ WBS پروژه" value={toFaDigits(inspect.existingWbsLeafCount)} />
            </StatStrip>

            {inspect.existingWbsLeafCount === 0 && (inspect.existingWbsMilestoneCount ?? 0) > 0 && (
              <Alert tone="wrn" icon="alert-triangle">
                در WBS این پروژه {toFaDigits(inspect.existingWbsMilestoneCount ?? 0)} فعالیت با مدت صفر (نقطهٔ عطف) ثبت شده و هیچ فعالیت غیرنقطه‌عطفی برای اتصال هزینه نیست. اگر می‌خواهید فعلاً فقط ساختار CBS وارد شود، تیک «شناسایی و ورود اتصالات WBS ↔ CBS» را بردارید؛ برای برقراری اتصال، ابتدا مدت فعالیت‌ها را در WBS یا فایل MSP تکمیل کنید.
              </Alert>
            )}

            <div className="g2 g12">
              <div className="col g6">
                <span className="t-12 fw6 tx7">برگهٔ اقلام CBS</span>
                <Select
                  value={activeSheet.name}
                  onChange={onCbsSheetChange}
                  options={sheetOptions}
                  aria-label="برگهٔ اقلام CBS"
                />
              </div>
              <div className="col g6">
                <span className="t-12 fw6 tx7">ردیف سرستون در این برگه</span>
                <Select
                  value={String(headerRow)}
                  onChange={(value) => onHeaderRowChange(Number(value))}
                  options={headerOptions.length > 0 ? headerOptions : [{ value: '1', label: 'ردیف ۱' }]}
                  aria-label="ردیف سرستون CBS"
                />
              </div>
            </div>

            <div className="col g6">
              <span className="t-12 fw6 tx7">نحوهٔ شناسایی اتصالات WBS ↔ CBS</span>
              <Select
                value={linkSourceValue}
                onChange={(val) => {
                  if (val === NONE_LINK_SHEET) onLinkModeChange(false, '');
                  else if (val === SAME_SHEET_ONLY) onLinkModeChange(true, '');
                  else onLinkModeChange(true, val);
                }}
                options={linkSourceOptions}
                aria-label="منبع اتصالات WBS"
              />
              <span className="t-xs tx5">
                می‌توانید اتصالات را هم از ستون «کد WBS» در همین برگه و هم از یک برگهٔ جداگانه در همین فایل اکسل بخوانید.
              </span>
            </div>

            <div className="row end g8" style={{ paddingTop: 4 }}>
              <AppButton variant="primary" icon="arrow-left" onClick={onNext} disabled={activeSheet.rowCount === 0}>
                مرحلهٔ بعد: تطبیق ستون‌ها
              </AppButton>
            </div>
          </CardBody>
        </Card>
      )}
    </div>
  );
}
