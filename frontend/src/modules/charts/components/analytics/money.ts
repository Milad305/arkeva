import { formatRial } from '@/shared/utils/num';

/**
 * قالب‌بندی مبلغ در نمودارها به ریال کامل با جداکنندهٔ هزارگان (C02).
 */
export function moneyScale(_values?: Array<string | number | null | undefined>): {
  unit: string;
  format: (value: number | string, digits?: number) => string;
} {
  return {
    unit: 'ریال',
    format: (value) => formatRial(value, { unit: false }),
  };
}
