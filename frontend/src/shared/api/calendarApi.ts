import type { OfficialHolidayCategory, OfficialHolidaySource } from '@projeyar/shared';

import { baseApi } from '@/app/api/baseApi';
import { registerApiBehavior } from '@/app/api/behavior';
import { serverQuery } from '@/app/api/serverQuery';
import { ENDPOINTS } from '@/config/endpoints';
import type { EntityId } from '@/shared/types/api';
import { toFaDigits } from '@/shared/utils/num';

export function syncedHolidayToastMessage(prefix: string, syncedCount: number): string {
  return syncedCount > 0
    ? `${prefix} و تقویم ${toFaDigits(syncedCount)} پروژهٔ فعال/پیش‌نویس به‌طور خودکار همگام شد.`
    : `${prefix}.`;
}

// تقویم و تعطیلات رسمی کشور/سازمان (F02 ۶؛ تصمیم کاربر 1405/09/09):
//   • getOfficialHolidays: برای همهٔ کاربران واردشده (DatePicker و W28) با کش سالانه
//   • سایر عملیات: ویژهٔ مدیر سازمان (org.settings) با ابطال کش پروژه‌ها و نمودارها

export interface OfficialHolidayDto {
  id?: EntityId;
  date: string;
  title: string;
  source: OfficialHolidaySource;
  category: OfficialHolidayCategory;
  tentative: boolean;
  replacesDate?: string;
}

export interface RemovedOfficialHolidayDto {
  id: EntityId;
  date: string;
  title: string;
  category: 'solar' | 'lunar';
}

export interface OrgOfficialHolidaysAdminDto {
  year: number;
  active: OfficialHolidayDto[];
  removed: RemovedOfficialHolidayDto[];
  overridesCount: number;
}

export interface HolidayMutationResultDto {
  holiday?: OfficialHolidayDto;
  syncedProjectsCount: number;
}

const INVALIDATE_ON_ORG_CHANGE = [
  { type: 'OfficialHoliday' as const, id: 'LIST' },
  'ProjectSettings' as const,
  { type: 'Project' as const, id: 'LIST' },
  'WbsItem' as const,
  'Chart' as const,
  'FieldReport' as const,
  'Alert' as const,
  'Dashboard' as const,
];

export const calendarApi = baseApi.injectEndpoints({
  endpoints: (build) => ({
    getOfficialHolidays: build.query<OfficialHolidayDto[], number>({
      queryFn: serverQuery((year) => ENDPOINTS.CALENDAR_OFFICIAL_HOLIDAYS(year)),
      providesTags: (_result, _error, year) => [
        { type: 'OfficialHoliday', id: year },
        { type: 'OfficialHoliday', id: 'LIST' },
      ],
    }),
    getOrgOfficialHolidaysAdmin: build.query<OrgOfficialHolidaysAdminDto, number>({
      queryFn: serverQuery((year) => ENDPOINTS.ORG_OFFICIAL_HOLIDAYS(year)),
      providesTags: (_result, _error, year) => [
        { type: 'OfficialHoliday', id: `ADMIN-${year}` },
        { type: 'OfficialHoliday', id: 'LIST' },
      ],
    }),
    addOrgOfficialHoliday: build.mutation<
      HolidayMutationResultDto,
      { date: string; title: string }
    >({
      queryFn: serverQuery((body) => ({
        url: ENDPOINTS.ORG_OFFICIAL_HOLIDAYS(),
        method: 'POST',
        body,
      })),
      invalidatesTags: (_result, error) => (error ? [] : INVALIDATE_ON_ORG_CHANGE),
    }),
    overrideOrgOfficialHoliday: build.mutation<
      HolidayMutationResultDto,
      { replacesDate: string; kind: 'moved' | 'removed'; date?: string; title?: string }
    >({
      queryFn: serverQuery((body) => ({
        url: ENDPOINTS.ORG_OFFICIAL_HOLIDAYS_OVERRIDE,
        method: 'PUT',
        body,
      })),
      invalidatesTags: (_result, error) => (error ? [] : INVALIDATE_ON_ORG_CHANGE),
    }),
    updateOrgOfficialHoliday: build.mutation<
      HolidayMutationResultDto,
      { id: EntityId; date?: string; title?: string }
    >({
      queryFn: serverQuery(({ id, ...body }) => ({
        url: ENDPOINTS.ORG_OFFICIAL_HOLIDAY(id),
        method: 'PATCH',
        body,
      })),
      invalidatesTags: (_result, error) => (error ? [] : INVALIDATE_ON_ORG_CHANGE),
    }),
    deleteOrgOfficialHoliday: build.mutation<HolidayMutationResultDto, EntityId>({
      queryFn: serverQuery((id) => ({
        url: ENDPOINTS.ORG_OFFICIAL_HOLIDAY(id),
        method: 'DELETE',
      })),
      invalidatesTags: (_result, error) => (error ? [] : INVALIDATE_ON_ORG_CHANGE),
    }),
  }),
});

export const {
  useGetOfficialHolidaysQuery,
  useGetOrgOfficialHolidaysAdminQuery,
  useAddOrgOfficialHolidayMutation,
  useOverrideOrgOfficialHolidayMutation,
  useUpdateOrgOfficialHolidayMutation,
  useDeleteOrgOfficialHolidayMutation,
} = calendarApi;

registerApiBehavior({
  getOfficialHolidays: { showErrorToast: false },
  getOrgOfficialHolidaysAdmin: { showErrorToast: false },
  addOrgOfficialHoliday: { showErrorToast: false },
  overrideOrgOfficialHoliday: { showErrorToast: false },
  updateOrgOfficialHoliday: { showErrorToast: false },
  deleteOrgOfficialHoliday: { showErrorToast: true },
});
