import { Banner, Button, Modal, toast } from '@kiu/ui';
import { Bell, Check } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { api } from '../lib/api';
import { fmt, useApi, type Paged } from '../lib/hooks';
import { errText } from './Common';

/** Registration numbers pasted from anywhere (one per line, or separated by commas, spaces or semicolons). */
export const parseRegNos = (text: string) => [...new Set(text.split(/[\s,;]+/).map((s) => s.trim().toUpperCase()).filter(Boolean))];

export interface Slice { remaining: number; nextCursor: string | null; skipped: { regNo: string; reason: string }[] }

/**
 * Runs a bulk endpoint slice by slice (the server bounds each call so any number of students fits its time limit),
 * reporting progress and stopping cleanly when asked. Returns every slice's result.
 */
export function useBatch<S extends Slice>() {
  const [running, setRunning] = useState(false);
  const [done, setDone] = useState(0);
  const [left, setLeft] = useState<number | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const stop = useRef(false);
  const run = async (path: string, body: Record<string, unknown>, count: (s: S) => number): Promise<S[]> => {
    setRunning(true); setErr(null); setDone(0); setLeft(null); stop.current = false;
    const out: S[] = [];
    let cursor: string | null | undefined;
    try {
      do {
        const s = await api<S>('POST', path, { ...body, ...(cursor ? { cursor } : {}) });
        out.push(s);
        setDone((d) => d + count(s) + s.skipped.length);
        setLeft(s.remaining);
        cursor = s.nextCursor;
      } while (cursor && !stop.current);
    } catch (x) { setErr(errText(x)); }
    setRunning(false);
    return out;
  };
  return { run, running, done, left, err, cancel: () => { stop.current = true; } };
}

export function BatchProgress({ running, done, left, onCancel }: { running: boolean; done: number; left: number | null; onCancel: () => void }) {
  const total = left === null ? null : done + left;
  const pct = total ? Math.round((done / total) * 100) : 0;
  if (!running && done === 0) return null;
  return (
    <div className="kiu-stack" aria-live="polite" data-testid="batch-progress">
      <div className="kiu-progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct}><span style={{ width: `${running && total === null ? 5 : pct}%` }} /></div>
      <div className="kiu-row" style={{ justifyContent: 'space-between' }}>
        <span className="muted">{done.toLocaleString()} processed{left !== null ? ` · ${left.toLocaleString()} to go` : ''}</span>
        {running && <Button variant="secondary" onClick={onCancel}>Stop after this group</Button>}
      </div>
    </div>
  );
}

/** Lets the officer save the one-time results (e.g. activation codes) as a spreadsheet-friendly CSV file. */
export function downloadCsv(name: string, header: string[], rows: string[][]) {
  const cell = (v: string) => (/[",\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);
  const text = [header, ...rows].map((r) => r.map(cell).join(',')).join('\r\n') + '\r\n';
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: name });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

interface Task { id: string; kind: 'CARD_HANDOVER' | 'CARD_NEEDED' | 'REGISTRATION_PENDING'; title: string; body: string; createdAt: string; student: { regNo: string; fullName: string } | null }
const GO: Record<Task['kind'], { label: string; href: (t: Task) => string }> = {
  CARD_HANDOVER: { label: 'Open card', href: (t) => `#/cards?q=${encodeURIComponent(t.student?.regNo ?? '')}` },
  CARD_NEEDED: { label: 'Issue card', href: (t) => `#/cards?issue=${encodeURIComponent(t.student?.regNo ?? '')}` },
  REGISTRATION_PENDING: { label: 'Open student', href: (t) => `#/students?q=${encodeURIComponent(t.student?.regNo ?? '')}` },
};

/**
 * The staff inbox bell. Lists work automation raised for this person's office (card hand-overs, registrations to
 * confirm, ...). A task disappears for everyone the moment its action is done anywhere, or when it is marked done here.
 */
export function TasksBell() {
  const [open, setOpen] = useState(false);
  const { data, reload } = useApi<Paged<Task>>('/tasks?pageSize=50', { pollMs: 60_000 });
  const count = data?.meta.total ?? 0;
  useEffect(() => { if (!open) reload(); }, [open, reload]);
  const done = async (t: Task) => {
    try { await api('POST', `/tasks/${t.id}/done`, { note: 'Marked done from the inbox' }); toast(`Done: ${t.title}`); reload(); }
    catch (x) { toast(errText(x), 'deny'); }
  };
  return (
    <>
      <button type="button" className="kiu-iconbtn kiu-bell" aria-label={count ? `${count} tasks waiting` : 'No tasks waiting'} onClick={() => setOpen(true)} data-testid="tasks-bell">
        <Bell size={18} aria-hidden />{count > 0 && <span className="kiu-bell-count" data-testid="tasks-count">{count > 99 ? '99+' : count}</span>}
      </button>
      {open && (
        <Modal title="Tasks for your office" onClose={() => setOpen(false)} wide>
          {count === 0 ? <Banner tone="grant">Nothing waiting. New work appears here as students are cleared.</Banner> : (
            <ul className="kiu-tasks" data-testid="tasks-list">
              {data!.data.map((t) => (
                <li key={t.id} data-testid={`task-${t.kind}`}>
                  <div style={{ minWidth: 0 }}>
                    <strong>{t.title}</strong>
                    <div className="muted">{t.body}</div>
                    <small className="muted">{fmt(t.createdAt)}</small>
                  </div>
                  <div className="kiu-row" style={{ flexWrap: 'nowrap' }}>
                    <a className="kiu-btn secondary" href={GO[t.kind].href(t)} onClick={() => setOpen(false)}>{GO[t.kind].label}</a>
                    <Button variant="secondary" aria-label={`Mark done: ${t.title}`} onClick={() => void done(t)}><Check size={16} aria-hidden /></Button>
                  </div>
                </li>
              ))}
              {count > data!.data.length && <li className="muted">and {count - data!.data.length} more…</li>}
            </ul>
          )}
        </Modal>
      )}
    </>
  );
}
