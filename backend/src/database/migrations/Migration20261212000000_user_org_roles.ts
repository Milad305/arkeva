import { Migration } from '@mikro-orm/migrations';
import { APP_DB_ROLE } from '../system-ids.js';

// نقش سطح سازمان کاربر (UserOrgRole) و اختیاری شدن پروژه در دعوت (F01 ۵.۶؛ تصمیم کاربر 1405/09/12):
//   • user_org_role: تخصیص هر نقش سیستمی یا سفارشی W27 در سطح سازمان به کاربر (جدول مستأجر با RLS)
//   • invitation.project_id nullable + قید تطابق project_id و role_codes

export class Migration20261212000000_user_org_roles extends Migration {
  override name = 'Migration20261212000000_user_org_roles';

  override up(): void {
    this.addSql(`
create table user_org_role (
  org_id uuid not null references organization (id) on delete cascade,
  user_id uuid not null,
  role_id uuid not null references role (id) on delete restrict,
  created_at timestamptz not null default now(),
  primary key (org_id, user_id, role_id),
  constraint user_org_role_user_fk foreign key (org_id, user_id) references app_user (org_id, id) on delete cascade
);
create index user_org_role_user_idx on user_org_role (org_id, user_id);
create index user_org_role_role_idx on user_org_role (org_id, role_id);

alter table user_org_role enable row level security;
create policy user_org_role_tenant on user_org_role
  using (org_id = app_current_org())
  with check (org_id = app_current_org());

grant select, insert, delete on user_org_role to ${APP_DB_ROLE};`);

    this.addSql(`
alter table invitation
  alter column project_id drop not null,
  drop constraint if exists invitation_role_codes_check,
  add constraint invitation_project_roles_check check (
    (project_id is null and cardinality(role_codes) = 0) or
    (project_id is not null and cardinality(role_codes) > 0)
  );`);
  }

  override down(): void {
    this.addSql(`
delete from invitation where project_id is null;
alter table invitation
  drop constraint if exists invitation_project_roles_check,
  alter column project_id set not null,
  add constraint invitation_role_codes_check check (cardinality(role_codes) > 0);`);

    this.addSql(`drop table if exists user_org_role;`);
  }
}
