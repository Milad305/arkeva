import type { Permission, PermissionScope } from '@projeyar/shared';
import type { Actor } from '../context/app-context.js';

// دسترسی حل‌شدهٔ یک کاربر (access-control.md ۵.۲): اجتماع نقش‌ها در هر پروژه با وسیع‌ترین scope.
// پیاده‌سازی را ماژول team می‌دهد (عضویت مال اوست)؛ platform فقط این قرارداد را می‌شناسد.

export interface ResolvedAccess {
  readonly isOrgAdmin: boolean;
  /** اجتماع کد نقش‌ها در پروژه‌ها و سطح سازمان — فقط نمایشی («rolesInProject» نشست). */
  readonly roleCodes: ReadonlySet<string>;
  /** دسترسی‌های سطح سازمان (UserOrgRole؛ تصمیم کاربر 1405/09/12). */
  readonly orgPermissions: ReadonlyMap<Permission, PermissionScope>;
  /** پروژه ← کد ← دامنه. فقط عضویت‌های فعال و دسترسی‌های سازمانیِ جاری روی پروژه‌های سازمان. */
  readonly projects: ReadonlyMap<string, ReadonlyMap<Permission, PermissionScope>>;
}

export abstract class AccessResolver {
  abstract resolve(actor: Actor): Promise<ResolvedAccess>;
}

/** آیا کاربر این کد دسترسی را از طریق مدیر سازمان یا نقش سطح سازمان دارد. */
export function hasOrgPermission(access: ResolvedAccess, code: Permission): boolean {
  return access.isOrgAdmin || access.orgPermissions.has(code);
}

/** پروژه‌هایی که کاربر در آن‌ها این کد را دارد — برای فهرست‌های سطح سازمان. */
export function projectsWith(access: ResolvedAccess, code: Permission): string[] {
  return [...access.projects].filter(([, codes]) => codes.has(code)).map(([projectId]) => projectId);
}
