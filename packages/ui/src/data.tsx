import { X } from 'lucide-react';
import { useEffect, useId, useRef, type ReactNode } from 'react';
import { Button } from './components';

export interface Column<T> { key: string; header: ReactNode; render?: (row: T) => ReactNode; className?: string }

/** Table that becomes stacked cards below 640 px (each cell carries its header as data-label). */
export function DataTable<T extends { id?: string }>({ columns, rows, empty, testId, rowKey, onRowClick }: {
  columns: Column<T>[]; rows: T[]; empty?: ReactNode; testId?: string; rowKey?: (r: T, i: number) => string; onRowClick?: (r: T) => void;
}) {
  // the actions column stays pinned to the right edge when a wide table scrolls sideways
  const cls = (c: Column<T>) => c.className ?? (c.key === 'actions' || c.header === 'Actions' ? 'actions' : undefined);
  if (rows.length === 0) return <div className="kiu-empty" data-testid={testId ? `${testId}-empty` : undefined}>{empty ?? 'Nothing to show.'}</div>;
  return (
    <div className="kiu-tablewrap">
      <table className="kiu-table" data-testid={testId}>
        <thead><tr>{columns.map((c) => <th key={c.key} scope="col" className={cls(c)}>{c.header}</th>)}</tr></thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={rowKey ? rowKey(r, i) : (r.id ?? i)} className={onRowClick ? 'clickable' : undefined}
              onClick={onRowClick ? () => onRowClick(r) : undefined}
              onKeyDown={onRowClick ? (e) => { if (e.key === 'Enter') onRowClick(r); } : undefined}
              tabIndex={onRowClick ? 0 : undefined}>
              {columns.map((c) => <td key={c.key} data-label={typeof c.header === 'string' ? c.header : undefined} className={cls(c)}><div className="cell">{c.render ? c.render(r) : String((r as Record<string, unknown>)[c.key] ?? '—')}</div></td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function Pager({ page, totalPages, total, onPage }: { page: number; totalPages: number; total: number; onPage: (p: number) => void }) {
  return (
    <nav className="kiu-pager" aria-label="Pagination">
      <Button variant="secondary" disabled={page <= 1} onClick={() => onPage(page - 1)}>Previous</Button>
      <span className="muted" aria-live="polite">Page {page} of {totalPages} · {total} total</span>
      <Button variant="secondary" disabled={page >= totalPages} onClick={() => onPage(page + 1)}>Next</Button>
    </nav>
  );
}

/** Modal dialog: labelled, Escape closes, focus moves in and returns to the opener, background scroll locked. */
export function Modal({ title, onClose, children, wide }: { title: string; onClose: () => void; children: ReactNode; wide?: boolean }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Parents usually pass a new onClose function on every render. Reading it through a ref keeps the effect below to
  // open/close only; re-running it on each keystroke used to pull the cursor back to the first field.
  const closeRef = useRef(onClose);
  useEffect(() => { closeRef.current = onClose; });
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    ref.current?.querySelector<HTMLElement>('input, textarea, select, button:not([data-close])')?.focus();
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') closeRef.current();
      if (e.key === 'Tab' && ref.current) {
        const f = [...ref.current.querySelectorAll<HTMLElement>('button, input, textarea, select, a[href], [tabindex]:not([tabindex="-1"])')].filter((x) => !x.hasAttribute('disabled'));
        if (f.length === 0) return;
        const first = f[0]!, last = f[f.length - 1]!;
        if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
        else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
      }
    };
    document.addEventListener('keydown', key);
    return () => { document.removeEventListener('keydown', key); document.body.style.overflow = prev; opener?.focus?.(); };
  }, []);
  return (
    <div className="kiu-backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={ref} className="kiu-modal kiu-pop" role="dialog" aria-modal="true" aria-labelledby={titleId} style={wide ? { maxWidth: 820 } : undefined}>
        <div className="kiu-row" style={{ justifyContent: 'space-between', flexWrap: 'nowrap' }}>
          <h2 id={titleId} style={{ margin: 0 }}>{title}</h2>
          <button type="button" className="kiu-iconbtn" aria-label="Close dialog" data-close onClick={onClose}><X size={20} aria-hidden /></button>
        </div>
        <div className="kiu-stack" style={{ marginTop: 12 }}>{children}</div>
      </div>
    </div>
  );
}

/** Accessible stacked bar chart in plain HTML (bars keep their shape at every width); the values are also given as text for screen readers. */
export function BarChart({ data, label, height = 140 }: { data: { label: string; a: number; b: number }[]; label: string; height?: number }) {
  const max = Math.max(1, ...data.map((d) => d.a + d.b));
  const every = Math.ceil(data.length / 12); // at most ~12 axis labels
  const summary = data.filter((d) => d.a + d.b > 0).map((d) => `${d.label}: ${d.a} granted, ${d.b} denied`).join('; ') || 'No data';
  return (
    <figure className="kiu-chart" style={{ margin: 0 }}>
      <div role="img" aria-label={`${label}. ${summary}`}>
        <div className="kiu-chart-plot" style={{ height }}>
          {data.map((d) => (
            <div key={d.label} className="kiu-chart-col" title={`${d.label}: ${d.a} granted, ${d.b} denied`}>
              <div className="kiu-chart-bar" style={{ height: `${((d.a + d.b) / max) * 100}%` }}>
                {d.b > 0 && <span className="deny" style={{ flexGrow: d.b }} />}
                {d.a > 0 && <span className="grant" style={{ flexGrow: d.a }} />}
              </div>
            </div>
          ))}
        </div>
        <div className="kiu-chart-axis" aria-hidden>{data.map((d, k) => <span key={d.label}>{k % every === 0 ? d.label : ''}</span>)}</div>
      </div>
      <figcaption className="kiu-chart-legend"><span><i className="grant" />Granted</span><span><i className="deny" />Denied</span><span>Tallest bar: {max}</span></figcaption>
    </figure>
  );
}
