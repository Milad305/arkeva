import { Body, Controller, Get, HttpCode, HttpStatus, Param, ParseUUIDPipe, Post, Res, UploadedFile, UseInterceptors } from '@nestjs/common';
import type { Response } from 'express';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ApiEnvelopedOk, ApiStandardResponses, FreeformResponse } from '../../../platform/http/swagger.decorators.js';
import { Amounts } from '../../../platform/security/amounts.js';
import { Permission } from '../../../platform/security/decorators.js';
import { IMPORT_MAX_BYTES, type UploadedCsv } from '../../wbs/index.js';
import { CBS_AMOUNT_KEYS } from '../application/cbs-view.js';
import { LinksAutoMatch } from '../application/links-auto-match.js';
import { LinksImport } from '../application/links-import.js';
import { LinksService } from '../application/links.service.js';
import { CbsOpsRequestDto, LinkImportFormDto, parseLinkImportOptions, parseLinkOps } from './dto/cbs.dto.js';
import { AutoMatchApplyDto, AutoMatchPreviewDto, parseAutoMatchLinks, parseAutoMatchOptions } from './dto/links-auto-match.dto.js';

// W15 — اتصال WBS ↔ CBS (cbs.md ۱۲، ۱۴). جاری با cbs.view؛ نسخهٔ کاری با plan.edit_draft.

const projectId = new ParseUUIDPipe();
const upload = FileInterceptor('file', { limits: { fileSize: IMPORT_MAX_BYTES + 1, files: 1 } });
const inspectBody = {
  schema: {
    type: 'object',
    properties: {
      file: { type: 'string', format: 'binary', description: 'فایل Excel (.xlsx) یا CSV UTF-8' },
    },
  },
};
const importBody = {
  schema: {
    type: 'object',
    properties: {
      file: { type: 'string', format: 'binary', description: 'Excel (.xlsx) یا CSV UTF-8: کد WBS، کد CBS، مقدار، مبلغ' },
      draftRevision: { type: 'integer' },
      options: { type: 'string', description: 'JSON اختیاری برای انتخاب برگه، ردیف سرستون و تطبیق ستون‌ها' },
    },
  },
};
const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

@ApiTags('CBS و بودجه')
@Controller('projects/:projectId')
export class LinksController {
  constructor(
    private readonly links: LinksService,
    private readonly imports: LinksImport,
    private readonly autoMatch: LinksAutoMatch,
  ) {}

  @Get('links')
  @Permission('cbs.view')
  @Amounts(...CBS_AMOUNT_KEYS)
  @ApiOperation({ summary: 'اتصال‌های برنامهٔ جاری', operationId: 'getCurrentLinks' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true })
  current(@Param('projectId', projectId) id: string) {
    return this.links.current(id);
  }

  @Get('plan-draft/links')
  @Permission('plan.edit_draft')
  @Amounts(...CBS_AMOUNT_KEYS)
  @ApiOperation({ summary: 'اتصال‌های نسخهٔ کاری با اعتبارسنجی', operationId: 'getDraftLinks' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true })
  draft(@Param('projectId', projectId) id: string) {
    return this.links.draft(id);
  }

  @Post('plan-draft/links/ops/preview')
  @HttpCode(HttpStatus.OK)
  @Permission('plan.edit_draft')
  @Amounts(...CBS_AMOUNT_KEYS)
  @ApiOperation({ summary: 'پیش‌نمایش عملیات اتصال بی‌نوشتن', operationId: 'previewLinkOps' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true })
  preview(@Param('projectId', projectId) id: string, @Body() body: CbsOpsRequestDto) {
    return this.links.preview(id, { draftRevision: body.draftRevision, ops: parseLinkOps(body.ops) });
  }

  @Post('plan-draft/links/ops')
  @HttpCode(HttpStatus.OK)
  @Permission('plan.edit_draft')
  @Amounts(...CBS_AMOUNT_KEYS)
  @ApiOperation({ summary: 'ذخیرهٔ عملیات اتصال در نسخهٔ کاری', operationId: 'saveLinkOps' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true, unprocessable: true })
  save(@Param('projectId', projectId) id: string, @Body() body: CbsOpsRequestDto) {
    return this.links.save(id, { draftRevision: body.draftRevision, ops: parseLinkOps(body.ops) });
  }

  @Get('plan-draft/links/import/template')
  @Permission('plan.edit_draft')
  @ApiOperation({ summary: 'دانلود قالب Excel (.xlsx) اتصالات WBS–CBS', operationId: 'downloadLinkImportTemplate' })
  async importTemplate(@Param('projectId', projectId) id: string, @Res() response: Response): Promise<void> {
    const buffer = await this.imports.template(id);
    response.setHeader('Content-Type', XLSX_MIME);
    response.setHeader('Content-Disposition', 'attachment; filename="links-template.xlsx"');
    response.setHeader('Cache-Control', 'private, no-store');
    response.send(buffer);
  }

  @Post('plan-draft/links/import/inspect')
  @HttpCode(HttpStatus.OK)
  @Permission('plan.edit_draft')
  @UseInterceptors(upload)
  @ApiConsumes('multipart/form-data')
  @ApiBody(inspectBody)
  @ApiOperation({ summary: 'بازرسی فایل Excel/CSV و پیشنهاد تطبیق ستون‌های اتصالات', operationId: 'inspectLinkImport' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ conflict: true, unprocessable: true })
  importInspect(@Param('projectId', projectId) id: string, @UploadedFile() file: UploadedCsv | undefined) {
    return this.imports.inspect(id, file);
  }

  @Post('plan-draft/links/import/preview')
  @HttpCode(HttpStatus.OK)
  @Permission('plan.edit_draft')
  @Amounts(...CBS_AMOUNT_KEYS)
  @UseInterceptors(upload)
  @ApiConsumes('multipart/form-data')
  @ApiBody(importBody)
  @ApiOperation({ summary: 'پیش‌نمایش ورود اتصال‌ها از Excel/CSV', operationId: 'previewLinkImport' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ conflict: true, unprocessable: true })
  importPreview(@Param('projectId', projectId) id: string, @UploadedFile() file: UploadedCsv | undefined, @Body() body: LinkImportFormDto) {
    return this.imports.preview(id, { file, draftRevision: body.draftRevision, options: parseLinkImportOptions(body.options) });
  }

  @Post('plan-draft/links/import/confirm')
  @HttpCode(HttpStatus.OK)
  @Permission('plan.edit_draft')
  @Amounts(...CBS_AMOUNT_KEYS)
  @UseInterceptors(upload)
  @ApiConsumes('multipart/form-data')
  @ApiBody(importBody)
  @ApiOperation({
    summary: 'ورود اتصال‌ها از Excel/CSV به نسخهٔ کاری',
    operationId: 'confirmLinkImport',
    description: 'اتصال‌های هر برگ فایل جایگزین می‌شوند؛ همه یا هیچ',
  })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ conflict: true, unprocessable: true })
  importConfirm(@Param('projectId', projectId) id: string, @UploadedFile() file: UploadedCsv | undefined, @Body() body: LinkImportFormDto) {
    return this.imports.confirm(id, { file, draftRevision: body.draftRevision, options: parseLinkImportOptions(body.options) });
  }

  @Post('plan-draft/links/auto-match/preview')
  @HttpCode(HttpStatus.OK)
  @Permission('plan.edit_draft')
  @Amounts(...CBS_AMOUNT_KEYS)
  @ApiOperation({ summary: 'پیشنهاد اتصال خودکار WBS ↔ CBS روی نسخهٔ کاری', operationId: 'previewAutoMatchLinks' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true })
  autoMatchPreview(@Param('projectId', projectId) id: string, @Body() body: AutoMatchPreviewDto) {
    return this.autoMatch.preview(id, { draftRevision: body.draftRevision, options: parseAutoMatchOptions(body.options) });
  }

  @Post('plan-draft/links/auto-match/apply')
  @HttpCode(HttpStatus.OK)
  @Permission('plan.edit_draft')
  @Amounts(...CBS_AMOUNT_KEYS)
  @ApiOperation({ summary: 'ثبت اتمیک اتصالات خودکار و تطبیق‌یافته در نسخهٔ کاری', operationId: 'applyAutoMatchLinks' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true, unprocessable: true })
  autoMatchApply(@Param('projectId', projectId) id: string, @Body() body: AutoMatchApplyDto) {
    return this.autoMatch.apply(id, {
      draftRevision: body.draftRevision,
      scope: body.scope,
      links: parseAutoMatchLinks(body.links),
    });
  }
}
