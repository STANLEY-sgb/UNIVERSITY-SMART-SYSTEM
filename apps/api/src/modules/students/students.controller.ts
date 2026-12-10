import { Body, Controller, Get, HttpCode, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { AuthUser, CurrentUser, ReqMeta, RequestMeta, RequirePermissions } from '../../common/decorators';
import { CreateStudentDto, ListStudentsQuery, RemoveStudentDto, UpdateStudentDto, UpdateStudentStatusDto } from './students.dto';
import { StudentsService } from './students.service';

@ApiTags('students')
@ApiBearerAuth() @ApiCookieAuth()
@Controller('students')
export class StudentsController {
  constructor(private readonly students: StudentsService) {}

  @RequirePermissions('students.view')
  @Get()
  list(@Query() q: ListStudentsQuery) {
    return this.students.list(q);
  }

  @RequirePermissions('students.view')
  @Get(':id')
  get(@Param('id', ParseUUIDPipe) id: string) {
    return this.students.get(id);
  }

  @RequirePermissions('students.create')
  @Post()
  create(@Body() dto: CreateStudentDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.students.create(dto, actor, meta);
  }

  @RequirePermissions('students.update')
  @Patch(':regNo/status')
  updateStatus(@Param('regNo') regNo: string, @Body() dto: UpdateStudentStatusDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.students.updateStatus(regNo, dto, actor, meta);
  }

  @RequirePermissions('students.update')
  @Patch(':regNo')
  update(@Param('regNo') regNo: string, @Body() dto: UpdateStudentDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.students.update(regNo, dto, actor, meta);
  }

  @RequirePermissions('students.update')
  @Post(':regNo/remove')
  @HttpCode(200)
  remove(@Param('regNo') regNo: string, @Body() dto: RemoveStudentDto, @CurrentUser() actor: AuthUser, @ReqMeta() meta: RequestMeta) {
    return this.students.remove(regNo, dto, actor, meta);
  }
}
