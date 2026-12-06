import { Controller, Get, Query } from '@nestjs/common';
import { ApiOperation, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ApiEnvelopedOk, ApiStandardResponses, FreeformResponse } from '../../../platform/http/swagger.decorators.js';
import { Permission } from '../../../platform/security/decorators.js';
import { IdentityService } from '../application/identity.service.js';
import { Invitations } from '../application/invitations.js';
import { MembershipPort } from '../application/ports.js';

class DirectoryQuery {
  @ApiPropertyOptional({ description: 'نام، موبایل یا ایمیل' })
  @IsOptional()
  @IsString()
  @MaxLength(100)
  readonly q?: string;

  @ApiPropertyOptional({ format: 'uuid', description: 'با پروژه: alreadyMember برای «افزودن عضو» (W16)' })
  @IsOptional()
  @IsUUID()
  readonly projectId?: string;
}

// فهرست کاربران فعال سازمان برای انتخاب مدیر و عضو (W48، W16). کد users.invite: همان کسی که می‌تواند
// کسی را به پروژه بیاورد (مدیر سازمان؛ مدیر پروژه در پروژه‌های خودش) `[پیش‌فرض فنی]`.
@ApiTags('کاربران')
@Controller('org/users')
export class DirectoryController {
  constructor(
    private readonly identity: IdentityService,
    private readonly memberships: MembershipPort,
    private readonly invitations: Invitations,
  ) {}

  @Get('search')
  @Permission('users.invite')
  @ApiOperation({
    summary: 'جستجوی کاربران سازمان',
    operationId: 'searchOrgUsers',
    description: 'برای پروژه (projectId) کاربران دعوت‌شدهٔ در انتظار فعال‌سازی هم همراه alreadyMember و alreadyInvited برمی‌گردند',
  })
  @ApiEnvelopedOk(FreeformResponse, { isArray: true })
  @ApiStandardResponses()
  async search(@Query() query: DirectoryQuery) {
    const forProject = Boolean(query.projectId);
    const users = await this.identity.directory(query.q ?? '', forProject ? 20 : 8, forProject);
    const userIds = users.map((user) => user.userId);
    const [members, invited] = query.projectId
      ? await Promise.all([
          this.memberships.memberships(userIds).then((rows) => new Set(rows.filter((entry) => entry.projectId === query.projectId).map((entry) => entry.userId))),
          this.invitations.pendingUserIdsForProject(query.projectId, userIds),
        ])
      : [new Set<string>(), new Set<string>()];
    return users.map((user) => ({
      ...user,
      mobile: user.contact,
      alreadyMember: members.has(user.userId),
      alreadyInvited: invited.has(user.userId),
    }));
  }
}
