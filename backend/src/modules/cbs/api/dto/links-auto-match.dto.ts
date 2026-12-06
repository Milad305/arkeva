import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsIn, IsInt, IsOptional, IsUUID, Min, ValidateNested } from 'class-validator';
import { ValidationFailedError } from '../../../../platform/http/errors.js';
import type { AutoMatchOptions, AutoMatchScope } from '../../domain/links-auto-match.js';

// قرارداد اندپوینت‌های اتصال خودکار و تطبیق W15 (cbs.md ۵ و ۱۴).

export class AutoMatchOptionsDto {
  @ApiPropertyOptional({ enum: ['unlinked_only', 'replace_all'] })
  @IsOptional()
  @IsIn(['unlinked_only', 'replace_all'])
  readonly scope?: AutoMatchScope;

  @ApiPropertyOptional() @IsOptional() @IsBoolean() readonly matchExactCode?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() readonly matchPrefixedCode?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() readonly matchPathAndTitle?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() readonly matchUniqueTitle?: boolean;
}

export class AutoMatchPreviewDto {
  @ApiProperty({ description: 'قفل خوش‌بینانهٔ نسخهٔ کاری (F04 ۳)' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  readonly draftRevision!: number;

  @ApiPropertyOptional({ type: AutoMatchOptionsDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => AutoMatchOptionsDto)
  readonly options?: AutoMatchOptionsDto;
}

export class AutoMatchApplyLinkDto {
  @ApiProperty({ format: 'uuid' }) @IsUUID() readonly wbsItemId!: string;
  @ApiProperty({ format: 'uuid' }) @IsUUID() readonly cbsItemId!: string;
  @ApiPropertyOptional() @IsOptional() readonly quantity?: number | string | null;
  @ApiPropertyOptional() @IsOptional() readonly amount?: string | number | null;
  @ApiPropertyOptional({ description: 'در صورت نبود دسترسی مشاهدهٔ مبلغ یا تخصیص کامل مانده، سرور کل مانده را می‌گذارد' })
  @IsOptional()
  @IsBoolean()
  readonly useRemaining?: boolean;
}

export class AutoMatchApplyDto {
  @ApiProperty({ description: 'قفل خوش‌بینانهٔ نسخهٔ کاری (F04 ۳)' })
  @Type(() => Number)
  @IsInt()
  @Min(0)
  readonly draftRevision!: number;

  @ApiProperty({ enum: ['unlinked_only', 'replace_all'] })
  @IsIn(['unlinked_only', 'replace_all'])
  readonly scope!: AutoMatchScope;

  @ApiProperty({ type: [AutoMatchApplyLinkDto], description: 'حداکثر ۲۰٬۰۰۰ اتصال در یک ذخیرهٔ اتمیک' })
  @IsArray()
  @ArrayMaxSize(20_000, { message: 'تعداد اتصال‌های ارسالی از سقف ۲۰٬۰۰۰ ردیف بیشتر است.' })
  @ValidateNested({ each: true })
  @Type(() => AutoMatchApplyLinkDto)
  readonly links!: AutoMatchApplyLinkDto[];
}

export interface NormalizedAutoMatchLink {
  readonly wbsItemId: string;
  readonly cbsItemId: string;
  readonly quantity: number | string | null;
  readonly amount: string | null;
  readonly useRemaining: boolean;
}

export function parseAutoMatchOptions(dto?: AutoMatchOptionsDto): Partial<AutoMatchOptions> {
  if (!dto) return {};
  return {
    ...(dto.scope !== undefined ? { scope: dto.scope } : {}),
    ...(dto.matchExactCode !== undefined ? { matchExactCode: dto.matchExactCode } : {}),
    ...(dto.matchPrefixedCode !== undefined ? { matchPrefixedCode: dto.matchPrefixedCode } : {}),
    ...(dto.matchPathAndTitle !== undefined ? { matchPathAndTitle: dto.matchPathAndTitle } : {}),
    ...(dto.matchUniqueTitle !== undefined ? { matchUniqueTitle: dto.matchUniqueTitle } : {}),
  };
}

export function parseAutoMatchLinks(raw: readonly AutoMatchApplyLinkDto[]): NormalizedAutoMatchLink[] {
  return raw.map((item, index) => {
    const field = `links[${index}]`;
    let quantity: number | string | null = null;
    if (item.quantity !== null && item.quantity !== undefined) {
      if ((typeof item.quantity === 'number' && Number.isFinite(item.quantity)) || (typeof item.quantity === 'string' && item.quantity.length <= 30)) {
        quantity = item.quantity;
      } else {
        throw new ValidationFailedError([{ field, message: 'مقدار اتصال نامعتبر است.' }]);
      }
    }
    let amount: string | null = null;
    if (item.amount !== null && item.amount !== undefined) {
      if (typeof item.amount === 'number' && Number.isSafeInteger(item.amount)) amount = String(item.amount);
      else if (typeof item.amount === 'string' && item.amount.length <= 30) amount = item.amount;
      else throw new ValidationFailedError([{ field, message: 'مبلغ اتصال نامعتبر است.' }]);
    }
    return {
      wbsItemId: item.wbsItemId,
      cbsItemId: item.cbsItemId,
      quantity,
      amount,
      useRemaining: Boolean(item.useRemaining),
    };
  });
}
