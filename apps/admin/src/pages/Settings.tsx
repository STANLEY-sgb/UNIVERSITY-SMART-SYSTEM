import { Banner, Button, Card, ColorModeSwitcher, DataTable, DateField, Field, RoleThemePreviewer, RowActions, Skeleton, StatusChip, toast } from '@kiu/ui';
import { useState } from 'react';
import { api } from '../lib/api';
import { useApi } from '../lib/hooks';
import { DeleteModal, EditModal, PageHeader, ReasonModal, errText, recordActions, useMe } from '../components/Common';

interface PolicyView { values: { fine_limit_ugx: number; exam_min_fees_percent: number; gate_direction_required: boolean; auto_exam_clearance: boolean; auto_issue_cards: boolean }; defaults: Record<string, unknown> }
interface Venue { id: string; code: string; name: string; kind: string; capacity: number | null; opensAt: string | null; closesAt: string | null; readers: number }
interface Semester { id: string; number: number; startsOn: string; endsOn: string; isCurrent: boolean }
interface Session { id: string; code: string; startsOn: string; endsOn: string; isCurrent: boolean; semesters: Semester[] }

const KINDS = ['GATE', 'LIBRARY', 'EXAM_HALL', 'LECTURE_ROOM', 'HOSTEL', 'CAFETERIA', 'LAB', 'HEALTH', 'OTHER'];
const kindName = (k: string) => k.charAt(0) + k.slice(1).toLowerCase().replace(/_/g, ' ');
const KIND_OPTIONS = KINDS.map((k) => ({ value: k, label: kindName(k) }));
/** Venue codes are capitals, digits and hyphens: "lh 2" becomes "LH-2" as it is typed. */
const venueCode = (s: string) => s.toUpperCase().replace(/[\s_]+/g, '-').replace(/[^A-Z0-9-]/g, '').slice(0, 32);
/** Accepts 2027/2028, 2027-2028, 2027/28 or just 2027, and writes it as 2027/2028. */
const sessionCode = (s: string) => {
  const t = s.trim();
  const pair = /^(\d{4})\s*[-/\s]\s*(\d{2}|\d{4})$/.exec(t);
  if (pair) return `${pair[1]}/${pair[2]!.length === 2 ? pair[1]!.slice(0, 2) + pair[2] : pair[2]}`;
  return /^\d{4}$/.test(t) ? `${t}/${Number(t) + 1}` : t;
};
const SESSION_RE = /^\d{4}\/\d{4}$/;
const prettyDate = (iso: string) => new Date(`${iso}T00:00:00Z`).toLocaleDateString('en-GB', { timeZone: 'UTC', day: 'numeric', month: 'short', year: 'numeric' });
/** "Still needed: …" under a form, so a greyed-out button always says why. */
function Needs({ items, id }: { items: string[]; id: string }) {
  return items.length ? <p className="kiu-hint" id={id} style={{ margin: 0 }} data-testid={id}>Still needed: {items.join('; ')}.</p> : null;
}

export function Settings() {
  return (
    <div className="kiu-stack">
      <PageHeader title="Settings" />
      <PolicyCard />
      <VenuesCard />
      <CalendarCard />
      <ThemeCard />
    </div>
  );
}

/** Colour modes are per device; the role identities are fixed per role. Super Administrators can inspect all 13. */
function ThemeCard() {
  const me = useMe();
  return (
    <Card className="kiu-stack">
      <h2>Appearance</h2>
      <div className="kiu-row" style={{ justifyContent: 'space-between' }}>
        <p className="muted" style={{ margin: 0, flex: '1 1 260px' }}>Each person picks an eye-comfort colour mode on their own device (warm cream is the default). Role colours follow the signed-in person's role, on the sign-in page and across their workspace.</p>
        <ColorModeSwitcher align="right" />
      </div>
      {me?.roles.includes('SUPER_ADMIN') && (
        <details>
          <summary data-testid="role-previewer-toggle">Role theme previewer (all 13 roles, in the current colour mode)</summary>
          <div style={{ marginTop: 12 }}><RoleThemePreviewer /></div>
        </details>
      )}
    </Card>
  );
}

function PolicyCard() {
  const p = useApi<PolicyView>('/settings/policy');
  const [draft, setDraft] = useState<{ fine: string; fees: string; dir: boolean; autoClear: boolean; autoCard: boolean } | null>(null);
  const [reason, setReason] = useState('');
  const [err, setErr] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const v = p.data?.values;
  const d = draft ?? (v ? { fine: String(v.fine_limit_ugx), fees: String(v.exam_min_fees_percent), dir: v.gate_direction_required, autoClear: v.auto_exam_clearance, autoCard: v.auto_issue_cards } : null);
  const changed = !!v && !!d && (Number(d.fine) !== v.fine_limit_ugx || Number(d.fees) !== v.exam_min_fees_percent || d.dir !== v.gate_direction_required || d.autoClear !== v.auto_exam_clearance || d.autoCard !== v.auto_issue_cards);
  const valid = !!d && Number.isInteger(Number(d.fine)) && Number(d.fine) >= 0 && Number(d.fees) >= 0 && Number(d.fees) <= 100 && d.fees.trim() !== '' && d.fine.trim() !== '';
  const save = async () => {
    setErr(null); setOk(false);
    try { await api('PATCH', '/settings/policy', { fine_limit_ugx: Number(d!.fine), exam_min_fees_percent: Number(d!.fees), gate_direction_required: d!.dir, auto_exam_clearance: d!.autoClear, auto_issue_cards: d!.autoCard, reason }); setReason(''); setDraft(null); setOk(true); p.reload(); } catch (x) { setErr(errText(x)); }
  };
  return (
    <Card className="kiu-stack">
      <h2>Access policy values</h2>
      <Banner tone="info">These are placeholders until the university confirms its real policy. Changes apply to the very next scan and are audited with your reason.</Banner>
      {!d ? <Skeleton h={100} /> : (
        <>
          <div className="kiu-grid cols-2">
            <Field id="pol-fine" label="Library fine limit for borrowing (UGX)" inputMode="numeric" value={d.fine} onChange={(e) => setDraft({ ...d, fine: e.target.value })} />
            <Field id="pol-fees" label="Minimum fees paid for exam clearance (%)" inputMode="decimal" value={d.fees} onChange={(e) => setDraft({ ...d, fees: e.target.value })} />
          </div>
          <label className="kiu-row" style={{ minHeight: 44 }}><input type="checkbox" checked={d.dir} onChange={(e) => setDraft({ ...d, dir: e.target.checked })} style={{ width: 24, height: 24 }} /> Gate readers must send ENTRY or EXIT (turns on anti-passback for every gate scan)</label>
          <h3 style={{ margin: '8px 0 0' }}>Automation</h3>
          <label className="kiu-row" style={{ minHeight: 44 }}><input type="checkbox" checked={d.autoClear} onChange={(e) => setDraft({ ...d, autoClear: e.target.checked })} style={{ width: 24, height: 24 }} data-testid="policy-auto-clear" /> When Finance records fees at or above the minimum, clear the student for examinations automatically</label>
          <label className="kiu-row" style={{ minHeight: 44 }}><input type="checkbox" checked={d.autoCard} onChange={(e) => setDraft({ ...d, autoCard: e.target.checked })} style={{ width: 24, height: 24 }} data-testid="policy-auto-card" /> When a student without a card is cleared, issue their card automatically (the card office is notified to hand over the code)</label>
          <Field id="pol-reason" label="Reason (audited)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <div className="kiu-row"><Button onClick={save} disabled={!changed || !valid || reason.trim().length < 5} data-testid="policy-save">Save policy</Button></div>
        </>
      )}
      {err && <Banner tone="deny">{err}</Banner>}
      {ok && <Banner tone="grant">Policy saved. It applies from the next scan.</Banner>}
    </Card>
  );
}

function VenuesCard() {
  const v = useApi<Venue[]>('/settings/venues');
  const blank = { code: '', name: '', kind: 'LECTURE_ROOM', capacity: '', opensAt: '', closesAt: '', reason: '' };
  const [f, setF] = useState(blank);
  const [vEdit, setVEdit] = useState<Venue | null>(null);
  const [vDel, setVDel] = useState<Venue | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const needs = [
    f.code.length < 2 && 'a code of 2+ letters or digits (e.g. LH-2)',
    f.name.trim().length < 2 && 'a name',
    !!f.capacity && !(Number(f.capacity) >= 1) && 'a capacity of 1 or more, or leave it empty',
    !!f.opensAt !== !!f.closesAt && 'both opening and closing times, or neither',
    !!f.opensAt && !!f.closesAt && f.opensAt >= f.closesAt && 'a closing time after the opening time',
    f.reason.trim().length < 5 && 'a reason of 5+ characters',
  ].filter((x): x is string => !!x);
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('POST', '/settings/venues', { code: f.code, name: f.name.trim(), kind: f.kind, ...(f.capacity ? { capacity: Number(f.capacity) } : {}), ...(f.opensAt ? { opensAt: f.opensAt, closesAt: f.closesAt } : {}), reason: f.reason.trim() });
      toast(`Venue ${f.code} added`); setF({ ...blank, kind: f.kind }); v.reload();
    } catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };
  return (
    <Card className="kiu-stack">
      <h2>Venues</h2>
      <p className="muted" style={{ margin: 0 }}>Places where cards are checked. Each reader is installed at one venue. With opening hours set, cards are refused there outside those hours (examinations follow their own timetable).</p>
      <form className="kiu-stack" onSubmit={add} aria-describedby="venue-needs">
        <div className="kiu-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 110px' }}><Field id="v-code" label="Code" value={f.code} onChange={(e) => setF({ ...f, code: venueCode(e.target.value) })} placeholder="LH-2" autoCapitalize="characters" /></div>
          <div style={{ flex: '2 1 180px' }}><Field id="v-name" label="Name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Lecture Hall 2" /></div>
          <div className="kiu-field" style={{ flex: '1 1 150px' }}><label htmlFor="v-kind">Kind</label><select id="v-kind" className="kiu-input" value={f.kind} onChange={(e) => setF({ ...f, kind: e.target.value })}>{KIND_OPTIONS.map((k) => <option key={k.value} value={k.value}>{k.label}</option>)}</select></div>
          <div style={{ flex: '1 1 100px' }}><Field id="v-cap" label="Capacity" inputMode="numeric" value={f.capacity} onChange={(e) => setF({ ...f, capacity: e.target.value.replace(/\D/g, '') })} placeholder="Optional" /></div>
        </div>
        <div className="kiu-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 130px' }}><Field id="v-opens" label="Opens (optional)" type="time" value={f.opensAt} onChange={(e) => setF({ ...f, opensAt: e.target.value })} /></div>
          <div style={{ flex: '1 1 130px' }}><Field id="v-closes" label="Closes (optional)" type="time" value={f.closesAt} onChange={(e) => setF({ ...f, closesAt: e.target.value })} /></div>
          <div style={{ flex: '3 1 240px' }}><Field id="v-reason" label="Reason (audited)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. New lecture block opened" /></div>
        </div>
        <Needs id="venue-needs" items={needs} />
        <div className="kiu-row"><Button type="submit" disabled={busy || needs.length > 0} data-testid="venue-add">{busy ? 'Saving…' : 'Add venue'}</Button></div>
      </form>
      {err && <Banner tone="deny">{err}</Banner>}
      {v.error && <Banner tone="deny">{v.error}</Banner>}
      {v.loading && !v.data ? <Skeleton h={100} /> : (
        <DataTable testId="venues" rows={v.data ?? []} empty="No venues yet. Add the first one above." columns={[
          { key: 'c', header: 'Code', render: (x) => <span className="mono">{x.code}</span> },
          { key: 'n', header: 'Name', render: (x) => x.name },
          { key: 'k', header: 'Kind', render: (x) => kindName(x.kind) },
          { key: 'h', header: 'Hours', render: (x) => x.opensAt && x.closesAt ? `${x.opensAt}–${x.closesAt}` : 'Always open' },
          { key: 'cap', header: 'Capacity', render: (x) => x.capacity ?? '—' },
          { key: 'r', header: 'Readers', render: (x) => x.readers },
          { key: 'a', header: 'Actions', className: 'actions', render: (x) => <RowActions label={`Actions for venue ${x.code}`} actions={recordActions({ onEdit: () => setVEdit(x), onDelete: () => setVDel(x), editLabel: 'Edit / rename' })} /> },
        ]} />
      )}
      {vEdit && <EditModal title={`Edit venue ${vEdit.code}`} onClose={() => setVEdit(null)}
        intro={<p className="muted" style={{ margin: 0 }}>The code stays the same because readers and timetables refer to it. Leave both times empty for a venue that is always open.</p>}
        fields={[{ key: 'name', label: 'Name', required: true }, { key: 'kind', label: 'Kind', type: 'select', options: KIND_OPTIONS }, { key: 'capacity', label: 'Capacity', type: 'number' }, { key: 'opensAt', label: 'Opens', type: 'time' }, { key: 'closesAt', label: 'Closes', type: 'time' }]}
        initial={{ name: vEdit.name, kind: vEdit.kind, capacity: vEdit.capacity == null ? '' : String(vEdit.capacity), opensAt: vEdit.opensAt ?? '', closesAt: vEdit.closesAt ?? '' }}
        onSave={async (changed, reason) => {
          const body = Object.fromEntries(Object.entries(changed).filter(([, x]) => x !== ''));
          await api('PATCH', `/settings/venues/${encodeURIComponent(vEdit.code)}`, { ...body, ...(body.capacity ? { capacity: Number(body.capacity) } : {}), reason }); v.reload();
        }} />}
      {vDel && <DeleteModal what="venue" name={`${vDel.code} · ${vDel.name}`} saferLabel="Rename instead" onSafer={() => setVEdit(vDel)} onClose={() => setVDel(null)}
        onConfirm={async (reason) => { await api('POST', `/settings/venues/${encodeURIComponent(vDel.code)}/remove`, { reason }); v.reload(); }} />}
    </Card>
  );
}

type CalendarTarget =
  | { kind: 'current'; sem: Semester; session: string }
  | { kind: 'add-semester'; session: Session }
  | { kind: 'edit-semester'; sem: Semester; session: Session }
  | { kind: 'delete-semester'; sem: Semester; session: Session }
  | { kind: 'edit-session'; session: Session }
  | { kind: 'delete-session'; session: Session };

const SEMESTER_NUMBERS = [{ value: '1', label: 'Semester 1' }, { value: '2', label: 'Semester 2' }, { value: '3', label: 'Semester 3 (recess term)' }];

function CalendarCard() {
  const s = useApi<Session[]>('/settings/sessions');
  const blank = { code: '', startsOn: '', endsOn: '', reason: '' };
  const [f, setF] = useState(blank);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [target, setTarget] = useState<CalendarTarget | null>(null);
  const close = () => setTarget(null);
  const code = sessionCode(f.code);
  const needs = [
    !SESSION_RE.test(code) && 'the session years, e.g. 2027/2028',
    !f.startsOn && 'a complete start date',
    !f.endsOn && 'a complete end date',
    !!f.startsOn && !!f.endsOn && f.endsOn <= f.startsOn && 'an end date after the start date',
    f.reason.trim().length < 5 && 'a reason of 5+ characters',
  ].filter((x): x is string => !!x);
  const add = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try { await api('POST', '/settings/sessions', { ...f, code, reason: f.reason.trim() }); toast(`Session ${code} added. Now add its semesters.`); setF(blank); s.reload(); } catch (x) { setErr(errText(x)); } finally { setBusy(false); }
  };
  return (
    <Card className="kiu-stack">
      <h2>Academic calendar</h2>
      <p className="muted" style={{ margin: 0 }}>Add an academic session (year), then its semesters. The <strong>current semester</strong> drives eligibility, registration and examination scheduling; switching it affects every scan from that moment. Use <strong>Edit</strong> to correct a mistake.</p>
      <form className="kiu-stack" onSubmit={add} aria-describedby="session-needs">
        <div className="kiu-row" style={{ alignItems: 'flex-start', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 150px' }}><Field id="s-code" label="Session" value={f.code} onChange={(e) => setF({ ...f, code: e.target.value })} onBlur={() => setF((cur) => ({ ...cur, code: sessionCode(cur.code) }))} placeholder="2027/2028" hint="Two years, e.g. 2027/2028" /></div>
          <div style={{ flex: '2 1 250px' }}><DateField id="s-from" label="Starts" value={f.startsOn} onChange={(x) => setF((cur) => ({ ...cur, startsOn: x }))} /></div>
          <div style={{ flex: '2 1 250px' }}><DateField id="s-to" label="Ends" value={f.endsOn} onChange={(x) => setF((cur) => ({ ...cur, endsOn: x }))} /></div>
        </div>
        <Field id="s-reason" label="Reason (audited)" value={f.reason} onChange={(e) => setF({ ...f, reason: e.target.value })} placeholder="e.g. Senate approved the 2027/2028 calendar" />
        <Needs id="session-needs" items={needs} />
        <div className="kiu-row"><Button type="submit" disabled={busy || needs.length > 0} data-testid="session-add">{busy ? 'Saving…' : 'Add session'}</Button></div>
      </form>
      {err && <Banner tone="deny">{err}</Banner>}
      {s.error && <Banner tone="deny">{s.error}</Banner>}
      {s.loading && !s.data ? <Skeleton h={100} /> : (
        <div className="kiu-stack" data-testid="sessions">
          {(s.data ?? []).length === 0 && <p className="muted">No academic sessions yet.</p>}
          {(s.data ?? []).map((x) => (
            <div key={x.id} className="kiu-stack" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }} data-testid={`session-${x.code}`}>
              <div className="kiu-row" style={{ justifyContent: 'space-between', alignItems: 'center' }}>
                <div style={{ minWidth: 0 }}>
                  <strong>{x.code}</strong> {x.isCurrent && <StatusChip tone="grant">Current</StatusChip>}
                  <div className="muted">{prettyDate(x.startsOn)} to {prettyDate(x.endsOn)}</div>
                </div>
                <div className="kiu-row" style={{ gap: 8 }}>
                  <Button variant="secondary" onClick={() => setTarget({ kind: 'add-semester', session: x })} data-testid={`add-semester-${x.code}`}>Add semester</Button>
                  <RowActions label={`Actions for session ${x.code}`} actions={recordActions({ onEdit: () => setTarget({ kind: 'edit-session', session: x }), onDelete: () => setTarget({ kind: 'delete-session', session: x }), editLabel: 'Edit session' })} />
                </div>
              </div>
              <DataTable rows={x.semesters} empty="No semesters yet. Press Add semester." columns={[
                { key: 'n', header: 'Semester', render: (m) => `Semester ${m.number}` },
                { key: 'd', header: 'Dates', render: (m) => `${prettyDate(m.startsOn)} to ${prettyDate(m.endsOn)}` },
                { key: 'c', header: 'Status', render: (m) => m.isCurrent ? <StatusChip tone="grant">Current</StatusChip> : <Button variant="secondary" onClick={() => setTarget({ kind: 'current', sem: m, session: x.code })} data-testid={`make-current-${x.code}-${m.number}`}>Make current</Button> },
                { key: 'a', header: 'Actions', className: 'actions', render: (m) => <RowActions label={`Actions for ${x.code} semester ${m.number}`} actions={recordActions({ onEdit: () => setTarget({ kind: 'edit-semester', sem: m, session: x }), onDelete: () => setTarget({ kind: 'delete-semester', sem: m, session: x }), editLabel: 'Edit dates' })} /> },
              ]} />
            </div>
          ))}
        </div>
      )}
      {target?.kind === 'current' && <ReasonModal title="Switch current semester" intro={`Make ${target.session} semester ${target.sem.number} the current semester? Eligibility and scheduling use it immediately.`} confirmLabel="Make current"
        onClose={close} onConfirm={async (reason) => { await api('POST', `/settings/semesters/${target.sem.id}/make-current`, { reason }); s.reload(); }} />}
      {target?.kind === 'add-semester' && (
        <EditModal title={`Add a semester to ${target.session.code}`} saveLabel="Add semester" onClose={close}
          intro={<p className="muted" style={{ margin: 0 }}>It must fall between {prettyDate(target.session.startsOn)} and {prettyDate(target.session.endsOn)} and not overlap another semester.</p>}
          fields={[{ key: 'number', label: 'Semester', type: 'select', options: SEMESTER_NUMBERS, required: true }, { key: 'startsOn', label: 'Starts', type: 'date', required: true }, { key: 'endsOn', label: 'Ends', type: 'date', required: true }]}
          initial={{ number: String(Math.min(3, target.session.semesters.length + 1)), startsOn: '', endsOn: '' }}
          onSave={async (changed, reason) => {
            // only fields that differ from the starting values arrive in `changed`; the suggested number may be untouched
            const number = Number(changed.number ?? Math.min(3, target.session.semesters.length + 1));
            await api('POST', `/settings/sessions/${target.session.id}/semesters`, { number, startsOn: changed.startsOn, endsOn: changed.endsOn, reason }); s.reload();
          }} />
      )}
      {target?.kind === 'edit-semester' && (
        <EditModal title={`Edit ${target.session.code} semester ${target.sem.number}`} onClose={close}
          intro={<p className="muted" style={{ margin: 0 }}>It must stay between {prettyDate(target.session.startsOn)} and {prettyDate(target.session.endsOn)}.</p>}
          fields={[{ key: 'number', label: 'Semester', type: 'select', options: SEMESTER_NUMBERS, required: true }, { key: 'startsOn', label: 'Starts', type: 'date', required: true }, { key: 'endsOn', label: 'Ends', type: 'date', required: true }]}
          initial={{ number: String(target.sem.number), startsOn: target.sem.startsOn, endsOn: target.sem.endsOn }}
          onSave={async (changed, reason) => { await api('PATCH', `/settings/semesters/${target.sem.id}`, { ...changed, ...(changed.number ? { number: Number(changed.number) } : {}), reason }); s.reload(); }} />
      )}
      {target?.kind === 'edit-session' && (
        <EditModal title={`Edit session ${target.session.code}`} onClose={close}
          fields={[{ key: 'code', label: 'Session', required: true, hint: 'Two years, e.g. 2027/2028' }, { key: 'startsOn', label: 'Starts', type: 'date', required: true }, { key: 'endsOn', label: 'Ends', type: 'date', required: true }]}
          initial={{ code: target.session.code, startsOn: target.session.startsOn, endsOn: target.session.endsOn }}
          onSave={async (changed, reason) => { await api('PATCH', `/settings/sessions/${target.session.id}`, { ...changed, ...(changed.code ? { code: sessionCode(changed.code) } : {}), reason }); s.reload(); }} />
      )}
      {target?.kind === 'delete-semester' && <DeleteModal what="semester" name={`${target.session.code} semester ${target.sem.number}`} saferLabel="Edit dates instead" onSafer={() => setTarget({ kind: 'edit-semester', sem: target.sem, session: target.session })} onClose={close}
        onConfirm={async (reason) => { await api('POST', `/settings/semesters/${target.sem.id}/remove`, { reason }); s.reload(); }} />}
      {target?.kind === 'delete-session' && <DeleteModal what="academic session" name={target.session.code} saferLabel="Edit instead" onSafer={() => setTarget({ kind: 'edit-session', session: target.session })} onClose={close}
        onConfirm={async (reason) => { await api('POST', `/settings/sessions/${target.session.id}/remove`, { reason }); s.reload(); }} />}
    </Card>
  );
}
