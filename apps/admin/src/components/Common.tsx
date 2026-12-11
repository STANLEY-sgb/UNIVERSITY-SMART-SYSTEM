import { Banner, Button, DateField, Field, Modal, RoleHero, RolePill, TextArea, roleSlugFor, toast, type RowAction, type Tone } from '@kiu/ui';
import { Copy, Pencil, Trash2 } from 'lucide-react';
import { createContext, useContext, useState, type ReactNode } from 'react';
import { ApiError } from '../lib/api';
import type { Me } from '../lib/auth';

export const SEVERITY_TONE: Record<string, Tone> = { INFO: 'info', LOW: 'info', MEDIUM: 'warn', HIGH: 'deny', CRITICAL: 'deny' };

/** The signed-in staff member, for components deep in a page (role colours, greeting, permission checks). */
export const MeContext = createContext<Me | null>(null);
export const useMe = () => useContext(MeContext);

/** Every page opens with the role's colour-blocked hero: the page title, the role badge and the page's main actions. */
export function PageHeader({ title, subtitle, children, stats }: { title: string; subtitle?: ReactNode; children?: ReactNode; stats?: ReactNode }) {
  const me = useMe();
  const slug = me ? roleSlugFor(me.roles) : 'brand';
  const today = new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  return (
    <RoleHero compact eyebrow={<><RolePill slug={slug} /><span>{today}</span></>} title={<h1>{title}</h1>} subtitle={subtitle} testId="page-hero">
      {stats}
      {children && <div className="kiu-row kiu-hero-actions">{children}</div>}
    </RoleHero>
  );
}

/** ISO instant to the value of a datetime-local input (local clock), and back. */
export const toLocalInput = (iso: string) => { const d = new Date(iso); return new Date(d.getTime() - d.getTimezoneOffset() * 60_000).toISOString().slice(0, 16); };
export const fromLocalInput = (v: string) => new Date(v).toISOString();

export const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Please try again.');

/** Confirmation that records WHY (audited server-side). The action runs only when a reason of 5+ characters is given. */
export function ReasonModal({ title, intro, confirmLabel, danger, minLength = 5, onClose, onConfirm }: {
  title: string; intro?: ReactNode; confirmLabel: string; danger?: boolean; minLength?: number; onClose: () => void; onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={title} onClose={onClose}>
      <form className="kiu-stack" onSubmit={async (e) => { e.preventDefault(); setBusy(true); setErr(null); try { await onConfirm(reason.trim()); onClose(); } catch (x) { setErr(errText(x)); setBusy(false); } }}>
        {intro && <div>{intro}</div>}
        <TextArea id="reason" label={`Reason (recorded in the audit trail, ${minLength}+ characters)`} value={reason} onChange={(e) => setReason(e.target.value)} />
        {err && <Banner tone="deny">{err}</Banner>}
        <div className="kiu-row">
          <Button type="submit" variant={danger ? 'danger' : undefined} disabled={reason.trim().length < minLength || busy} data-testid="reason-confirm">{busy ? 'Working…' : confirmLabel}</Button>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Modal>
  );
}

/** One-time secret display (activation code, reader secret). Never persisted by the console. */
export function SecretModal({ title, secrets, note, onClose }: { title: string; secrets: { label: string; value: string }[]; note: string; onClose: () => void }) {
  const [copied, setCopied] = useState<string | null>(null);
  return (
    <Modal title={title} onClose={onClose}>
      <Banner tone="warn">{note}</Banner>
      {secrets.map((s) => (
        <div key={s.label} className="kiu-stack">
          <strong>{s.label}</strong>
          <div className="kiu-code" data-testid={`secret-${s.label.toLowerCase().replace(/\W+/g, '-')}`}>{s.value}</div>
          <Button variant="secondary" onClick={async () => { await navigator.clipboard?.writeText(s.value).catch(() => undefined); setCopied(s.label); }}><Copy size={16} aria-hidden /> {copied === s.label ? 'Copied' : `Copy ${s.label.toLowerCase()}`}</Button>
        </div>
      ))}
      <Button onClick={onClose} data-testid="secret-done">I have saved it</Button>
    </Modal>
  );
}

export interface EditField {
  key: string; label: string; type?: 'text' | 'email' | 'number' | 'select' | 'time' | 'date' | 'datetime-local';
  options?: { value: string; label: string }[]; hint?: string; required?: boolean;
}

/**
 * Pre-filled edit dialog: correct a mistake and re-save. Only changed fields are sent, always with an audited reason;
 * a toast confirms the save.
 */
export function EditModal({ title, intro, fields, initial, onClose, onSave, saveLabel = 'Save changes' }: {
  title: string; intro?: ReactNode; fields: EditField[]; initial: Record<string, string>; saveLabel?: string;
  onClose: () => void; onSave: (changed: Record<string, string>, reason: string) => Promise<void>;
}) {
  const [values, setValues] = useState(initial);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const changed = Object.fromEntries(Object.entries(values).filter(([k, v]) => v !== initial[k]));
  const missing = fields.some((f) => f.required && !String(values[f.key] ?? '').trim());
  return (
    <Modal title={title} onClose={onClose}>
      <form className="kiu-stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { await onSave(changed, reason.trim()); toast('Changes saved successfully'); onClose(); } catch (x) { setErr(errText(x)); setBusy(false); }
      }}>
        {intro && <div>{intro}</div>}
        {fields.map((f) => f.type === 'date' || f.type === 'datetime-local' ? (
          <DateField key={f.key} id={`edit-${f.key}`} label={f.label} hint={f.hint} withTime={f.type === 'datetime-local'} value={values[f.key] ?? ''} onChange={(v) => setValues((cur) => ({ ...cur, [f.key]: v }))} />
        ) : f.type === 'select' ? (
          <div key={f.key} className="kiu-field">
            <label htmlFor={`edit-${f.key}`}>{f.label}</label>
            <select id={`edit-${f.key}`} className="kiu-input" value={values[f.key] ?? ''} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })}>
              {(f.options ?? []).map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
            </select>
            {f.hint && <span className="kiu-hint">{f.hint}</span>}
          </div>
        ) : (
          <Field key={f.key} id={`edit-${f.key}`} label={f.label} type={f.type ?? 'text'} hint={f.hint} value={values[f.key] ?? ''}
            inputMode={f.type === 'number' ? 'numeric' : undefined} onChange={(e) => setValues({ ...values, [f.key]: e.target.value })} />
        ))}
        <TextArea id="edit-reason" label="Reason for the change (recorded in the audit trail, 5+ characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
        {err && <Banner tone="deny">{err}</Banner>}
        <div className="kiu-row">
          <Button type="submit" disabled={busy || missing || Object.keys(changed).length === 0 || reason.trim().length < 5} data-testid="edit-save">{busy ? 'Saving…' : saveLabel}</Button>
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Permanent delete behind a confirmation. The server refuses while anything still links to the record and says what
 * to do instead (deactivate, suspend, rename); that answer is shown here, with the safer action offered when given.
 */
export function DeleteModal({ what, name, saferLabel, onSafer, onClose, onConfirm }: {
  what: string; name: string; saferLabel?: string; onSafer?: () => void; onClose: () => void; onConfirm: (reason: string) => Promise<void>;
}) {
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <Modal title={`Delete ${what}`} onClose={onClose}>
      <form className="kiu-stack" onSubmit={async (e) => {
        e.preventDefault(); setBusy(true); setErr(null);
        try { await onConfirm(reason.trim()); toast(`${name} deleted`); onClose(); } catch (x) { setErr(errText(x)); setBusy(false); }
      }}>
        <Banner tone="warn"><strong>This cannot be undone.</strong> {name} will be removed permanently. Only records created by mistake, with nothing linked to them, can be deleted; the audit trail keeps a copy.</Banner>
        <TextArea id="delete-reason" label="Reason (recorded in the audit trail, 5+ characters)" value={reason} onChange={(e) => setReason(e.target.value)} />
        {err && <Banner tone="deny">{err}</Banner>}
        <div className="kiu-row">
          <Button type="submit" variant="danger" disabled={busy || reason.trim().length < 5} data-testid="delete-confirm">{busy ? 'Deleting…' : 'Delete permanently'}</Button>
          {saferLabel && onSafer && <Button variant="secondary" onClick={() => { onClose(); onSafer(); }} data-testid="delete-safer">{saferLabel}</Button>}
          <Button variant="secondary" onClick={onClose}>Cancel</Button>
        </div>
      </form>
    </Modal>
  );
}

/** The standard record menu: Edit (also a quick button on wide screens), any extra lifecycle actions, then Delete last. */
export function recordActions({ onEdit, onDelete, extra = [], editLabel = 'Edit details' }: { onEdit?: () => void; onDelete?: () => void; extra?: RowAction[]; editLabel?: string }): RowAction[] {
  return [
    ...(onEdit ? [{ key: 'edit', label: editLabel, icon: <Pencil aria-hidden />, quick: true, onSelect: onEdit }] : []),
    ...extra,
    ...(onDelete ? [{ key: 'delete', label: 'Delete', icon: <Trash2 aria-hidden />, danger: true, onSelect: onDelete }] : []),
  ];
}
