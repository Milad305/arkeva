import { useEffect, useMemo, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';

import { ROUTES } from '@/config/routes';
import { Content } from '@/shared/components/layout/AppShell';
import { EmptyState } from '@/shared/components/feedback/EmptyState';
import { SkeletonTable } from '@/shared/components/feedback/Skeleton';
import { toast } from '@/shared/components/feedback/toastStore';
import { Alert } from '@/shared/components/ui/Alert';
import { AppButton, LinkButton } from '@/shared/components/ui/AppButton';
import { Card, CardBody, CardHeader } from '@/shared/components/ui/Card';
import { IconBox } from '@/shared/components/ui/IconBox';
import { Stepper } from '@/shared/components/ui/Stepper';
import type { EntityId } from '@/shared/types/api';
import type { CostType } from '@/shared/types/tone';
import { getApiErrorMessage } from '@/shared/utils/apiError';
import { toFaDigits } from '@/shared/utils/num';
import { useProjectContext } from '@/modules/projects/layout/ProjectShell';
import {
  useConfirmCbsImportMutation,
  useGetCbsDraftQuery,
  useInspectCbsImportMutation,
  usePreviewCbsImportMutation,
} from '../api/cbsDraftApi';
import { CbsImportStep1 } from '../components/import/CbsImportStep1';
import { CbsImportStep2 } from '../components/import/CbsImportStep2';
import { CbsImportStep3 } from '../components/import/CbsImportStep3';
import { useCbsPermissions } from '../hooks/useCbsPermissions';
import { downloadCbsTemplate } from '../services/cbsExport';
import type {
  CbsColumnMapping,
  CbsFieldKey,
  CbsImportInspectDto,
  CbsImportMode,
  CbsImportOptions,
  CbsImportPreviewDto,
  LinkColumnMapping,
  LinkFieldKey,
  MissingParentPolicy,
} from '../types/draft';

const STEPS = [
  { key: '1', label: 'بارگذاری و انتخاب برگه' },
  { key: '2', label: 'تطبیق ستون‌ها و اتصالات' },
  { key: '3', label: 'بازبینی، کنترل سلامت و ثبت' },
];

interface CbsImportLocationState {
  initialFile?: File;
  returnTo?: 'cbs' | 'links';
}

/**
 * ویزارد ۳ مرحله‌ای ورود کامل CBS و اتصالات WBS–CBS از Excel (.xlsx) و CSV UTF-8
 * (cbs.md ۱۰؛ تصمیم کاربر 1405/09/12). هم‌تراز با ویزارد ورود MSP.
 */
export default function CbsImportPage() {
  const { project } = useProjectContext();
  const can = useCbsPermissions(project);
  const navigate = useNavigate();
  const location = useLocation();
  const initialState = (location.state as CbsImportLocationState | null) ?? null;
  const [returnTo] = useState<'cbs' | 'links'>(() => initialState?.returnTo ?? 'cbs');
  const consumedInitialFile = useRef(false);

  const draftQuery = useGetCbsDraftQuery(project.id, { skip: !can.editDraft });
  const [inspectImport, inspectState] = useInspectCbsImportMutation();
  const [previewImport, previewState] = usePreviewCbsImportMutation();
  const [confirmImport, confirmState] = useConfirmCbsImportMutation();

  const isDraftProject = project.status === 'draft';
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [file, setFile] = useState<File | null>(null);
  const [inspect, setInspect] = useState<CbsImportInspectDto | null>(null);
  const [preview, setPreview] = useState<CbsImportPreviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<{ items: number; links: number } | null>(null);

  const [mode, setMode] = useState<CbsImportMode>('append');
  const [parentId, setParentId] = useState<EntityId | null>(null);
  const [cbsSheet, setCbsSheet] = useState('');
  const [headerRow, setHeaderRow] = useState(1);
  const [mapping, setMapping] = useState<CbsColumnMapping>({});
  const [defaultCostType, setDefaultCostType] = useState<CostType | null>(null);
  const [costTypeMapping, setCostTypeMapping] = useState<Record<string, CostType>>({});
  const [missingParentPolicy, setMissingParentPolicy] = useState<MissingParentPolicy>('auto_create');
  const [includeLinks, setIncludeLinks] = useState(true);
  const [linkSheet, setLinkSheet] = useState('');
  const [linkHeaderRow, setLinkHeaderRow] = useState(1);
  const [linkMapping, setLinkMapping] = useState<LinkColumnMapping>({});

  const groups = useMemo(() => (draftQuery.data?.items ?? []).filter((item) => !item.isLeaf), [draftQuery.data?.items]);
  const activeCbsSheet = useMemo(
    () => inspect?.sheets.find((s) => s.name === cbsSheet) ?? inspect?.sheets[0] ?? null,
    [inspect, cbsSheet],
  );
  const activeLinkSheet = useMemo(
    () => (includeLinks && linkSheet ? inspect?.sheets.find((s) => s.name === linkSheet) ?? null : null),
    [inspect, includeLinks, linkSheet],
  );

  useEffect(() => {
    const incoming = initialState?.initialFile;
    if (!incoming || consumedInitialFile.current || !can.editDraft || !can.importExcel) return;
    consumedInitialFile.current = true;
    navigate(location.pathname, { replace: true, state: null });
    void handleFileSelected(incoming);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [can.editDraft, can.importExcel]);

  if (!can.editDraft || !can.importExcel) {
    return (
      <Content>
        <EmptyState
          inCard
          icon="lock"
          title="دسترسی ورود اکسل CBS ندارید"
          description={
            isDraftProject
              ? 'برای ورود اقلام CBS از فایل Excel دسترسی «ویرایش نسخهٔ پیش‌نویس» (plan.edit_draft) لازم است.'
              : 'در پروژهٔ فعال، ورود اقلام جدید CBS نیازمند هر دو دسترسی plan.edit_draft و cbs.revise_budget است.'
          }
          actions={
            <LinkButton to={ROUTES.cbsEdit(project.id)} variant="primary" size="sm" icon="arrow-right">
              بازگشت به CBS
            </LinkButton>
          }
        />
      </Content>
    );
  }

  if (draftQuery.isLoading) {
    return (
      <Content>
        <SkeletonTable rows={6} />
      </Content>
    );
  }

  const draftRevision = draftQuery.data?.draftRevision ?? inspect?.draftRevision ?? 0;

  function buildOptions(): CbsImportOptions {
    return {
      cbsSheet: activeCbsSheet?.name ?? null,
      headerRow,
      mapping,
      defaultCostType,
      costTypeMapping: Object.keys(costTypeMapping).length > 0 ? costTypeMapping : null,
      missingParentPolicy,
      includeLinks,
      linkSheet: includeLinks && linkSheet ? linkSheet : null,
      linkHeaderRow: includeLinks && linkSheet ? linkHeaderRow : null,
      linkMapping: includeLinks && linkSheet ? linkMapping : null,
    };
  }

  async function handleFileSelected(chosen: File) {
    setFile(chosen);
    setInspect(null);
    setPreview(null);
    setError(null);
    setDone(null);
    try {
      const res = await inspectImport({ projectId: project.id, file: chosen }).unwrap();
      setInspect(res);
      const firstCbs = res.sheets.find((s) => s.name === res.suggestedCbsSheet) ?? res.sheets[0] ?? null;
      if (firstCbs) {
        setCbsSheet(firstCbs.name);
        setHeaderRow(firstCbs.headerRow);
        setMapping({ ...firstCbs.suggestedCbsMapping });
        setCostTypeMapping({});
      }
      const firstLink = res.suggestedLinkSheet ? res.sheets.find((s) => s.name === res.suggestedLinkSheet) ?? null : null;
      if (firstLink) {
        setIncludeLinks(true);
        setLinkSheet(firstLink.name);
        setLinkHeaderRow(firstLink.headerRow);
        setLinkMapping({ ...firstLink.suggestedLinkMapping });
      } else {
        setLinkSheet('');
        setLinkMapping({});
      }
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  function handleCbsSheetChange(sheetName: string) {
    setCbsSheet(sheetName);
    const found = inspect?.sheets.find((s) => s.name === sheetName);
    if (found) {
      setHeaderRow(found.headerRow);
      setMapping({ ...found.suggestedCbsMapping });
      setCostTypeMapping({});
    }
    if (linkSheet === sheetName) {
      setLinkSheet('');
      setLinkMapping({});
    }
  }

  function handleLinkModeChange(nextInclude: boolean, nextSheet: string) {
    setIncludeLinks(nextInclude);
    setLinkSheet(nextSheet);
    if (nextInclude && nextSheet) {
      const found = inspect?.sheets.find((s) => s.name === nextSheet);
      if (found) {
        setLinkHeaderRow(found.headerRow);
        setLinkMapping({ ...found.suggestedLinkMapping });
      }
    }
  }

  function handleMappingChange(key: CbsFieldKey, colIndex: number | null) {
    setMapping((prev) => ({ ...prev, [key]: colIndex }));
    if (key === 'costType') setCostTypeMapping({});
  }

  function handleCostTypeValueMapChange(rawValue: string, target: CostType | null) {
    setCostTypeMapping((prev) => {
      const next = { ...prev };
      if (target) next[rawValue] = target;
      else delete next[rawValue];
      return next;
    });
  }

  function handleBulkAssignUnknownCostTypes(target: CostType) {
    if (!activeCbsSheet || mapping.costType == null) return;
    const col = activeCbsSheet.columns.find((c) => c.index === mapping.costType);
    if (!col?.distinctValues) return;
    const resolved = activeCbsSheet.resolvedCostTypes ?? {};
    setCostTypeMapping((prev) => {
      const next = { ...prev };
      for (const raw of col.distinctValues ?? []) {
        if (!resolved[raw] && !next[raw]) next[raw] = target;
      }
      return next;
    });
  }

  function handleLinkMappingChange(key: LinkFieldKey, colIndex: number | null) {
    setLinkMapping((prev) => ({ ...prev, [key]: colIndex }));
  }

  async function runPreview() {
    if (!file) return;
    setError(null);
    try {
      const result = await previewImport({
        projectId: project.id,
        draftRevision,
        file,
        mode,
        parentId: mode === 'append' ? parentId : null,
        options: buildOptions(),
      }).unwrap();
      setPreview(result);
      setStep(3);
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  async function runConfirm() {
    if (!file) return;
    setError(null);
    try {
      const res = await confirmImport({
        projectId: project.id,
        draftRevision,
        file,
        mode,
        parentId: mode === 'append' ? parentId : null,
        options: buildOptions(),
      }).unwrap();
      setDone({ items: res.importedItems, links: res.importedLinks });
      toast.success(
        res.importedLinks > 0
          ? `${toFaDigits(res.importedItems)} قلم CBS و ${toFaDigits(res.importedLinks)} اتصال وارد نسخهٔ کاری شد.`
          : `${toFaDigits(res.importedItems)} قلم CBS وارد نسخهٔ کاری شد.`,
      );
    } catch (cause) {
      setError(getApiErrorMessage(cause));
    }
  }

  return (
    <Content className="col g16">
      <div className="row between wrap g12" style={{ alignItems: 'center' }}>
        <div className="col g2">
          <h2 className="t-18 fw7 tx9" style={{ margin: 0 }}>
            ورود ساختار CBS و اتصالات از Excel
          </h2>
          <span className="t-12 tx5">
            پروژهٔ {project.name} ·{' '}
            <span className="mono" dir="ltr">
              {project.code}
            </span>
          </span>
        </div>
        <div className="row g8">
          <AppButton variant="outline" size="sm" icon="download" onClick={() => downloadCbsTemplate(project.id)}>
            دانلود قالب (.xlsx)
          </AppButton>
          <LinkButton
            to={returnTo === 'links' ? ROUTES.links(project.id) : ROUTES.cbsEdit(project.id)}
            variant="ghost"
            size="sm"
            icon="arrow-right"
          >
            {returnTo === 'links' ? 'بازگشت به اتصالات WBS ↔ CBS' : 'بازگشت به ویرایش CBS'}
          </LinkButton>
        </div>
      </div>

      <Card>
        <CardBody>
          <Stepper steps={STEPS} current={done ? 4 : step} />
        </CardBody>
      </Card>

      {done ? (
        <Card>
          <CardHeader title="ورود فایل با موفقیت انجام شد" />
          <CardBody className="col g14">
            <div className="row g12" style={{ alignItems: 'center' }}>
              <IconBox icon="check-circle-2" tone="ok" />
              <div className="col g4">
                <span className="t-14 fw6">
                  {toFaDigits(done.items)} قلم CBS
                  {done.links > 0 ? ` و ${toFaDigits(done.links)} اتصال WBS ↔ CBS` : ''} در نسخهٔ کاری ثبت شد.
                </span>
                <span className="t-12 tx6">
                  {isDraftProject
                    ? 'چون پروژه در وضعیت پیش‌نویس است، تغییرات هم‌زمان در برنامهٔ مبنا هم‌گام شده‌اند.'
                    : 'برای جاری شدن تغییرات در گزارش‌ها و داشبورد، پس از بررسی نهایی در ویرایش CBS گزینهٔ «اعمال نسخه» را بزنید.'}
                </span>
              </div>
            </div>
            <Alert tone="inf" icon="info">
              پیشنهاد: پس از ورود، صفحهٔ «اتصالات WBS ↔ CBS» را برای بررسی تعادل وزن و بودجه و اقلام تخصیص‌نیافته بازبینی کنید.
            </Alert>
            <div className="row wrap g8">
              <AppButton variant="primary" icon="wallet" onClick={() => navigate(ROUTES.cbsEdit(project.id))}>
                مشاهده در ویرایش CBS
              </AppButton>
              <AppButton variant="outline" icon="link-2" onClick={() => navigate(ROUTES.links(project.id))}>
                مشاهده و تکمیل اتصالات WBS ↔ CBS
              </AppButton>
              <AppButton
                variant="ghost"
                icon="upload"
                onClick={() => {
                  setDone(null);
                  setFile(null);
                  setInspect(null);
                  setPreview(null);
                  setStep(1);
                }}
              >
                ورود فایل دیگر
              </AppButton>
            </div>
          </CardBody>
        </Card>
      ) : step === 1 ? (
        <CbsImportStep1
          file={file}
          inspect={inspect}
          inspectLoading={inspectState.isLoading}
          error={error}
          mode={mode}
          parentId={parentId}
          groups={groups}
          isDraftProject={isDraftProject}
          cbsSheet={cbsSheet}
          headerRow={headerRow}
          includeLinks={includeLinks}
          linkSheet={linkSheet}
          onModeChange={setMode}
          onParentChange={setParentId}
          onFileSelected={(chosen) => void handleFileSelected(chosen)}
          onResetFile={() => {
            setFile(null);
            setInspect(null);
            setPreview(null);
            setError(null);
          }}
          onCbsSheetChange={handleCbsSheetChange}
          onHeaderRowChange={setHeaderRow}
          onLinkModeChange={handleLinkModeChange}
          onDownloadTemplate={() => downloadCbsTemplate(project.id)}
          onNext={() => {
            setError(null);
            setStep(2);
          }}
        />
      ) : step === 2 && activeCbsSheet ? (
        <CbsImportStep2
          cbsSheet={activeCbsSheet}
          mapping={mapping}
          defaultCostType={defaultCostType}
          costTypeMapping={costTypeMapping}
          missingParentPolicy={missingParentPolicy}
          includeLinks={includeLinks}
          linkSheet={activeLinkSheet}
          linkHeaderRow={linkHeaderRow}
          linkMapping={linkMapping}
          previewLoading={previewState.isLoading}
          error={error}
          onMappingChange={handleMappingChange}
          onResetAutoMapping={() => {
            setMapping({ ...activeCbsSheet.suggestedCbsMapping });
            setCostTypeMapping({});
          }}
          onDefaultCostTypeChange={setDefaultCostType}
          onCostTypeValueMapChange={handleCostTypeValueMapChange}
          onBulkAssignUnknownCostTypes={handleBulkAssignUnknownCostTypes}
          onMissingParentPolicyChange={setMissingParentPolicy}
          onLinkHeaderRowChange={setLinkHeaderRow}
          onLinkMappingChange={handleLinkMappingChange}
          onBack={() => {
            setError(null);
            setStep(1);
          }}
          onNext={() => void runPreview()}
        />
      ) : preview ? (
        <CbsImportStep3
          preview={preview}
          confirmLoading={confirmState.isLoading}
          error={error}
          onBack={() => {
            setError(null);
            setStep(2);
          }}
          onConfirm={() => void runConfirm()}
        />
      ) : null}
    </Content>
  );
}
