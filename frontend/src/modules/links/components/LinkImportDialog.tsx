import { AppButton } from '@/shared/components/ui/AppButton';
import { Dropzone } from '@/shared/components/ui/Dropzone';
import { Modal } from '@/shared/components/ui/Modal';
import type { EntityId } from '@/shared/types/api';
import { downloadCbsTemplate } from '@/modules/cbs/services/cbsExport';

export interface LinkImportDialogProps {
  projectId: EntityId;
  onFileSelected: (file: File) => void;
  onClose: () => void;
}

/**
 * پاپ‌آپ دریافت فایل Excel/CSV از صفحهٔ اتصالات WBS ↔ CBS (W15):
 * پس از انتخاب فایل، ادامهٔ روند در ویزارد یکپارچهٔ ورود CBS و اتصالات (`/projects/:projectId/cbs/import`)
 * انجام می‌شود تا دودستگی ایجاد نشود.
 */
export function LinkImportDialog({ projectId, onFileSelected, onClose }: LinkImportDialogProps) {
  return (
    <Modal
      isOpen
      onClose={onClose}
      title="ورود از Excel"
      description="فایل Excel (.xlsx) یا CSV را انتخاب کنید؛ ادامهٔ تطبیق ستون‌ها، بررسی سلامت و ثبت اتصالات در صفحهٔ یکپارچهٔ ورود CBS انجام می‌شود."
      size="md"
      footer={
        <div className="row between wrap g8" style={{ width: '100%' }}>
          <AppButton variant="ghost" size="sm" icon="download" onClick={() => downloadCbsTemplate(projectId)}>
            دانلود قالب (.xlsx)
          </AppButton>
          <AppButton variant="outline" size="sm" onClick={onClose}>
            انصراف
          </AppButton>
        </div>
      }
    >
      <Dropzone
        accept=".xlsx,.csv"
        icon="file-spreadsheet"
        title="فایل Excel (.xlsx) یا CSV را اینجا رها کنید یا انتخاب نمایید"
        description="پشتیبانی از فایل‌های چندبرگه‌ای CBS و اتصالات WBS ↔ CBS"
        hint="حداکثر ۲۰ مگابایت · پس از انتخاب فایل، ویزارد کامل تطبیق و کنترل سلامت باز می‌شود"
        onFiles={(files) => {
          const chosen = files[0];
          if (chosen) onFileSelected(chosen);
        }}
      />
    </Modal>
  );
}
