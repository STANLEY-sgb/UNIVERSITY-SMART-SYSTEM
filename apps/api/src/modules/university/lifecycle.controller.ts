import { Body, ConflictException, Controller, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { IsInt, IsISO8601, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength } from 'class-validator';
import { AuthUser, CurrentUser, ReqMeta, RequestMeta, RequirePermissions } from '../../common/decorators';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';

/**
 * Edit, rename and safe-delete for records that could previously only be created. Every change needs a reason and is
 * audited. A delete is refused while anything still points at the record (the message says what to do instead), so
 * history is never lost and nothing cascades silently.
 */

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
const toMin = (s: string) => Number(s.slice(0, 2)) * 60 + Number(s.slice(3));
const MIN = 60_000;

class ReasonDto { @ApiProperty() @IsString() @MinLength(5) @MaxLength(300) reason!: string }
class DepartmentPatchDto extends ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(120) faculty?: string;
}
class ProgrammePatchDto extends ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(160) name?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) departmentCode?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(8) durationYears?: number;
}
class CoursePatchDto extends ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(160) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(20) departmentCode?: string;
  @ApiPropertyOptional() @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(20) creditUnits?: number;
}
class HostelPatchDto extends ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(2) @MaxLength(120) name?: string;
  @ApiPropertyOptional({ description: 'Beds; stored on the hostel venue' }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(100000) capacity?: number;
}
class LecturePatchDto extends ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) venueCode?: string;
  @ApiPropertyOptional({ minimum: 0, maximum: 6 }) @IsOptional() @Type(() => Number) @IsInt() @Min(0) @Max(6) dayOfWeek?: number;
  @ApiPropertyOptional() @IsOptional() @Matches(HHMM) startsAt?: string;
  @ApiPropertyOptional() @IsOptional() @Matches(HHMM) endsAt?: string;
}
class ExamPatchDto extends ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MaxLength(40) venueCode?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) startsAt?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) endsAt?: string;
}
class LoanPatchDto extends ReasonDto {
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(60) itemRef?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() @MinLength(1) @MaxLength(200) title?: string;
  @ApiPropertyOptional() @IsOptional() @IsISO8601({ strict: true }) dueAt?: string;
}

const inUse = (what: string, links: string, instead: string) =>
  new ConflictException({ code: 'IN_USE', message: `This ${what} is still linked to ${links}, so it cannot be deleted. ${instead}` });
const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;
const defined = <T extends object>(o: T) => Object.fromEntries(Object.entries(o).filter(([, v]) => v !== undefined)) as Partial<T>;

@ApiTags('lifecycle')
@ApiBearerAuth() @ApiCookieAuth()
@Controller()
export class LifecycleController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private async department(code: string) {
    const d = await this.prisma.department.findUnique({ where: { code: code.trim().toUpperCase() } });
    if (!d) throw new NotFoundException({ code: 'DEPARTMENT_NOT_FOUND', message: 'Department not found' });
    return d;
  }

  // ───────────────────────── departments ─────────────────────────

  @RequirePermissions('registry.manage')
  @Patch('departments/:code')
  async editDepartment(@Param('code') code: string, @Body() dto: DepartmentPatchDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const d = await this.department(code);
    const data = defined({ name: dto.name?.trim(), faculty: dto.faculty?.trim() });
    return this.prisma.$transaction(async (tx) => {
      const next = await tx.department.update({ where: { id: d.id }, data, select: { id: true, code: true, name: true, faculty: true } });
      await this.audit.record({ actorId: u.id, action: 'registry.department_edited', entityType: 'Department', entityId: d.id, before: { name: d.name, faculty: d.faculty }, after: data, reason: dto.reason, requestMeta: meta }, tx);
      return next;
    });
  }

  @RequirePermissions('registry.manage')
  @Post('departments/:code/remove')
  @HttpCode(200)
  async removeDepartment(@Param('code') code: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const d = await this.department(code);
    const [programmes, courses] = await Promise.all([this.prisma.programme.count({ where: { departmentId: d.id } }), this.prisma.courseUnit.count({ where: { departmentId: d.id } })]);
    if (programmes || courses) throw inUse('department', [programmes && plural(programmes, 'programme'), courses && plural(courses, 'course unit')].filter(Boolean).join(' and '), 'Move or delete those first, or simply rename the department.');
    return this.prisma.$transaction(async (tx) => {
      await tx.department.delete({ where: { id: d.id } });
      await this.audit.record({ actorId: u.id, action: 'registry.department_deleted', entityType: 'Department', entityId: d.id, before: { code: d.code, name: d.name, faculty: d.faculty }, reason: dto.reason, requestMeta: meta }, tx);
      return { code: d.code, removed: true };
    });
  }

  // ───────────────────────── programmes ─────────────────────────

  private async programme(code: string) {
    const p = await this.prisma.programme.findUnique({ where: { code: code.trim().toUpperCase() }, include: { department: true } });
    if (!p) throw new NotFoundException({ code: 'PROGRAMME_NOT_FOUND', message: 'Programme not found' });
    return p;
  }

  @RequirePermissions('registry.manage')
  @Patch('programmes/:code')
  async editProgramme(@Param('code') code: string, @Body() dto: ProgrammePatchDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const p = await this.programme(code);
    const dept = dto.departmentCode ? await this.department(dto.departmentCode) : null;
    const data = defined({ name: dto.name?.trim(), durationYears: dto.durationYears, departmentId: dept?.id });
    return this.prisma.$transaction(async (tx) => {
      const next = await tx.programme.update({ where: { id: p.id }, data, select: { id: true, code: true, name: true, durationYears: true, department: { select: { code: true } } } });
      await this.audit.record({
        actorId: u.id, action: 'registry.programme_edited', entityType: 'Programme', entityId: p.id,
        before: { name: p.name, durationYears: p.durationYears, departmentCode: p.department.code }, after: { ...defined({ name: data.name, durationYears: data.durationYears }), ...(dept ? { departmentCode: dept.code } : {}) }, reason: dto.reason, requestMeta: meta,
      }, tx);
      return { id: next.id, code: next.code, name: next.name, durationYears: next.durationYears, departmentCode: next.department.code };
    });
  }

  @RequirePermissions('registry.manage')
  @Post('programmes/:code/remove')
  @HttpCode(200)
  async removeProgramme(@Param('code') code: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const p = await this.programme(code);
    const students = await this.prisma.student.count({ where: { programmeId: p.id } });
    if (students) throw inUse('programme', plural(students, 'student record'), 'Move the students to another programme first, or rename this one.');
    return this.prisma.$transaction(async (tx) => {
      await tx.programme.delete({ where: { id: p.id } });
      await this.audit.record({ actorId: u.id, action: 'registry.programme_deleted', entityType: 'Programme', entityId: p.id, before: { code: p.code, name: p.name, departmentCode: p.department.code }, reason: dto.reason, requestMeta: meta }, tx);
      return { code: p.code, removed: true };
    });
  }

  // ───────────────────────── course units ─────────────────────────

  private async course(code: string) {
    const c = await this.prisma.courseUnit.findUnique({ where: { code: code.trim().toUpperCase() }, include: { department: true } });
    if (!c) throw new NotFoundException({ code: 'COURSE_NOT_FOUND', message: 'Course unit not found' });
    return c;
  }

  @RequirePermissions('registry.manage')
  @Patch('courses/:code')
  async editCourse(@Param('code') code: string, @Body() dto: CoursePatchDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const c = await this.course(code);
    const dept = dto.departmentCode ? await this.department(dto.departmentCode) : null;
    const data = defined({ title: dto.title?.trim(), creditUnits: dto.creditUnits, departmentId: dept?.id });
    return this.prisma.$transaction(async (tx) => {
      const next = await tx.courseUnit.update({ where: { id: c.id }, data, select: { id: true, code: true, title: true, creditUnits: true, department: { select: { code: true } } } });
      await this.audit.record({
        actorId: u.id, action: 'registry.course_edited', entityType: 'CourseUnit', entityId: c.id,
        before: { title: c.title, creditUnits: c.creditUnits, departmentCode: c.department.code }, after: { ...defined({ title: data.title, creditUnits: data.creditUnits }), ...(dept ? { departmentCode: dept.code } : {}) }, reason: dto.reason, requestMeta: meta,
      }, tx);
      return { id: next.id, code: next.code, title: next.title, creditUnits: next.creditUnits, departmentCode: next.department.code };
    });
  }

  @RequirePermissions('registry.manage')
  @Post('courses/:code/remove')
  @HttpCode(200)
  async removeCourse(@Param('code') code: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const c = await this.course(code);
    const [enrolments, exams, lectures] = await Promise.all([
      this.prisma.enrolment.count({ where: { courseUnitId: c.id } }), this.prisma.examSession.count({ where: { courseUnitId: c.id } }), this.prisma.lectureSchedule.count({ where: { courseUnitId: c.id } }),
    ]);
    if (enrolments || exams || lectures) {
      throw inUse('course unit', [enrolments && plural(enrolments, 'enrolment'), exams && plural(exams, 'examination'), lectures && plural(lectures, 'timetabled lecture')].filter(Boolean).join(', '), 'Remove those first, or rename the course instead.');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.courseUnit.delete({ where: { id: c.id } });
      await this.audit.record({ actorId: u.id, action: 'registry.course_deleted', entityType: 'CourseUnit', entityId: c.id, before: { code: c.code, title: c.title, departmentCode: c.department.code }, reason: dto.reason, requestMeta: meta }, tx);
      return { code: c.code, removed: true };
    });
  }

  // ───────────────────────── hostels ─────────────────────────

  private async hostel(code: string) {
    const h = await this.prisma.hostel.findUnique({ where: { code: code.trim().toUpperCase() }, include: { venue: true } });
    if (!h) throw new NotFoundException({ code: 'HOSTEL_NOT_FOUND', message: 'Hostel not found' });
    return h;
  }

  /** Renaming a hostel also renames its door venue when that venue was created for it (same code). */
  @RequirePermissions('hostel.manage')
  @Patch('hostels/:code')
  async editHostel(@Param('code') code: string, @Body() dto: HostelPatchDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const h = await this.hostel(code);
    const name = dto.name?.trim();
    const ownVenue = h.venue.code === h.code;
    return this.prisma.$transaction(async (tx) => {
      if (name) await tx.hostel.update({ where: { id: h.id }, data: { name } });
      const venueData = defined({ name: ownVenue ? name : undefined, capacity: dto.capacity });
      if (Object.keys(venueData).length) await tx.venue.update({ where: { id: h.venueId }, data: venueData });
      await this.audit.record({ actorId: u.id, action: 'hostel.edited', entityType: 'Hostel', entityId: h.id, before: { name: h.name, capacity: h.venue.capacity }, after: defined({ name, capacity: dto.capacity }), reason: dto.reason, requestMeta: meta }, tx);
      return { id: h.id, code: h.code, name: name ?? h.name, capacity: dto.capacity ?? h.venue.capacity };
    });
  }

  /** Only a hostel that never had a resident can be deleted; its door venue goes too when nothing else uses it. */
  @RequirePermissions('hostel.manage')
  @Post('hostels/:code/remove')
  @HttpCode(200)
  async removeHostel(@Param('code') code: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const h = await this.hostel(code);
    const allocations = await this.prisma.hostelAllocation.count({ where: { hostelId: h.id } });
    if (allocations) throw inUse('hostel', plural(allocations, 'resident allocation'), 'End the allocations and rename it instead; the history must stay.');
    const venueUse = await this.venueUse(h.venueId);
    return this.prisma.$transaction(async (tx) => {
      await tx.hostel.delete({ where: { id: h.id } });
      const dropVenue = h.venue.code === h.code && venueUse.total - 1 === 0;
      if (dropVenue) await tx.venue.delete({ where: { id: h.venueId } });
      await this.audit.record({ actorId: u.id, action: 'hostel.deleted', entityType: 'Hostel', entityId: h.id, before: { code: h.code, name: h.name, venueCode: h.venue.code }, after: { venueDeleted: dropVenue }, reason: dto.reason, requestMeta: meta }, tx);
      return { code: h.code, removed: true, venueDeleted: dropVenue };
    });
  }

  // ───────────────────────── venues ─────────────────────────

  private async venueUse(venueId: string) {
    const [readers, exams, lectures, hostels, logs] = await Promise.all([
      this.prisma.reader.count({ where: { venueId } }), this.prisma.examSession.count({ where: { venueId } }), this.prisma.lectureSchedule.count({ where: { venueId } }),
      this.prisma.hostel.count({ where: { venueId } }), this.prisma.accessLog.count({ where: { venueId } }),
    ]);
    return { readers, exams, lectures, hostels, logs, total: readers + exams + lectures + hostels + logs };
  }

  @RequirePermissions('settings.manage')
  @Post('settings/venues/:code/remove')
  @HttpCode(200)
  async removeVenue(@Param('code') code: string, @Body() dto: ReasonDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const v = await this.prisma.venue.findUnique({ where: { code } });
    if (!v) throw new NotFoundException({ code: 'VENUE_NOT_FOUND', message: 'Venue not found' });
    const use = await this.venueUse(v.id);
    if (use.total) {
      const links = [use.readers && plural(use.readers, 'reader'), use.exams && plural(use.exams, 'examination'), use.lectures && plural(use.lectures, 'lecture'), use.hostels && plural(use.hostels, 'hostel'), use.logs && plural(use.logs, 'access log entry').replace('entrys', 'entries')].filter(Boolean).join(', ');
      throw inUse('venue', links, 'Rename it or change its opening hours instead.');
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.venue.delete({ where: { id: v.id } });
      await this.audit.record({ actorId: u.id, action: 'settings.venue_deleted', entityType: 'Venue', entityId: v.id, before: { code: v.code, name: v.name, kind: v.kind }, reason: dto.reason, requestMeta: meta }, tx);
      return { code: v.code, removed: true };
    });
  }

  // ───────────────────────── lecture timetable ─────────────────────────

  @RequirePermissions('registry.manage')
  @Patch('lectures/:id')
  async editLecture(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LecturePatchDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const l = await this.prisma.lectureSchedule.findUnique({ where: { id }, include: { venue: true, courseUnit: true } });
    if (!l) throw new NotFoundException({ code: 'LECTURE_NOT_FOUND', message: 'Lecture not found' });
    const venue = dto.venueCode ? await this.prisma.venue.findUnique({ where: { code: dto.venueCode } }) : l.venue;
    if (!venue) throw new NotFoundException({ code: 'VENUE_NOT_FOUND', message: 'Venue not found' });
    const next = { venueId: venue.id, dayOfWeek: dto.dayOfWeek ?? l.dayOfWeek, startsAt: dto.startsAt ?? l.startsAt, endsAt: dto.endsAt ?? l.endsAt };
    if (toMin(next.startsAt) >= toMin(next.endsAt)) throw new ConflictException({ code: 'INVALID_WINDOW', message: 'The lecture must end after it starts' });
    const sameRoom = await this.prisma.lectureSchedule.findMany({ where: { venueId: venue.id, dayOfWeek: next.dayOfWeek, NOT: { id } } });
    if (sameRoom.some((o) => toMin(next.startsAt) < toMin(o.endsAt) && toMin(o.startsAt) < toMin(next.endsAt))) {
      throw new ConflictException({ code: 'ROOM_CLASH', message: 'Another lecture already uses this room at that time' });
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.lectureSchedule.update({ where: { id }, data: next });
      await this.audit.record({
        actorId: u.id, action: 'registry.lecture_edited', entityType: 'LectureSchedule', entityId: id,
        before: { venue: l.venue.code, dayOfWeek: l.dayOfWeek, startsAt: l.startsAt, endsAt: l.endsAt }, after: { venue: venue.code, dayOfWeek: next.dayOfWeek, startsAt: next.startsAt, endsAt: next.endsAt }, reason: dto.reason, requestMeta: meta,
      }, tx);
      return { id, courseCode: l.courseUnit.code, venueCode: venue.code, dayOfWeek: next.dayOfWeek, startsAt: next.startsAt, endsAt: next.endsAt };
    });
  }

  // ───────────────────────── examinations ─────────────────────────

  /** Rescheduling keeps the entry window's offsets from the start; only papers with no recorded attendance can move. */
  @RequirePermissions('exams.manage')
  @Patch('exams/sessions/:id')
  async editExam(@Param('id', ParseUUIDPipe) id: string, @Body() dto: ExamPatchDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const e = await this.prisma.examSession.findUnique({ where: { id }, include: { venue: true, courseUnit: true } });
    if (!e) throw new NotFoundException({ code: 'EXAM_NOT_FOUND', message: 'Examination not found' });
    if ((await this.prisma.examAttendance.count({ where: { examSessionId: id } })) > 0) {
      throw new ConflictException({ code: 'HAS_ATTENDANCE', message: 'Attendance was already recorded, so this examination cannot be changed' });
    }
    const venue = dto.venueCode ? await this.prisma.venue.findUnique({ where: { code: dto.venueCode } }) : e.venue;
    if (!venue) throw new NotFoundException({ code: 'VENUE_NOT_FOUND', message: 'Venue not found' });
    if (venue.kind !== 'EXAM_HALL') throw new ConflictException({ code: 'NOT_EXAM_HALL', message: 'That venue is not an examination hall' });
    const startsAt = dto.startsAt ? new Date(dto.startsAt) : e.startsAt, endsAt = dto.endsAt ? new Date(dto.endsAt) : e.endsAt;
    if (endsAt <= startsAt) throw new ConflictException({ code: 'INVALID_WINDOW', message: 'The examination must end after it starts' });
    if (endsAt.getTime() - startsAt.getTime() > 12 * 60 * MIN) throw new ConflictException({ code: 'INVALID_WINDOW', message: 'An examination cannot run longer than 12 hours' });
    const clash = await this.prisma.examSession.findFirst({ where: { venueId: venue.id, startsAt: { lt: endsAt }, endsAt: { gt: startsAt }, NOT: { id } }, include: { courseUnit: true } });
    if (clash) throw new ConflictException({ code: 'VENUE_CLASH', message: `${venue.name} is already used by ${clash.courseUnit.code} at that time` });
    const shift = startsAt.getTime() - e.startsAt.getTime();
    const entryOpensAt = new Date(e.entryOpensAt.getTime() + shift), entryClosesAt = new Date(e.entryClosesAt.getTime() + shift);
    return this.prisma.$transaction(async (tx) => {
      // seats belong to a hall's layout, so moving hall clears them (they are re-allocated with one click)
      const seatsCleared = venue.id !== e.venueId ? (await tx.examSeat.deleteMany({ where: { examSessionId: id } })).count : 0;
      await tx.examSession.update({ where: { id }, data: { venueId: venue.id, startsAt, endsAt, entryOpensAt, entryClosesAt } });
      await this.audit.record({
        actorId: u.id, action: 'exams.session_edited', entityType: 'ExamSession', entityId: id,
        before: { venue: e.venue.code, startsAt: e.startsAt, endsAt: e.endsAt }, after: { venue: venue.code, startsAt, endsAt, entryOpensAt, entryClosesAt, seatsCleared }, reason: dto.reason, requestMeta: meta,
      }, tx);
      return { id, courseCode: e.courseUnit.code, venueCode: venue.code, startsAt, endsAt, entryOpensAt, entryClosesAt, seatsCleared };
    });
  }

  // ───────────────────────── library loans ─────────────────────────

  /** Corrects a mistyped loan (item, title, due date). A new due date re-evaluates OVERDUE at once. */
  @RequirePermissions('library.manage')
  @Patch('library/loans/:id')
  async editLoan(@Param('id', ParseUUIDPipe) id: string, @Body() dto: LoanPatchDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const loan = await this.prisma.libraryLoan.findUnique({ where: { id } });
    if (!loan) throw new NotFoundException({ code: 'LOAN_NOT_FOUND', message: 'Loan not found' });
    if (loan.status === 'RETURNED') throw new ConflictException({ code: 'ALREADY_RETURNED', message: 'This item was already returned; the record is closed' });
    const dueAt = dto.dueAt ? new Date(dto.dueAt) : undefined;
    const data = defined({ itemRef: dto.itemRef?.trim(), title: dto.title?.trim(), dueAt, ...(dueAt ? { status: dueAt < new Date() ? 'OVERDUE' as const : 'ACTIVE' as const } : {}) });
    return this.prisma.$transaction(async (tx) => {
      const next = await tx.libraryLoan.update({ where: { id }, data, select: { id: true, itemRef: true, title: true, dueAt: true, status: true } });
      if (dueAt) {
        const overdue = await tx.libraryLoan.count({ where: { studentId: loan.studentId, status: 'OVERDUE' } });
        const semester = await tx.semester.findFirst({ where: { isCurrent: true } });
        if (semester) await tx.studentStatus.updateMany({ where: { studentId: loan.studentId, semesterId: semester.id }, data: { libraryOverdueItems: overdue, factsVersion: { increment: 1 } } });
      }
      await this.audit.record({ actorId: u.id, action: 'library.loan_edited', entityType: 'LibraryLoan', entityId: id, before: { itemRef: loan.itemRef, title: loan.title, dueAt: loan.dueAt, status: loan.status }, after: data, reason: dto.reason, requestMeta: meta }, tx);
      return next;
    });
  }
}
