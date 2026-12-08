import { createHash } from 'node:crypto';
import { BadRequestException, Body, ConflictException, Controller, ForbiddenException, Get, HttpCode, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiCookieAuth, ApiProperty, ApiTags } from '@nestjs/swagger';
import { IsEnum, IsString, MaxLength, MinLength } from 'class-validator';
import { Prisma } from '@prisma/client';
import { Authenticated, AuthUser, CurrentUser, ReqMeta, RequestMeta, RequirePermissions } from '../../common/decorators';
import { PageQuery, paged } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { parseBool, parseCsv } from './csv';

const KINDS = { FINANCE: 'FINANCE', REGISTRY: 'REGISTRY', LIBRARY: 'LIBRARY', STUDENTS: 'STUDENTS', ENROLMENTS: 'ENROLMENTS' } as const;
type Kind = keyof typeof KINDS;
/** The permission that already protects the same change made one student at a time. */
const NEEDS: Record<Kind, string> = { FINANCE: 'finance.update', REGISTRY: 'registry.manage', LIBRARY: 'library.manage', STUDENTS: 'students.import', ENROLMENTS: 'registry.manage' };
const COLUMNS: Record<Kind, { required: string[]; optional: string[] }> = {
  FINANCE: { required: ['reg_no'], optional: ['fees_paid_percent', 'exam_cleared'] },
  REGISTRY: { required: ['reg_no', 'semester_registered'], optional: [] },
  LIBRARY: { required: ['reg_no', 'fine_ugx'], optional: [] },
  STUDENTS: { required: ['reg_no', 'full_name', 'programme_code', 'year_of_study'], optional: ['email', 'phone'] },
  ENROLMENTS: { required: ['reg_no', 'course_code'], optional: [] },
};
/** Kinds that create rows (several writes + audit entries each) get a smaller cap so one commit stays well inside the request time limit. */
const MAX_ROWS: Record<Kind, number> = { FINANCE: 1000, REGISTRY: 1000, LIBRARY: 1000, STUDENTS: 500, ENROLMENTS: 500 };
const MAX_BYTES = 200 * 1024; // below the 256 KB JSON body limit, with room for escaping
const REG_NO = /^[A-Za-z0-9][A-Za-z0-9/_-]{3,31}$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

class PreviewDto {
  @ApiProperty({ enum: Object.values(KINDS) }) @IsEnum(KINDS) kind!: Kind;
  @ApiProperty({ description: 'CSV text with a header row. Max 1000 rows / 200 KB.' }) @IsString() @MinLength(3) @MaxLength(MAX_BYTES) csv!: string;
}
class CommitDto extends PreviewDto {
  @ApiProperty() @IsString() @MinLength(5) @MaxLength(300) reason!: string;
  @ApiProperty({ description: 'sha256 returned by the preview; the commit refuses a different file.' }) @IsString() @MaxLength(64) expectedSha256!: string;
}
class JobsQuery extends PageQuery {}

interface RowResult { line: number; regNo: string; status: 'OK' | 'UNCHANGED' | 'ERROR'; errors: string[]; before?: Record<string, unknown>; after?: Record<string, unknown> }
/** One validated row's change. `run` performs it inside the commit transaction and returns what to audit. */
interface Write { run: (tx: Prisma.TransactionClient, actorId: string) => Promise<{ entityType: string; entityId: string; before?: Record<string, unknown>; after: Record<string, unknown> }> }
interface Plan { rows: RowResult[]; writes: Write[] }
type Col = (r: string[], name: string) => string | undefined;

@ApiTags('imports')
@ApiBearerAuth() @ApiCookieAuth()
@Controller('imports')
export class ImportsController {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  private need(u: AuthUser, kind: Kind) {
    if (!u.permissions.includes(NEEDS[kind])) throw new ForbiddenException({ code: 'FORBIDDEN', message: `Importing ${kind.toLowerCase()} data needs the ${NEEDS[kind]} permission` });
  }

  /** Parses and validates the whole file against the database without changing anything. */
  private async plan(kind: Kind, csv: string): Promise<Plan> {
    if (Buffer.byteLength(csv) > MAX_BYTES) throw new BadRequestException({ code: 'FILE_TOO_LARGE', message: 'File is larger than 200 KB' });
    let table: string[][];
    try { table = parseCsv(csv); } catch (e) { throw new BadRequestException({ code: 'CSV_INVALID', message: (e as Error).message }); }
    if (table.length < 2) throw new BadRequestException({ code: 'CSV_EMPTY', message: 'The file needs a header row and at least one data row' });
    if (table.length - 1 > MAX_ROWS[kind]) throw new BadRequestException({ code: 'TOO_MANY_ROWS', message: `At most ${MAX_ROWS[kind]} data rows per import` });

    const header = table[0]!.map((h) => h.trim().toLowerCase());
    const spec = COLUMNS[kind];
    const missing = spec.required.filter((c) => !header.includes(c));
    if (missing.length) throw new BadRequestException({ code: 'MISSING_COLUMNS', message: `Missing column(s): ${missing.join(', ')}` });
    const unknown = header.filter((c) => !spec.required.includes(c) && !spec.optional.includes(c));
    if (unknown.length) throw new BadRequestException({ code: 'UNKNOWN_COLUMNS', message: `Unknown column(s): ${unknown.join(', ')}. Expected: ${[...spec.required, ...spec.optional].join(', ')}` });
    if (spec.optional.length && !spec.optional.some((c) => header.includes(c))) throw new BadRequestException({ code: 'NOTHING_TO_IMPORT', message: `Include at least one of: ${spec.optional.join(', ')}` });
    const col: Col = (r, name) => { const i = header.indexOf(name); return i < 0 ? undefined : (r[i] ?? '').trim(); };
    const body = table.slice(1);

    const semester = await this.prisma.semester.findFirst({ where: { isCurrent: true } });
    if (kind === 'STUDENTS') return this.planStudents(body, col, semester?.id ?? null);
    if (!semester) throw new ConflictException({ code: 'NO_CURRENT_SEMESTER', message: 'No current semester is configured' });
    if (kind === 'ENROLMENTS') return this.planEnrolments(body, col, semester.id);
    return this.planStatus(kind, body, col, semester.id);
  }

  /** Finance / Registry / Library: updates the current semester's eligibility facts. */
  private async planStatus(kind: Kind, body: string[][], col: Col, semesterId: string): Promise<Plan> {
    const regNos = [...new Set(body.map((r) => (col(r, 'reg_no') ?? '').toUpperCase()).filter(Boolean))];
    const students = await this.prisma.student.findMany({ where: { regNo: { in: regNos }, deletedAt: null }, select: { id: true, regNo: true } });
    const byReg = new Map(students.map((s) => [s.regNo, s.id]));
    const statuses = await this.prisma.studentStatus.findMany({ where: { semesterId, studentId: { in: students.map((s) => s.id) } } });
    const statusOf = new Map(statuses.map((s) => [s.studentId, s]));

    const seen = new Set<string>();
    const out: Plan = { rows: [], writes: [] };
    body.forEach((r, idx) => {
      const line = idx + 2;
      const regNo = (col(r, 'reg_no') ?? '').toUpperCase();
      const errors: string[] = [];
      const data: Prisma.StudentStatusUpdateInput = {};
      const before: Record<string, unknown> = {};
      const after: Record<string, unknown> = {};
      const studentId = byReg.get(regNo);
      const st = studentId ? statusOf.get(studentId) : undefined;
      if (!regNo) errors.push('reg_no is empty');
      else if (seen.has(regNo)) errors.push('duplicate reg_no in this file');
      else if (!studentId) errors.push('unknown student');
      else if (!st) errors.push('student has no status record for the current semester');
      seen.add(regNo);

      const set = (key: string, field: 'feesPaidPercent' | 'examCleared' | 'semesterRegistered' | 'libraryFinesUgx', value: unknown, current: unknown) => {
        if (value === undefined) return;
        before[key] = current; after[key] = value;
        (data as Record<string, unknown>)[field] = value;
      };
      if (kind === 'FINANCE') {
        const f = col(r, 'fees_paid_percent');
        if (f !== undefined && f !== '') {
          const n = Number(f);
          if (!Number.isFinite(n) || n < 0 || n > 100) errors.push('fees_paid_percent must be a number from 0 to 100');
          else set('fees_paid_percent', 'feesPaidPercent', Math.round(n * 100) / 100, st ? Number(st.feesPaidPercent) : null);
        }
        const c = col(r, 'exam_cleared');
        if (c !== undefined && c !== '') {
          const b = parseBool(c);
          if (b === undefined) errors.push('exam_cleared must be true/false, yes/no or 1/0');
          else set('exam_cleared', 'examCleared', b, st?.examCleared ?? null);
        }
        if (!errors.length && !Object.keys(after).length) errors.push('row has no values to apply');
      } else if (kind === 'REGISTRY') {
        const b = parseBool(col(r, 'semester_registered') ?? '');
        if (b === undefined) errors.push('semester_registered must be true/false, yes/no or 1/0');
        else set('semester_registered', 'semesterRegistered', b, st?.semesterRegistered ?? null);
      } else {
        const raw = col(r, 'fine_ugx') ?? '';
        const n = Number(raw);
        if (raw === '' || !Number.isInteger(n) || n < 0 || n > 100_000_000) errors.push('fine_ugx must be a whole number from 0 to 100000000');
        else set('fine_ugx', 'libraryFinesUgx', n, st?.libraryFinesUgx ?? null);
      }

      if (errors.length || !studentId || !st) { out.rows.push({ line, regNo, status: 'ERROR', errors }); return; }
      const changed = Object.keys(after).filter((k) => JSON.stringify(after[k]) !== JSON.stringify(before[k]));
      if (!changed.length) { out.rows.push({ line, regNo, status: 'UNCHANGED', errors: [], before, after }); return; }
      out.rows.push({ line, regNo, status: 'OK', errors: [], before, after });
      const clearanceChanged = 'exam_cleared' in after && before.exam_cleared !== after.exam_cleared;
      out.writes.push({
        run: async (tx, actorId) => {
          await tx.studentStatus.update({ where: { id: st.id }, data: { ...data, factsVersion: { increment: 1 }, updatedBy: actorId } });
          if (clearanceChanged) {
            const cleared = after.exam_cleared === true;
            await tx.notification.create({ data: { studentId, kind: 'FINANCE_CLEARANCE', title: cleared ? 'Examination clearance granted' : 'Examination clearance withdrawn', body: cleared ? 'Finance has cleared you for examinations.' : 'Finance has withdrawn your examination clearance. Please visit the Finance office.' } });
          }
          return { entityType: 'StudentStatus', entityId: st.id, before, after };
        },
      });
    });
    return out;
  }

  /** Registers new students. Like one-at-a-time registration, eligibility starts closed for the current semester. */
  private async planStudents(body: string[][], col: Col, semesterId: string | null): Promise<Plan> {
    const regNos = [...new Set(body.map((r) => (col(r, 'reg_no') ?? '').toUpperCase()).filter(Boolean))];
    const progCodes = [...new Set(body.map((r) => (col(r, 'programme_code') ?? '').toUpperCase()).filter(Boolean))];
    const [existing, programmes] = await Promise.all([
      this.prisma.student.findMany({ where: { regNo: { in: regNos } }, select: { regNo: true } }),
      this.prisma.programme.findMany({ where: { code: { in: progCodes } }, select: { id: true, code: true } }),
    ]);
    const taken = new Set(existing.map((s) => s.regNo));
    const progByCode = new Map(programmes.map((p) => [p.code, p.id]));

    const seen = new Set<string>();
    const out: Plan = { rows: [], writes: [] };
    body.forEach((r, idx) => {
      const line = idx + 2;
      const regNo = (col(r, 'reg_no') ?? '').toUpperCase();
      const fullName = (col(r, 'full_name') ?? '').replace(/\s+/g, ' ');
      const programme = (col(r, 'programme_code') ?? '').toUpperCase();
      const year = Number(col(r, 'year_of_study'));
      const email = (col(r, 'email') ?? '').toLowerCase() || null;
      const phone = col(r, 'phone') || null;
      const errors: string[] = [];
      if (!REG_NO.test(regNo)) errors.push('reg_no must be 4-32 characters: letters, digits, / _ -');
      else if (seen.has(regNo)) errors.push('duplicate reg_no in this file');
      seen.add(regNo);
      if (fullName.length < 2 || fullName.length > 120) errors.push('full_name must be 2-120 characters');
      const programmeId = progByCode.get(programme);
      if (!programmeId) errors.push(`unknown programme_code ${programme || '(empty)'}`);
      if (!Number.isInteger(year) || year < 1 || year > 7) errors.push('year_of_study must be a whole number from 1 to 7');
      if (email && !EMAIL.test(email)) errors.push('email is not a valid address');
      if (phone && phone.length > 32) errors.push('phone is longer than 32 characters');
      if (errors.length || !programmeId) { out.rows.push({ line, regNo, status: 'ERROR', errors }); return; }
      const after = { reg_no: regNo, full_name: fullName, programme, year_of_study: year, ...(email ? { email } : {}) };
      if (taken.has(regNo)) { out.rows.push({ line, regNo, status: 'UNCHANGED', errors: [], after: { exists: true } }); return; }
      out.rows.push({ line, regNo, status: 'OK', errors: [], after });
      out.writes.push({
        run: async (tx, actorId) => {
          const s = await tx.student.create({ data: { regNo, fullName, programmeId, yearOfStudy: year, email, phone }, select: { id: true } });
          if (semesterId) await tx.studentStatus.create({ data: { studentId: s.id, semesterId, updatedBy: actorId } });
          return { entityType: 'Student', entityId: s.id, after };
        },
      });
    });
    return out;
  }

  /** Enrols existing students on course units for the current semester (lectures and exams check these). */
  private async planEnrolments(body: string[][], col: Col, semesterId: string): Promise<Plan> {
    const regNos = [...new Set(body.map((r) => (col(r, 'reg_no') ?? '').toUpperCase()).filter(Boolean))];
    const codes = [...new Set(body.map((r) => (col(r, 'course_code') ?? '').toUpperCase()).filter(Boolean))];
    const [students, courses] = await Promise.all([
      this.prisma.student.findMany({ where: { regNo: { in: regNos }, deletedAt: null }, select: { id: true, regNo: true } }),
      this.prisma.courseUnit.findMany({ where: { code: { in: codes } }, select: { id: true, code: true } }),
    ]);
    const studentByReg = new Map(students.map((s) => [s.regNo, s.id]));
    const courseByCode = new Map(courses.map((c) => [c.code, c.id]));
    const existing = await this.prisma.enrolment.findMany({ where: { semesterId, studentId: { in: students.map((s) => s.id) } }, select: { studentId: true, courseUnitId: true } });
    const enrolled = new Set(existing.map((e) => `${e.studentId}:${e.courseUnitId}`));

    const seen = new Set<string>();
    const out: Plan = { rows: [], writes: [] };
    body.forEach((r, idx) => {
      const line = idx + 2;
      const regNo = (col(r, 'reg_no') ?? '').toUpperCase();
      const course = (col(r, 'course_code') ?? '').toUpperCase();
      const studentId = studentByReg.get(regNo);
      const courseUnitId = courseByCode.get(course);
      const errors: string[] = [];
      if (!regNo) errors.push('reg_no is empty');
      else if (!studentId) errors.push('unknown student');
      if (!course) errors.push('course_code is empty');
      else if (!courseUnitId) errors.push(`unknown course_code ${course}`);
      const key = `${regNo}:${course}`;
      if (seen.has(key)) errors.push('duplicate reg_no + course_code in this file');
      seen.add(key);
      if (errors.length || !studentId || !courseUnitId) { out.rows.push({ line, regNo, status: 'ERROR', errors }); return; }
      const after = { course_code: course };
      if (enrolled.has(`${studentId}:${courseUnitId}`)) { out.rows.push({ line, regNo, status: 'UNCHANGED', errors: [], after }); return; }
      out.rows.push({ line, regNo, status: 'OK', errors: [], after });
      out.writes.push({
        run: async (tx) => {
          const e = await tx.enrolment.create({ data: { studentId, courseUnitId, semesterId }, select: { id: true } });
          await tx.studentStatus.updateMany({ where: { studentId, semesterId }, data: { factsVersion: { increment: 1 } } });
          return { entityType: 'Enrolment', entityId: e.id, after: { reg_no: regNo, ...after } };
        },
      });
    });
    return out;
  }

  private summary(p: Plan) {
    return { total: p.rows.length, ok: p.rows.filter((r) => r.status === 'OK').length, unchanged: p.rows.filter((r) => r.status === 'UNCHANGED').length, errors: p.rows.filter((r) => r.status === 'ERROR').length };
  }

  @Authenticated()
  @Post('preview')
  @HttpCode(200)
  async preview(@Body() dto: PreviewDto, @CurrentUser() u: AuthUser) {
    this.need(u, dto.kind);
    const p = await this.plan(dto.kind, dto.csv);
    const sha = createHash('sha256').update(dto.csv).digest('hex');
    const dup = await this.prisma.syncJob.findFirst({ where: { kind: dto.kind, fileSha256: sha, status: { in: ['COMPLETED', 'COMPLETED_WITH_ERRORS'] } }, select: { id: true, finishedAt: true } });
    return { sha256: sha, summary: this.summary(p), alreadyImported: dup ? { jobId: dup.id, at: dup.finishedAt } : null, rows: p.rows.slice(0, 200), rowsShown: Math.min(200, p.rows.length) };
  }

  /** Re-validates the file itself (the preview is never trusted), applies the valid rows atomically and records one job. */
  @Authenticated()
  @Post('commit')
  @HttpCode(200)
  async commit(@Body() dto: CommitDto, @CurrentUser() u: AuthUser, @ReqMeta() meta: RequestMeta) {
    this.need(u, dto.kind);
    const sha = createHash('sha256').update(dto.csv).digest('hex');
    if (sha !== dto.expectedSha256) throw new ConflictException({ code: 'FILE_CHANGED', message: 'The file differs from the one previewed. Preview it again.' });
    const dup = await this.prisma.syncJob.findFirst({ where: { kind: dto.kind, fileSha256: sha, status: { in: ['COMPLETED', 'COMPLETED_WITH_ERRORS'] } } });
    if (dup) throw new ConflictException({ code: 'DUPLICATE_IMPORT', message: 'This exact file was already imported.', jobId: dup.id });
    const p = await this.plan(dto.kind, dto.csv);
    const s = this.summary(p);
    if (s.ok === 0) throw new ConflictException({ code: 'NOTHING_TO_APPLY', message: 'No row would change anything', summary: s });

    return this.prisma.$transaction(async (tx) => {
      for (const w of p.writes) {
        const a = await w.run(tx, u.id);
        await this.audit.record({ actorId: u.id, action: `import.${dto.kind.toLowerCase()}_row`, ...a, reason: dto.reason, requestMeta: meta }, tx);
      }
      const failed = p.rows.filter((r) => r.status === 'ERROR');
      const job = await tx.syncJob.create({
        data: {
          kind: dto.kind, status: failed.length ? 'COMPLETED_WITH_ERRORS' : 'COMPLETED', source: 'CSV_UPLOAD', fileSha256: sha,
          rowsTotal: s.total, rowsOk: s.ok + s.unchanged, rowsFailed: s.errors, errorReport: failed.length ? failed.slice(0, 200).map((f) => ({ line: f.line, regNo: f.regNo, errors: f.errors })) : Prisma.JsonNull,
          startedBy: u.id, finishedAt: new Date(),
        },
      });
      await this.audit.record({ actorId: u.id, action: 'import.committed', entityType: 'SyncJob', entityId: job.id, after: { kind: dto.kind, sha256: sha, ...s }, reason: dto.reason, requestMeta: meta }, tx);
      return { jobId: job.id, status: job.status, summary: s };
    }, { maxWait: 10_000, timeout: 25_000 }); // a 500-row create import needs more than Prisma's 5 s default; stays under the 30 s function limit
  }

  @RequirePermissions('integrations.view')
  @Get('jobs')
  async jobs(@Query() q: JobsQuery) {
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.syncJob.findMany({ where: { source: 'CSV_UPLOAD' }, orderBy: { startedAt: 'desc' }, skip: q.skip, take: q.pageSize, select: { id: true, kind: true, status: true, rowsTotal: true, rowsOk: true, rowsFailed: true, errorReport: true, startedAt: true, finishedAt: true } }),
      this.prisma.syncJob.count({ where: { source: 'CSV_UPLOAD' } }),
    ]);
    return paged(rows, total, q);
  }
}
