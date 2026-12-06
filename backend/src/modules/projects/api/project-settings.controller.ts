import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { ApiBody, ApiConsumes, ApiOperation, ApiTags } from '@nestjs/swagger';
import { ValidationFailedError } from '../../../platform/http/errors.js';
import { ApiEnvelopedOk, ApiStandardResponses, FreeformResponse } from '../../../platform/http/swagger.decorators.js';
import { Authenticated, Permission } from '../../../platform/security/decorators.js';
import { OfficialHolidays } from '../application/official-holidays.js';
import { PROJECT_IMAGE_MAX_BYTES, ProjectImages, type UploadedProjectImage } from '../application/project-images.js';
import { type SettingsPatch, ProjectSettingsService } from '../application/project-settings.js';
import { CalendarRequest, SettingsPatchRequest } from './dto/project-settings.dto.js';
import { OfficialHolidaysQuery, OrgHolidayOverrideRequest, OrgHolidayRequest, UpdateOrgHolidayRequest } from './dto/wizard.dto.js';

// تنظیمات پروژه (F02 ۶–۷؛ W28 و رکورد W29) و تقویم تعطیلات رسمی کشور/سازمان.

const uuidParam = new ParseUUIDPipe();
const imageUpload = FileInterceptor('file', { limits: { fileSize: PROJECT_IMAGE_MAX_BYTES + 1, files: 1 } });
const imageBody = {
  schema: { type: 'object', properties: { file: { type: 'string', format: 'binary', description: 'تصویر PNG، JPG یا WebP (حداکثر ۲ مگابایت)' } } },
};

@ApiTags('تنظیمات پروژه')
@Controller('projects/:projectId')
export class ProjectSettingsController {
  constructor(
    private readonly settings: ProjectSettingsService,
    private readonly images: ProjectImages,
  ) {}

  @Get('settings')
  @Permission('project.view')
  @ApiOperation({
    summary: 'تنظیمات پروژه',
    operationId: 'getProjectSettings',
    description: 'بخش‌های F02: general، calendar، progress، field، workflow. حوزه‌ها، دوره‌ها، اعلان و هشدار با ماژول خودشان.',
  })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true })
  get(@Param('projectId', uuidParam) id: string) {
    return this.settings.get(id);
  }

  @Patch('settings')
  @Permission('project.settings.edit')
  @ApiOperation({
    summary: 'ذخیرهٔ یک بخش تنظیمات',
    operationId: 'patchProjectSettings',
    description: 'بدنه دقیقاً یکی از general، progress، field یا workflow؛ ProjectSettingsChanged و ممیزی (AC-PS-10، AC-PS-11)',
  })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true })
  patch(@Param('projectId', uuidParam) id: string, @Body() body: SettingsPatchRequest) {
    const sections = Object.entries(body).filter(([, value]) => value !== undefined);
    if (sections.length !== 1) throw new ValidationFailedError([{ field: 'body', message: 'هر بار فقط یک بخش تنظیمات را ذخیره کنید.' }]);
    return this.settings.patch(id, Object.fromEntries(sections) as SettingsPatch);
  }

  @Put('calendar')
  @Permission('project.settings.edit')
  @ApiOperation({ summary: 'ذخیرهٔ تقویم پروژه', operationId: 'saveProjectCalendar', description: 'F02 ۶؛ W28' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true })
  putCalendar(@Param('projectId', uuidParam) id: string, @Body() body: CalendarRequest) {
    return this.settings.putCalendar(id, body);
  }

  @Post('calendar/official-holidays/:year')
  @HttpCode(HttpStatus.OK)
  @Permission('project.settings.edit')
  @ApiOperation({ summary: 'افزودن تعطیلات رسمی یک سال', operationId: 'addOfficialHolidays', description: 'F02 ۶' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true })
  addOfficial(@Param('projectId', uuidParam) id: string, @Param('year', ParseIntPipe) year: number) {
    if (year < 1300 || year > 1500) throw new ValidationFailedError([{ field: 'year', message: 'سال شمسی را درست بدهید.' }]);
    return this.settings.addOfficialYear(id, year);
  }

  @Post('image')
  @HttpCode(HttpStatus.OK)
  @Permission('project.settings.edit')
  @UseInterceptors(imageUpload)
  @ApiConsumes('multipart/form-data')
  @ApiBody(imageBody)
  @ApiOperation({ summary: 'بارگذاری تصویر پروژه', operationId: 'uploadProjectImage', description: 'PNG، JPG یا WebP، حداکثر ۲ مگابایت' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true, unprocessable: true })
  uploadImage(@Param('projectId', uuidParam) id: string, @UploadedFile() file: UploadedProjectImage | undefined) {
    return this.images.uploadForProject(id, file);
  }

  @Delete('image')
  @Permission('project.settings.edit')
  @ApiOperation({ summary: 'حذف تصویر پروژه', operationId: 'deleteProjectImage' })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true, conflict: true })
  deleteImage(@Param('projectId', uuidParam) id: string) {
    return this.images.removeForProject(id);
  }
}

@ApiTags('تنظیمات پروژه')
@Controller()
export class OfficialHolidaysController {
  constructor(private readonly holidays: OfficialHolidays) {}

  @Get('calendar/official-holidays')
  @Authenticated()
  @ApiOperation({
    summary: 'تعطیلات رسمی فعال یک سال شمسی',
    operationId: 'getOfficialHolidays',
    description: 'تعطیلات رسمی خورشیدی و قمری تقویم کشور به‌همراه بازنویسی‌های سازمان',
  })
  @ApiEnvelopedOk(FreeformResponse, { isArray: true })
  @ApiStandardResponses()
  list(@Query() query: OfficialHolidaysQuery) {
    return this.holidays.forYear(query.year);
  }

  @Get('org/official-holidays')
  @Permission('org.settings')
  @ApiOperation({
    summary: 'نمای مدیریتی تعطیلات رسمی سازمان در یک سال شمسی',
    operationId: 'getOrgOfficialHolidaysAdmin',
    description: 'شامل تعطیلات فعال (سیستمی، جابه‌جاشده، افزوده) و تعطیلات پایهٔ لغوشده',
  })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses()
  listAdmin(@Query() query: OfficialHolidaysQuery) {
    return this.holidays.forYearAdmin(query.year);
  }

  @Post('org/official-holidays')
  @Permission('org.settings')
  @ApiOperation({
    summary: 'افزودن تعطیلی رسمی جدید یا اضطراری سازمان',
    operationId: 'addOrgOfficialHoliday',
    description: 'افزودن تعطیلی رسمی + همگام‌سازی خودکار تقویم پروژه‌های فعال و پیش‌نویس (تصمیم کاربر 1405/09/09)',
  })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses()
  add(@Body() body: OrgHolidayRequest) {
    return this.holidays.add(body);
  }

  @Put('org/official-holidays/override')
  @Permission('org.settings')
  @ApiOperation({
    summary: 'جابه‌جایی تاریخ، ویرایش عنوان یا لغو یک تعطیلی پایهٔ کشور',
    operationId: 'overrideOrgOfficialHoliday',
    description: 'جابه‌جایی یا لغو تعطیلی پایه + همگام‌سازی خودکار پروژه‌های فعال و پیش‌نویس',
  })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses()
  overrideBase(@Body() body: OrgHolidayOverrideRequest) {
    return this.holidays.overrideBase(body);
  }

  @Patch('org/official-holidays/:holidayId')
  @Permission('org.settings')
  @ApiOperation({
    summary: 'ویرایش تاریخ یا عنوان یک تعطیلی سفارشی/جابه‌جاشدهٔ سازمان',
    operationId: 'updateOrgOfficialHoliday',
    description: 'ویرایش رکورد بازنویسی سازمان + همگام‌سازی خودکار پروژه‌های فعال و پیش‌نویس',
  })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true })
  update(@Param('holidayId', uuidParam) id: string, @Body() body: UpdateOrgHolidayRequest) {
    return this.holidays.update(id, body);
  }

  @Delete('org/official-holidays/:holidayId')
  @Permission('org.settings')
  @ApiOperation({
    summary: 'حذف تعطیلی افزوده یا بازگردانی تعطیلی پایه به حالت پیش‌فرض',
    operationId: 'deleteOrgOfficialHoliday',
    description: 'حذف بازنویسی سازمان + همگام‌سازی خودکار پروژه‌های فعال و پیش‌نویس',
  })
  @ApiEnvelopedOk(FreeformResponse)
  @ApiStandardResponses({ notFound: true })
  remove(@Param('holidayId', uuidParam) id: string) {
    return this.holidays.remove(id);
  }
}
