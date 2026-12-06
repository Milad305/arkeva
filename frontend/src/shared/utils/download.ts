import { store } from '@/app/store';
import { env } from '@/config/env';

/** دانلود فایل باینری (مثل قالب .xlsx) از API با توکن احراز هویت نشست جاری. */
export async function downloadAuthenticatedFile(endpoint: string, fileName: string): Promise<void> {
  const token = store.getState().auth.accessToken;
  const headers: Record<string, string> = { 'X-Requested-With': 'projeyar' };
  if (token) headers['Authorization'] = `Bearer ${token}`;

  const response = await fetch(`${env.VITE_API_BASE_URL}${endpoint}`, {
    method: 'GET',
    credentials: 'same-origin',
    headers,
  });
  if (!response.ok) {
    throw new Error('دانلود فایل قالب از سرور ناموفق بود. دوباره تلاش کنید.');
  }
  const blob = await response.blob();
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = fileName;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}
