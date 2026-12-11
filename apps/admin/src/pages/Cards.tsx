import { Banner, Button, Card, DataTable, Field, Modal, Pager, Skeleton, StatusChip, TextArea } from '@kiu/ui';
import { useState } from 'react';
import { api } from '../lib/api';
import { can, type Me } from '../lib/auth';
import { fmt, hashParam, qs, useApi, type Paged } from '../lib/hooks';
import { PageHeader, ReasonModal, SecretModal, errText } from '../components/Common';
import { BatchProgress, downloadCsv, parseRegNos, useBatch, type Slice } from '../components/Batch';

interface IssueSlice extends Slice { issued: { regNo: string; fullName: string; cardNumber: string; activationCode: string }[] }

/**
 * Issues cards to many students at once: pasted registration numbers, or everyone matching a registration-number
 * filter who has no active card (optionally only those Finance has cleared). Codes are shown once, for download.
 */
function BulkIssueModal({ onClose, onDone }: { onClose: () => void; onDone: () => void }) {
  const [mode, setMode] = useState<'list' | 'filter'>('filter');
  const [list, setList] = useState('');
  const [prefix, setPrefix] = useState('');
  const [clearedOnly, setClearedOnly] = useState(true);
  const [reason, setReason] = useState('');
  const [issued, setIssued] = useState<IssueSlice['issued'] | null>(null);
  const [skipped, setSkipped] = useState<Slice['skipped']>([]);
  const b = useBatch<IssueSlice>();
  const regNos = parseRegNos(list);
  const ok = reason.trim().length >= 5 && (mode === 'filter' || regNos.length > 0) && regNos.length <= 5000;
  const go = async (e: React.FormEvent) => {
    e.preventDefault();
    const body = mode === 'list' ? { regNos, reason: reason.trim() } : { q: prefix.trim() || undefined, clearedOnly, reason: reason.trim() };
    const slices = await b.run('/cards/bulk-issue', body, (s) => s.issued.length);
    setIssued(slices.flatMap((s) => s.issued)); setSkipped(slices.flatMap((s) => s.skipped)); onDone();
  };
  const save = () => downloadCsv(`kiu-activation-codes-${new Date().toISOString().slice(0, 10)}.csv`, ['Registration no.', 'Name', 'Card number', 'Activation code'],
    (issued ?? []).map((r) => [r.regNo, r.fullName, r.cardNumber, r.activationCode]));
  return (
    <Modal title="Issue cards in bulk" onClose={b.running ? () => undefined : onClose} wide>
      {issued ? (
        <div className="kiu-stack" data-testid="bulk-issue-result">
          <Banner tone={issued.length ? 'grant' : 'info'}>{issued.length.toLocaleString()} card{issued.length === 1 ? '' : 's'} issued{skipped.length ? `, ${skipped.length} skipped` : ''}.</Banner>
          {b.err && <Banner tone="deny">Stopped early: {b.err}</Banner>}
          {issued.length > 0 && <Banner tone="warn">The activation codes are shown only now. Download them and give each student their code in person; they expire in 72 hours. Codes can be re-created later with "New phone".</Banner>}
          {issued.length > 0 && <Button onClick={save} data-testid="bulk-issue-download">Download codes (CSV)</Button>}
          {skipped.length > 0 && <details><summary>Skipped ({skipped.length})</summary><ul>{skipped.slice(0, 200).map((s) => <li key={s.regNo}><span className="mono">{s.regNo}</span>: {s.reason}</li>)}</ul></details>}
          <Button variant="secondary" onClick={onClose}>Close</Button>
        </div>
      ) : (
        <form className="kiu-stack" onSubmit={go}>
          <div className="kiu-row" role="radiogroup" aria-label="Who gets a card">
            <label className="kiu-row" style={{ minHeight: 44 }}><input type="radio" checked={mode === 'filter'} onChange={() => setMode('filter')} /> Everyone without a card (filter)</label>
            <label className="kiu-row" style={{ minHeight: 44 }}><input type="radio" checked={mode === 'list'} onChange={() => setMode('list')} data-testid="bulk-mode-list" /> These registration numbers</label>
          </div>
          {mode === 'filter' ? (
            <>
              <Field id="bulk-prefix" label="Registration number or name contains (blank = all)" value={prefix} onChange={(e) => setPrefix(e.target.value)} placeholder="2026-BCS" />
              <label className="kiu-row" style={{ minHeight: 44 }}><input type="checkbox" checked={clearedOnly} onChange={(e) => setClearedOnly(e.target.checked)} /> Only students Finance has cleared this semester</label>
            </>
          ) : (
            <TextArea id="bulk-list" label={`Registration numbers (one per line or comma-separated) · ${regNos.length.toLocaleString()} found`} value={list} onChange={(e) => setList(e.target.value)} />
          )}
          <TextArea id="bulk-reason" label="Reason (recorded in the audit trail, 5+ characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
          <BatchProgress running={b.running} done={b.done} left={b.left} onCancel={b.cancel} />
          {b.err && <Banner tone="deny">{b.err}</Banner>}
          <div className="kiu-row">
            <Button type="submit" disabled={!ok || b.running} data-testid="bulk-issue-run">{b.running ? 'Issuing…' : 'Issue cards'}</Button>
            <Button variant="secondary" onClick={onClose} disabled={b.running}>Cancel</Button>
          </div>
        </form>
      )}
    </Modal>
  );
}

interface CardRow { id: string; cardNumber: string; status: string; issuedAt: string | null; expiresAt: string; activatedAt: string | null; student: { regNo: string; fullName: string } }
type Action = { kind: 'block' | 'unblock' | 'lost' | 'replace' | 'reset'; card: CardRow };

const TONE: Record<string, 'grant' | 'deny' | 'warn' | 'info'> = { ACTIVE: 'grant', PENDING: 'warn', BLOCKED: 'deny', LOST: 'deny', EXPIRED: 'info' };

export function Cards({ me }: { me: Me }) {
  const [q, setQ] = useState(() => hashParam('q'));
  const [status, setStatus] = useState('');
  const [bulk, setBulk] = useState(false);
  const [page, setPage] = useState(1);
  const [action, setAction] = useState<Action | null>(null);
  const [secret, setSecret] = useState<{ title: string; items: { label: string; value: string }[] } | null>(null);
  const [issueReg, setIssueReg] = useState(() => hashParam('issue'));
  const [issueErr, setIssueErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { data, error, loading, reload } = useApi<Paged<CardRow>>(`/cards${qs({ q: q.trim() || undefined, status: status || undefined, page, pageSize: 15 })}`);

  const run = async (a: Action, reason: string) => {
    const id = a.card.id;
    if (a.kind === 'block') await api('POST', `/cards/${id}/block`, { reason });
    else if (a.kind === 'unblock') await api('POST', `/cards/${id}/unblock`, { reason });
    else if (a.kind === 'lost') await api('POST', `/cards/${id}/report-lost`, { reason });
    else if (a.kind === 'reset') {
      const r = await api<{ activationCode: string }>('POST', `/cards/${id}/reset-activation`, {});
      setSecret({ title: 'New activation code', items: [{ label: 'Activation code', value: r.activationCode }] });
    } else {
      const r = await api<{ card: { cardNumber: string }; activationCode: string }>('POST', `/cards/${id}/replace`, { reason });
      setSecret({ title: 'Replacement issued', items: [{ label: 'Activation code', value: r.activationCode }, { label: 'New card number', value: r.card.cardNumber }] });
    }
    reload();
  };

  const issue = async (e: React.FormEvent) => {
    e.preventDefault(); setBusy(true); setIssueErr(null);
    try {
      const r = await api<{ card: { cardNumber: string }; activationCode: string }>('POST', '/cards', { regNo: issueReg.trim() });
      setSecret({ title: 'Card issued', items: [{ label: 'Activation code', value: r.activationCode }, { label: 'Card number', value: r.card.cardNumber }] });
      setIssueReg(''); reload();
    } catch (x) { setIssueErr(errText(x)); } finally { setBusy(false); }
  };

  const canBlock = can(me, 'cards.block'), canReplace = can(me, 'cards.replace'), canIssue = can(me, 'cards.issue');
  const copy: Record<Action['kind'], { title: string; confirm: string; danger?: boolean; intro: (c: CardRow) => string }> = {
    block: { title: 'Block card', confirm: 'Block card', intro: (c) => `Block ${c.cardNumber}? Readers will refuse it until it is unblocked.` },
    unblock: { title: 'Unblock card', confirm: 'Unblock card', intro: (c) => `Restore ${c.cardNumber} for ${c.student.fullName}?` },
    lost: { title: 'Report lost', confirm: 'Disable permanently', danger: true, intro: (c) => `${c.cardNumber} will be disabled everywhere and can never be reactivated. A replacement can be issued afterwards.` },
    replace: { title: 'Replace card', confirm: 'Replace card', intro: (c) => `Retire ${c.cardNumber} as lost and issue a new card with fresh identifiers and keys. The student keeps all entitlements.` },
    reset: { title: 'Re-enrol device', confirm: 'Create new code', intro: (c) => `Create a new activation code for ${c.cardNumber} (new phone). The old device key stops working once the new one is activated.` },
  };

  return (
    <div className="kiu-stack">
      <PageHeader title="Cards" />
      {canIssue && (
        <Card>
          <form className="kiu-row" style={{ alignItems: 'flex-end' }} onSubmit={issue}>
            <div style={{ flex: '1 1 240px' }}><Field id="issue-reg" label="Issue a card to registration no." value={issueReg} onChange={(e) => setIssueReg(e.target.value)} placeholder="2026-BCS-0001" error={issueErr} /></div>
            <Button type="submit" disabled={!issueReg.trim() || busy} data-testid="issue-submit">{busy ? 'Issuing…' : 'Issue card'}</Button>
            <Button variant="secondary" onClick={() => setBulk(true)} data-testid="bulk-issue-open">Issue in bulk…</Button>
          </form>
        </Card>
      )}
      <Card>
        <div className="kiu-filters">
          <Field id="cq" label="Search card number or name" placeholder="Card, name or registration no." value={q} onChange={(e) => { setQ(e.target.value); setPage(1); }} />
          <div className="kiu-field"><label htmlFor="cstatus">Status</label>
            <select id="cstatus" className="kiu-input" value={status} onChange={(e) => { setStatus(e.target.value); setPage(1); }}>
              <option value="">All</option>{['PENDING', 'ACTIVE', 'BLOCKED', 'LOST', 'EXPIRED'].map((s) => <option key={s}>{s}</option>)}
            </select>
          </div>
        </div>
      </Card>
      {error && <Banner tone="deny">{error}</Banner>}
      <Card>
        {loading && !data ? <Skeleton h={160} /> : (
          <>
            <DataTable testId="cards" rows={data?.data ?? []} empty="No cards match." columns={[
              { key: 'cardNumber', header: 'Card', render: (c) => <span className="mono">{c.cardNumber}</span> },
              { key: 'student', header: 'Student', render: (c) => `${c.student.fullName} (${c.student.regNo})` },
              { key: 'status', header: 'Status', render: (c) => <StatusChip tone={TONE[c.status] ?? 'info'}>{c.status}</StatusChip> },
              { key: 'activatedAt', header: 'Activated', render: (c) => fmt(c.activatedAt) },
              { key: 'expiresAt', header: 'Expires', render: (c) => fmt(c.expiresAt) },
              { key: 'actions', header: 'Actions', render: (c) => (
                <div className="kiu-row">
                  {canBlock && c.status === 'ACTIVE' && <Button variant="secondary" onClick={() => setAction({ kind: 'block', card: c })} data-testid={`block-${c.cardNumber}`}>Block</Button>}
                  {canBlock && c.status === 'BLOCKED' && <Button variant="secondary" onClick={() => setAction({ kind: 'unblock', card: c })}>Unblock</Button>}
                  {canBlock && ['ACTIVE', 'BLOCKED', 'PENDING'].includes(c.status) && <Button variant="danger" onClick={() => setAction({ kind: 'lost', card: c })} data-testid={`lost-${c.cardNumber}`}>Report lost</Button>}
                  {canReplace && ['ACTIVE', 'BLOCKED', 'LOST', 'EXPIRED'].includes(c.status) && <Button variant="secondary" onClick={() => setAction({ kind: 'replace', card: c })} data-testid={`replace-${c.cardNumber}`}>Replace</Button>}
                  {canIssue && ['ACTIVE', 'PENDING'].includes(c.status) && <Button variant="secondary" onClick={() => setAction({ kind: 'reset', card: c })} data-testid={`code-${c.cardNumber}`}>{c.status === 'PENDING' ? 'Hand over code' : 'New phone'}</Button>}
                </div>
              ) },
            ]} />
            {data && <Pager page={data.meta.page} totalPages={data.meta.totalPages} total={data.meta.total} onPage={setPage} />}
          </>
        )}
      </Card>

      {action && <ReasonModal title={copy[action.kind].title} intro={copy[action.kind].intro(action.card)} confirmLabel={copy[action.kind].confirm} danger={copy[action.kind].danger}
        onClose={() => setAction(null)} onConfirm={(reason) => run(action, reason)} />}
      {bulk && <BulkIssueModal onClose={() => setBulk(false)} onDone={reload} />}
      {secret && <SecretModal title={secret.title} secrets={secret.items} note="Shown only once. Give the activation code to the student; it expires in 72 hours." onClose={() => setSecret(null)} />}
    </div>
  );
}
