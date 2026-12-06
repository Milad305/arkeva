import { Injectable } from '@nestjs/common';
import type { EntityManager } from '@mikro-orm/postgresql';
import { type ProjectRoleCode, SYSTEM_ROLES } from '@projeyar/shared';
import { type DomainEventEnvelope, type EventConsumer, OnEvents } from '../../../platform/outbox/event-consumer.js';
import { ProjectCatalog } from '../../identity/index.js';
import { Notifier } from './notifier.js';

/**
 * NT-USR-02 — اعلان درون‌برنامه‌ای افزودن کاربرِ از قبل فعال به یک پروژهٔ جدید (بدون پیامک).
 * وقتی خود کاربر عضو شده (سازندهٔ پروژه یا پذیرش دعوت توسط خودش) اعلانی ساخته نمی‌شود.
 */
@Injectable()
@OnEvents({ name: 'notifications.on-member-added', events: ['MemberChanged'] })
export class MemberAddedNotifications implements EventConsumer {
  constructor(
    private readonly notifier: Notifier,
    private readonly projects: ProjectCatalog,
  ) {}

  async handle(event: DomainEventEnvelope, tx: EntityManager): Promise<void> {
    if (!event.projectId || event.payload['change'] !== 'added') return;
    const userId = typeof event.payload['userId'] === 'string' ? event.payload['userId'] : null;
    if (!userId || !event.actorUserId || userId === event.actorUserId) return;

    const projectId = event.projectId;
    const project = (await this.projects.list()).find((entry) => entry.id === projectId);
    const projectName = project?.name ?? 'پروژه';
    const rawRoles = Array.isArray(event.payload['roles']) ? event.payload['roles'] : [];
    const roleLabels = rawRoles
      .filter((code): code is ProjectRoleCode => typeof code === 'string' && code in SYSTEM_ROLES)
      .map((code) => SYSTEM_ROLES[code]);
    const roleText = roleLabels.length > 0 ? ` با نقش «${roleLabels.join('، ')}»` : '';

    await this.notifier.notify(tx, {
      orgId: event.orgId,
      code: 'NT-USR-02',
      projectId,
      recipients: [userId],
      subjectId: `${projectId}:${userId}`,
      title: `شما${roleText} به پروژهٔ «${projectName}» اضافه شدید.`,
      body: 'پروژه اکنون در فهرست پروژه‌های شما قابل مشاهده است.',
      link: `/projects/${projectId}`,
      eventId: event.id,
    });
  }
}
