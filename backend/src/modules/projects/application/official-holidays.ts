import { Injectable } from '@nestjs/common';
import { EntityManager, LockMode } from '@mikro-orm/postgresql';
import { Audit } from '../../../platform/audit/audit.js';
import { AppContext } from '../../../platform/context/app-context.js';
import { newId } from '../../../platform/database/ids.js';
import { NotFoundError, UnauthorizedError, ValidationFailedError } from '../../../platform/http/errors.js';
import { Outbox } from '../../../platform/outbox/outbox.js';
import { baseIranHolidays } from '../../../platform/time/iran-holidays.js';
import { fromJalali, jalaliYear, toJalali } from '../../../platform/time/jalali.js';
import { OrgOfficialHoliday, ProjectCalendar } from '../domain/project-settings.entity.js';
import { Project } from '../domain/project.entity.js';
import {
  type OfficialHoliday,
  type OrgHolidayOverride,
  type RemovedOfficialHoliday,
  type ResolvedOfficialHoliday,
  resolveOfficialHolidays,
  syncProjectOfficialHolidays,
} from '../domain/rules/calendar.js';

// تعطیلات رسمی سازمان (F02 ۶؛ تصمیم کاربر 1405/09/09):
//   • تقویم پایهٔ کشور (خورشیدی + قمری) + لایهٔ بازنویسی سازمان (افزودن، جابه‌جایی تاریخ/ویرایش عنوان، لغو)
//   • همگام‌سازی خودکار روی پروژه‌های فعال و پیش‌نویس همراه با ممیزی و انتشار ProjectSettingsChanged

export type OfficialHolidayView = ResolvedOfficialHoliday;

export interface OrgOfficialHolidaysAdminView {
  readonly year: number;
  readonly active: ResolvedOfficialHoliday[];
  readonly removed: RemovedOfficialHoliday[];
  readonly overridesCount: number;
}

export interface HolidayMutationResult {
  readonly holiday?: ResolvedOfficialHoliday;
  readonly syncedProjectsCount: number;
}

@Injectable()
export class OfficialHolidays {
  constructor(
    private readonly em: EntityManager,
    private readonly context: AppContext,
    private readonly audit: Audit,
    private readonly outbox: Outbox,
  ) {}

  /** فهرست تعطیلات فعال یک سال شمسی برای W28، ویزارد و DatePicker. */
  async forYear(year: number): Promise<OfficialHolidayView[]> {
    const overrides = await this.loadOverrides(this.em, [year]);
    return resolveOfficialHolidays(year, overrides).active;
  }

  /** فهرست مدیریتی یک سال شمسی شامل تعطیلات فعال و موارد لغوشدهٔ تقویم پایه (org.settings). */
  async forYearAdmin(year: number): Promise<OrgOfficialHolidaysAdminView> {
    const overrides = await this.loadOverrides(this.em, [year]);
    const resolved = resolveOfficialHolidays(year, overrides);
    const overridesCount = overrides.filter(
      (item) => jalaliYear(item.date) === year || (item.replacesDate !== null && jalaliYear(item.replacesDate) === year),
    ).length;
    return { year, active: resolved.active, removed: resolved.removed, overridesCount };
  }

  /** همهٔ تعطیلات رسمی فعال چند سال (پیش‌نمایش ویزارد و ساخت تقویم). */
  async forYears(years: readonly number[]): Promise<OfficialHoliday[]> {
    if (years.length === 0) return [];
    const overrides = await this.loadOverrides(this.em, years);
    return years.flatMap((year) => resolveOfficialHolidays(year, overrides).active);
  }

  /** `POST /org/official-holidays` — افزودن تعطیلی رسمی جدید یا اضطراری (org.settings). */
  async add(input: { readonly date: string; readonly title: string }): Promise<HolidayMutationResult & OfficialHolidayView> {
    const actor = this.requireActor();
    const title = this.requireTitle(input.title);
    const year = jalaliYear(input.date);
    if ((await this.forYear(year)).some((holiday) => holiday.date === input.date)) {
      throw new ValidationFailedError([{ field: 'date', message: 'این روز از پیش در فهرست تعطیلات رسمی هست.' }]);
    }

    return this.em.transactional(async (tx) => {
      const id = newId();
      tx.create(OrgOfficialHoliday, {
        id,
        orgId: actor.orgId,
        kind: 'added',
        date: input.date,
        replacesDate: null,
        title,
        createdByUserId: actor.userId,
      });
      this.audit.record(tx, {
        action: 'org.official_holiday_added',
        entityType: 'OrgOfficialHoliday',
        entityId: id,
        after: { kind: 'added', date: input.date, title },
      });
      const syncedProjectsCount = await this.syncProjects(tx, [year]);
      const view: OfficialHolidayView = { id, date: input.date, title, source: 'org', category: 'custom', tentative: false };
      return { ...view, holiday: view, syncedProjectsCount };
    });
  }

  /** `PUT /org/official-holidays/override` — جابه‌جایی تاریخ، ویرایش عنوان یا لغو یک تعطیلی پایهٔ کشور. */
  async overrideBase(input: {
    readonly replacesDate: string;
    readonly kind: 'moved' | 'removed';
    readonly date?: string;
    readonly title?: string;
  }): Promise<HolidayMutationResult> {
    const actor = this.requireActor();
    const baseYear = jalaliYear(input.replacesDate);
    const baseHoliday = baseIranHolidays(baseYear).find((item) => item.date === input.replacesDate);
    if (!baseHoliday) {
      throw new ValidationFailedError([{ field: 'replacesDate', message: 'این تاریخ در تقویم پایهٔ کشور وجود ندارد.' }]);
    }

    const targetDate = input.kind === 'removed' ? input.replacesDate : (input.date ?? input.replacesDate);
    const targetTitle = input.kind === 'removed' ? baseHoliday.title : this.requireTitle(input.title ?? baseHoliday.title);
    const targetYear = jalaliYear(targetDate);

    return this.em.transactional(async (tx) => {
      const existing = await tx.findOne(OrgOfficialHoliday, { replacesDate: input.replacesDate }, { lockMode: LockMode.PESSIMISTIC_WRITE });
      if (input.kind === 'moved') {
        await this.ensureDateFree(tx, targetYear, targetDate, input.replacesDate, existing?.id);
      }

      const previousDate = existing ? existing.date : input.replacesDate;
      const entityId = existing?.id ?? newId();
      if (existing) {
        existing.kind = input.kind;
        existing.date = targetDate;
        existing.title = targetTitle;
      } else {
        tx.create(OrgOfficialHoliday, {
          id: entityId,
          orgId: actor.orgId,
          kind: input.kind,
          date: targetDate,
          replacesDate: input.replacesDate,
          title: targetTitle,
          createdByUserId: actor.userId,
        });
      }

      this.audit.record(tx, {
        action: input.kind === 'removed' ? 'org.official_holiday_removed' : 'org.official_holiday_moved',
        entityType: 'OrgOfficialHoliday',
        entityId,
        before: { date: previousDate, title: existing?.title ?? baseHoliday.title },
        after: { kind: input.kind, date: targetDate, replacesDate: input.replacesDate, title: targetTitle },
      });

      const movedDates = input.kind === 'moved' && previousDate !== targetDate ? new Map([[previousDate, targetDate]]) : new Map<string, string>();
      const syncedProjectsCount = await this.syncProjects(tx, [baseYear, jalaliYear(previousDate), targetYear], movedDates);
      const holiday: ResolvedOfficialHoliday | undefined =
        input.kind === 'moved'
          ? {
              id: entityId,
              date: targetDate,
              title: targetTitle,
              source: 'moved',
              category: baseHoliday.category,
              tentative: false,
              replacesDate: input.replacesDate,
            }
          : undefined;
      return { holiday, syncedProjectsCount };
    });
  }

  /** `PATCH /org/official-holidays/:holidayId` — ویرایش تاریخ یا عنوان یک رکورد افزوده یا جابه‌جاشدهٔ سازمان. */
  async update(holidayId: string, input: { readonly date?: string; readonly title?: string }): Promise<HolidayMutationResult> {
    this.requireActor();
    return this.em.transactional(async (tx) => {
      const row = await tx.findOne(OrgOfficialHoliday, { id: holidayId }, { lockMode: LockMode.PESSIMISTIC_WRITE });
      if (!row || row.kind === 'removed') throw new NotFoundError('NOT_FOUND');

      const nextDate = input.date ?? row.date;
      const nextTitle = input.title !== undefined ? this.requireTitle(input.title) : row.title;
      const nextYear = jalaliYear(nextDate);
      const replacesDate = row.replacesDate ?? null;
      await this.ensureDateFree(tx, nextYear, nextDate, replacesDate, row.id);

      const before = { date: row.date, title: row.title, kind: row.kind };
      const oldYear = jalaliYear(row.date);
      const movedDates = row.date !== nextDate ? new Map([[row.date, nextDate]]) : new Map<string, string>();

      row.date = nextDate;
      row.title = nextTitle;
      this.audit.record(tx, {
        action: 'org.official_holiday_updated',
        entityType: 'OrgOfficialHoliday',
        entityId: row.id,
        before,
        after: { date: nextDate, title: nextTitle, kind: row.kind },
      });

      const syncedProjectsCount = await this.syncProjects(tx, [oldYear, nextYear], movedDates);
      const baseCat = replacesDate ? baseIranHolidays(jalaliYear(replacesDate)).find((item) => item.date === replacesDate)?.category : undefined;
      return {
        holiday: {
          id: row.id,
          date: row.date,
          title: row.title,
          source: row.kind === 'moved' ? 'moved' : 'org',
          category: baseCat ?? 'custom',
          tentative: false,
          ...(replacesDate ? { replacesDate } : {}),
        },
        syncedProjectsCount,
      };
    });
  }

  /** `DELETE /org/official-holidays/:holidayId` — حذف تعطیلی افزوده یا بازگردانی تعطیلی پایه به حالت پیش‌فرض. */
  async remove(holidayId: string): Promise<HolidayMutationResult> {
    this.requireActor();
    return this.em.transactional(async (tx) => {
      const row = await tx.findOne(OrgOfficialHoliday, { id: holidayId }, { lockMode: LockMode.PESSIMISTIC_WRITE });
      if (!row) throw new NotFoundError('NOT_FOUND');

      const affectedYears = [jalaliYear(row.date), ...(row.replacesDate ? [jalaliYear(row.replacesDate)] : [])];
      const movedDates = row.kind === 'moved' && row.replacesDate && row.date !== row.replacesDate ? new Map([[row.date, row.replacesDate]]) : new Map<string, string>();
      const snapshot = { kind: row.kind, date: row.date, replacesDate: row.replacesDate, title: row.title };

      tx.remove(row);
      this.audit.record(tx, {
        action: row.replacesDate ? 'org.official_holiday_restored' : 'org.official_holiday_deleted',
        entityType: 'OrgOfficialHoliday',
        entityId: row.id,
        before: snapshot,
      });

      const syncedProjectsCount = await this.syncProjects(tx, affectedYears, movedDates);
      return { syncedProjectsCount };
    });
  }

  private requireActor() {
    const actor = this.context.actor;
    if (!actor) throw new UnauthorizedError();
    return actor;
  }

  private requireTitle(raw: string): string {
    const title = raw.trim();
    if (!title) throw new ValidationFailedError([{ field: 'title', message: 'عنوان تعطیلی را بنویسید.' }]);
    return title;
  }

  private async ensureDateFree(
    tx: EntityManager,
    year: number,
    targetDate: string,
    replacesDate: string | null,
    ignoreId?: string,
  ): Promise<void> {
    const overrides = (await this.loadOverrides(tx, [year])).filter((item) => item.id !== ignoreId);
    const active = resolveOfficialHolidays(year, overrides).active;
    const collision = active.find((item) => item.date === targetDate && item.date !== replacesDate);
    if (collision) {
      throw new ValidationFailedError([{ field: 'date', message: `این روز از پیش در فهرست تعطیلات رسمی هست («${collision.title}»).` }]);
    }
  }

  private async syncProjects(
    tx: EntityManager,
    years: readonly number[],
    movedDates: ReadonlyMap<string, string> = new Map(),
  ): Promise<number> {
    await tx.flush();
    const uniqueYears = [...new Set(years)];
    if (uniqueYears.length === 0) return 0;

    const overrides = await this.loadOverrides(tx, uniqueYears);
    const resolvedByYear = new Map<number, readonly OfficialHoliday[]>(
      uniqueYears.map((year) => [year, resolveOfficialHolidays(year, overrides).active]),
    );

    const openProjects = await tx.find(
      Project,
      { status: { $in: ['draft', 'active'] }, deletionRequestedAt: null },
      { fields: ['id'] },
    );
    if (openProjects.length === 0) return 0;

    const calendars = await tx.find(
      ProjectCalendar,
      { projectId: { $in: openProjects.map((project) => project.id) } },
      { lockMode: LockMode.PESSIMISTIC_WRITE },
    );

    let synced = 0;
    for (const calendar of calendars) {
      const next = syncProjectOfficialHolidays(calendar.holidays, resolvedByYear, movedDates);
      if (JSON.stringify(calendar.holidays) === JSON.stringify(next)) continue;
      const beforeHolidays = calendar.holidays;
      calendar.holidays = next;
      this.audit.record(tx, {
        action: 'project.settings_updated',
        entityType: 'Project',
        entityId: calendar.projectId,
        projectId: calendar.projectId,
        before: { section: 'calendar', holidays: beforeHolidays },
        after: { section: 'calendar', holidays: next },
      });
      await this.outbox.emit(tx, {
        type: 'ProjectSettingsChanged',
        projectId: calendar.projectId,
        payload: { v: 1, section: 'calendar', fields: ['holidays'] },
      });
      synced += 1;
    }
    return synced;
  }

  private async loadOverrides(em: EntityManager, years: readonly number[]): Promise<OrgHolidayOverride[]> {
    if (years.length === 0) return [];
    const from = fromJalali(Math.min(...years), 1, 1);
    const to = fromJalali(Math.max(...years) + 1, 1, 1);
    if (!from || !to) return [];
    const rows = await em.find(
      OrgOfficialHoliday,
      { $or: [{ date: { $gte: from, $lt: to } }, { replacesDate: { $gte: from, $lt: to } }] },
      { orderBy: { date: 'asc' } },
    );
    const yearSet = new Set(years);
    return rows
      .filter((row) => yearSet.has(toJalali(row.date).year) || (Boolean(row.replacesDate) && yearSet.has(toJalali(row.replacesDate ?? row.date).year)))
      .map((row) => ({
        id: row.id,
        kind: row.kind,
        date: row.date,
        replacesDate: row.replacesDate ?? null,
        title: row.title,
      }));
  }
}
