import { Body, Controller, ForbiddenException, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';
import { Authenticated, AuthUser, CurrentUser } from '../../common/decorators';
import { PageQuery, paged } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';

class DoneDto { @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(300) note?: string }

/**
 * The staff inbox: work raised by automation for the offices that can act on it. A task leaves every inbox as soon
 * as the action is done (card handed over, registration confirmed, ...) or someone with the permission dismisses it.
 */
@ApiTags('tasks')
@ApiBearerAuth() @ApiCookieAuth()
@Controller('tasks')
export class TasksController {
  constructor(private readonly prisma: PrismaService) {}

  @Authenticated()
  @Get()
  async list(@Query() q: PageQuery, @CurrentUser() u: AuthUser) {
    if (u.userType !== 'STAFF') return paged([], 0, q);
    const where = { resolvedAt: null, permission: { in: u.permissions } };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.workTask.findMany({
        where, orderBy: { createdAt: 'desc' }, skip: q.skip, take: q.pageSize,
        select: { id: true, kind: true, title: true, body: true, createdAt: true, cardId: true, student: { select: { id: true, regNo: true, fullName: true } } },
      }),
      this.prisma.workTask.count({ where }),
    ]);
    return paged(rows, total, q);
  }

  @Authenticated()
  @Post(':id/done')
  @HttpCode(200)
  async done(@Param('id', ParseUUIDPipe) id: string, @Body() dto: DoneDto, @CurrentUser() u: AuthUser) {
    const t = await this.prisma.workTask.findUnique({ where: { id } });
    if (!t || t.resolvedAt) throw new NotFoundException({ code: 'TASK_NOT_FOUND', message: 'This task is already done or no longer exists' });
    if (!u.permissions.includes(t.permission)) throw new ForbiddenException({ code: 'FORBIDDEN', message: 'This task belongs to another office' });
    await this.prisma.workTask.update({ where: { id }, data: { resolvedAt: new Date(), resolvedBy: u.id, resolution: dto.note?.trim() || 'dismissed', openKey: null } });
    return { id, done: true };
  }
}
