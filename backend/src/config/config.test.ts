import { describe, expect, it } from 'vitest';
import { loadConfig } from './config.js';

/** docs/backend/04 ۹ و 10 ۲ — پیکربندی نادرست یعنی برنامه بالا نمی‌آید. */

const BASE = {
  DB_URL: 'postgres://app:secret@localhost:5432/projeyar',
  JWT_KEYS: 'k1:0123456789abcdef0123456789abcdef',
};

describe('پیکربندی', () => {
  it('10 ۲ — پیش‌فرض‌های توسعه', () => {
    const config = loadConfig(BASE);
    expect(config.env).toBe('development');
    expect(config.swaggerEnabled).toBe(true);
    expect(config.auth.jwtKeys).toEqual([{ kid: 'k1', secret: '0123456789abcdef0123456789abcdef' }]);
    expect(config.auth.otpDevCode).toBeNull();
  });

  it('تصمیم 1405/08/21 — کد ثابت OTP در production برنامه را از بالا آمدن باز می‌دارد', () => {
    expect(() => loadConfig({ ...BASE, NODE_ENV: 'production', OTP_DEV_CODE: '123456' })).toThrow(/OTP_DEV_CODE/);
    expect(loadConfig({ ...BASE, OTP_DEV_CODE: '123456' }).auth.otpDevCode).toBe('123456');
  });

  it('07 ۲ — کلید JWT کوتاه پذیرفته نیست و کوکی ناامن در production نه', () => {
    expect(() => loadConfig({ ...BASE, JWT_KEYS: 'k1:short' })).toThrow(/۳۲/);
    expect(() => loadConfig({ ...BASE, NODE_ENV: 'production', COOKIE_SECURE: 'false' })).toThrow(/COOKIE_SECURE/);
  });

  it('04 ۹ — همهٔ خطاها یک‌جا گزارش می‌شوند', () => {
    expect(() => loadConfig({ PORT: 'abc' })).toThrow(/DB_URL[\s\S]*JWT_KEYS|JWT_KEYS[\s\S]*DB_URL/);
  });

  it('F08 ۵.۳ — حداقل نسخهٔ اپ اختیاری و با قالب نسخه', () => {
    expect(loadConfig(BASE).fieldApp.minVersion).toBeNull();
    expect(loadConfig({ ...BASE, APP_MIN_VERSION: '1.2.0' }).fieldApp.minVersion).toBe('1.2.0');
    expect(() => loadConfig({ ...BASE, APP_MIN_VERSION: 'v1' })).toThrow(/APP_MIN_VERSION/);
  });

  it('AC-PL-13 — پیکربندی درگاه sms.ir، الزامی بودن همهٔ متغیرهای قالب و منع console در production', () => {
    const smsIr = loadConfig({
      ...BASE,
      SMS_PROVIDER: 'sms.ir',
      OTP_SMS_KEY: 'live-api-key',
      OTP_TEMPLATE_ID: '123456',
      OTP_TEMPLATE_PARAM: 'Code',
    });
    expect(smsIr.sms).toEqual({
      provider: 'sms.ir',
      otpSmsKey: 'live-api-key',
      otpTemplateId: 123456,
      otpTemplateParam: 'Code',
      inviteTemplates: { org: null, project: null, supervisor: null },
    });

    const aliasAndCustom = loadConfig({
      ...BASE,
      SMS_PROVIDER: 'smsir',
      OTP_SMS_KEY: 'live-api-key',
      OTP_TEMPLATE_ID: '987654',
      OTP_TEMPLATE_PARAM: '#VERIFICATION_CODE#',
      ORG_INVITE_TEMPLATE_ID: '162934',
      ORG_INVITE_FULLNAME: 'FULLNAME',
      ORG_INVITE_ORG: '#ORG#',
      PROJ_INVITE_TEMPLATE_ID: '443763',
      PROJ_INVITE_ROLE: 'ROLE',
      PROJ_INVITE_PROJECT: 'PROJECT',
      PROJ_INVITE_ORG: 'ORG',
      SUPERVISOR_INVITE_TEMPLATE_ID: '559537',
      SUPERVISOR_INVITE_PROJECT: 'PROJECT',
      SUPERVISOR_INVITE_ORG: 'ORG',
      SUPERVISOR_INVITE_CODE: 'CODE',
    });
    expect(aliasAndCustom.sms).toEqual({
      provider: 'sms.ir',
      otpSmsKey: 'live-api-key',
      otpTemplateId: 987654,
      otpTemplateParam: 'VERIFICATION_CODE',
      inviteTemplates: {
        org: { templateId: 162934, fullNameParam: 'FULLNAME', orgParam: 'ORG' },
        project: { templateId: 443763, roleParam: 'ROLE', projectParam: 'PROJECT', orgParam: 'ORG' },
        supervisor: { templateId: 559537, projectParam: 'PROJECT', orgParam: 'ORG', codeParam: 'CODE' },
      },
    });

    expect(() => loadConfig({ ...BASE, SMS_PROVIDER: 'sms.ir' })).toThrow(
      /OTP_SMS_KEY[\s\S]*OTP_TEMPLATE_ID[\s\S]*OTP_TEMPLATE_PARAM/,
    );
    expect(() =>
      loadConfig({
        ...BASE,
        SMS_PROVIDER: 'sms.ir',
        OTP_SMS_KEY: 'k',
        OTP_TEMPLATE_ID: '100',
        OTP_TEMPLATE_PARAM: '',
      }),
    ).toThrow(/OTP_TEMPLATE_PARAM/);
    expect(() =>
      loadConfig({
        ...BASE,
        SMS_PROVIDER: 'sms.ir',
        OTP_SMS_KEY: 'k',
        OTP_TEMPLATE_ID: 'abc',
        OTP_TEMPLATE_PARAM: 'Code',
      }),
    ).toThrow(/OTP_TEMPLATE_ID/);
    // در توسعه با sms.ir بودنِ OTP_DEV_CODE در فایل env خطا نمی‌دهد و نادیده گرفته می‌شود تا کد تصادفی واقعی ارسال شود
    const devWithSmsIr = loadConfig({
      ...BASE,
      SMS_PROVIDER: 'sms.ir',
      OTP_SMS_KEY: 'k',
      OTP_TEMPLATE_ID: '100',
      OTP_TEMPLATE_PARAM: 'Code',
      OTP_DEV_CODE: '123456',
    });
    expect(devWithSmsIr.auth.otpDevCode).toBeNull();
    expect(() =>
      loadConfig({
        ...BASE,
        NODE_ENV: 'production',
        STORAGE_DRIVER: 'disk',
        STORAGE_DISK_ROOT: '/var/data',
        BACKUP_KEYS: `k1:${Buffer.alloc(32, 7).toString('base64')}`,
      }),
    ).toThrow(/SMS_PROVIDER/);
  });
});
