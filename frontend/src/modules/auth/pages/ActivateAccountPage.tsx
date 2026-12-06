import { PasswordSetupFlow } from './ResetPasswordPage';

/**
 * مسیر `/activate` — فعال‌سازی حساب کاربر دعوت‌شده و ساخت رمز نخستین ورود به پنل وب.
 */
export default function ActivateAccountPage() {
  return <PasswordSetupFlow mode="activate" />;
}
