import { Banner, Button, Card, DataTable, Field, Modal, Pager, RowActions, Skeleton, StatusChip } from '@kiu/ui';
import { useState } from 'react';
import { api } from '../lib/api';
import { can, type Me } from '../lib/auth';
import { qs, useApi, type Paged } from '../lib/hooks';
import { DeleteModal, EditModal, PageHeader, ReasonModal, errText, recordActions } from '../components/Common';

// ───────────────────────── Departments, programmes, course units & enrolments ─────────────────────────

interface Department { id: string; code: string; name: string; faculty: string; programmes: number }
interface Programme { id: string; code: string; name: string; departmentCode: string; durationYears: number }

export function Academic({ me }: { me: Me }) {
  const depts = useApi<Department[]>('/departments');
  const progs = useApi<Programme[]>('/programmes');
  const manage = can(me, 'registry.manage');
  const [dEdit, setDEdit] = useState<Department | null>(null);
  const [dDel, setDDel] = useState<Department | null>(null);
  const [pEdit, setPEdit] = useState<Programme | null>(null);
  const [pDel, setPDel] = useState<Programme | null>(null);
  const deptOptions = (depts.data ?? []).map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` }));

  const [df, setDf] = useState({ code: '', name: '', faculty: '' });
  const [dErr, setDErr] = useState<string | null>(null);
  const [dBusy, setDBusy] = useState(false);
  const addDepartment = async (e: React.FormEvent) => {
    e.preventDefault(); setDBusy(true); setDErr(null);
    try { await api('POST', '/departments', { code: df.code.trim().toUpperCase(), name: df.name.trim(), faculty: df.faculty.trim() }); setDf({ code: '', name: '', faculty: '' }); depts.reload(); }
    catch (x) { setDErr(errText(x)); } finally { setDBusy(false); }
  };

  const [pf, setPf] = useState({ code: '', name: '', departmentCode: '', durationYears: '3' });
  const [pErr, setPErr] = useState<string | null>(null);
  const [pBusy, setPBusy] = useState(false);
  const addProgramme = async (e: React.FormEvent) => {
    e.preventDefault(); setPBusy(true); setPErr(null);
    try {
      await api('POST', '/programmes', { code: pf.code.trim().toUpperCase(), name: pf.name.trim(), departmentCode: pf.departmentCode, durationYears: Number(pf.durationYears) });
      setPf({ code: '', name: '', departmentCode: pf.departmentCode, durationYears: '3' }); progs.reload(); depts.reload();
    } catch (x) { setPErr(errText(x)); } finally { setPBusy(false); }
  };

  return (
    <div className="kiu-stack">
      <PageHeader title="Academic structure" />
      <Card className="kiu-stack">
        <h2>Departments</h2>
        {manage && (
          <form className="kiu-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={addDepartment}>
            <div style={{ flex: '1 1 100px' }}><Field id="d-code" label="Code" value={df.code} onChange={(e) => setDf({ ...df, code: e.target.value })} placeholder="CS" /></div>
            <div style={{ flex: '2 1 200px' }}><Field id="d-name" label="Name" value={df.name} onChange={(e) => setDf({ ...df, name: e.target.value })} placeholder="Computer Science" /></div>
            <div style={{ flex: '2 1 200px' }}><Field id="d-faculty" label="Faculty" value={df.faculty} onChange={(e) => setDf({ ...df, faculty: e.target.value })} placeholder="Science & Technology" /></div>
            <Button type="submit" disabled={dBusy || df.code.trim().length < 2 || df.name.trim().length < 2 || df.faculty.trim().length < 2} data-testid="department-add">{dBusy ? 'Saving…' : 'Add department'}</Button>
          </form>
        )}
        {dErr && <Banner tone="deny">{dErr}</Banner>}
        {depts.error && <Banner tone="deny">{depts.error}</Banner>}
        {depts.loading && !depts.data ? <Skeleton h={100} /> : (
          <DataTable testId="departments" rows={depts.data ?? []} empty="No departments yet." columns={[
            { key: 'c', header: 'Code', render: (x) => <span className="mono">{x.code}</span> },
            { key: 'n', header: 'Name', render: (x) => x.name },
            { key: 'f', header: 'Faculty', render: (x) => x.faculty },
            { key: 'p', header: 'Programmes', render: (x) => x.programmes },
            ...(manage ? [{ key: 'a', header: 'Actions', className: 'actions', render: (x: Department) => <RowActions label={`Actions for department ${x.code}`} actions={recordActions({ onEdit: () => setDEdit(x), onDelete: () => setDDel(x), editLabel: 'Edit / rename' })} /> }] : []),
          ]} />
        )}
      </Card>
      <Card className="kiu-stack">
        <h2>Programmes</h2>
        {manage && (
          <form className="kiu-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={addProgramme}>
            <div style={{ flex: '1 1 100px' }}><Field id="p-code" label="Code" value={pf.code} onChange={(e) => setPf({ ...pf, code: e.target.value })} placeholder="BCS" /></div>
            <div style={{ flex: '2 1 220px' }}><Field id="p-name" label="Name" value={pf.name} onChange={(e) => setPf({ ...pf, name: e.target.value })} placeholder="BSc Computer Science" /></div>
            <div className="kiu-field" style={{ flex: '1 1 160px' }}><label htmlFor="p-dept">Department</label>
              <select id="p-dept" className="kiu-input" value={pf.departmentCode} onChange={(e) => setPf({ ...pf, departmentCode: e.target.value })}>
                <option value="">Choose…</option>{(depts.data ?? []).map((d) => <option key={d.id} value={d.code}>{d.code} · {d.name}</option>)}
              </select>
            </div>
            <div style={{ flex: '1 1 90px' }}><Field id="p-dur" label="Duration (yrs)" inputMode="numeric" value={pf.durationYears} onChange={(e) => setPf({ ...pf, durationYears: e.target.value })} /></div>
            <Button type="submit" disabled={pBusy || pf.code.trim().length < 2 || pf.name.trim().length < 2 || !pf.departmentCode || !(Number(pf.durationYears) >= 1 && Number(pf.durationYears) <= 8)} data-testid="programme-add">{pBusy ? 'Saving…' : 'Add programme'}</Button>
          </form>
        )}
        {pErr && <Banner tone="deny">{pErr}</Banner>}
        {progs.error && <Banner tone="deny">{progs.error}</Banner>}
        {progs.loading && !progs.data ? <Skeleton h={100} /> : (
          <DataTable testId="programmes" rows={progs.data ?? []} empty="No programmes yet." columns={[
            { key: 'c', header: 'Code', render: (x) => <span className="mono">{x.code}</span> },
            { key: 'n', header: 'Name', render: (x) => x.name },
            { key: 'd', header: 'Department', render: (x) => x.departmentCode },
            { key: 'y', header: 'Duration', render: (x) => `${x.durationYears} yr${x.durationYears === 1 ? '' : 's'}` },
            ...(manage ? [{ key: 'a', header: 'Actions', className: 'actions', render: (x: Programme) => <RowActions label={`Actions for programme ${x.code}`} actions={recordActions({ onEdit: () => setPEdit(x), onDelete: () => setPDel(x), editLabel: 'Edit / rename' })} /> }] : []),
          ]} />
        )}
      </Card>
      <Courses manage={manage} departments={depts.data ?? []} />
      {dEdit && <EditModal title={`Edit department ${dEdit.code}`} onClose={() => setDEdit(null)}
        fields={[{ key: 'name', label: 'Name', required: true }, { key: 'faculty', label: 'Faculty', required: true }]}
        initial={{ name: dEdit.name, faculty: dEdit.faculty }}
        onSave={async (changed, reason) => { await api('PATCH', `/departments/${encodeURIComponent(dEdit.code)}`, { ...changed, reason }); depts.reload(); }} />}
      {dDel && <DeleteModal what="department" name={`${dDel.code} · ${dDel.name}`} saferLabel="Rename instead" onSafer={() => setDEdit(dDel)} onClose={() => setDDel(null)}
        onConfirm={async (reason) => { await api('POST', `/departments/${encodeURIComponent(dDel.code)}/remove`, { reason }); depts.reload(); }} />}
      {pEdit && <EditModal title={`Edit programme ${pEdit.code}`} onClose={() => setPEdit(null)}
        fields={[{ key: 'name', label: 'Name', required: true }, { key: 'departmentCode', label: 'Department', type: 'select', options: deptOptions }, { key: 'durationYears', label: 'Duration (years, 1-8)', type: 'number', required: true }]}
        initial={{ name: pEdit.name, departmentCode: pEdit.departmentCode, durationYears: String(pEdit.durationYears) }}
        onSave={async (changed, reason) => { await api('PATCH', `/programmes/${encodeURIComponent(pEdit.code)}`, { ...changed, ...(changed.durationYears ? { durationYears: Number(changed.durationYears) } : {}), reason }); progs.reload(); depts.reload(); }} />}
      {pDel && <DeleteModal what="programme" name={`${pDel.code} · ${pDel.name}`} saferLabel="Rename instead" onSafer={() => setPEdit(pDel)} onClose={() => setPDel(null)}
        onConfirm={async (reason) => { await api('POST', `/programmes/${encodeURIComponent(pDel.code)}/remove`, { reason }); progs.reload(); depts.reload(); }} />}
    </div>
  );
}

interface Course { id: string; code: string; title: string; creditUnits: number; departmentCode: string; enrolled: number }
interface Enrolment { id: string; enrolledAt: string; student: { regNo: string; fullName: string } }

function Courses({ manage, departments }: { manage: boolean; departments: Department[] }) {
  const courses = useApi<Course[]>('/courses');
  const [cf, setCf] = useState({ code: '', title: '', departmentCode: '', creditUnits: '3' });
  const [ef, setEf] = useState({ regNo: '', courseCode: '' });
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [roster, setRoster] = useState<Course | null>(null);
  const [cEdit, setCEdit] = useState<Course | null>(null);
  const [cDel, setCDel] = useState<Course | null>(null);

  const run = async (fn: () => Promise<string>) => {
    setBusy(true); setErr(null); setNotice(null);
    try { setNotice(await fn()); courses.reload(); } catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };
  const addCourse = (e: React.FormEvent) => { e.preventDefault(); void run(async () => {
    await api('POST', '/courses', { code: cf.code.trim().toUpperCase(), title: cf.title.trim(), departmentCode: cf.departmentCode, creditUnits: Number(cf.creditUnits) });
    setCf({ code: '', title: '', departmentCode: cf.departmentCode, creditUnits: '3' });
    return `Course unit ${cf.code.trim().toUpperCase()} added.`;
  }); };
  const enrol = (e: React.FormEvent) => { e.preventDefault(); void run(async () => {
    await api('POST', '/enrolments', { regNo: ef.regNo.trim(), courseCode: ef.courseCode });
    setEf({ regNo: '', courseCode: ef.courseCode });
    return `${ef.regNo.trim().toUpperCase()} enrolled on ${ef.courseCode} for the current semester. Lecture and exam readers use it from the next scan.`;
  }); };

  return (
    <Card className="kiu-stack">
      <h2>Course units</h2>
      {manage && (
        <>
          <form className="kiu-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={addCourse}>
            <div style={{ flex: '1 1 110px' }}><Field id="c-code" label="Code" value={cf.code} onChange={(e) => setCf({ ...cf, code: e.target.value })} placeholder="CSC2201" /></div>
            <div style={{ flex: '2 1 220px' }}><Field id="c-title" label="Title" value={cf.title} onChange={(e) => setCf({ ...cf, title: e.target.value })} placeholder="Data Structures" /></div>
            <div className="kiu-field" style={{ flex: '1 1 160px' }}><label htmlFor="c-dept">Department</label>
              <select id="c-dept" className="kiu-input" value={cf.departmentCode} onChange={(e) => setCf({ ...cf, departmentCode: e.target.value })}>
                <option value="">Choose…</option>{departments.map((d) => <option key={d.id} value={d.code}>{d.code} · {d.name}</option>)}
              </select>
            </div>
            <div style={{ flex: '1 1 80px' }}><Field id="c-cu" label="Credit units" inputMode="numeric" value={cf.creditUnits} onChange={(e) => setCf({ ...cf, creditUnits: e.target.value })} /></div>
            <Button type="submit" disabled={busy || cf.code.trim().length < 2 || cf.title.trim().length < 2 || !cf.departmentCode || !(Number(cf.creditUnits) >= 1 && Number(cf.creditUnits) <= 20)} data-testid="course-add">{busy ? 'Saving…' : 'Add course unit'}</Button>
          </form>
          <form className="kiu-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={enrol}>
            <div style={{ flex: '1 1 180px' }}><Field id="e-reg" label="Enrol student (reg. no.)" value={ef.regNo} onChange={(e) => setEf({ ...ef, regNo: e.target.value })} /></div>
            <div className="kiu-field" style={{ flex: '1 1 200px' }}><label htmlFor="e-course">On course unit</label>
              <select id="e-course" className="kiu-input" value={ef.courseCode} onChange={(e) => setEf({ ...ef, courseCode: e.target.value })}>
                <option value="">Choose…</option>{courses.data?.map((c) => <option key={c.id} value={c.code}>{c.code} · {c.title}</option>)}
              </select>
            </div>
            <Button type="submit" disabled={busy || !ef.regNo.trim() || !ef.courseCode} data-testid="enrol-submit">{busy ? 'Saving…' : 'Enrol'}</Button>
          </form>
          <div>To enrol many students at once, use <a href="#/imports">Data imports → Course enrolments</a>.</div>
        </>
      )}
      {notice && <Banner tone="grant">{notice}</Banner>}
      {err && <Banner tone="deny">{err}</Banner>}
      {courses.error && <Banner tone="deny">{courses.error}</Banner>}
      {courses.loading && !courses.data ? <Skeleton h={100} /> : (
        <DataTable testId="courses" rows={courses.data ?? []} empty="No course units yet." columns={[
          { key: 'c', header: 'Code', render: (x) => <span className="mono">{x.code}</span> },
          { key: 't', header: 'Title', render: (x) => x.title },
          { key: 'd', header: 'Department', render: (x) => x.departmentCode },
          { key: 'u', header: 'Credit units', render: (x) => x.creditUnits },
          { key: 'e', header: 'Enrolled (this semester)', render: (x) => <Button variant="secondary" onClick={() => setRoster(x)} data-testid={`roster-${x.code}`}>{x.enrolled} student{x.enrolled === 1 ? '' : 's'}</Button> },
          ...(manage ? [{ key: 'a', header: 'Actions', className: 'actions', render: (x: Course) => <RowActions label={`Actions for course ${x.code}`} actions={recordActions({ onEdit: () => setCEdit(x), onDelete: () => setCDel(x), editLabel: 'Edit / rename' })} /> }] : []),
        ]} />
      )}
      {cEdit && <EditModal title={`Edit course unit ${cEdit.code}`} onClose={() => setCEdit(null)}
        fields={[{ key: 'title', label: 'Title', required: true }, { key: 'departmentCode', label: 'Department', type: 'select', options: departments.map((d) => ({ value: d.code, label: `${d.code} · ${d.name}` })) }, { key: 'creditUnits', label: 'Credit units (1-20)', type: 'number', required: true }]}
        initial={{ title: cEdit.title, departmentCode: cEdit.departmentCode, creditUnits: String(cEdit.creditUnits) }}
        onSave={async (changed, reason) => { await api('PATCH', `/courses/${encodeURIComponent(cEdit.code)}`, { ...changed, ...(changed.creditUnits ? { creditUnits: Number(changed.creditUnits) } : {}), reason }); courses.reload(); }} />}
      {cDel && <DeleteModal what="course unit" name={`${cDel.code} · ${cDel.title}`} saferLabel="Rename instead" onSafer={() => setCEdit(cDel)} onClose={() => setCDel(null)}
        onConfirm={async (reason) => { await api('POST', `/courses/${encodeURIComponent(cDel.code)}/remove`, { reason }); courses.reload(); }} />}
      {roster && <Roster course={roster} manage={manage} onClose={() => setRoster(null)} onChanged={courses.reload} />}
    </Card>
  );
}

function Roster({ course, manage, onClose, onChanged }: { course: Course; manage: boolean; onClose: () => void; onChanged: () => void }) {
  const [page, setPage] = useState(1);
  const { data, error, loading, reload } = useApi<Paged<Enrolment>>(`/courses/${encodeURIComponent(course.code)}/enrolments${qs({ page, pageSize: 10 })}`);
  const [removing, setRemoving] = useState<Enrolment | null>(null);
  return (
    <Modal title={`${course.code} · ${course.title}`} onClose={onClose} wide>
      <div className="kiu-stack">
        {error && <Banner tone="deny">{error}</Banner>}
        {loading && !data ? <Skeleton h={120} /> : (
          <>
            <DataTable testId="roster" rows={data?.data ?? []} empty="Nobody is enrolled this semester." columns={[
              { key: 's', header: 'Student', render: (e) => `${e.student.fullName} (${e.student.regNo})` },
              { key: 'a', header: 'Actions', render: (e) => manage ? <Button variant="secondary" onClick={() => setRemoving(e)} data-testid={`unenrol-${e.student.regNo}`}>Remove</Button> : null },
            ]} />
            {data && <Pager page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={setPage} />}
          </>
        )}
      </div>
      {removing && <ReasonModal title="Remove enrolment" intro={`Remove ${removing.student.fullName} from ${course.code}? Lecture and exam readers for this course will refuse them from the next scan.`} confirmLabel="Remove" danger
        onClose={() => setRemoving(null)} onConfirm={async (reason) => { await api('POST', `/enrolments/${removing.id}/remove`, { reason }); reload(); onChanged(); }} />}
    </Modal>
  );
}

// ───────────────────────── Hostels ─────────────────────────

interface Hostel { id: string; code: string; name: string; venueCode: string; residents: number }
interface Allocation { id: string; roomNo: string | null; allocatedAt: string; hostel: { code: string; name: string }; student: { regNo: string; fullName: string } }

export function Hostels({ me }: { me: Me }) {
  const [hostel, setHostel] = useState('');
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({ regNo: '', hostelCode: '', roomNo: '', reason: '' });
  const [err, setErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [ending, setEnding] = useState<Allocation | null>(null);
  const hostels = useApi<Hostel[]>('/hostels');
  const { data, error, loading, reload } = useApi<Paged<Allocation>>(`/hostels/allocations${qs({ hostel: hostel || undefined, page, pageSize: 15 })}`);
  const manage = can(me, 'hostel.manage');
  const [hf, setHf] = useState({ code: '', name: '', capacity: '' });
  const [hEdit, setHEdit] = useState<Hostel | null>(null);
  const [hDel, setHDel] = useState<Hostel | null>(null);
  const [moving, setMoving] = useState<Allocation | null>(null);
  const addHostel = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null); setNotice(null);
    try {
      const h = await api<{ code: string; venueCode: string }>('POST', '/hostels', { code: hf.code.trim().toUpperCase(), name: hf.name.trim(), ...(hf.capacity ? { capacity: Number(hf.capacity) } : {}) });
      setNotice(`${hf.name.trim()} added. Provision its door reader under Readers at venue ${h.venueCode} (service: Hostel Access).`);
      setHf({ code: '', name: '', capacity: '' }); hostels.reload();
    } catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };

  const allocate = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null); setNotice(null);
    try {
      await api('POST', '/hostels/allocations', { regNo: form.regNo.trim(), hostelCode: form.hostelCode, roomNo: form.roomNo.trim() || undefined, reason: form.reason.trim() });
      setNotice(`${form.regNo.trim().toUpperCase()} allocated to ${form.hostelCode}. Access applies from the next scan.`);
      setForm({ regNo: '', hostelCode: form.hostelCode, roomNo: '', reason: '' }); reload(); hostels.reload();
    } catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };

  return (
    <div className="kiu-stack">
      <PageHeader title="Hostels" />
      {hostels.data && (
        <Card className="kiu-stack">
          <h2>Hostels</h2>
          <DataTable testId="hostels" rows={hostels.data} empty="No hostels yet." columns={[
            { key: 'c', header: 'Code', render: (h) => <span className="mono">{h.code}</span> },
            { key: 'n', header: 'Name', render: (h) => h.name },
            { key: 'v', header: 'Door venue', render: (h) => <span className="mono">{h.venueCode}</span> },
            { key: 'r', header: 'Residents', render: (h) => <StatusChip tone="info">{h.residents} resident{h.residents === 1 ? '' : 's'}</StatusChip> },
            ...(manage ? [{ key: 'a', header: 'Actions', className: 'actions', render: (h: Hostel) => <RowActions label={`Actions for hostel ${h.code}`} actions={recordActions({ onEdit: () => setHEdit(h), onDelete: () => setHDel(h), editLabel: 'Rename / beds' })} /> }] : []),
          ]} />
        </Card>
      )}
      {manage && (
        <Card>
          <form className="kiu-row" style={{ alignItems: 'flex-end', flexWrap: 'wrap' }} onSubmit={addHostel}>
            <div style={{ flex: '1 1 100px' }}><Field id="hn-code" label="New hostel code" value={hf.code} onChange={(e) => setHf({ ...hf, code: e.target.value })} placeholder="HA" /></div>
            <div style={{ flex: '2 1 200px' }}><Field id="hn-name" label="Name" value={hf.name} onChange={(e) => setHf({ ...hf, name: e.target.value })} placeholder="Hostel A (Mitchell Hall)" /></div>
            <div style={{ flex: '1 1 90px' }}><Field id="hn-cap" label="Beds (optional)" inputMode="numeric" value={hf.capacity} onChange={(e) => setHf({ ...hf, capacity: e.target.value })} /></div>
            <Button type="submit" disabled={busy || !/^[A-Za-z0-9-]{2,20}$/.test(hf.code.trim()) || hf.name.trim().length < 2 || (!!hf.capacity && !(Number(hf.capacity) >= 1))} data-testid="hostel-add">{busy ? 'Saving…' : 'Add hostel'}</Button>
          </form>
        </Card>
      )}
      {manage && (
        <Card>
          <form className="kiu-stack" onSubmit={allocate}>
            <div className="kiu-row" style={{ alignItems: 'flex-end' }}>
              <div style={{ flex: '1 1 180px' }}><Field id="h-reg" label="Registration no." value={form.regNo} onChange={(e) => setForm({ ...form, regNo: e.target.value })} /></div>
              <div className="kiu-field" style={{ flex: '1 1 140px' }}><label htmlFor="h-host">Hostel</label>
                <select id="h-host" className="kiu-input" value={form.hostelCode} onChange={(e) => setForm({ ...form, hostelCode: e.target.value })}>
                  <option value="">Choose…</option>{hostels.data?.map((h) => <option key={h.id} value={h.code}>{h.name}</option>)}
                </select>
              </div>
              <div style={{ flex: '1 1 100px' }}><Field id="h-room" label="Room (optional)" value={form.roomNo} onChange={(e) => setForm({ ...form, roomNo: e.target.value })} /></div>
            </div>
            <div className="kiu-row" style={{ alignItems: 'flex-end' }}>
              <div style={{ flex: '2 1 260px' }}><Field id="h-reason" label="Reason (audited, 5+ characters)" value={form.reason} onChange={(e) => setForm({ ...form, reason: e.target.value })} /></div>
              <Button type="submit" disabled={busy || !form.regNo.trim() || !form.hostelCode || form.reason.trim().length < 5} data-testid="allocate-submit">{busy ? 'Saving…' : 'Allocate'}</Button>
            </div>
          </form>
        </Card>
      )}
      {notice && <Banner tone="grant">{notice}</Banner>}
      {err && <Banner tone="deny">{err}</Banner>}
      <Card>
        <div className="kiu-filters">
          <div className="kiu-field"><label htmlFor="h-filter">Hostel</label>
            <select id="h-filter" className="kiu-input" value={hostel} onChange={(e) => { setHostel(e.target.value); setPage(1); }}>
              <option value="">All</option>{hostels.data?.map((h) => <option key={h.id} value={h.code}>{h.name}</option>)}
            </select>
          </div>
        </div>
      </Card>
      {error && <Banner tone="deny">{error}</Banner>}
      <Card>
        {loading && !data ? <Skeleton h={160} /> : (
          <>
            <DataTable testId="allocations" rows={data?.data ?? []} empty="No residents." columns={[
              { key: 'student', header: 'Student', render: (a) => `${a.student.fullName} (${a.student.regNo})` },
              { key: 'hostel', header: 'Hostel', render: (a) => a.hostel.name },
              { key: 'room', header: 'Room', render: (a) => a.roomNo ?? '—' },
              { key: 'actions', header: 'Actions', className: 'actions', render: (a) => manage ? <div className="kiu-row" style={{ justifyContent: 'flex-end', gap: 6 }}><Button variant="secondary" onClick={() => setEnding(a)} data-testid={`end-${a.student.regNo}`}>End allocation</Button><RowActions label={`More for ${a.student.regNo}`} actions={[{ key: 'move', label: 'Change hostel / room', onSelect: () => setMoving(a) }]} /></div> : null },
            ]} />
            {data && <Pager page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={setPage} />}
          </>
        )}
      </Card>
      {ending && <ReasonModal title="End allocation" intro={`Remove ${ending.student.fullName} from ${ending.hostel.name}? Hostel readers will refuse them from the next scan.`} confirmLabel="End allocation" danger
        onClose={() => setEnding(null)} onConfirm={async (reason) => { await api('POST', `/hostels/allocations/${ending.id}/end`, { reason }); reload(); hostels.reload(); }} />}
      {moving && <EditModal title={`Move ${moving.student.fullName}`} intro="Re-allocating replaces the current allocation; hostel readers use the new one from the next scan." onClose={() => setMoving(null)} saveLabel="Save allocation"
        fields={[{ key: 'hostelCode', label: 'Hostel', type: 'select', options: (hostels.data ?? []).map((h) => ({ value: h.code, label: h.name })) }, { key: 'roomNo', label: 'Room' }]}
        initial={{ hostelCode: moving.hostel.code, roomNo: moving.roomNo ?? '' }}
        onSave={async (changed, reason) => { await api('POST', '/hostels/allocations', { regNo: moving.student.regNo, hostelCode: changed.hostelCode ?? moving.hostel.code, roomNo: (changed.roomNo ?? moving.roomNo ?? '').trim() || undefined, reason }); reload(); hostels.reload(); }} />}
      {hEdit && <EditModal title={`Edit hostel ${hEdit.code}`} onClose={() => setHEdit(null)}
        fields={[{ key: 'name', label: 'Name', required: true }, { key: 'capacity', label: 'Beds', type: 'number', hint: 'Leave unchanged to keep the current bed count' }]}
        initial={{ name: hEdit.name, capacity: '' }}
        onSave={async (changed, reason) => { await api('PATCH', `/hostels/${encodeURIComponent(hEdit.code)}`, { ...(changed.name ? { name: changed.name } : {}), ...(changed.capacity ? { capacity: Number(changed.capacity) } : {}), reason }); hostels.reload(); reload(); }} />}
      {hDel && <DeleteModal what="hostel" name={`${hDel.code} · ${hDel.name}`} saferLabel="Rename instead" onSafer={() => setHEdit(hDel)} onClose={() => setHDel(null)}
        onConfirm={async (reason) => { await api('POST', `/hostels/${encodeURIComponent(hDel.code)}/remove`, { reason }); hostels.reload(); }} />}
    </div>
  );
}

// ───────────────────────── Meal sittings ─────────────────────────

interface Sitting { id: string; mealType: string; startsAt: string; endsAt: string }

function SittingModal({ s, onClose, onSaved }: { s: Sitting; onClose: () => void; onSaved: () => void }) {
  const [from, setFrom] = useState(s.startsAt);
  const [to, setTo] = useState(s.endsAt);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('PATCH', `/cafeteria/sittings/${s.id}`, { startsAt: from, endsAt: to, reason: reason.trim() }); onSaved(); onClose(); } catch (x) { setErr(errText(x)); setBusy(false); }
  };
  return (
    <Modal title={`${s.mealType.toLowerCase()} sitting`} onClose={onClose}>
      <form className="kiu-stack" onSubmit={submit}>
        <div>Times use the server clock. One meal per student per sitting per day.</div>
        <Field id="s-from" label="Starts (HH:MM)" value={from} onChange={(e) => setFrom(e.target.value)} />
        <Field id="s-to" label="Ends (HH:MM)" value={to} onChange={(e) => setTo(e.target.value)} />
        <Field id="s-reason" label="Reason (audited, 5+ characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
        {err && <Banner tone="deny">{err}</Banner>}
        <div className="kiu-row">
          <Button type="submit" disabled={busy || reason.trim().length < 5} data-testid="sitting-save">{busy ? 'Saving…' : 'Save window'}</Button>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Modal>
  );
}

export function Meals({ me }: { me: Me }) {
  const { data, error, loading, reload } = useApi<Sitting[]>('/cafeteria/sittings');
  const [edit, setEdit] = useState<Sitting | null>(null);
  const manage = can(me, 'cafeteria.manage');
  return (
    <div className="kiu-stack">
      <PageHeader title="Meal sittings" />
      {error && <Banner tone="deny">{error}</Banner>}
      <Card>
        {loading && !data ? <Skeleton h={120} /> : (
          <DataTable testId="sittings" rows={data ?? []} empty="No sittings configured." columns={[
            { key: 'meal', header: 'Meal', render: (s) => s.mealType },
            { key: 'from', header: 'From', render: (s) => s.startsAt },
            { key: 'to', header: 'Until', render: (s) => s.endsAt },
            { key: 'actions', header: 'Actions', render: (s) => manage ? <Button variant="secondary" onClick={() => setEdit(s)} data-testid={`sitting-${s.mealType}`}>Change window</Button> : null },
          ]} />
        )}
      </Card>
      {edit && <SittingModal s={edit} onClose={() => setEdit(null)} onSaved={reload} />}
    </div>
  );
}

// ───────────────────────── Lecture timetable ─────────────────────────

interface Lecture { id: string; dayOfWeek: number; startsAt: string; endsAt: string; courseCode: string; courseTitle: string; venueCode: string; venueName: string }
const DAYS = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

export function Timetable({ me }: { me: Me }) {
  const { data, error, loading, reload } = useApi<Lecture[]>('/lectures');
  const [form, setForm] = useState({ courseCode: '', venueCode: '', dayOfWeek: '1', startsAt: '', endsAt: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<Lecture | null>(null);
  const [moving, setMoving] = useState<Lecture | null>(null);
  const manage = can(me, 'registry.manage');

  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('POST', '/lectures', { ...form, courseCode: form.courseCode.trim().toUpperCase(), venueCode: form.venueCode.trim().toUpperCase(), dayOfWeek: Number(form.dayOfWeek) }); setForm({ ...form, courseCode: '', startsAt: '', endsAt: '' }); reload(); }
    catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };

  return (
    <div className="kiu-stack">
      <PageHeader title="Lecture timetable" />
      {manage && (
        <Card>
          <form className="kiu-row" style={{ alignItems: 'flex-end' }} onSubmit={add}>
            <div style={{ flex: '1 1 120px' }}><Field id="t-course" label="Course code" value={form.courseCode} onChange={(e) => setForm({ ...form, courseCode: e.target.value })} placeholder="CSC2201" /></div>
            <div style={{ flex: '1 1 100px' }}><Field id="t-venue" label="Room code" value={form.venueCode} onChange={(e) => setForm({ ...form, venueCode: e.target.value })} placeholder="LH-1" /></div>
            <div className="kiu-field" style={{ flex: '1 1 120px' }}><label htmlFor="t-day">Day</label>
              <select id="t-day" className="kiu-input" value={form.dayOfWeek} onChange={(e) => setForm({ ...form, dayOfWeek: e.target.value })}>{DAYS.map((d, i) => <option key={d} value={i}>{d}</option>)}</select>
            </div>
            <div style={{ flex: '1 1 90px' }}><Field id="t-from" label="From (HH:MM)" value={form.startsAt} onChange={(e) => setForm({ ...form, startsAt: e.target.value })} /></div>
            <div style={{ flex: '1 1 90px' }}><Field id="t-to" label="Until (HH:MM)" value={form.endsAt} onChange={(e) => setForm({ ...form, endsAt: e.target.value })} /></div>
            <Button type="submit" disabled={busy || !form.courseCode.trim() || !form.venueCode.trim() || !form.startsAt || !form.endsAt} data-testid="lecture-add">{busy ? 'Saving…' : 'Add lecture'}</Button>
          </form>
        </Card>
      )}
      {err && <Banner tone="deny">{err}</Banner>}
      {error && <Banner tone="deny">{error}</Banner>}
      <Card>
        {loading && !data ? <Skeleton h={160} /> : (
          <DataTable testId="lectures" rows={data ?? []} empty="No lectures scheduled." columns={[
            { key: 'day', header: 'Day', render: (l) => DAYS[l.dayOfWeek] },
            { key: 'time', header: 'Time', render: (l) => `${l.startsAt}–${l.endsAt}` },
            { key: 'course', header: 'Course', render: (l) => `${l.courseCode} ${l.courseTitle}` },
            { key: 'room', header: 'Room', render: (l) => l.venueName },
            { key: 'actions', header: 'Actions', className: 'actions', render: (l) => manage ? <div className="kiu-row" style={{ justifyContent: 'flex-end', gap: 6 }}><Button variant="secondary" onClick={() => setRemoving(l)} data-testid={`remove-${l.courseCode}-${l.dayOfWeek}`}>Remove</Button><RowActions label={`More for ${l.courseCode}`} actions={[{ key: 'move', label: 'Change room / time', onSelect: () => setMoving(l) }]} /></div> : null },
          ]} />
        )}
      </Card>
      {removing && <ReasonModal title="Remove lecture" intro={`Remove ${removing.courseCode} on ${DAYS[removing.dayOfWeek]} ${removing.startsAt}? A lecture with recorded attendance cannot be removed.`} confirmLabel="Remove lecture" danger
        onClose={() => setRemoving(null)} onConfirm={async (reason) => { await api('POST', `/lectures/${removing.id}/remove`, { reason }); reload(); }} />}
      {moving && <EditModal title={`Move ${moving.courseCode}`} onClose={() => setMoving(null)}
        fields={[{ key: 'venueCode', label: 'Room code', required: true }, { key: 'dayOfWeek', label: 'Day', type: 'select', options: DAYS.map((d, i) => ({ value: String(i), label: d })) }, { key: 'startsAt', label: 'From', type: 'time', required: true }, { key: 'endsAt', label: 'Until', type: 'time', required: true }]}
        initial={{ venueCode: moving.venueCode, dayOfWeek: String(moving.dayOfWeek), startsAt: moving.startsAt, endsAt: moving.endsAt }}
        onSave={async (changed, reason) => { await api('PATCH', `/lectures/${moving.id}`, { ...changed, ...(changed.venueCode ? { venueCode: changed.venueCode.trim().toUpperCase() } : {}), ...(changed.dayOfWeek ? { dayOfWeek: Number(changed.dayOfWeek) } : {}), reason }); reload(); }} />}
    </div>
  );
}
