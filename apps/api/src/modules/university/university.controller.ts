import { Body, ConflictException, Controller, Get, HttpCode, NotFoundException, Param, ParseUUIDPipe, Patch, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiProperty, ApiPropertyOptional, ApiTags } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import { ArrayMaxSize, IsArray, IsBoolean, IsEnum, IsInt, IsNumber, IsOptional, IsString, Matches, Max, MaxLength, Min, MinLength, ValidateNested } from 'class-validator';
import { Prisma } from '@prisma/client';
import { AuthUser, CurrentUser, ReqMeta, RequestMeta, RequirePermissions } from '../../common/decorators';
import { PageQuery, paged } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { EligibilityService } from '../access/eligibility.service';
import { FactsService } from '../access/facts.service';
import { CardsService } from '../cards/cards.service';
import { raiseTask, resolveTasks } from '../tasks/tasks.util';

/** Bulk finance changes run in bounded slices so any number of students fits a request time limit; the console loops. */
const BULK_FINANCE_SLICE = 25;

class Reason { @ApiProperty() @IsString() @MinLength(5) @MaxLength(300) reason!: string }

class FinanceUpdateDto extends Reason {
  @ApiPropertyOptional({ minimum: 0, maximum: 100 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) feesPaidPercent?: number;
  @ApiPropertyOptional({ description: 'Examination clearance granted by Finance.' }) @IsOptional() @IsBoolean() examCleared?: boolean;
  @ApiPropertyOptional({ description: 'Hostel fees settled (the HOSTEL rule requires it).' }) @IsOptional() @IsBoolean() hostelFeesPaid?: boolean;
  @ApiPropertyOptional({ description: 'Paid-up meal plan (the CAFETERIA rule requires it).' }) @IsOptional() @IsBoolean() mealPlanActive?: boolean;
}
class FinanceChange {
  @ApiPropertyOptional({ minimum: 0, maximum: 100 }) @IsOptional() @Type(() => Number) @IsNumber({ maxDecimalPlaces: 2 }) @Min(0) @Max(100) feesPaidPercent?: number;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() examCleared?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() hostelFeesPaid?: boolean;
  @ApiPropertyOptional() @IsOptional() @IsBoolean() mealPlanActive?: boolean;
}
class FinanceBulkDto extends Reason {
  @ApiProperty({ type: FinanceChange }) @ValidateNested() @Type(() => FinanceChange) set!: FinanceChange;
  @ApiPropertyOptional({ type: [String], description: 'Specific registration numbers (up to 5000). Omit to select everyone matching the filter.' })
  @IsOptional() @IsArray() @ArrayMaxSize(5000) @IsString({ each: true }) @MaxLength(32, { each: true }) regNos?: string[];
  @ApiPropertyOptional({ description: 'Registration number or name contains (as in the list)' }) @IsOptional() @IsString() @MaxLength(100) q?: string;
  @ApiPropertyOptional({ enum: ['cleared', 'pending'] }) @IsOptional() @IsEnum({ cleared: 'cleared', pending: 'pending' }) clearance?: 'cleared' | 'pending';
  @ApiPropertyOptional({ description: 'nextCursor from the previous call' }) @IsOptional() @IsString() @MaxLength(32) cursor?: string;
}
class RegistrationDto extends Reason { @ApiProperty() @IsBoolean() semesterRegistered!: boolean }
class FinesDto extends Reason { @ApiProperty({ minimum: 0 }) @Type(() => Number) @IsInt() @Min(0) @Max(100_000_000) fineUgx!: number }
class LoanDto {
  @ApiProperty() @IsString() @MaxLength(32) regNo!: string;
  @ApiProperty({ example: 'BK-000123' }) @IsString() @Matches(/^[A-Za-z0-9._/-]{3,40}$/) itemRef!: string;
  @ApiProperty() @IsString() @MinLength(2) @MaxLength(160) title!: string;
  @ApiPropertyOptional({ default: 14, minimum: 1, maximum: 60 }) @IsOptional() @Type(() => Number) @IsInt() @Min(1) @Max(60) days?: number;
}
class StudentsQuery extends PageQuery {
  @IsOptional() @IsString() @MaxLength(100) q?: string;
  @IsOptional() @IsEnum({ cleared: 'cleared', pending: 'pending' }) clearance?: 'cleared' | 'pending';
}
class LoansQuery extends PageQuery {
  @IsOptional() @IsString() @MaxLength(32) regNo?: string;
  @IsOptional() @IsEnum({ ACTIVE: 'ACTIVE', OVERDUE: 'OVERDUE', RETURNED: 'RETURNED' }) status?: 'ACTIVE' | 'OVERDUE' | 'RETURNED';
}

const DAY = 86_400_000;

@ApiTags('university')
@ApiBearerAuth() @ApiCookieAuth()
@Controller()
export class UniversityController {
  constructor(
    private readonly prisma: PrismaService, private readonly audit: AuditService, private readonly eligibility: EligibilityService,
    private readonly facts: FactsService, private readonly cards: CardsService,
  ) {}

  private async currentFacts(regNo: string, create = false) {
    const student = await this.prisma.student.findFirst({ where: { regNo: regNo.toUpperCase(), deletedAt: null } });
    if (!student) throw new NotFoundException({ code: 'STUDENT_NOT_FOUND', message: 'Student not found' });
    const semester = await this.prisma.semester.findFirst({ where: { isCurrent: true } });
    if (!semester) throw new ConflictException({ code: 'NO_CURRENT_SEMESTER', message: 'No current semester is configured' });
    let status = await this.prisma.studentStatus.findUnique({ where: { studentId_semesterId: { studentId: student.id, semesterId: semester.id } } });
    if (!status && create) status = await this.prisma.studentStatus.create({ data: { studentId: student.id, semesterId: semester.id } });
    if (!status) throw new NotFoundException({ code: 'NO_STATUS_RECORD', message: 'No status record for the current semester' });
    return { student, semester, status };
  }

  private snapshot(s: { feesPaidPercent: Prisma.Decimal; examCleared: boolean; hostelFeesPaid: boolean; mealPlanActive: boolean; semesterRegistered: boolean; libraryOverdueItems: number; libraryFinesUgx: number }) {
    return { feesPaidPercent: Number(s.feesPaidPercent), examCleared: s.examCleared, hostelFeesPaid: s.hostelFeesPaid, mealPlanActive: s.mealPlanActive, semesterRegistered: s.semesterRegistered, libraryOverdueItems: s.libraryOverdueItems, libraryFinesUgx: s.libraryFinesUgx };
  }

  /** Student-facing notice. Facts are read live by every decision, so there is no cache to invalidate. */
  private notify(tx: Prisma.TransactionClient, studentId: string, kind: string, title: string, body: string) {
    return tx.notification.create({ data: { studentId, kind, title, body } });
  }

  // ───────────────────────── Finance ─────────────────────────

  @RequirePermissions('finance.view')
  @Get('finance/students')
  async financeList(@Query() q: StudentsQuery) {
    const semester = await this.prisma.semester.findFirst({ where: { isCurrent: true } });
    const where: Prisma.StudentStatusWhereInput = {
      semesterId: semester?.id ?? '00000000-0000-0000-0000-000000000000',
      ...(q.clearance ? { examCleared: q.clearance === 'cleared' } : {}),
      student: { deletedAt: null, ...(q.q ? { OR: [{ regNo: { contains: q.q, mode: 'insensitive' } }, { fullName: { contains: q.q, mode: 'insensitive' } }] } : {}) },
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.studentStatus.findMany({ where, orderBy: { student: { regNo: 'asc' } }, skip: q.skip, take: q.pageSize, select: { feesPaidPercent: true, examCleared: true, hostelFeesPaid: true, mealPlanActive: true, updatedAt: true, student: { select: { id: true, regNo: true, fullName: true, programme: { select: { code: true } } } } } }),
      this.prisma.studentStatus.count({ where }),
    ]);
    return paged(rows.map((r) => ({ id: r.student.id, regNo: r.student.regNo, fullName: r.student.fullName, programme: r.student.programme.code, feesPaidPercent: Number(r.feesPaidPercent), examCleared: r.examCleared, hostelFeesPaid: r.hostelFeesPaid, mealPlanActive: r.mealPlanActive, updatedAt: r.updatedAt })), total, q);
  }

  /** Finance records a payment-status change. The very next access decision uses it. */
  @RequirePermissions('finance.update')
  @Patch('finance/students/:regNo')
  async financeUpdate(@Param('regNo') regNo: string, @Body() dto: FinanceUpdateDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const { reason, ...change } = dto;
    this.assertChange(change);
    const { student, status } = await this.currentFacts(regNo, true);
    return this.applyFinance(student, status, change, reason, u, meta, await this.facts.policy());
  }

  /**
   * Finance changes for many students at once: the given registration numbers, or everyone matching the list's filter.
   * One slice per call in registration-number order; call again with `nextCursor` until it is null. Each student is
   * updated, audited and automated exactly as by a single update.
   */
  @RequirePermissions('finance.update')
  @Post('finance/students/bulk')
  @HttpCode(200)
  async financeBulk(@Body() dto: FinanceBulkDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    this.assertChange(dto.set);
    const semester = await this.prisma.semester.findFirst({ where: { isCurrent: true } });
    if (!semester) throw new ConflictException({ code: 'NO_CURRENT_SEMESTER', message: 'No current semester is configured' });
    const wanted = dto.regNos?.length ? [...new Set(dto.regNos.map((r) => r.trim().toUpperCase()).filter(Boolean))].sort() : null;
    const regNoWhere: Prisma.StringFilter = { ...(wanted ? { in: wanted } : {}), ...(dto.cursor ? { gt: dto.cursor } : {}) };
    const where: Prisma.StudentWhereInput = {
      deletedAt: null, regNo: regNoWhere,
      ...(dto.q?.trim() ? { OR: [{ regNo: { contains: dto.q.trim(), mode: 'insensitive' } }, { fullName: { contains: dto.q.trim(), mode: 'insensitive' } }] } : {}),
      // the list shows students with a status row this semester; picking by registration number creates the row if needed
      ...(wanted ? {} : { statuses: { some: { semesterId: semester.id, ...(dto.clearance ? { examCleared: dto.clearance === 'cleared' } : {}) } } }),
    };
    const [remaining, slice] = await Promise.all([
      this.prisma.student.count({ where }),
      this.prisma.student.findMany({ where, orderBy: { regNo: 'asc' }, take: BULK_FINANCE_SLICE, select: { regNo: true } }),
    ]);
    const policy = await this.facts.policy();
    const results = { updated: 0, cardsIssued: 0, skipped: [] as { regNo: string; reason: string }[] };
    for (const s of slice) {
      try {
        const { student, status } = await this.currentFacts(s.regNo, true);
        const r = await this.applyFinance(student, status, dto.set, dto.reason, u, meta, policy);
        results.updated++;
        if (r.automation.cardIssued) results.cardsIssued++;
      } catch (e) {
        results.skipped.push({ regNo: s.regNo, reason: (e as { response?: { message?: string } }).response?.message ?? 'Could not update' });
      }
    }
    if (wanted) {
      const found = new Set(await this.prisma.student.findMany({ where: { regNo: { in: wanted }, deletedAt: null }, select: { regNo: true } }).then((x) => x.map((y) => y.regNo)));
      if (!dto.cursor) for (const r of wanted) if (!found.has(r)) results.skipped.push({ regNo: r, reason: 'No such student' });
    }
    return { ...results, remaining: Math.max(0, remaining - slice.length), nextCursor: slice.length === BULK_FINANCE_SLICE ? slice.at(-1)!.regNo : null };
  }

  private assertChange(c: { feesPaidPercent?: number; examCleared?: boolean; hostelFeesPaid?: boolean; mealPlanActive?: boolean }) {
    if ([c.feesPaidPercent, c.examCleared, c.hostelFeesPaid, c.mealPlanActive].every((v) => v === undefined)) throw new ConflictException({ code: 'NOTHING_TO_UPDATE', message: 'Provide feesPaidPercent, examCleared, hostelFeesPaid and/or mealPlanActive' });
  }

  /**
   * One student's finance change, then the automation that follows a clearance: examination clearance once the fees
   * reach the policy threshold (when enabled), a card issued for a cleared student who has none (code handed over in
   * person), and tasks for the offices whose step comes next. The very next access decision uses the new facts.
   */
  private async applyFinance(
    student: { id: string; regNo: string; fullName: string; accountStatus: string },
    status: Parameters<UniversityController['snapshot']>[0] & { id: string },
    change: { feesPaidPercent?: number; examCleared?: boolean; hostelFeesPaid?: boolean; mealPlanActive?: boolean },
    reason: string, u: AuthUser, meta: RequestMeta, policy: Record<string, unknown>,
  ) {
    const before = this.snapshot(status);
    const fees = change.feesPaidPercent ?? before.feesPaidPercent;
    const autoClear = change.examCleared === undefined && policy.auto_exam_clearance === true && !before.examCleared
      && change.feesPaidPercent !== undefined && fees >= Number(policy.exam_min_fees_percent ?? 100);
    const examCleared = autoClear ? true : change.examCleared;
    const result = await this.prisma.$transaction(async (tx) => {
      const next = await tx.studentStatus.update({
        where: { id: status.id },
        data: { ...(change.feesPaidPercent !== undefined ? { feesPaidPercent: change.feesPaidPercent } : {}), ...(examCleared !== undefined ? { examCleared } : {}),
          ...(change.hostelFeesPaid !== undefined ? { hostelFeesPaid: change.hostelFeesPaid } : {}), ...(change.mealPlanActive !== undefined ? { mealPlanActive: change.mealPlanActive } : {}), factsVersion: { increment: 1 }, updatedBy: u.id },
      });
      const after = this.snapshot(next);
      await this.audit.record({ actorId: u.id, action: 'finance.status_update', entityType: 'StudentStatus', entityId: status.id, before, after: { ...after, ...(autoClear ? { automatic: 'examination clearance from fees paid' } : {}) }, reason, requestMeta: meta }, tx);
      if (before.examCleared !== after.examCleared) {
        await this.notify(tx, student.id, 'FINANCE_CLEARANCE', after.examCleared ? 'Examination clearance granted' : 'Examination clearance withdrawn', after.examCleared ? 'Finance has cleared you for examinations.' : 'Finance has withdrawn your examination clearance. Please visit the Finance office.');
        if (after.examCleared && !after.semesterRegistered) {
          await raiseTask(tx, { kind: 'REGISTRATION_PENDING', studentId: student.id, title: `Confirm registration: ${student.fullName}`, body: `Finance has cleared ${student.regNo}. Confirm their semester registration so exams and lectures open.` });
        }
        if (!after.examCleared) await resolveTasks(tx, student.id, ['REGISTRATION_PENDING', 'CARD_NEEDED'], u.id, 'clearance withdrawn');
      }
      return { regNo: student.regNo, ...after, factsVersion: next.factsVersion, newlyCleared: !before.examCleared && after.examCleared };
    });
    const automation = { examClearedAutomatically: autoClear, cardIssued: false };
    if (result.newlyCleared && student.accountStatus === 'ACTIVE') automation.cardIssued = await this.cardForClearedStudent(student, u, meta, policy);
    const { newlyCleared: _n, ...out } = result;
    return { ...out, automation };
  }

  /** A newly cleared student without a card: issue one (when enabled) or ask the card office to. Never blocks the finance change. */
  private async cardForClearedStudent(student: { id: string; regNo: string; fullName: string }, u: AuthUser, meta: RequestMeta, policy: Record<string, unknown>) {
    const hasCard = await this.prisma.card.findFirst({ where: { studentId: student.id, status: { in: ['ACTIVE', 'PENDING'] } }, select: { id: true } });
    if (hasCard) return false;
    if (policy.auto_issue_cards === true) {
      try {
        await this.cards.issue(student.regNo, u, meta, { reason: 'Automatic: student cleared by Finance', handover: true });
        return true;
      } catch { /* fall through to a task for the card office */ }
    }
    await this.prisma.$transaction((tx) => raiseTask(tx, { kind: 'CARD_NEEDED', studentId: student.id, title: `Issue a card: ${student.fullName}`, body: `${student.regNo} has been cleared by Finance and has no card yet.` }));
    return false;
  }

  // ───────────────────────── Registry ─────────────────────────

  @RequirePermissions('registry.manage')
  @Patch('registry/students/:regNo/registration')
  async registration(@Param('regNo') regNo: string, @Body() dto: RegistrationDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const { student, status } = await this.currentFacts(regNo, true);
    const before = this.snapshot(status);
    return this.prisma.$transaction(async (tx) => {
      const next = await tx.studentStatus.update({ where: { id: status.id }, data: { semesterRegistered: dto.semesterRegistered, factsVersion: { increment: 1 }, updatedBy: u.id } });
      if (dto.semesterRegistered) await resolveTasks(tx, student.id, ['REGISTRATION_PENDING'], u.id, 'registration confirmed');
      await this.audit.record({ actorId: u.id, action: 'registry.registration_update', entityType: 'StudentStatus', entityId: status.id, before, after: this.snapshot(next), reason: dto.reason, requestMeta: meta }, tx);
      await this.notify(tx, student.id, 'REGISTRATION', dto.semesterRegistered ? 'Semester registration confirmed' : 'Semester registration removed', dto.semesterRegistered ? 'The Registry has confirmed your registration.' : 'Your semester registration was removed. Contact the Registry.');
      return { regNo: student.regNo, semesterRegistered: next.semesterRegistered };
    });
  }

  // ───────────────────────── Library ─────────────────────────

  /** Recomputes the library facts from the loans themselves: late items flip to OVERDUE, the count feeds the rules. */
  private async syncLibrary(tx: Prisma.TransactionClient, studentId: string) {
    await tx.libraryLoan.updateMany({ where: { studentId, status: 'ACTIVE', dueAt: { lt: new Date() } }, data: { status: 'OVERDUE' } });
    const overdue = await tx.libraryLoan.count({ where: { studentId, status: 'OVERDUE' } });
    const semester = await tx.semester.findFirst({ where: { isCurrent: true } });
    if (semester) await tx.studentStatus.updateMany({ where: { studentId, semesterId: semester.id }, data: { libraryOverdueItems: overdue, factsVersion: { increment: 1 } } });
    return overdue;
  }

  @RequirePermissions('library.view')
  @Get('library/loans')
  async loans(@Query() q: LoansQuery) {
    const where: Prisma.LibraryLoanWhereInput = { ...(q.status ? { status: q.status } : {}), ...(q.regNo ? { student: { regNo: q.regNo.toUpperCase() } } : {}) };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.libraryLoan.findMany({ where, orderBy: { borrowedAt: 'desc' }, skip: q.skip, take: q.pageSize, select: { id: true, itemRef: true, title: true, borrowedAt: true, dueAt: true, returnedAt: true, status: true, fineUgx: true, student: { select: { regNo: true, fullName: true } } } }),
      this.prisma.libraryLoan.count({ where }),
    ]);
    return paged(rows, total, q);
  }

  /** Recording a loan re-checks borrowing eligibility with the same published rule readers use. */
  @RequirePermissions('library.manage')
  @Post('library/loans')
  async lend(@Body() dto: LoanDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const student = await this.prisma.student.findFirst({ where: { regNo: dto.regNo.toUpperCase(), deletedAt: null } });
    if (!student) throw new NotFoundException({ code: 'STUDENT_NOT_FOUND', message: 'Student not found' });
    await this.prisma.$transaction((tx) => this.syncLibrary(tx, student.id));
    const el = (await this.eligibility.forStudent(student.id)).services.find((s) => s.service === 'LIBRARY_BORROW');
    if (!el || el.status !== 'ELIGIBLE') {
      throw new ConflictException({ code: el?.reason_code ?? 'NOT_ELIGIBLE', message: el?.message ?? 'Borrowing is not available for this student.' });
    }
    return this.prisma.$transaction(async (tx) => {
      const loan = await tx.libraryLoan.create({ data: { studentId: student.id, itemRef: dto.itemRef, title: dto.title, dueAt: new Date(Date.now() + (dto.days ?? 14) * DAY) }, select: { id: true, itemRef: true, title: true, dueAt: true, status: true } });
      await this.audit.record({ actorId: u.id, action: 'library.loan_created', entityType: 'LibraryLoan', entityId: loan.id, after: { regNo: student.regNo, ...loan }, requestMeta: meta }, tx);
      return loan;
    });
  }

  /** Returning an item recomputes the facts, so an overdue block lifts on the very next scan. */
  @RequirePermissions('library.manage')
  @Post('library/loans/:id/return')
  @HttpCode(200)
  async giveBack(@Param('id', ParseUUIDPipe) id: string, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const loan = await this.prisma.libraryLoan.findUnique({ where: { id }, include: { student: true } });
    if (!loan) throw new NotFoundException({ code: 'LOAN_NOT_FOUND', message: 'Loan not found' });
    if (loan.status === 'RETURNED') throw new ConflictException({ code: 'ALREADY_RETURNED', message: 'This item was already returned' });
    return this.prisma.$transaction(async (tx) => {
      await tx.libraryLoan.update({ where: { id }, data: { status: 'RETURNED', returnedAt: new Date() } });
      const overdue = await this.syncLibrary(tx, loan.studentId);
      await this.audit.record({ actorId: u.id, action: 'library.loan_returned', entityType: 'LibraryLoan', entityId: id, before: { status: loan.status }, after: { status: 'RETURNED', overdueItemsNow: overdue }, requestMeta: meta }, tx);
      if (loan.status === 'OVERDUE') await this.notify(tx, loan.studentId, 'LIBRARY_RETURN', 'Library item returned', overdue === 0 ? 'Your overdue items are cleared.' : `${overdue} overdue item(s) remain.`);
      return { id, status: 'RETURNED', overdueItemsNow: overdue };
    });
  }

  @RequirePermissions('library.manage')
  @Patch('library/students/:regNo/fines')
  async setFines(@Param('regNo') regNo: string, @Body() dto: FinesDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    const { student, status } = await this.currentFacts(regNo, true);
    return this.prisma.$transaction(async (tx) => {
      const next = await tx.studentStatus.update({ where: { id: status.id }, data: { libraryFinesUgx: dto.fineUgx, factsVersion: { increment: 1 }, updatedBy: u.id } });
      await this.audit.record({ actorId: u.id, action: 'library.fines_update', entityType: 'StudentStatus', entityId: status.id, before: { libraryFinesUgx: status.libraryFinesUgx }, after: { libraryFinesUgx: next.libraryFinesUgx }, reason: dto.reason, requestMeta: meta }, tx);
      return { regNo: student.regNo, libraryFinesUgx: next.libraryFinesUgx };
    });
  }
}
