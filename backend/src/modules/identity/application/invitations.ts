import { Injectable } from '@nestjs/common';
import { EntityManager, LockMode } from '@mikro-orm/postgresql';
import { randomInt } from 'node:crypto';
import { type ProjectRoleCode, SYSTEM_ROLES, type SystemRole, WEB_PANEL_ROLES } from '@projeyar/shared';
import { Audit } from '../../../platform/audit/audit.js';
import { Clock } from '../../../platform/clock/clock.js';
import { AppContext } from '../../../platform/context/app-context.js';
import { ConflictError, DomainError, ForbiddenError, NotFoundError, UnauthorizedError, ValidationFailedError } from '../../../platform/http/errors.js';
import { SmsSender } from '../../../platform/messaging/sms-sender.js';
import { projectsWith } from '../../../platform/security/access.js';
import { Invitation, INVITATION_TTL_DAYS, newInviteCode } from '../domain/invitation.entity.js';
import { Organization } from '../domain/organization.entity.js';
import { Role, UserOrgRole } from '../domain/role.entity.js';
import { sha256 } from '../infrastructure/secrets.js';
import { DEFAULT_PREFERENCES, User } from '../domain/user.entity.js';
import { OrgUsers } from './org-users.js';
import { MembershipPort, ProjectCatalog } from './ports.js';

// دعوت (F01 ۵.۶؛ تصمیم‌های کاربر 1405/08/22 و 1405/09/12): موبایل همیشه لازم، ایمیل اختیاری؛ پروژه
// و نقش پروژه‌ای با users.manage اختیاری است و نقش‌های سطح سازمان (UserOrgRole) نیز قابل تعیین‌اند.
// کاربر invited همان لحظه ساخته می‌شود و با «فراموشی رمز» فعال می‌شود. ۷ روز اعتبار (AC-AC-09).

const DAY = 86_400_000;

/** تبدیل ارقام فارسی/عربی به لاتین و حذف فاصله و خط تیره برای شمارهٔ موبایل. */
function normalizeMobile(raw: string): string {
  return raw
    .replace(/[۰-۹]/g, (ch) => String(ch.charCodeAt(0) - 0x06f0))
    .replace(/[٠-٩]/g, (ch) => String(ch.charCodeAt(0) - 0x0660))
    .replace(/[\s-]/g, '');
}

/** کد دعوت تازه و هش آن (OD-20)؛ کد فقط در پیامک و پاسخ همین درخواست. */
function freshCode(): { code: string; hash: string } {
  const code = newInviteCode((max) => randomInt(0, max));
  return { code, hash: sha256(code) };
}

export interface InviteInput {
  readonly fullName: string;
  readonly mobile: string;
  readonly email?: string | null;
  readonly projectId?: string | null;
  readonly roles?: readonly ProjectRoleCode[];
  readonly orgRoleIds?: readonly string[];
  readonly sendSms?: boolean;
}

export interface InviteNotification {
  readonly mobile: string;
  readonly fullName: string;
  readonly orgName: string;
  readonly projectName: string | null;
  readonly roles: readonly ProjectRoleCode[];
  readonly inviteCode: string;
}

/** برچسب کوتاه نقش‌های وب برای پارامتر ROLE در قالب پیامک دعوت پروژه‌ای. */
function formatWebRolesLabel(webRoles: readonly ProjectRoleCode[]): string {
  const names = webRoles.map((role) => SYSTEM_ROLES[role]);
  if (names.length === 1) return names[0] ?? 'عضو پروژه';
  const joined = names.join(' و ');
  return joined.length <= 25 ? joined : 'چند نقش';
}

@Injectable()
export class Invitations {
  constructor(
    private readonly em: EntityManager,
    private readonly context: AppContext,
    private readonly clock: Clock,
    private readonly audit: Audit,
    private readonly sms: SmsSender,
    private readonly orgUsers: OrgUsers,
    private readonly projects: ProjectCatalog,
    private readonly memberships: MembershipPort,
  ) {}

  /** `POST /invitations` — users.invite؛ دعوت بدون پروژه یا با نقش سطح سازمان نیازمند users.manage. */
  async invite(input: InviteInput): Promise<{ invitationId: string; inviteCode: string; smsSent: boolean }> {
    const actor = this.actor();
    const fullName = input.fullName.trim();
    const mobile = normalizeMobile(input.mobile);
    const email = input.email?.trim() || null;
    const projectId = input.projectId ?? null;
    const roles = input.roles ?? [];
    const orgRoleIds = [...new Set(input.orgRoleIds ?? [])];

    const errors: { field: string; message: string }[] = [];
    if (!fullName) errors.push({ field: 'fullName', message: 'نام دعوت‌شده را بنویسید.' });
    if (!/^09\d{9}$/.test(mobile)) errors.push({ field: 'mobile', message: 'شمارهٔ همراه را مثل 09121234567 بنویسید.' });
    if (email && !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) errors.push({ field: 'email', message: 'نشانی ایمیل درست نیست.' });
    if (projectId && roles.length === 0) errors.push({ field: 'roles', message: 'برای پروژهٔ انتخاب‌شده دست‌کم یک نقش انتخاب کنید.' });
    if (!projectId && roles.length > 0) errors.push({ field: 'projectId', message: 'برای تخصیص نقش پروژه‌ای ابتدا پروژه را انتخاب کنید.' });
    if (errors.length > 0) throw new ValidationFailedError(errors);

    if (!projectId || orgRoleIds.length > 0) this.assertProjectScope(null);
    const project = projectId ? await this.writableProject(projectId) : null;
    if (orgRoleIds.length > 0) await this.validateOrgRoles(this.em, orgRoleIds);
    const now = this.clock.now();

    const created = await this.em.transactional((tx) =>
      this.createWithin(
        tx,
        { orgId: actor.orgId, actorUserId: actor.userId, projectId: project?.id ?? null, fullName, mobile, email, roles, orgRoleIds },
        now,
      ),
    );
    // برای کاربر بی‌نقش و بی‌پروژه به‌صورت پیش‌فرض پیامک دعوت وب فرستاده نمی‌شود تا هنگام تخصیص پروژه پیامک متناسب با نقش (وب یا اپ) برود
    const shouldNotify = input.sendSms ?? Boolean(project || orgRoleIds.length > 0);
    if (shouldNotify) {
      await this.notify({
        mobile,
        fullName,
        orgName: created.orgName,
        projectName: project?.name ?? null,
        roles,
        inviteCode: created.inviteCode,
      });
    }
    // کد دعوت یک بار به دعوت‌کننده هم برمی‌گردد تا QR آن را در کارگاه نشان دهد (OD-20)
    return { invitationId: created.invitationId, inviteCode: created.inviteCode, smsSent: shouldNotify };
  }

  /**
   * هستهٔ دعوت درون تراکنش فراخواننده (W26 و ساخت پروژه از ویزارد، F02 ۵.۴). دسترسی و اعتبار ورودی را
   * فراخواننده سنجیده است؛ اینجا یکتایی سراسری، دعوت تکراری و سهم مجوز. پیامک با `notify` پس از commit.
   */
  async createWithin(
    tx: EntityManager,
    input: {
      readonly orgId: string;
      readonly actorUserId: string;
      readonly projectId: string | null;
      readonly fullName: string;
      readonly mobile: string;
      readonly email: string | null;
      readonly roles: readonly ProjectRoleCode[];
      readonly orgRoleIds?: readonly string[];
    },
    now: Date,
  ): Promise<{ invitationId: string; inviteCode: string; orgName: string }> {
    const { mobile, email } = input;
    const existing = await tx.findOne(User, { mobile });
    if (existing && existing.status !== 'invited') throw new ConflictError('IDENTITY_TAKEN');
    if (!existing && (await this.takenGlobally(tx, mobile, email))) throw new ConflictError('IDENTITY_TAKEN');
    if (existing) {
      const pending = await tx.count(Invitation, { userId: existing.id, projectId: input.projectId, status: 'pending', expiresAt: { $gt: now } });
      if (pending > 0) throw new ConflictError('MEMBER_ALREADY_ACTIVE', { reason: 'pending_invitation' });
    }
    // کاربر invited با دعوت معتبر دیگر از پیش سهم دارد؛ تازه یا منقضی سهم تازه می‌گیرد
    const holdsSeat = existing ? (await tx.count(Invitation, { userId: existing.id, status: 'pending', expiresAt: { $gt: now } })) > 0 : false;
    if (!holdsSeat) {
      const seats = await this.orgUsers.seats(tx);
      if (seats.used >= seats.limit) throw new ConflictError('SEATS_FULL', { limit: seats.limit });
    }
    const user =
      existing ??
      tx.create(User, {
        orgId: input.orgId,
        fullName: input.fullName,
        mobile,
        email,
        passwordHash: null,
        twoFactorEnabled: true,
        status: 'invited',
        isOrgAdmin: false,
        preferences: { ...DEFAULT_PREFERENCES },
        passwordHistory: [],
      });
    await tx.flush();
    const orgRoleIds = [...new Set(input.orgRoleIds ?? [])];
    if (orgRoleIds.length > 0) {
      const existingOrgRoles = new Set((await tx.find(UserOrgRole, { userId: user.id })).map((row) => row.roleId));
      for (const roleId of orgRoleIds) {
        if (!existingOrgRoles.has(roleId)) tx.create(UserOrgRole, { orgId: input.orgId, userId: user.id, roleId, createdAt: now });
      }
    }
    const code = freshCode();
    const invitation = tx.create(Invitation, {
      orgId: input.orgId,
      userId: user.id,
      projectId: input.projectId,
      channel: email ? 'email' : 'sms',
      target: email ?? mobile,
      roleCodes: input.projectId ? [...new Set(input.roles)] : [],
      status: 'pending',
      sentAt: now,
      expiresAt: new Date(now.getTime() + INVITATION_TTL_DAYS * DAY),
      acceptedAt: null,
      createdByUserId: input.actorUserId,
      inviteCodeHash: code.hash,
    });
    this.audit.record(tx, {
      action: 'user.invited',
      entityType: 'User',
      entityId: user.id,
      projectId: input.projectId,
      after: { fullName: user.fullName, projectId: input.projectId, roles: invitation.roleCodes, orgRoleIds },
    });
    const org = await tx.findOne(Organization, { id: input.orgId }, { fields: ['name'] });
    return { invitationId: invitation.id, inviteCode: code.code, orgName: org?.name ?? 'پروژه‌یار' };
  }

  /** دعوت پروژه‌ای برای کاربری که از پیش در سازمان با وضعیت invited ثبت شده است (مثلاً مخاطب بی‌‌پروژه در W26). */
  async inviteExistingUser(
    userId: string,
    projectId: string,
    roles: readonly ProjectRoleCode[],
  ): Promise<{ invitationId: string; inviteCode: string } | null> {
    const user = await this.em.findOne(User, { id: userId });
    if (!user || user.status !== 'invited') return null;
    return this.invite({
      fullName: user.fullName,
      mobile: user.mobile,
      email: user.email,
      projectId,
      roles,
    });
  }

  /** شناسهٔ کاربرانی که همین الان دعوت در انتظارِ معتبر برای این پروژه دارند (W16). */
  async pendingUserIdsForProject(projectId: string, userIds: readonly string[]): Promise<Set<string>> {
    if (userIds.length === 0) return new Set();
    const now = this.clock.now();
    const rows = await this.em.find(
      Invitation,
      { projectId, userId: { $in: [...userIds] }, status: 'pending', expiresAt: { $gt: now } },
      { fields: ['userId'] },
    );
    return new Set(rows.map((row) => row.userId));
  }

  /** `POST /invitations/:id/resend` — مهلت تازهٔ ۷ روز؛ دعوت منقضی دوباره سهم می‌گیرد. */
  /** دعوت‌های در انتظار و منقضی یک پروژه (W16)؛ هدف را فراخواننده بی team.manage پنهان می‌کند. */
  async forProject(projectId: string) {
    const now = this.clock.now();
    const rows = await this.em.find(Invitation, { projectId, status: { $in: ['pending', 'expired'] } }, { orderBy: { sentAt: 'desc' } });
    const users = new Map(
      (await this.em.find(User, { id: { $in: rows.map((row) => row.userId) } }, { fields: ['fullName'] })).map((user) => [user.id, user.fullName]),
    );
    return rows.map((row) => ({
      id: row.id,
      channel: row.channel,
      target: row.target,
      fullName: users.get(row.userId) ?? null,
      roles: row.roleCodes,
      sentAt: row.sentAt.toISOString(),
      expiresAt: row.expiresAt.toISOString(),
      status: row.isPendingAt(now) ? ('pending' as const) : ('expired' as const),
    }));
  }

  async resend(invitationId: string): Promise<{ ok: true; inviteCode: string }> {
    const now = this.clock.now();
    const sent = await this.em.transactional(async (tx) => {
      const invitation = await this.load(tx, invitationId);
      if (invitation.status !== 'pending' && invitation.status !== 'expired') throw new ConflictError('INVITATION_NOT_FOUND');
      if (!invitation.isPendingAt(now)) {
        const seats = await this.orgUsers.seats(tx);
        if (seats.used >= seats.limit) throw new ConflictError('SEATS_FULL', { limit: seats.limit });
      }
      invitation.status = 'pending';
      invitation.sentAt = now;
      invitation.expiresAt = new Date(now.getTime() + INVITATION_TTL_DAYS * DAY);
      // کد تازه؛ کد قبلی دیگر کار نمی‌کند (OD-20)
      const code = freshCode();
      invitation.inviteCodeHash = code.hash;
      const user = await tx.findOneOrFail(User, { id: invitation.userId });
      const org = await tx.findOne(Organization, { id: invitation.orgId }, { fields: ['name'] });
      const project = invitation.projectId ? (await this.projects.list()).find((entry) => entry.id === invitation.projectId) : undefined;
      return {
        mobile: user.mobile,
        fullName: user.fullName,
        orgName: org?.name ?? 'پروژه‌یار',
        projectName: project?.name ?? null,
        roles: invitation.roleCodes as ProjectRoleCode[],
        inviteCode: code.code,
      };
    });
    await this.notify(sent);
    return { ok: true, inviteCode: sent.inviteCode };
  }

  /** `DELETE /invitations/:id` — لغو؛ کاربر invited می‌ماند ولی سهم مجوز آزاد می‌شود. */
  async revoke(invitationId: string): Promise<{ ok: true }> {
    await this.em.transactional(async (tx) => {
      const invitation = await this.load(tx, invitationId);
      if (invitation.status === 'accepted') throw new ConflictError('INVITATION_NOT_FOUND');
      invitation.status = 'revoked';
      invitation.inviteCodeHash = null;
      this.audit.record(tx, {
        action: 'user.invitation_revoked',
        entityType: 'User',
        entityId: invitation.userId,
        projectId: invitation.projectId,
        before: { status: 'pending' },
        after: { status: 'revoked' },
      });
    });
    return { ok: true };
  }

  /**
   * پذیرش دعوت‌های معتبر کاربر invited هنگام ساخت رمز (تصمیم کاربر 1405/08/22) — درون تراکنش بازیابی
   * رمز. هیچ دعوت معتبری نباشد: INVITATION_EXPIRED.
   */
  async acceptPending(tx: EntityManager, user: User, now: Date): Promise<ProjectRoleCode[]> {
    const invitations = await tx.find(Invitation, { userId: user.id, status: 'pending' }, { lockMode: LockMode.PESSIMISTIC_WRITE });
    const valid = invitations.filter((invitation) => invitation.expiresAt > now);
    if (valid.length === 0) throw new DomainError('INVITATION_EXPIRED', 403);
    const roles: ProjectRoleCode[] = [];
    for (const invitation of valid) {
      const granted = invitation.roleCodes as ProjectRoleCode[];
      if (invitation.projectId && granted.length > 0) {
        await this.memberships.addMember(tx, { orgId: user.orgId, projectId: invitation.projectId, userId: user.id, roles: granted });
        roles.push(...granted);
      }
      invitation.status = 'accepted';
      invitation.acceptedAt = now;
      invitation.inviteCodeHash = null;
    }
    return roles;
  }

  private async load(tx: EntityManager, id: string): Promise<Invitation> {
    const invitation = await tx.findOne(Invitation, { id }, { lockMode: LockMode.PESSIMISTIC_WRITE });
    if (!invitation) throw new NotFoundError('INVITATION_NOT_FOUND');
    this.assertProjectScope(invitation.projectId ?? null);
    return invitation;
  }

  /** مدیر پروژه با users.invite فقط در پروژه‌های خودش؛ دعوت بدون پروژه نیازمند users.manage است. */
  assertProjectScope(projectId: string | null): void {
    const access = this.context.access;
    if (!access) throw new UnauthorizedError();
    if (access.isOrgAdmin || access.orgPermissions.has('users.manage') || projectsWith(access, 'users.manage').length > 0) return;
    if (!projectId) throw new ForbiddenError('PERMISSION_DENIED', { requiredPermission: 'users.manage' });
    if (!projectsWith(access, 'users.invite').includes(projectId)) throw new ForbiddenError('PERMISSION_DENIED', { requiredPermission: 'users.invite' });
  }

  private async validateOrgRoles(em: EntityManager, roleIds: readonly string[]): Promise<void> {
    const found = await em.find(Role, { id: { $in: [...roleIds] } });
    if (found.length !== roleIds.length) {
      throw new ValidationFailedError([{ field: 'orgRoleIds', message: 'یکی از نقش‌های سطح سازمان انتخاب‌شده پیدا نشد.' }]);
    }
    const appOnlyRole = found.find((role) => role.isSystem && !WEB_PANEL_ROLES.includes(role.code as SystemRole));
    if (appOnlyRole) {
      throw new ValidationFailedError([{ field: 'orgRoleIds', message: `نقش «${appOnlyRole.name}» مخصوص اپ کارگاه است و فقط در سطح پروژه تخصیص می‌گیرد.` }]);
    }
  }

  async writableProject(projectId: string) {
    this.assertProjectScope(projectId);
    const project = (await this.projects.list()).find((entry) => entry.id === projectId);
    if (!project) throw new NotFoundError('PROJECT_NOT_FOUND');
    if (project.status === 'completed' || project.status === 'archived') throw new ConflictError('PROJECT_READ_ONLY', { status: project.status });
    return project;
  }

  private async takenGlobally(tx: EntityManager, mobile: string, email: string | null): Promise<boolean> {
    const [row] = await tx
      .getConnection()
      .execute<{ taken: boolean }[]>('select identity_taken(?, ?, null) as taken', [mobile, email], 'all', tx.getTransactionContext());
    return row?.taken ?? false;
  }

  /** پیامک‌های دعوت بر پایهٔ قالب‌های Verify درگاه — پس از commit (04 ۵). دعوت ترکیبی دو پیامک جدا می‌فرستد. */
  async notify(input: InviteNotification): Promise<void> {
    if (!input.projectName) {
      await this.sms.send({
        to: input.mobile,
        text: `${input.fullName} عزیز، شما به سازمان «${input.orgName}» در پروژه‌یار دعوت شدید. برای فعال‌سازی حساب و ساخت رمز به بخش فعال‌سازی (/activate) بروید. مهلت دعوت: ۷ روز.`,
        template: { kind: 'org_invite', fullName: input.fullName, orgName: input.orgName },
      });
      return;
    }

    const hasSupervisor = input.roles.includes('supervisor');
    const webRoles = input.roles.filter((role) => role !== 'supervisor');

    if (webRoles.length > 0) {
      const roleLabel = formatWebRolesLabel(webRoles);
      await this.sms.send({
        to: input.mobile,
        text: `شما با نقش «${roleLabel}» به پروژهٔ «${input.projectName}» در سازمان «${input.orgName}» دعوت شدید. برای فعال‌سازی حساب و ورود به پنل وب به /activate بروید. مهلت دعوت: ۷ روز.`,
        template: { kind: 'project_invite', role: roleLabel, projectName: input.projectName, orgName: input.orgName },
      });
    }

    if (hasSupervisor) {
      await this.sms.send({
        to: input.mobile,
        text: `شما به‌عنوان سرپرست کارگاه به پروژهٔ «${input.projectName}» در سازمان «${input.orgName}» دعوت شدید. در اپ کارگاه گزینهٔ «ورود با کد دعوت» را بزنید. کد دعوت: ${input.inviteCode}. مهلت دعوت: ۷ روز.`,
        template: { kind: 'supervisor_invite', projectName: input.projectName, orgName: input.orgName, code: input.inviteCode },
      });
    }

    if (webRoles.length === 0 && !hasSupervisor) {
      await this.sms.send({
        to: input.mobile,
        text: `${input.fullName} عزیز، شما به سازمان «${input.orgName}» در پروژه‌یار دعوت شدید. برای فعال‌سازی حساب و ساخت رمز به بخش فعال‌سازی (/activate) بروید. مهلت دعوت: ۷ روز.`,
        template: { kind: 'org_invite', fullName: input.fullName, orgName: input.orgName },
      });
    }
  }

  private actor() {
    const actor = this.context.actor;
    if (!actor) throw new UnauthorizedError();
    return actor;
  }
}
