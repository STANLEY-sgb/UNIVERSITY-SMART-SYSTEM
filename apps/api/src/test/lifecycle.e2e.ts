import { Harness, bearer, createStaff, loginBearer, startHarness } from './harness';
import { seedDemo } from '../seed/demo';
import { adminToken, makeCard, makeStudent, staffToken } from './access-fixtures';

/** Edit / rename / safe-delete for records that used to be create-only (LifecycleController, students, staff). */
describe('record lifecycle: edit, rename and safe delete (e2e, real PostgreSQL)', () => {
  let h: Harness;
  let admin: string, registry: string, warden: string, librarian: string, ict: string, management: string, finance: string;
  const audited = (action: string, entityId: string) => h.prisma.auditTrail.count({ where: { action, entityId } });

  beforeAll(async () => {
    h = await startHarness();
    await seedDemo(h.prisma, { students: 6 });
    admin = await adminToken(h);
    registry = await staffToken(h, 'REGISTRY_OFFICER');
    warden = await staffToken(h, 'HOSTEL_WARDEN');
    librarian = await staffToken(h, 'LIBRARIAN');
    // ICT admins must enrol MFA; lift the setup gate on the live token the same way adminToken does
    const i = await createStaff(h.prisma, ['ICT_ADMIN']);
    ict = (await loginBearer(h, i.email, i.password)).token!;
    await h.prisma.user.update({ where: { id: i.id }, data: { mfaEnabled: true } });
    management = await staffToken(h, 'MANAGEMENT');
    finance = await staffToken(h, 'FINANCE_OFFICER');
  }, 120_000);
  afterAll(async () => { await h.close(); });

  it('renames and deletes departments, programmes and course units, refusing deletes while anything links to them', async () => {
    const d = await h.http().post('/api/v1/departments').set(bearer(registry)).send({ code: 'LCY', name: 'Lifecyle Studys', faculty: 'Testing' }).expect(201);
    const fixed = await h.http().patch('/api/v1/departments/lcy').set(bearer(registry)).send({ name: 'Lifecycle Studies', reason: 'Fix a typo in the name' }).expect(200);
    expect(fixed.body).toMatchObject({ code: 'LCY', name: 'Lifecycle Studies', faculty: 'Testing' });
    expect(await audited('registry.department_edited', d.body.id)).toBe(1);
    await h.http().patch('/api/v1/departments/LCY').set(bearer(registry)).send({ name: 'No reason' }).expect(400);
    await h.http().patch('/api/v1/departments/LCY').set(bearer(warden)).send({ name: 'Wrong role', reason: 'Not allowed here' }).expect(403);
    await h.http().patch('/api/v1/departments/LCY').set(bearer(management)).send({ name: 'Read only', reason: 'Not allowed here' }).expect(403);

    await h.http().post('/api/v1/programmes').set(bearer(registry)).send({ code: 'BLCY', name: 'BSc Lifecycle', departmentCode: 'LCY' }).expect(201);
    await h.http().post('/api/v1/courses').set(bearer(registry)).send({ code: 'LCY1101', title: 'Intro', departmentCode: 'LCY' }).expect(201);

    const busy = await h.http().post('/api/v1/departments/LCY/remove').set(bearer(registry)).send({ reason: 'Created by mistake' }).expect(409);
    expect(busy.body.message).toMatch(/1 programme and 1 course unit/);

    const p = await h.http().patch('/api/v1/programmes/BLCY').set(bearer(registry)).send({ name: 'BSc Lifecycle Studies', durationYears: 4, reason: 'Correct the title' }).expect(200);
    expect(p.body).toMatchObject({ name: 'BSc Lifecycle Studies', durationYears: 4, departmentCode: 'LCY' });
    const c = await h.http().patch('/api/v1/courses/LCY1101').set(bearer(registry)).send({ title: 'Introduction to Lifecycles', creditUnits: 4, reason: 'Correct the title' }).expect(200);
    expect(c.body).toMatchObject({ title: 'Introduction to Lifecycles', creditUnits: 4 });

    // a programme with a student cannot go
    const prog = await h.prisma.programme.findUniqueOrThrow({ where: { code: 'BLCY' } });
    const s = await makeStudent(h.prisma);
    await h.prisma.student.update({ where: { id: s.id }, data: { programmeId: prog.id } });
    await h.http().post('/api/v1/programmes/BLCY/remove').set(bearer(registry)).send({ reason: 'Created by mistake' }).expect(409);
    await h.prisma.student.update({ where: { id: s.id }, data: { programmeId: (await h.prisma.programme.findUniqueOrThrow({ where: { code: 'BCS' } })).id } });

    await h.http().post('/api/v1/courses/LCY1101/remove').set(bearer(registry)).send({ reason: 'Created by mistake' }).expect(200);
    await h.http().post('/api/v1/programmes/BLCY/remove').set(bearer(registry)).send({ reason: 'Created by mistake' }).expect(200);
    await h.http().post('/api/v1/departments/LCY/remove').set(bearer(registry)).send({ reason: 'Created by mistake' }).expect(200);
    expect(await h.prisma.department.findUnique({ where: { code: 'LCY' } })).toBeNull();
    expect(await audited('registry.department_deleted', d.body.id)).toBe(1);
    await h.http().post('/api/v1/departments/LCY/remove').set(bearer(registry)).send({ reason: 'Already gone' }).expect(404);
  });

  it('renames a hostel (and its own door venue), and only deletes a hostel that never had residents', async () => {
    const created = await h.http().post('/api/v1/hostels').set(bearer(warden)).send({ code: 'HLC', name: 'Hostl LC', capacity: 40 }).expect(201);
    const r = await h.http().patch('/api/v1/hostels/HLC').set(bearer(warden)).send({ name: 'Hostel LC', capacity: 60, reason: 'Fix the name and bed count' }).expect(200);
    expect(r.body).toMatchObject({ name: 'Hostel LC', capacity: 60 });
    expect(await h.prisma.venue.findUniqueOrThrow({ where: { code: 'HLC' } })).toMatchObject({ name: 'Hostel LC', capacity: 60 });
    expect(await audited('hostel.edited', created.body.id)).toBe(1);

    const busy = await h.http().post('/api/v1/hostels/HA/remove').set(bearer(warden)).send({ reason: 'Try to delete a used hostel' });
    if ((await h.prisma.hostelAllocation.count({ where: { hostel: { code: 'HA' } } })) > 0) expect(busy.status).toBe(409);

    const del = await h.http().post('/api/v1/hostels/HLC/remove').set(bearer(warden)).send({ reason: 'Created by mistake' }).expect(200);
    expect(del.body).toMatchObject({ removed: true, venueDeleted: true });
    expect(await h.prisma.venue.findUnique({ where: { code: 'HLC' } })).toBeNull();
    await h.http().post('/api/v1/hostels/HB/remove').set(bearer(finance)).send({ reason: 'Wrong role here' }).expect(403);
  });

  it('deletes only unused venues', async () => {
    await h.http().post('/api/v1/settings/venues').set(bearer(admin)).send({ code: 'TMP-1', name: 'Temporary', kind: 'OTHER', reason: 'Temporary test venue' }).expect(201);
    await h.http().post('/api/v1/settings/venues/TMP-1/remove').set(bearer(admin)).send({ reason: 'Created by mistake' }).expect(200);
    const busy = await h.http().post('/api/v1/settings/venues/LH-1/remove').set(bearer(admin)).send({ reason: 'Try a used venue' }).expect(409);
    expect(busy.body.message).toMatch(/Rename it/);
  });

  it('moves a lecture and reschedules an exam, keeping the entry window offsets and refusing clashes', async () => {
    const course = (await h.prisma.courseUnit.findFirstOrThrow({ orderBy: { code: 'asc' } })).code;
    const add = await h.http().post('/api/v1/lectures').set(bearer(registry)).send({ courseCode: course, venueCode: 'LH-1', dayOfWeek: 6, startsAt: '07:00', endsAt: '08:00' }).expect(201);
    const moved = await h.http().patch(`/api/v1/lectures/${add.body.id}`).set(bearer(registry)).send({ startsAt: '06:00', endsAt: '06:50', reason: 'Room needed earlier' }).expect(200);
    expect(moved.body).toMatchObject({ startsAt: '06:00', endsAt: '06:50', venueCode: 'LH-1' });
    await h.http().patch(`/api/v1/lectures/${add.body.id}`).set(bearer(registry)).send({ startsAt: '09:00', endsAt: '08:00', reason: 'Backwards window' }).expect(409);

    const free = await h.prisma.courseUnit.findFirstOrThrow({ where: { examSessions: { none: {} } } });
    const start = new Date(Date.now() + 30 * 86_400_000);
    start.setUTCHours(6, 0, 0, 0);
    const end = new Date(start.getTime() + 2 * 3_600_000);
    const exam = await h.http().post('/api/v1/exams/sessions').set(bearer(registry)).send({ courseCode: free.code, venueCode: 'EXH-B', startsAt: start.toISOString(), endsAt: end.toISOString(), reason: 'Paper scheduled' }).expect(201);
    const later = new Date(start.getTime() + 86_400_000), laterEnd = new Date(end.getTime() + 86_400_000);
    const r = await h.http().patch(`/api/v1/exams/sessions/${exam.body.id}`).set(bearer(registry)).send({ startsAt: later.toISOString(), endsAt: laterEnd.toISOString(), reason: 'Moved by one day' }).expect(200);
    expect(new Date(r.body.entryOpensAt).getTime()).toBe(new Date(exam.body.entryOpensAt).getTime() + 86_400_000);
    await h.http().patch(`/api/v1/exams/sessions/${exam.body.id}`).set(bearer(registry)).send({ venueCode: 'LH-1', reason: 'Not an exam hall' }).expect(409);
    expect(await audited('exams.session_edited', exam.body.id)).toBe(1);
  });

  it('corrects a library loan and a new due date in the past marks it overdue', async () => {
    const s = await makeStudent(h.prisma);
    const loan = await h.http().post('/api/v1/library/loans').set(bearer(librarian)).send({ regNo: s.regNo, itemRef: 'BK-1', title: 'Algoritms' }).expect(201);
    const r = await h.http().patch(`/api/v1/library/loans/${loan.body.id}`).set(bearer(librarian)).send({ title: 'Algorithms', dueAt: new Date(Date.now() - 86_400_000).toISOString(), reason: 'Fix title and due date' }).expect(200);
    expect(r.body).toMatchObject({ title: 'Algorithms', status: 'OVERDUE' });
    const sem = await h.prisma.semester.findFirstOrThrow({ where: { isCurrent: true } });
    expect((await h.prisma.studentStatus.findFirstOrThrow({ where: { studentId: s.id, semesterId: sem.id } })).libraryOverdueItems).toBe(1);
  });

  it('edits student details; the reg no locks once a card exists; deletion only for records with no card or history', async () => {
    const s = await makeStudent(h.prisma);
    const r = await h.http().patch(`/api/v1/students/${s.regNo}`).set(bearer(registry)).send({ regNo: `${s.regNo}X`, fullName: 'Corrected Name', yearOfStudy: 3, email: 'corrected@test.invalid', reason: 'Data entry mistakes' }).expect(200);
    expect(r.body).toMatchObject({ regNo: `${s.regNo}X`, fullName: 'Corrected Name', yearOfStudy: 3, email: 'corrected@test.invalid' });
    await h.http().patch(`/api/v1/students/${s.regNo}X`).set(bearer(registry)).send({ email: '', reason: 'Clear the email' }).expect(200);
    expect((await h.prisma.student.findUniqueOrThrow({ where: { id: s.id } })).email).toBeNull();

    await h.http().post(`/api/v1/students/${s.regNo}X/remove`).set(bearer(registry)).send({ reason: 'Registered twice by mistake' }).expect(200);
    expect((await h.prisma.student.findUniqueOrThrow({ where: { id: s.id } })).deletedAt).not.toBeNull();
    await h.http().get(`/api/v1/students/${s.id}`).set(bearer(registry)).expect(404);
    // the number is free again
    await h.http().patch(`/api/v1/students/${s.regNo}X`).set(bearer(registry)).send({ fullName: 'Gone', reason: 'Should be gone' }).expect(404);

    const withCard = await makeStudent(h.prisma);
    await makeCard(h.prisma, withCard.id);
    await h.http().patch(`/api/v1/students/${withCard.regNo}`).set(bearer(registry)).send({ regNo: 'NEW-REG-001', reason: 'Try to change it' }).expect(409);
    const busy = await h.http().post(`/api/v1/students/${withCard.regNo}/remove`).set(bearer(registry)).send({ reason: 'Try to delete' }).expect(409);
    expect(busy.body.message).toMatch(/Suspend or withdraw/);
    await h.http().post(`/api/v1/students/${withCard.regNo}/remove`).set(bearer(warden)).send({ reason: 'Wrong role here' }).expect(403);
  });

  it('deletes a staff account only if it was never used, and never a Super Administrator for an ICT admin', async () => {
    const unused = await createStaff(h.prisma, ['LIBRARIAN']);
    await h.http().post(`/api/v1/users/${unused.id}/remove`).set(bearer(ict)).send({ reason: 'Created by mistake' }).expect(200);
    expect(await h.prisma.user.findUnique({ where: { id: unused.id } })).toBeNull();

    const used = await createStaff(h.prisma, ['LIBRARIAN']);
    await h.prisma.user.update({ where: { id: used.id }, data: { lastLoginAt: new Date() } });
    const busy = await h.http().post(`/api/v1/users/${used.id}/remove`).set(bearer(ict)).send({ reason: 'Try to delete' }).expect(409);
    expect(busy.body.message).toMatch(/Suspend or disable/);

    const boss = await createStaff(h.prisma, ['SUPER_ADMIN']);
    await h.http().post(`/api/v1/users/${boss.id}/remove`).set(bearer(ict)).send({ reason: 'Escalation attempt' }).expect(403);
    await h.http().post(`/api/v1/users/${boss.id}/remove`).set(bearer(registry)).send({ reason: 'No permission' }).expect(403);
  });
});
