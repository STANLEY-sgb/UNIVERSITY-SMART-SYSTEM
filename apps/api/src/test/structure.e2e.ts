import { createHash } from 'node:crypto';
import { Harness, bearer, startHarness } from './harness';
import { seedDemo } from '../seed/demo';
import { ReaderCreds, adminToken, makeCard, makeLiveLecture, makeStudent, provisionReader, staffToken, verify } from './access-fixtures';

const sha = (s: string) => createHash('sha256').update(s).digest('hex');

describe('course units, enrolments, hostel creation and bulk student/enrolment imports (e2e, real PostgreSQL)', () => {
  let h: Harness;
  let admin: string, registry: string, warden: string, finance: string;
  let lectureReader: ReaderCreds;

  beforeAll(async () => {
    h = await startHarness();
    await seedDemo(h.prisma, { students: 12 });
    admin = await adminToken(h);
    lectureReader = await provisionReader(h, admin, 'LECTURE', 'LH-1');
    registry = await staffToken(h, 'REGISTRY_OFFICER');
    warden = await staffToken(h, 'HOSTEL_WARDEN');
    finance = await staffToken(h, 'FINANCE_OFFICER');
  }, 120_000);
  afterAll(async () => { await h.close(); });

  const decision = async (r: ReaderCreds, c: Awaited<ReturnType<typeof makeCard>>) => (await verify(h, r, c.qr()).expect(200)).body;
  const commit = (token: string, kind: string, csv: string) =>
    h.http().post('/api/v1/imports/commit').set(bearer(token)).send({ kind, csv, reason: 'Admissions list', expectedSha256: sha(csv) });

  it('creates course units, refusing duplicates, unknown departments and roles without registry.manage', async () => {
    const add = { code: 'tst1101', title: 'Testing Foundations', departmentCode: 'cs', creditUnits: 4 };
    const res = await h.http().post('/api/v1/courses').set(bearer(registry)).send(add).expect(201);
    expect(res.body).toMatchObject({ code: 'TST1101', departmentCode: 'CS', creditUnits: 4 });
    await h.http().post('/api/v1/courses').set(bearer(registry)).send(add).expect(409);
    await h.http().post('/api/v1/courses').set(bearer(registry)).send({ ...add, code: 'TST1102', departmentCode: 'NOPE' }).expect(404);
    await h.http().post('/api/v1/courses').set(bearer(warden)).send({ ...add, code: 'TST1103' }).expect(403);
    const list = await h.http().get('/api/v1/courses').set(bearer(registry)).expect(200);
    expect(list.body.find((c: { code: string }) => c.code === 'TST1101')).toMatchObject({ enrolled: 0 });
    expect(await h.prisma.auditTrail.count({ where: { action: 'registry.course_created', entityId: res.body.id } })).toBe(1);
  });

  it('enrolling admits the student to that course\'s live lecture from the next scan; removing it refuses them again', async () => {
    await h.http().post('/api/v1/courses').set(bearer(registry)).send({ code: 'TST2201', title: 'Lecture Access', departmentCode: 'CS' }).expect(201);
    await makeLiveLecture(h.prisma, 'LH-1', 'TST2201');
    const s = await makeStudent(h.prisma);
    const c = await makeCard(h.prisma, s.id);
    expect(await decision(lectureReader, c)).toMatchObject({ decision: 'DENY' });

    const e = await h.http().post('/api/v1/enrolments').set(bearer(registry)).send({ regNo: s.regNo.toLowerCase(), courseCode: 'tst2201' }).expect(201);
    await h.http().post('/api/v1/enrolments').set(bearer(registry)).send({ regNo: s.regNo, courseCode: 'TST2201' }).expect(409);
    expect(await decision(lectureReader, c)).toMatchObject({ decision: 'GRANT' });

    const roster = await h.http().get('/api/v1/courses/TST2201/enrolments').set(bearer(registry)).expect(200);
    expect(roster.body.data.map((r: { student: { regNo: string } }) => r.student.regNo)).toContain(s.regNo);

    await h.http().post(`/api/v1/enrolments/${e.body.id}/remove`).set(bearer(registry)).send({ reason: 'Dropped the course' }).expect(200);
    expect(await decision(lectureReader, c)).toMatchObject({ decision: 'DENY' });
    await h.http().post('/api/v1/enrolments').set(bearer(warden)).send({ regNo: s.regNo, courseCode: 'TST2201' }).expect(403);
  });

  it('creates a hostel with its own HOSTEL venue, so a door reader can be provisioned and allocations work', async () => {
    const res = await h.http().post('/api/v1/hostels').set(bearer(warden)).send({ code: 'hz', name: 'Hostel Z', capacity: 120 }).expect(201);
    expect(res.body).toMatchObject({ code: 'HZ', venueCode: 'HZ', residents: 0 });
    expect(await h.prisma.venue.findUniqueOrThrow({ where: { code: 'HZ' } })).toMatchObject({ kind: 'HOSTEL', capacity: 120 });
    await h.http().post('/api/v1/hostels').set(bearer(warden)).send({ code: 'HZ', name: 'Again' }).expect(409);
    await h.http().post('/api/v1/hostels').set(bearer(warden)).send({ code: 'LH-1', name: 'Clashes with a lecture room' }).expect(409);
    await h.http().post('/api/v1/hostels').set(bearer(registry)).send({ code: 'HY', name: 'Hostel Y' }).expect(403);

    const door = await provisionReader(h, admin, 'HOSTEL', 'HZ');
    const s = await makeStudent(h.prisma);
    const c = await makeCard(h.prisma, s.id);
    expect(await decision(door, c)).toMatchObject({ decision: 'DENY' });
    await h.http().post('/api/v1/hostels/allocations').set(bearer(warden)).send({ regNo: s.regNo, hostelCode: 'HZ', roomNo: '1', reason: 'New resident' }).expect(201);
    expect(await decision(door, c)).toMatchObject({ decision: 'GRANT' });
  });

  it('imports new students: validates every row, skips existing ones, starts eligibility closed and records a job', async () => {
    const existing = await makeStudent(h.prisma);
    const csv = 'reg_no,full_name,programme_code,year_of_study,email\n'
      + '2027-BCS-9001,Amina Test,bcs,1,amina@example.org\n'
      + '2027-BCS-9002,  Brian   Test ,BCS,2,\n'
      + '2027-BCS-9001,Duplicate Row,BCS,1,\n'
      + '2027-XXX-9003,Unknown Programme,XXX,1,\n'
      + '2027-BCS-9004,Bad Year,BCS,9,\n'
      + `${existing.regNo},Already Here,BCS,1,\n`;
    const pre = await h.http().post('/api/v1/imports/preview').set(bearer(registry)).send({ kind: 'STUDENTS', csv }).expect(200);
    expect(pre.body.summary).toEqual({ total: 6, ok: 2, unchanged: 1, errors: 3 });
    expect(await h.prisma.student.count({ where: { regNo: { startsWith: '2027-BCS-900' } } })).toBe(0);

    await commit(finance, 'STUDENTS', csv).expect(403);
    const res = await commit(registry, 'STUDENTS', csv).expect(200);
    expect(res.body).toMatchObject({ status: 'COMPLETED_WITH_ERRORS', summary: { ok: 2, errors: 3 } });
    const b = await h.prisma.student.findUniqueOrThrow({ where: { regNo: '2027-BCS-9002' }, include: { statuses: true } });
    expect(b.fullName).toBe('Brian Test');
    expect(b.statuses).toHaveLength(1);
    expect(b.statuses[0]).toMatchObject({ semesterRegistered: false, examCleared: false });
    expect(await h.prisma.auditTrail.count({ where: { action: 'import.students_row', entityId: b.id } })).toBe(1);
    expect(await h.prisma.syncJob.findUniqueOrThrow({ where: { id: res.body.jobId } })).toMatchObject({ kind: 'STUDENTS', rowsFailed: 3 });
  });

  it('imports enrolments for the current semester and treats repeats as unchanged', async () => {
    await h.http().post('/api/v1/courses').set(bearer(registry)).send({ code: 'TST3301', title: 'Bulk Enrolment', departmentCode: 'CS' }).expect(201);
    const a = await makeStudent(h.prisma);
    const b = await makeStudent(h.prisma);
    const csv = `reg_no,course_code\n${a.regNo},TST3301\n${b.regNo},tst3301\nGHOST-1,TST3301\n${a.regNo},NOPE\n`;
    const res = await commit(registry, 'ENROLMENTS', csv).expect(200);
    expect(res.body.summary).toMatchObject({ ok: 2, errors: 2 });
    expect(await h.prisma.enrolment.count({ where: { courseUnit: { code: 'TST3301' } } })).toBe(2);

    const again = `reg_no,course_code\n${a.regNo},TST3301\n`;
    const pre = await h.http().post('/api/v1/imports/preview').set(bearer(registry)).send({ kind: 'ENROLMENTS', csv: again }).expect(200);
    expect(pre.body.summary).toMatchObject({ ok: 0, unchanged: 1 });
  });
});
