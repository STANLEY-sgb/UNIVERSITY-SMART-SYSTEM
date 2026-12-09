import { Harness, bearer, startHarness } from './harness';
import { seedDemo } from '../seed/demo';
import { makeStudent, staffToken } from './access-fixtures';

/** Offline console changes are re-sent until answered: the same Idempotency-Key must apply exactly once. */
describe('Idempotency-Key on writes (e2e)', () => {
  let h: Harness;
  let librarian: string, finance: string;
  beforeAll(async () => {
    h = await startHarness();
    await seedDemo(h.prisma, { students: 2 });
    librarian = await staffToken(h, 'LIBRARIAN');
    finance = await staffToken(h, 'FINANCE_OFFICER');
  }, 120_000);
  afterAll(async () => { await h.close(); });
  const key = () => `k${Date.now().toString(36)}${Math.random().toString(36).slice(2, 12)}`;

  it('creates a library loan once, however many times the request is repeated', async () => {
    const s = await makeStudent(h.prisma);
    const k = key();
    const send = () => h.http().post('/api/v1/library/loans').set(bearer(librarian)).set('Idempotency-Key', k).send({ regNo: s.regNo, itemRef: 'BK-IDEM-1', title: 'Offline loan' });
    const first = await send().expect(201);
    const again = await send().expect(201);
    expect(again.body).toEqual(first.body);
    expect(await h.prisma.libraryLoan.count({ where: { studentId: s.id, itemRef: 'BK-IDEM-1' } })).toBe(1);
  });

  it('applies a finance change and its audit entry once', async () => {
    const s = await makeStudent(h.prisma, { examCleared: false });
    const k = key();
    const reason = `Paid at the bank (offline) ${k}`;
    const send = () => h.http().patch(`/api/v1/finance/students/${s.regNo}`).set(bearer(finance)).set('Idempotency-Key', k).send({ examCleared: true, reason });
    await send().expect(200);
    await send().expect(200);
    expect(await h.prisma.auditTrail.count({ where: { action: 'finance.status_update', reason } })).toBe(1);
  });

  it('frees the key when the change is refused, and rejects a key reused for another request', async () => {
    const s = await makeStudent(h.prisma);
    const k = key();
    await h.http().post('/api/v1/library/loans').set(bearer(librarian)).set('Idempotency-Key', k).send({ regNo: '2099-XXX-9999', itemRef: 'X1', title: 'x' }).expect((r) => expect(r.status).toBeGreaterThanOrEqual(400));
    await h.http().post('/api/v1/library/loans').set(bearer(librarian)).set('Idempotency-Key', k).send({ regNo: s.regNo, itemRef: 'BK-IDEM-2', title: 'Retry' }).expect(201);
    await h.http().patch(`/api/v1/finance/students/${s.regNo}`).set(bearer(finance)).set('Idempotency-Key', k).send({ examCleared: true, reason: 'other request' }).expect(200); // keys belong to one person: Finance's identical key is independent
    // same person + same key + different path is refused (keys are per person, so this is the librarian's own key)
    await h.http().post(`/api/v1/library/loans/00000000-0000-0000-0000-000000000000/return`).set(bearer(librarian)).set('Idempotency-Key', k).send({}).expect(422);
    await h.http().post('/api/v1/library/loans').set(bearer(librarian)).set('Idempotency-Key', 'short').send({}).expect(422);
  });
});
