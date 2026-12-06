import { Injectable, Logger } from '@nestjs/common';
import type { InviteSmsTemplatesConfig } from '../../config/config.js';
import { DomainError } from '../http/errors.js';
import { describeSmsIrStatus, SMS_IR_RECIPIENT_ERRORS, SMS_IR_SUCCESS } from './sms-ir.codes.js';
import { maskSmsRecipient, type SmsMessage, SmsSender, type SmsTemplatePayload } from './sms-sender.js';

export const SMS_IR_VERIFY_URL = 'https://api.sms.ir/v1/send/verify';

const REQUEST_TIMEOUT_MS = 10_000;
/** سقف طول هر مقدار پارامتر در وب‌سرویس Verify درگاه sms.ir (جلوگیری از خطای status 113). */
const SMS_IR_PARAM_MAX_LEN = 25;

interface SmsIrResponse {
  readonly status?: number;
  readonly message?: string;
  readonly data?: { readonly messageId?: number; readonly cost?: number } | null;
}

interface SmsIrParameter {
  readonly name: string;
  readonly value: string;
}

export interface SmsIrOptions {
  readonly apiKey: string;
  readonly otpTemplateId: number;
  readonly otpTemplateParam: string;
  readonly inviteTemplates?: InviteSmsTemplatesConfig;
  readonly fetchFn?: typeof fetch;
}

/** تمیزسازی و کوتاه‌سازی مقدار پارامتر قالب Verify در سقف ۲۵ نویسهٔ sms.ir. */
export function fitSmsIrParam(raw: string, maxLen: number = SMS_IR_PARAM_MAX_LEN): string {
  const normalized = raw.replace(/\s+/g, ' ').trim();
  if (!normalized) return '-';
  if (normalized.length <= maxLen) return normalized;
  return `${normalized.slice(0, maxLen - 1).trimEnd()}…`;
}

/**
 * خطای ارسال پیامک. از DomainError با کد `DEPENDENCY_UNAVAILABLE` (۵۰۳) ارث می‌برد تا فیلتر سراسری
 * پیام امن و استاندارد فارسی به کاربر بدهد و جزئیات فنی درگاه فقط در لاگ سرور ثبت شود (AC-PL-10).
 */
export class SmsSendError extends DomainError {
  constructor(
    reason: string,
    readonly recipientError = false,
  ) {
    super('DEPENDENCY_UNAVAILABLE', 503, undefined, !recipientError);
    this.message = reason;
  }
}

/** `09123456789` / `+989123456789` ← `9123456789` (قالب مستند sms.ir). */
export function toSmsIrMobile(mobile: string): string {
  return mobile.replace(/^(\+98|0098|98|0)(?=9\d{9}$)/, '');
}

/**
 * درگاه پیامکی sms.ir (قالب Verify برای کدهای یک‌بارمصرف وب و اپ؛ AC-PL-13).
 *
 * طبق قواعد امنیت لاگ (`docs/backend/10-operations.md` ۵ و `README` ۳.۲۱)، کد OTP و کلید API هرگز
 * در لاگ نوشته نمی‌شوند و شمارهٔ موبایل همیشه ماسک می‌شود.
 */
@Injectable()
export class SmsIrSender extends SmsSender {
  private readonly logger = new Logger('SmsIrSender');
  private readonly apiKey: string;
  private readonly otpTemplateId: number;
  private readonly otpTemplateParam: string;
  private readonly inviteTemplates: InviteSmsTemplatesConfig;
  private readonly fetchImpl: typeof fetch;

  constructor(options: SmsIrOptions) {
    super();
    this.apiKey = options.apiKey;
    this.otpTemplateId = options.otpTemplateId;
    this.otpTemplateParam = options.otpTemplateParam;
    this.inviteTemplates = options.inviteTemplates ?? { org: null, project: null, supervisor: null };
    this.fetchImpl = options.fetchFn ?? globalThis.fetch;
  }

  async send(message: SmsMessage): Promise<void> {
    const masked = maskSmsRecipient(message.to);
    if (message.otpCode) {
      const res = await this.postVerify(
        {
          mobile: toSmsIrMobile(message.to),
          templateId: this.otpTemplateId,
          parameters: [{ name: this.otpTemplateParam, value: message.otpCode }],
        },
        masked,
      );
      this.logger.log(`OTP sent to=${masked} messageId=${res.data?.messageId ?? '-'} cost=${res.data?.cost ?? '-'}`);
      return;
    }

    if (message.template) {
      const resolved = this.resolveTemplate(message.template);
      if (!resolved) {
        this.logger.warn(`template SMS (${message.template.kind}) to=${masked} skipped: template ID is not configured`);
        return;
      }
      const res = await this.postVerify(
        {
          mobile: toSmsIrMobile(message.to),
          templateId: resolved.templateId,
          parameters: resolved.parameters,
        },
        masked,
      );
      this.logger.log(
        `template SMS (${message.template.kind}) sent to=${masked} messageId=${res.data?.messageId ?? '-'} cost=${res.data?.cost ?? '-'}`,
      );
      return;
    }

    // پیامک متنی آزاد بدون قالب Verify پشتیبانی نمی‌شود؛ اعلان درون‌برنامه‌ای همچنان می‌رسد.
    this.logger.warn(`transactional SMS to=${masked} skipped: sms.ir is configured for Verify templates only`);
  }

  private resolveTemplate(payload: SmsTemplatePayload): { readonly templateId: number; readonly parameters: readonly SmsIrParameter[] } | null {
    switch (payload.kind) {
      case 'org_invite': {
        const cfg = this.inviteTemplates.org;
        if (!cfg) return null;
        return {
          templateId: cfg.templateId,
          parameters: [
            { name: cfg.fullNameParam, value: fitSmsIrParam(payload.fullName) },
            { name: cfg.orgParam, value: fitSmsIrParam(payload.orgName) },
          ],
        };
      }
      case 'project_invite': {
        const cfg = this.inviteTemplates.project;
        if (!cfg) return null;
        return {
          templateId: cfg.templateId,
          parameters: [
            { name: cfg.roleParam, value: fitSmsIrParam(payload.role) },
            { name: cfg.projectParam, value: fitSmsIrParam(payload.projectName) },
            { name: cfg.orgParam, value: fitSmsIrParam(payload.orgName) },
          ],
        };
      }
      case 'supervisor_invite': {
        const cfg = this.inviteTemplates.supervisor;
        if (!cfg) return null;
        return {
          templateId: cfg.templateId,
          parameters: [
            { name: cfg.projectParam, value: fitSmsIrParam(payload.projectName) },
            { name: cfg.orgParam, value: fitSmsIrParam(payload.orgName) },
            { name: cfg.codeParam, value: payload.code },
          ],
        };
      }
    }
  }

  private async postVerify(body: unknown, maskedRecipient: string): Promise<SmsIrResponse> {
    let response: Response;
    try {
      response = await this.fetchImpl(SMS_IR_VERIFY_URL, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Accept: 'text/plain',
          'x-api-key': this.apiKey,
        },
        body: JSON.stringify(body),
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });
    } catch (cause) {
      const detail = cause instanceof Error ? cause.message : String(cause);
      this.logger.error(`sms.ir unreachable for to=${maskedRecipient}: ${detail}`);
      throw new SmsSendError(`sms.ir unreachable: ${detail}`);
    }

    const parsed = (await response.json().catch(() => null)) as SmsIrResponse | null;
    if (response.ok && parsed?.status === SMS_IR_SUCCESS) return parsed;

    const status = parsed?.status;
    const recipientError = status !== undefined && SMS_IR_RECIPIENT_ERRORS.has(status);
    const reason =
      `sms.ir rejected the send (http ${response.status}, status ${status ?? '-'}): ` +
      describeSmsIrStatus(status, parsed?.message);
    this.logger.warn(`OTP send failed for to=${maskedRecipient}: ${reason}`);
    throw new SmsSendError(reason, recipientError);
  }
}
