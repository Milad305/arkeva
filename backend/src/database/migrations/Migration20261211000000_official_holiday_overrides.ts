import { Migration } from '@mikro-orm/migrations';

// ارتقای جدول تعطیلات رسمی سازمان به لایهٔ بازنویسی کامل (F02 ۶؛ تصمیم کاربر 1405/09/09):
//   • kind: 'added' (تعطیلی جدید/اضطراری)، 'moved' (جابه‌جایی تاریخ یا ویرایش عنوان تعطیلی پایه)، 'removed' (لغو تعطیلی پایه)
//   • replaces_date: تاریخ اصلی تعطیلی پایه هنگام جابه‌جایی یا لغو

export class Migration20261211000000_official_holiday_overrides extends Migration {
  override name = 'Migration20261211000000_official_holiday_overrides';

  override up(): void {
    this.addSql(`
alter table org_official_holiday
  drop constraint if exists org_official_holiday_org_id_date_uq,
  add column kind text not null default 'added' check (kind in ('added', 'moved', 'removed')),
  add column replaces_date date,
  add column updated_at timestamptz not null default now(),
  add constraint org_official_holiday_replaces_check check (
    (kind = 'added' and replaces_date is null) or
    (kind = 'moved' and replaces_date is not null) or
    (kind = 'removed' and replaces_date is not null and date = replaces_date)
  );

create unique index org_official_holiday_active_date_uq
  on org_official_holiday (org_id, date) where kind <> 'removed';

create unique index org_official_holiday_replaces_date_uq
  on org_official_holiday (org_id, replaces_date) where replaces_date is not null;`);
  }

  override down(): void {
    this.addSql(`
drop index if exists org_official_holiday_replaces_date_uq;
drop index if exists org_official_holiday_active_date_uq;
delete from org_official_holiday where kind <> 'added';
alter table org_official_holiday
  drop constraint if exists org_official_holiday_replaces_check,
  drop column if exists updated_at,
  drop column if exists replaces_date,
  drop column if exists kind,
  add constraint org_official_holiday_org_id_date_uq unique (org_id, date);`);
  }
}
