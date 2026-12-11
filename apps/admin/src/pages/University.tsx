import { Banner, Button, Card, DataTable, Field, Modal, Pager, QUEUED, RowActions, Skeleton, StatusChip, TextArea, isQueued } from '@kiu/ui';
import { useState } from 'react';
import { api } from '../lib/api';
import { can, type Me } from '../lib/auth';
import { fmt, qs, useApi, type Paged } from '../lib/hooks';
import { EditModal, PageHeader, errText, fromLocalInput, recordActions, toLocalInput } from '../components/Common';
import { BatchProgress, parseRegNos, useBatch, type Slice } from '../components/Batch';

interface FinanceSlice extends Slice { updated: number; cardsIssued: number }
const BATCH_ACTIONS = {
  paid: { label: 'Fees fully paid (100%): clears for exams and issues cards automatically', set: { feesPaidPercent: 100 } },
  clear: { label: 'Clear for examinations', set: { examCleared: true } },
  withdraw: { label: 'Withdraw examination clearance', set: { examCleared: false } },
  hostel: { label: 'Hostel fees paid', set: { hostelFeesPaid: true } },
  meals: { label: 'Meal plan active', set: { mealPlanActive: true } },
} as const;

/** One finance change for many students: the ticked rows, pasted registration numbers, or everyone matching the filter. */
function FinanceBatchModal({ selected, filter, matching, onClose, onDone }: {
  selected: string[]; filter: { q?: string; clearance?: string }; matching: number; onClose: () => void; onDone: () => void;
}) {
  const [scope, setScope] = useState<'selected' | 'list' | 'filter'>(selected.length ? 'selected' : 'list');
  const [list, setList] = useState('');
  const [act, setAct] = useState<keyof typeof BATCH_ACTIONS>('paid');
  const [reason, setReason] = useState('');
  const [result, setResult] = useState<{ updated: number; cardsIssued: number; skipped: Slice['skipped'] } | null>(null);
  const b = useBatch<FinanceSlice>();
  const pasted = parseRegNos(list);
  const count = scope === 'selected' ? selected.length : scope === 'list' ? pasted.length : matching;
  const ok = reason.trim().length >= 5 && count > 0 && count <= (scope === 'filter' ? Infinity : 5000);
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const who = scope === 'selected' ? { regNos: selected } : scope === 'list' ? { regNos: pasted } : { q: filter.q || undefined, clearance: filter.clearance || undefined };
    const slices = await b.run('/finance/students/bulk', { ...who, set: BATCH_ACTIONS[act].set, reason: reason.trim() }, (s) => s.updated);
    setResult({ updated: slices.reduce((n, s) => n + s.updated, 0), cardsIssued: slices.reduce((n, s) => n + s.cardsIssued, 0), skipped: slices.flatMap((s) => s.skipped) });
    onDone();
  };
  return (
    <Modal title="Batch finance update" onClose={b.running ? () => undefined : onClose} wide>
      {result ? (
        <div className="kiu-stack" data-testid="finance-batch-result">
          <Banner tone="grant">{result.updated.toLocaleString()} student{result.updated === 1 ? '' : 's'} updated{result.cardsIssued ? `; ${result.cardsIssued.toLocaleString()} card${result.cardsIssued === 1 ? '' : 's'} issued automatically (the card office has been notified to hand over the codes)` : ''}.</Banner>
          {b.err && <Banner tone="deny">Stopped early: {b.err}</Banner>}
          {result.skipped.length > 0 && <details open><summary>Skipped ({result.skipped.length})</summary><ul>{result.skipped.slice(0, 200).map((s) => <li key={s.regNo}><span className="mono">{s.regNo}</span>: {s.reason}</li>)}</ul></details>}
          <Button onClick={onClose}>Close</Button>
        </div>
      ) : (
        <form className="kiu-stack" onSubmit={go}>
          <fieldset className="kiu-stack" style={{ border: 0, padding: 0, margin: 0 }}>
            <legend><strong>Students</strong></legend>
            {selected.length > 0 && <label className="kiu-row" style={{ minHeight: 44 }}><input type="radio" name="scope" checked={scope === 'selected'} onChange={() => setScope('selected')} /> The {selected.length} ticked in the list</label>}
            <label className="kiu-row" style={{ minHeight: 44 }}><input type="radio" name="scope" checked={scope === 'list'} onChange={() => setScope('list')} data-testid="batch-scope-list" /> Paste registration numbers</label>
            <label className="kiu-row" style={{ minHeight: 44 }}><input type="radio" name="scope" checked={scope === 'filter'} onChange={() => setScope('filter')} data-testid="batch-scope-filter" /> Everyone matching the current search and filter ({matching.toLocaleString()})</label>
          </fieldset>
          {scope === 'list' && <TextArea id="batch-list" label={`Registration numbers (one per line or comma-separated) · ${pasted.length.toLocaleString()} found`} value={list} onChange={(e) => setList(e.target.value)} />}
          <div className="kiu-field"><label htmlFor="batch-act">Change</label>
            <select id="batch-act" className="kiu-input" value={act} onChange={(e) => setAct(e.target.value as keyof typeof BATCH_ACTIONS)} data-testid="batch-action">
              {Object.entries(BATCH_ACTIONS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
            </select>
          </div>
          <TextArea id="batch-reason" label="Reason (recorded in the audit trail for every student, 5+ characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <BatchProgress running={b.running} done={b.done} left={b.left} onCancel={b.cancel} />
          {b.err && <Banner tone="deny">{b.err}</Banner>}
          <div className="kiu-row">
            <Button type="submit" disabled={!ok || b.running} data-testid="batch-run">{b.running ? 'Working…' : `Apply to ${count.toLocaleString()} student${count === 1 ? '' : 's'}`}</Button>
            <Button variant="secondary" onClick={onClose} disabled={b.running}>Cancel</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

interface FinanceRow { id: string; regNo: string; fullName: string; programme: string; feesPaidPercent: number; examCleared: boolean; hostelFeesPaid: boolean; mealPlanActive: boolean; updatedAt: string }

function FinanceModal({ row, onClose, onSaved }: { row: FinanceRow; onClose: () => void; onSaved: () => void }) {
  const [fees, setFees] = useState(String(row.feesPaidPercent));
  const [cleared, setCleared] = useState(row.examCleared);
  const [hostel, setHostel] = useState(row.hostelFeesPaid);
  const [meals, setMeals] = useState(row.mealPlanActive);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const feesNum = Number(fees);
  const feesOk = fees.trim() !== '' && Number.isFinite(feesNum) && feesNum >= 0 && feesNum <= 100;
  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setErr(null);
    try {
      await api('PATCH', `/finance/students/${encodeURIComponent(row.regNo)}`, { feesPaidPercent: feesNum, examCleared: cleared, hostelFeesPaid: hostel, mealPlanActive: meals, reason: reason.trim() });
      onSaved(); onClose();
    } catch (x) { setErr(errText(x)); setBusy(false); }
  };
  return (
    <Modal title={`Finance status: ${row.regNo}`} onClose={onClose}>
      <form className="kiu-stack" onSubmit={submit}>
        <div>{row.fullName}. The next access decision uses these values immediately.</div>
        <Field id="fees" label="Fees paid (%)" inputMode="decimal" value={fees} onChange={(e) => setFees(e.target.value)} error={fees && !feesOk ? 'Enter a number from 0 to 100' : null} />
        <label className="kiu-row" style={{ minHeight: 44, alignItems: 'center' }}>
          <input type="checkbox" checked={cleared} onChange={(e) => setCleared(e.target.checked)} data-testid="cleared-toggle" /> Cleared for examinations
        </label>
        <label className="kiu-row" style={{ minHeight: 44, alignItems: 'center' }}>
          <input type="checkbox" checked={hostel} onChange={(e) => setHostel(e.target.checked)} data-testid="hostel-fees-toggle" /> Hostel fees paid (needed to enter an allocated hostel)
        </label>
        <label className="kiu-row" style={{ minHeight: 44, alignItems: 'center' }}>
          <input type="checkbox" checked={meals} onChange={(e) => setMeals(e.target.checked)} data-testid="meal-plan-toggle" /> Meal plan active (needed at the cafeteria)
        </label>
        <TextArea id="reason" label="Reason (recorded in the audit trail, 5+ characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
        {err && <Banner tone="deny">{err}</Banner>}
        <div className="kiu-row">
          <Button type="submit" disabled={!feesOk || reason.trim().length < 5 || busy} data-testid="finance-save">{busy ? 'Saving…' : 'Save status'}</Button>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Modal>
  );
}

export function Finance({ me }: { me: Me }) {
  const [q, setQ] = useState('');
  const [clearance, setClearance] = useState('');
  const [page, setPage] = useState(1);
  const [edit, setEdit] = useState<FinanceRow | null>(null);
  const [size, setSize] = useState(15);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [batch, setBatch] = useState(false);
  const { data, error, loading, reload } = useApi<Paged<FinanceRow>>(`/finance/students${qs({ q: q.trim() || undefined, clearance: clearance || undefined, page, pageSize: size })}`);
  const canEdit = can(me, 'finance.update');
  const rows = data?.data ?? [];
  const allOnPage = rows.length > 0 && rows.every((r) => picked.has(r.regNo));
  const toggle = (regNo: string) => setPicked((p) => { const n = new Set(p); if (n.has(regNo)) n.delete(regNo); else n.add(regNo); return n; });
  const togglePage = () => setPicked((p) => { const n = new Set(p); rows.forEach((r) => (allOnPage ? n.delete(r.regNo) : n.add(r.regNo))); return n; });
  return (
    <div className="kiu-stack">
      <PageHeader title="Finance clearance" />
      <Card>
        <div className="kiu-filters">
          <Field id="fq" label="Search name or registration no." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <div className="kiu-field"><label htmlFor="fclear">Clearance</label>
            <select id="fclear" className="kiu-input" value={clearance} onChange={(e) => { setClearance(e.target.value); setPage(1); }}>
              <option value="">All</option><option value="cleared">Cleared</option><option value="pending">Not cleared</option>
            </select>
          </div>
          <div className="kiu-field"><label htmlFor="fsize">Rows per page</label>
            <select id="fsize" className="kiu-input" value={size} onChange={(e) => { setSize(Number(e.target.value)); setPage(1); }}>
              {[15, 30, 50, 100].map((n) => <option key={n} value={n}>{n}</option>)}
            </select>
          </div>
        </div>
        {canEdit && (
          <div className="kiu-row" style={{ marginTop: 12, justifyContent: 'space-between' }} data-testid="finance-batchbar">
            <span className="muted">{picked.size ? `${picked.size.toLocaleString()} selected` : 'Tick students, paste registration numbers, or use everyone matching the filter.'}</span>
            <div className="kiu-row">
              {picked.size > 0 && <Button variant="secondary" onClick={() => setPicked(new Set())}>Clear selection</Button>}
              <Button onClick={() => setBatch(true)} data-testid="finance-batch-open">Batch update…</Button>
            </div>
          </div>
        )}
      </Card>
      {error && <Banner tone="deny">{error}</Banner>}
      <Card>
        {loading && !data ? <Skeleton h={160} /> : (
          <>
            <DataTable testId="finance" rows={rows} empty="No students match." columns={[
              ...(canEdit ? [{ key: 'pick', className: 'pick', header: <label className="kiu-pick"><input type="checkbox" aria-label="Select all on this page" checked={allOnPage} onChange={togglePage} data-testid="finance-pick-page" /></label>,
                render: (r: FinanceRow) => <label className="kiu-pick"><input type="checkbox" aria-label={`Select ${r.regNo}`} checked={picked.has(r.regNo)} onChange={() => toggle(r.regNo)} data-testid={`finance-pick-${r.regNo}`} /></label> }] : []),
              { key: 'regNo', header: 'Reg. no.', render: (r) => <span className="mono">{r.regNo}</span> },
              { key: 'fullName', header: 'Name', render: (r) => r.fullName },
              { key: 'programme', header: 'Programme', render: (r) => r.programme },
              { key: 'fees', header: 'Fees paid', render: (r) => `${r.feesPaidPercent}%` },
              { key: 'clearances', header: 'Clearances', render: (r) => (
                <div className="kiu-row" style={{ gap: 4, justifyContent: 'inherit' }}>
                  <StatusChip tone={r.examCleared ? 'grant' : 'deny'}>{r.examCleared ? 'Exam: Cleared' : 'Exam: Not cleared'}</StatusChip>
                  <StatusChip tone={r.hostelFeesPaid ? 'grant' : 'warn'}>{r.hostelFeesPaid ? 'Hostel: Paid' : 'Hostel: Unpaid'}</StatusChip>
                  <StatusChip tone={r.mealPlanActive ? 'grant' : 'warn'}>{r.mealPlanActive ? 'Meals: Active' : 'Meals: None'}</StatusChip>
                </div>
              ) },
              { key: 'updatedAt', header: 'Updated', render: (r) => fmt(r.updatedAt) },
              { key: 'actions', header: 'Actions', render: (r) => canEdit ? <Button variant="secondary" onClick={() => setEdit(r)} data-testid={`finance-edit-${r.regNo}`}>Update</Button> : null },
            ]} />
            {data && <Pager page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={setPage} />}
          </>
        )}
      </Card>
      {edit && <FinanceModal row={edit} onClose={() => setEdit(null)} onSaved={reload} />}
      {batch && <FinanceBatchModal selected={[...picked]} filter={{ q: q.trim(), clearance }} matching={data?.meta.total ?? 0}
        onClose={() => setBatch(false)} onDone={() => { setPicked(new Set()); reload(); }} />}
    </div>
  );
}

interface LoanRow { id: string; itemRef: string; title: string; borrowedAt: string; dueAt: string; returnedAt: string | null; status: 'ACTIVE' | 'OVERDUE' | 'RETURNED'; student: { regNo: string; fullName: string } }
const LOAN_TONE = { ACTIVE: 'info', OVERDUE: 'deny', RETURNED: 'grant' } as const;

export function Library({ me }: { me: Me }) {
  const [reg, setReg] = useState('');
  const [status, setStatus] = useState('');
  const [page, setPage] = useState(1);
  const [lend, setLend] = useState({ regNo: '', itemRef: '', title: '' });
  const [formErr, setFormErr] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useApi<Paged<LoanRow>>(`/library/loans${qs({ regNo: reg.trim() || undefined, status: status || undefined, page, pageSize: 15 })}`);
  const canManage = can(me, 'library.manage');
  const [fixing, setFixing] = useState<LoanRow | null>(null);

  const lendBook = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setFormErr(null); setNotice(null);
    try {
      const r = await api('POST', '/library/loans', { regNo: lend.regNo.trim(), itemRef: lend.itemRef.trim(), title: lend.title.trim() });
      setNotice(isQueued(r) ? `Loan for ${lend.regNo.trim().toUpperCase()} saved on this device. It will be recorded when the connection returns.` : `Loan recorded for ${lend.regNo.trim().toUpperCase()}.`); setLend({ regNo: '', itemRef: '', title: '' }); reload();
    } catch (x) { setFormErr(errText(x)); } finally { setBusy(false); }
  };
  const giveBack = async (l: LoanRow) => {
    setFormErr(null); setNotice(null);
    try {
      const r = await api<{ overdueItemsNow: number } | typeof QUEUED>('POST', `/library/loans/${l.id}/return`, {});
      if (isQueued(r)) { setNotice(`${l.student.regNo}: return saved on this device. It will be recorded when the connection returns.`); return; }
      setNotice(r.overdueItemsNow === 0 ? `${l.student.regNo}: all overdue items cleared. Borrowing is open again.` : `${l.student.regNo}: ${r.overdueItemsNow} overdue item(s) remain.`);
      reload();
    } catch (x) { setFormErr(errText(x)); }
  };

  return (
    <div className="kiu-stack">
      <PageHeader title="Library loans" />
      {canManage && (
        <Card>
          <form className="kiu-row" style={{ alignItems: 'flex-end' }} onSubmit={lendBook}>
            <div style={{ flex: '1 1 180px' }}><Field id="l-reg" label="Registration no." value={lend.regNo} onChange={(e) => setLend({ ...lend, regNo: e.target.value })} /></div>
            <div style={{ flex: '1 1 140px' }}><Field id="l-ref" label="Item reference" value={lend.itemRef} onChange={(e) => setLend({ ...lend, itemRef: e.target.value })} placeholder="BK-000123" /></div>
            <div style={{ flex: '2 1 220px' }}><Field id="l-title" label="Title" value={lend.title} onChange={(e) => setLend({ ...lend, title: e.target.value })} /></div>
            <Button type="submit" disabled={busy || !lend.regNo.trim() || !lend.itemRef.trim() || lend.title.trim().length < 2} data-testid="lend-submit">{busy ? 'Saving…' : 'Record loan'}</Button>
          </form>
        </Card>
      )}
      {notice && <Banner tone="grant" data-testid="library-notice">{notice}</Banner>}
      {formErr && <Banner tone="deny" data-testid="library-error">{formErr}</Banner>}
      <Card>
        <div className="kiu-filters">
          <Field id="lreg" label="Filter by registration no." value={reg} onChange={(e) => { setReg(e.target.value); setPage(1); }} />
          <div className="kiu-field"><label htmlFor="lstatus">Status</label>
            <select id="lstatus" className="kiu-input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All</option>{['ACTIVE', 'OVERDUE', 'RETURNED'].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        </div>
      </Card>
      {error && <Banner tone="deny">{error}</Banner>}
      <Card>
        {loading && !data ? <Skeleton h={160} /> : (
          <>
            <DataTable testId="loans" rows={data?.data ?? []} empty="No loans match." columns={[
              { key: 'student', header: 'Student', render: (l) => `${l.student.fullName} (${l.student.regNo})` },
              { key: 'item', header: 'Item', render: (l) => <span><span className="mono">{l.itemRef}</span> {l.title}</span> },
              { key: 'dueAt', header: 'Due', render: (l) => fmt(l.dueAt) },
              { key: 'status', header: 'Status', render: (l) => <StatusChip tone={LOAN_TONE[l.status]}>{l.status}</StatusChip> },
              { key: 'actions', header: 'Actions', className: 'actions', render: (l) => canManage && l.status !== 'RETURNED' ? <div className="kiu-row" style={{ justifyContent: 'flex-end', gap: 6 }}><Button variant="secondary" onClick={() => giveBack(l)} data-testid={`return-${l.itemRef}`}>Mark returned</Button><RowActions label={`More for ${l.itemRef}`} actions={recordActions({ onEdit: () => setFixing(l), editLabel: 'Correct / extend' })} /></div> : null },
            ]} />
            {data && <Pager page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={setPage} />}
          </>
        )}
      </Card>
      {fixing && <EditModal title={`Loan to ${fixing.student.fullName}`} intro="Correct a mistyped item or extend the due date. The library-overdue fact used by gates updates straight away." onClose={() => setFixing(null)}
        fields={[{ key: 'itemRef', label: 'Item reference', required: true }, { key: 'title', label: 'Title', required: true }, { key: 'dueAt', label: 'Due', type: 'datetime-local', required: true }]}
        initial={{ itemRef: fixing.itemRef, title: fixing.title, dueAt: toLocalInput(fixing.dueAt) }}
        onSave={async (changed, reason) => { await api('PATCH', `/library/loans/${fixing.id}`, { ...changed, ...(changed.dueAt ? { dueAt: fromLocalInput(changed.dueAt) } : {}), reason }); reload(); }} />}
    </div>
  );
}
