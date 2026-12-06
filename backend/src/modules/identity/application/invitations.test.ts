import { describe, expect, it, vi } from 'vitest';
import type { SmsMessage, SmsSender } from '../../../platform/messaging/sms-sender.js';
import { Invitations } from './invitations.js';

function makeInvitations(send: (msg: SmsMessage) => Promise<void>) {
  const sms: SmsSender = { send };
  // فقط notify تست می‌شود؛ بقیهٔ وابستگی‌ها در این متد استفاده نمی‌شوند.
  return new Invitations(
    null as never,
    null as never,
    null as never,
    null as never,
    sms,
    null as never,
    null as never,
    null as never,
  );
}

describe('Invitations.notify — تفکیک قالب‌های پیامک دعوت', () => {
  it('دعوت سازمانی بدون پروژه فقط قالب org_invite می‌فرستد', async () => {
    const sent: SmsMessage[] = [];
    const invitations = makeInvitations((msg) => {
      sent.push(msg);
      return Promise.resolve();
    });

    await invitations.notify({
      mobile: '09121112233',
      fullName: 'مریم کاظمی',
      orgName: 'شرکت آرکوا',
      projectName: null,
      roles: [],
      inviteCode: 'ABCD1234',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]?.template).toEqual({
      kind: 'org_invite',
      fullName: 'مریم کاظمی',
      orgName: 'شرکت آرکوا',
    });
  });

  it('دعوت پروژه‌ای کاربر وب فقط قالب project_invite می‌فرستد', async () => {
    const sent: SmsMessage[] = [];
    const invitations = makeInvitations((msg) => {
      sent.push(msg);
      return Promise.resolve();
    });

    await invitations.notify({
      mobile: '09121112233',
      fullName: 'امیر حسینی',
      orgName: 'شرکت آرکوا',
      projectName: 'برج میلاد',
      roles: ['reviewer'],
      inviteCode: 'ABCD1234',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]?.template).toEqual({
      kind: 'project_invite',
      role: 'ناظر',
      projectName: 'برج میلاد',
      orgName: 'شرکت آرکوا',
    });
  });

  it('دعوت سرپرست کارگاه فقط قالب supervisor_invite با کد ۸ نویسه‌ای می‌فرستد', async () => {
    const sent: SmsMessage[] = [];
    const invitations = makeInvitations((msg) => {
      sent.push(msg);
      return Promise.resolve();
    });

    await invitations.notify({
      mobile: '09121112233',
      fullName: 'رضا محمدی',
      orgName: 'شرکت آرکوا',
      projectName: 'برج میلاد',
      roles: ['supervisor'],
      inviteCode: 'K7M3P9X2',
    });

    expect(sent).toHaveLength(1);
    expect(sent[0]?.template).toEqual({
      kind: 'supervisor_invite',
      projectName: 'برج میلاد',
      orgName: 'شرکت آرکوا',
      code: 'K7M3P9X2',
    });
  });

  it('دعوت ترکیبی (سرپرست کارگاه + نقش وب) دو پیامک جداگانه می‌فرستد', async () => {
    const send = vi.fn<(msg: SmsMessage) => Promise<void>>().mockResolvedValue(undefined);
    const invitations = makeInvitations(send);

    await invitations.notify({
      mobile: '09121112233',
      fullName: 'حسین کریمی',
      orgName: 'شرکت آرکوا',
      projectName: 'برج میلاد',
      roles: ['supervisor', 'planner', 'reviewer'],
      inviteCode: 'K7M3P9X2',
    });

    expect(send).toHaveBeenCalledTimes(2);
    expect(send.mock.calls[0]?.[0].template).toEqual({
      kind: 'project_invite',
      role: 'برنامه‌ریز و ناظر',
      projectName: 'برج میلاد',
      orgName: 'شرکت آرکوا',
    });
    expect(send.mock.calls[1]?.[0].template).toEqual({
      kind: 'supervisor_invite',
      projectName: 'برج میلاد',
      orgName: 'شرکت آرکوا',
      code: 'K7M3P9X2',
    });
  });
});
