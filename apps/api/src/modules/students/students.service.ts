import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { AuthUser, RequestMeta } from '../../common/decorators';
import { paged } from '../../common/pagination';
import { PrismaService } from '../../prisma/prisma.service';
import { AuditService } from '../audit/audit.service';
import { CreateStudentDto, ListStudentsQuery, RemoveStudentDto, UpdateStudentDto, UpdateStudentStatusDto } from './students.dto';

/** Safe projection: no photo hashes, no internal flags beyond what operators need. */
const studentSelect = {
  id: true, regNo: true, fullName: true, email: true, phone: true, yearOfStudy: true, accountStatus: true, createdAt: true,
  programme: { select: { id: true, code: true, name: true, department: { select: { name: true, faculty: true } } } },
  cards: { where: { status: 'ACTIVE' }, select: { id: true, cardNumber: true, status: true, expiresAt: true }, take: 1 },
} satisfies Prisma.StudentSelect;

@Injectable()
export class StudentsService {
  constructor(private readonly prisma: PrismaService, private readonly audit: AuditService) {}

  async list(q: ListStudentsQuery) {
    const where: Prisma.StudentWhereInput = {
      deletedAt: null,
      ...(q.programmeId ? { programmeId: q.programmeId } : {}),
      ...(q.yearOfStudy ? { yearOfStudy: q.yearOfStudy } : {}),
      ...(q.accountStatus ? { accountStatus: q.accountStatus } : {}),
      ...(q.q ? { OR: [{ regNo: { contains: q.q, mode: 'insensitive' } }, { fullName: { contains: q.q, mode: 'insensitive' } }] } : {}),
    };
    const [rows, total] = await this.prisma.$transaction([
      this.prisma.student.findMany({ where, select: studentSelect, orderBy: { regNo: 'asc' }, skip: q.skip, take: q.pageSize }),
      this.prisma.student.count({ where }),
    ]);
    return paged(rows, total, q);
  }

  async get(id: string) {
    const s = await this.prisma.student.findFirst({ where: { id, deletedAt: null }, select: studentSelect });
    if (!s) throw new NotFoundException({ code: 'STUDENT_NOT_FOUND', message: 'Student not found' });
    return s;
  }

  async create(dto: CreateStudentDto, actor: AuthUser, meta: RequestMeta) {
    const regNo = dto.regNo.trim().toUpperCase();
    if (await this.prisma.student.findUnique({ where: { regNo } })) {
      throw new ConflictException({ code: 'REG_NO_IN_USE', message: 'A student with this registration number already exists' });
    }
    if (!(await this.prisma.programme.findUnique({ where: { id: dto.programmeId } }))) {
      throw new NotFoundException({ code: 'PROGRAMME_NOT_FOUND', message: 'Programme not found' });
    }
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.student.create({
        data: { regNo, fullName: dto.fullName.trim(), programmeId: dto.programmeId, yearOfStudy: dto.yearOfStudy, email: dto.email ?? null, phone: dto.phone ?? null },
        select: studentSelect,
      });
      // Eligibility facts start closed (fail-closed): nothing is cleared until Finance/Registry say so.
      const semester = await tx.semester.findFirst({ where: { isCurrent: true } });
      if (semester) await tx.studentStatus.create({ data: { studentId: s.id, semesterId: semester.id, updatedBy: actor.id } });
      await this.audit.record({ actorId: actor.id, action: 'students.create', entityType: 'Student', entityId: s.id, after: s, requestMeta: meta }, tx);
      return s;
    });
  }

  /** PATCH /students/:reg_no/status — suspends or restores the student account. */
  async updateStatus(regNo: string, dto: UpdateStudentStatusDto, actor: AuthUser, meta: RequestMeta) {
    const current = await this.prisma.student.findFirst({ where: { regNo: regNo.toUpperCase(), deletedAt: null }, select: studentSelect });
    if (!current) throw new NotFoundException({ code: 'STUDENT_NOT_FOUND', message: 'Student not found' });
    return this.prisma.$transaction(async (tx) => {
      const s = await tx.student.update({ where: { id: current.id }, data: { accountStatus: dto.accountStatus }, select: studentSelect });
      await this.audit.record({
        actorId: actor.id, action: 'students.status_change', entityType: 'Student', entityId: s.id,
        before: { accountStatus: current.accountStatus }, after: { accountStatus: s.accountStatus }, reason: dto.reason, requestMeta: meta,
      }, tx);
      return s;
    });
  }

  private async current(regNo: string) {
    const s = await this.prisma.student.findFirst({ where: { regNo: regNo.toUpperCase(), deletedAt: null }, select: studentSelect });
    if (!s) throw new NotFoundException({ code: 'STUDENT_NOT_FOUND', message: 'Student not found' });
    return s;
  }

  /** PATCH /students/:reg_no — corrects details captured wrongly at registration. */
  async update(regNo: string, dto: UpdateStudentDto, actor: AuthUser, meta: RequestMeta) {
    const s = await this.current(regNo);
    const nextRegNo = dto.regNo?.trim().toUpperCase();
    if (nextRegNo && nextRegNo !== s.regNo) {
      if ((await this.prisma.card.count({ where: { studentId: s.id } })) > 0) {
        throw new ConflictException({ code: 'REG_NO_LOCKED', message: 'A card has been issued to this student, so the registration number can no longer change' });
      }
      if (await this.prisma.student.findUnique({ where: { regNo: nextRegNo } })) {
        throw new ConflictException({ code: 'REG_NO_IN_USE', message: 'A student with this registration number already exists' });
      }
    }
    if (dto.programmeId && !(await this.prisma.programme.findUnique({ where: { id: dto.programmeId } }))) {
      throw new NotFoundException({ code: 'PROGRAMME_NOT_FOUND', message: 'Programme not found' });
    }
    const data: Prisma.StudentUncheckedUpdateInput = {
      ...(nextRegNo && nextRegNo !== s.regNo ? { regNo: nextRegNo } : {}),
      ...(dto.fullName ? { fullName: dto.fullName.trim() } : {}),
      ...(dto.programmeId ? { programmeId: dto.programmeId } : {}),
      ...(dto.yearOfStudy ? { yearOfStudy: dto.yearOfStudy } : {}),
      ...(dto.email !== undefined ? { email: dto.email.trim() || null } : {}),
      ...(dto.phone !== undefined ? { phone: dto.phone.trim() || null } : {}),
    };
    return this.prisma.$transaction(async (tx) => {
      const next = await tx.student.update({ where: { id: s.id }, data, select: studentSelect });
      await this.audit.record({
        actorId: actor.id, action: 'students.update', entityType: 'Student', entityId: s.id,
        before: { regNo: s.regNo, fullName: s.fullName, programme: s.programme.code, yearOfStudy: s.yearOfStudy, email: s.email, phone: s.phone },
        after: { regNo: next.regNo, fullName: next.fullName, programme: next.programme.code, yearOfStudy: next.yearOfStudy, email: next.email, phone: next.phone },
        reason: dto.reason, requestMeta: meta,
      }, tx);
      return next;
    });
  }

  /**
   * Removes a record registered by mistake (soft delete). Only a student with no card and no access history qualifies;
   * anyone else must be suspended or withdrawn so their history is kept. The registration number is freed for re-use.
   */
  async remove(regNo: string, dto: RemoveStudentDto, actor: AuthUser, meta: RequestMeta) {
    const s = await this.current(regNo);
    const [cards, logs] = await Promise.all([this.prisma.card.count({ where: { studentId: s.id } }), this.prisma.accessLog.count({ where: { studentId: s.id } })]);
    if (cards || logs) {
      throw new ConflictException({ code: 'IN_USE', message: 'This student already has a card or access history, so the record cannot be deleted. Suspend or withdraw the student instead.' });
    }
    return this.prisma.$transaction(async (tx) => {
      await tx.student.update({ where: { id: s.id }, data: { deletedAt: new Date(), regNo: `${s.regNo}~DELETED~${Date.now().toString(36).toUpperCase()}` } });
      const user = await tx.user.findUnique({ where: { studentId: s.id } });
      if (user) {
        await tx.user.update({ where: { id: user.id }, data: { status: 'DISABLED' } });
        await tx.session.updateMany({ where: { userId: user.id, revokedAt: null }, data: { revokedAt: new Date(), revokeReason: 'student_deleted' } });
      }
      await this.audit.record({
        actorId: actor.id, action: 'students.delete', entityType: 'Student', entityId: s.id,
        before: { regNo: s.regNo, fullName: s.fullName, programme: s.programme.code }, after: { deleted: true, walletAccountDisabled: !!user }, reason: dto.reason, requestMeta: meta,
      }, tx);
      return { regNo: s.regNo, removed: true };
    });
  }
}
