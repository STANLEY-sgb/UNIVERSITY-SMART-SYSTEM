import { Harness, bearer, startHarness } from './harness';
import { seedDemo } from '../seed/demo';
import { makeCard, makeStudent, staffToken } from './access-fixtures';

describe('batch clearance, automatic card issuance and staff tasks (e2e, real PostgreSQL)', () => {
  let h: Harness;
  let finance: string, cards: string, registry: string, librarian: string;

  beforeAll(async () => {
    h = await startHarness();
    await seedDemo(h.prisma, { students: 4 });
    finance = await staffToken(h, 'FINANCE_OFFICER'); cards = await staffToken(h, 'CARD_OFFICER');
    registry = await staffToken(h, 'REGISTRY_OFFICER'); librarian = await staffToken(h, 'LIBRARIAN');
  }, 120_000);
  afterAll(async () => { await h.close(); });

  const pending = (spec: { registered?: boolean } = {}) => makeStudent(h.prisma, { examCleared: false, fees: 40, registered: spec.registered ?? false });
  const tasks = async (t: string) => (await h.http().get('/api/v1/tasks?pageSize=100').set(bearer(t)).expect(200)).body.data as { id: string; kind: string; student: { regNo: string } }[];

  it('recording full fees clears the student, issues a card and raises tasks for the next offices', async () => {
    const s = await pending();
    const res = await h.http().patch(`/api/v1/finance/students/${s.regNo}`).set(bearer(finance)).send({ feesPaidPercent: 100, reason: 'Fees paid in full at the bursary' }).expect(200);
    expect(res.body).toMatchObject({ examCleared: true, automation: { examClearedAutomatically: true, cardIssued: true } });
    const card = await h.prisma.card.findFirstOrThrow({ where: { studentId: s.id } });
    expect(card.status).toBe('PENDING');
    const kinds = await h.prisma.notification.findMany({ where: { studentId: s.id }, select: { kind: true } });
    expect(kinds.map((k) => k.kind)).toEqual(expect.arrayContaining(['FINANCE_CLEARANCE', 'CARD_ISSUED']));

    expect((await tasks(cards)).filter((t) => t.student.regNo === s.regNo).map((t) => t.kind)).toEqual(['CARD_HANDOVER']);
    expect((await tasks(registry)).filter((t) => t.student.regNo === s.regNo).map((t) => t.kind)).toEqual(['REGISTRATION_PENDING']);
    expect(await tasks(librarian)).toEqual([]); // other offices never see them

    // doing the work makes the task disappear for everyone
    await h.http().post(`/api/v1/cards/${card.id}/reset-activation`).set(bearer(cards)).expect(200);
    expect((await tasks(cards)).some((t) => t.student.regNo === s.regNo)).toBe(false);
    await h.http().patch(`/api/v1/registry/students/${s.regNo}/registration`).set(bearer(registry)).send({ semesterRegistered: true, reason: 'Registration confirmed' }).expect(200);
    expect((await tasks(registry)).some((t) => t.student.regNo === s.regNo)).toBe(false);
  });

  it('partial fees do not clear; an explicit examCleared choice is never overridden', async () => {
    const s = await pending();
    const r1 = await h.http().patch(`/api/v1/finance/students/${s.regNo}`).set(bearer(finance)).send({ feesPaidPercent: 80, reason: 'Part payment received' }).expect(200);
    expect(r1.body).toMatchObject({ examCleared: false, automation: { examClearedAutomatically: false, cardIssued: false } });
    const r2 = await h.http().patch(`/api/v1/finance/students/${s.regNo}`).set(bearer(finance)).send({ feesPaidPercent: 100, examCleared: false, reason: 'Paid but on hold' }).expect(200);
    expect(r2.body.examCleared).toBe(false);
    expect(await h.prisma.card.count({ where: { studentId: s.id } })).toBe(0);
  });

  it('a student who already holds an active card is not issued another', async () => {
    const s = await pending({ registered: true });
    await makeCard(h.prisma, s.id);
    const res = await h.http().patch(`/api/v1/finance/students/${s.regNo}`).set(bearer(finance)).send({ feesPaidPercent: 100, reason: 'Fees paid in full' }).expect(200);
    expect(res.body.automation).toEqual({ examClearedAutomatically: true, cardIssued: false });
    expect(await h.prisma.card.count({ where: { studentId: s.id } })).toBe(1);
    expect(await h.prisma.workTask.count({ where: { studentId: s.id, resolvedAt: null } })).toBe(0); // registered and carded: nothing to do
  });

  it('bulk-clears selected registration numbers in slices, reports unknown ones, and is Finance-only', async () => {
    const list = await Promise.all(Array.from({ length: 3 }, () => pending()));
    const regNos = [...list.map((s) => s.regNo.toLowerCase()), 'NOPE-0000'];
    await h.http().post('/api/v1/finance/students/bulk').set(bearer(cards)).send({ regNos, set: { examCleared: true }, reason: 'Batch clearance' }).expect(403);
    await h.http().post('/api/v1/finance/students/bulk').set(bearer(finance)).send({ regNos, set: {}, reason: 'Batch clearance' }).expect(409);
    const res = await h.http().post('/api/v1/finance/students/bulk').set(bearer(finance)).send({ regNos, set: { feesPaidPercent: 100 }, reason: 'Sponsor paid for the batch' }).expect(200);
    expect(res.body).toMatchObject({ updated: 3, cardsIssued: 3, remaining: 0, nextCursor: null });
    expect(res.body.skipped).toEqual([{ regNo: 'NOPE-0000', reason: 'No such student' }]);
    const rows = await h.prisma.studentStatus.findMany({ where: { studentId: { in: list.map((s) => s.id) } } });
    expect(rows.every((r) => r.examCleared && Number(r.feesPaidPercent) === 100)).toBe(true);
    expect(await h.prisma.auditTrail.count({ where: { action: 'finance.status_update', reason: 'Sponsor paid for the batch' } })).toBe(3);
  });

  it('works through everyone matching a filter, slice by slice, until nextCursor is null', async () => {
    const tag = `SLICE${Date.now().toString(36).toUpperCase()}`;
    const ids: string[] = [];
    for (let i = 0; i < 30; i++) {
      const s = await pending();
      await h.prisma.student.update({ where: { id: s.id }, data: { fullName: `${tag} Student ${i}` } });
      ids.push(s.id);
    }
    let cursor: string | undefined; let updated = 0; let calls = 0;
    do {
      const r = await h.http().post('/api/v1/finance/students/bulk').set(bearer(finance))
        .send({ q: tag, clearance: 'pending', set: { hostelFeesPaid: true }, reason: 'Hostel fees paid for the block', ...(cursor ? { cursor } : {}) }).expect(200);
      updated += r.body.updated; calls++;
      cursor = r.body.nextCursor ?? undefined;
    } while (cursor);
    expect(updated).toBe(30);
    expect(calls).toBeGreaterThan(1);
    expect(await h.prisma.studentStatus.count({ where: { studentId: { in: ids }, hostelFeesPaid: true } })).toBe(30);
  });

  it('bulk-issues cards with one-time codes, skipping students who already have one', async () => {
    await h.prisma.systemSetting.upsert({ where: { key: 'policy' }, update: { value: { auto_issue_cards: false } }, create: { key: 'policy', value: { auto_issue_cards: false } } });
    try {
      const a = await makeStudent(h.prisma); const b = await makeStudent(h.prisma); const c = await makeStudent(h.prisma);
      await makeCard(h.prisma, c.id);
      await h.http().post('/api/v1/cards/bulk-issue').set(bearer(finance)).send({ regNos: [a.regNo], reason: 'New intake cards' }).expect(403);
      const res = await h.http().post('/api/v1/cards/bulk-issue').set(bearer(cards)).send({ regNos: [a.regNo, b.regNo, c.regNo], reason: 'New intake cards' }).expect(200);
      expect(res.body.issued.map((x: { regNo: string }) => x.regNo).sort()).toEqual([a.regNo, b.regNo].sort());
      expect(res.body.issued[0].activationCode).toMatch(/^[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}$/);
      expect(res.body).toMatchObject({ remaining: 0, nextCursor: null });
      expect(await h.prisma.card.count({ where: { studentId: c.id } })).toBe(1);
    } finally {
      await h.prisma.systemSetting.delete({ where: { key: 'policy' } });
    }
  });

  it('with automatic issuance off, a newly cleared student becomes a "card needed" task that issuing resolves', async () => {
    await h.prisma.systemSetting.upsert({ where: { key: 'policy' }, update: { value: { auto_issue_cards: false } }, create: { key: 'policy', value: { auto_issue_cards: false } } });
    try {
      const s = await pending({ registered: true });
      const res = await h.http().patch(`/api/v1/finance/students/${s.regNo}`).set(bearer(finance)).send({ examCleared: true, reason: 'Cleared by the bursar' }).expect(200);
      expect(res.body.automation.cardIssued).toBe(false);
      const t = (await tasks(cards)).find((x) => x.student.regNo === s.regNo);
      expect(t?.kind).toBe('CARD_NEEDED');
      await h.http().post('/api/v1/cards').set(bearer(cards)).send({ regNo: s.regNo }).expect(201);
      expect((await tasks(cards)).some((x) => x.student.regNo === s.regNo)).toBe(false);
    } finally {
      await h.prisma.systemSetting.delete({ where: { key: 'policy' } });
    }
  });

  it('a task can be dismissed only by its office', async () => {
    const s = await pending();
    await h.http().patch(`/api/v1/finance/students/${s.regNo}`).set(bearer(finance)).send({ feesPaidPercent: 100, reason: 'Fees paid in full' }).expect(200);
    const t = (await tasks(registry)).find((x) => x.student.regNo === s.regNo)!;
    await h.http().post(`/api/v1/tasks/${t.id}/done`).set(bearer(cards)).send({}).expect(403);
    await h.http().post(`/api/v1/tasks/${t.id}/done`).set(bearer(registry)).send({ note: 'Handled on paper' }).expect(200);
    await h.http().post(`/api/v1/tasks/${t.id}/done`).set(bearer(registry)).send({}).expect(404);
  });
});
