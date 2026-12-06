import { ENDPOINTS } from '@/config/endpoints';
import { toast } from '@/shared/components/feedback/toastStore';
import type { EntityId } from '@/shared/types/api';
import { downloadCsv } from '@/shared/utils/csv';
import { downloadAuthenticatedFile } from '@/shared/utils/download';

/** دانلود قالب واقعی Excel (.xlsx) ورود اتصالات WBS–CBS از سرور (تصمیم 1405/09/12). */
export function downloadLinksTemplate(projectId?: EntityId): void {
  if (projectId) {
    void downloadAuthenticatedFile(ENDPOINTS.LINKS_IMPORT_TEMPLATE(projectId), 'links-template.xlsx').catch((err) => {
      toast.error(err instanceof Error ? err.message : 'دانلود قالب ناموفق بود.');
    });
    return;
  }
  const rows = [
    ['کد WBS', 'کد CBS', 'مقدار', 'مبلغ ریال'],
    ['1.2.1.1', 'C.1.1.4', '200', ''],
    ['1.2.1.1', 'C.4.1', '', '450000000'],
  ];
  downloadCsv('links-template', rows.map((cells) => cells.join(',')).join('\r\n'));
}
