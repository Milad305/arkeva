import { Injectable } from '@nestjs/common';
import { EntityManager, LockMode } from '@mikro-orm/postgresql';
import { Audit } from '../../../platform/audit/audit.js';
import { AppContext } from '../../../platform/context/app-context.js';
import { newId } from '../../../platform/database/ids.js';
import { ConflictError, DomainError, NotFoundError, UnauthorizedError } from '../../../platform/http/errors.js';
import { Outbox } from '../../../platform/outbox/outbox.js';
import { ObjectStorage } from '../../../platform/storage/object-storage.js';
import { ProjectWizardDraft } from '../domain/project-settings.entity.js';
import { Project } from '../domain/project.entity.js';
import type { WizardState } from '../domain/rules/wizard.js';

// بارگذاری، حذف و ساخت لینک امضاشدهٔ تصویر پروژه (F02 ۵.۱ و ۷؛ F20 ۷).
// کار ذخیره‌سازی شیء بیرون از تراکنش پایگاه داده انجام می‌شود (docs/backend/04 ۶).

export const PROJECT_IMAGE_MAX_BYTES = 2 * 1024 * 1024;
const SIGNED_URL_TTL_SEC = 3600;
const READ_ONLY = new Set(['completed', 'archived']);

export interface UploadedProjectImage {
  readonly originalname: string;
  readonly mimetype: string;
  readonly size: number;
  readonly buffer: Buffer;
}

export interface ProjectImageResult {
  readonly imageKey: string | null;
  readonly imageName: string | null;
  readonly imageUrl: string | null;
}

interface DetectedImage {
  readonly ext: 'png' | 'jpg' | 'webp';
  readonly contentType: 'image/png' | 'image/jpeg' | 'image/webp';
}

function detectImageType(buffer: Buffer): DetectedImage | null {
  if (buffer.length < 12) return null;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (buffer[0] === 0x89 && buffer[1] === 0x50 && buffer[2] === 0x4e && buffer[3] === 0x47) {
    return { ext: 'png', contentType: 'image/png' };
  }
  // JPEG: FF D8 FF
  if (buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { ext: 'jpg', contentType: 'image/jpeg' };
  }
  // WebP: RIFF....WEBP
  if (buffer.subarray(0, 4).toString('ascii') === 'RIFF' && buffer.subarray(8, 12).toString('ascii') === 'WEBP') {
    return { ext: 'webp', contentType: 'image/webp' };
  }
  return null;
}

function contentTypeFromKey(key: string): string {
  const lower = key.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.webp')) return 'image/webp';
  return 'image/jpeg';
}

export function imageNameFromKey(key: string | null): string | null {
  if (!key) return null;
  const parts = key.split('/');
  return parts[parts.length - 1] ?? null;
}

function validateUploadedImage(file: UploadedProjectImage | undefined): { buffer: Buffer; detected: DetectedImage; fileName: string } {
  if (!file || !file.buffer || file.buffer.length === 0) {
    throw new DomainError('UPLOAD_INVALID', 422, { reason: 'فایل تصویری دریافت نشد. یک تصویر PNG یا JPG انتخاب کنید.' });
  }
  if (file.size > PROJECT_IMAGE_MAX_BYTES || file.buffer.length > PROJECT_IMAGE_MAX_BYTES) {
    throw new DomainError('UPLOAD_INVALID', 413, { reason: 'حجم تصویر بیش از ۲ مگابایت است؛ تصویر کوچک‌تری انتخاب کنید.' });
  }
  const detected = detectImageType(file.buffer);
  if (!detected) {
    throw new DomainError('UPLOAD_INVALID', 422, { reason: 'فقط تصویر معتبر با قالب PNG، JPG یا WebP پذیرفته می‌شود.' });
  }
  const fileName = (file.originalname || `project-cover.${detected.ext}`).trim().slice(0, 200);
  return { buffer: file.buffer, detected, fileName };
}

@Injectable()
export class ProjectImages {
  constructor(
    private readonly em: EntityManager,
    private readonly context: AppContext,
    private readonly storage: ObjectStorage,
    private readonly audit: Audit,
    private readonly outbox: Outbox,
  ) {}

  async signedUrlFor(imageKey: string | null | undefined): Promise<string | null> {
    if (!imageKey) return null;
    const fileName = imageNameFromKey(imageKey) ?? 'cover.jpg';
    return this.storage.signedUrl(imageKey, {
      ttlSec: SIGNED_URL_TTL_SEC,
      fileName,
      contentType: contentTypeFromKey(imageKey),
    });
  }

  /** `POST /projects/:pid/image` — ذخیرهٔ تصویر پروژه در ObjectStorage و ثبت `Project.imageKey`. */
  async uploadForProject(projectId: string, file: UploadedProjectImage | undefined): Promise<ProjectImageResult> {
    const actor = this.actor();
    const { buffer, detected, fileName } = validateUploadedImage(file);
    const existing = await this.em.findOne(Project, { id: projectId, deletionRequestedAt: null });
    if (!existing) throw new NotFoundError('PROJECT_NOT_FOUND');
    if (READ_ONLY.has(existing.status)) throw new ConflictError('PROJECT_READ_ONLY');

    const newKey = `org/${actor.orgId}/project/${projectId}/cover/${newId()}.${detected.ext}`;
    await this.storage.put(newKey, buffer, detected.contentType);

    let oldKey: string | null = null;
    try {
      await this.em.transactional(async (tx) => {
        const project = await tx.findOne(Project, { id: projectId, deletionRequestedAt: null }, { lockMode: LockMode.PESSIMISTIC_WRITE });
        if (!project) throw new NotFoundError('PROJECT_NOT_FOUND');
        if (READ_ONLY.has(project.status)) throw new ConflictError('PROJECT_READ_ONLY');
        oldKey = project.imageKey ?? null;
        project.imageKey = newKey;
        await this.recordChange(tx, project, oldKey, newKey);
      });
    } catch (error) {
      await this.storage.delete(newKey).catch(() => undefined);
      throw error;
    }

    if (oldKey && oldKey !== newKey) await this.storage.delete(oldKey).catch(() => undefined);
    return { imageKey: newKey, imageName: fileName, imageUrl: await this.signedUrlFor(newKey) };
  }

  /** `DELETE /projects/:pid/image` — حذف تصویر پروژه. */
  async removeForProject(projectId: string): Promise<ProjectImageResult> {
    this.actor();
    let oldKey: string | null = null;
    await this.em.transactional(async (tx) => {
      const project = await tx.findOne(Project, { id: projectId, deletionRequestedAt: null }, { lockMode: LockMode.PESSIMISTIC_WRITE });
      if (!project) throw new NotFoundError('PROJECT_NOT_FOUND');
      if (READ_ONLY.has(project.status)) throw new ConflictError('PROJECT_READ_ONLY');
      oldKey = project.imageKey ?? null;
      if (!oldKey) return;
      project.imageKey = null;
      await this.recordChange(tx, project, oldKey, null);
    });
    if (oldKey) await this.storage.delete(oldKey).catch(() => undefined);
    return { imageKey: null, imageName: null, imageUrl: null };
  }

  /** `POST /projects/drafts/:draftId/image` — ذخیرهٔ تصویر روی پیش‌نویس ویزارد. */
  async uploadForDraft(draftId: string, file: UploadedProjectImage | undefined): Promise<ProjectImageResult> {
    const actor = this.actor();
    const { buffer, detected, fileName } = validateUploadedImage(file);
    const existing = await this.em.findOne(ProjectWizardDraft, { id: draftId, createdByUserId: actor.userId });
    if (!existing) throw new NotFoundError('WIZARD_DRAFT_NOT_FOUND');

    const newKey = `org/${actor.orgId}/wizard-drafts/${draftId}/${newId()}.${detected.ext}`;
    await this.storage.put(newKey, buffer, detected.contentType);

    let oldKey: string | null = null;
    try {
      await this.em.transactional(async (tx) => {
        const draft = await tx.findOne(ProjectWizardDraft, { id: draftId, createdByUserId: actor.userId }, { lockMode: LockMode.PESSIMISTIC_WRITE });
        if (!draft) throw new NotFoundError('WIZARD_DRAFT_NOT_FOUND');
        const state = draft.state as unknown as WizardState;
        oldKey = state.basic.imageKey ?? null;
        draft.state = {
          ...state,
          basic: { ...state.basic, imageKey: newKey, imageName: fileName },
        };
      });
    } catch (error) {
      await this.storage.delete(newKey).catch(() => undefined);
      throw error;
    }

    if (oldKey && oldKey !== newKey) await this.storage.delete(oldKey).catch(() => undefined);
    return { imageKey: newKey, imageName: fileName, imageUrl: await this.signedUrlFor(newKey) };
  }

  /** `DELETE /projects/drafts/:draftId/image` — حذف تصویر از پیش‌نویس ویزارد. */
  async removeForDraft(draftId: string): Promise<ProjectImageResult> {
    const actor = this.actor();
    let oldKey: string | null = null;
    await this.em.transactional(async (tx) => {
      const draft = await tx.findOne(ProjectWizardDraft, { id: draftId, createdByUserId: actor.userId }, { lockMode: LockMode.PESSIMISTIC_WRITE });
      if (!draft) throw new NotFoundError('WIZARD_DRAFT_NOT_FOUND');
      const state = draft.state as unknown as WizardState;
      oldKey = state.basic.imageKey ?? null;
      draft.state = {
        ...state,
        basic: { ...state.basic, imageKey: null, imageName: null },
      };
    });
    if (oldKey) await this.storage.delete(oldKey).catch(() => undefined);
    return { imageKey: null, imageName: null, imageUrl: null };
  }

  /** انتقال تصویر از پیش‌نویس ویزارد به کلید نهایی پروژه هنگام ساخت پروژه. */
  async promoteDraftImage(orgId: string, projectId: string, draftKey: string | null | undefined): Promise<{ key: string | null; cleanup: () => Promise<void> }> {
    const noop = () => Promise.resolve();
    if (!draftKey || !draftKey.startsWith(`org/${orgId}/wizard-drafts/`)) {
      return { key: null, cleanup: noop };
    }
    const body = await this.storage.get(draftKey);
    if (!body) return { key: null, cleanup: noop };
    const detected = detectImageType(body);
    if (!detected) return { key: null, cleanup: noop };

    const targetKey = `org/${orgId}/project/${projectId}/cover/${newId()}.${detected.ext}`;
    await this.storage.put(targetKey, body, detected.contentType);
    return {
      key: targetKey,
      cleanup: async () => {
        await this.storage.delete(draftKey).catch(() => undefined);
      },
    };
  }

  async deleteKey(key: string | null | undefined): Promise<void> {
    if (key) await this.storage.delete(key).catch(() => undefined);
  }

  private async recordChange(tx: EntityManager, project: Project, from: string | null, to: string | null): Promise<void> {
    this.audit.record(tx, {
      action: 'project.settings_changed',
      entityType: 'Project',
      entityId: project.id,
      projectId: project.id,
      before: { section: 'general', imageKey: from },
      after: { section: 'general', imageKey: to },
    });
    await this.outbox.emit(tx, {
      type: 'ProjectSettingsChanged',
      projectId: project.id,
      payload: { v: 1, section: 'general', fields: ['imageKey'] },
    });
  }

  private actor() {
    const actor = this.context.actor;
    if (!actor) throw new UnauthorizedError();
    return actor;
  }
}
