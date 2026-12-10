import { Check, MoreVertical, Palette, X } from 'lucide-react';
import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import logoUrl from './assets/kiu-logo.png';
import { COLOR_MODES, ROLE_THEMES, STATUS, roleTheme, type ColorModeId } from './theme-data';

export * from './theme-data';

/** The system logo (round, transparent). Exported for pages that place it themselves. */
export const KIU_LOGO_URL = logoUrl;

const MODE_KEY = 'kiu-color-mode';
const MODE_EVENT = 'kiu:color-mode';

// ───────────────────────── CSS generation ─────────────────────────

/** Turns theme-data.ts into `[data-color-mode]` / `[data-role]` custom-property rules (one stylesheet, injected once). */
export function buildThemeCss(): string {
  const modeVars = (id: ColorModeId) => {
    const m = COLOR_MODES.find((x) => x.id === id)!;
    const s = m.dark ? STATUS.dark : STATUS.light;
    return [
      `color-scheme:${m.dark ? 'dark' : 'light'}`,
      `--canvas:${m.canvas}`, `--surface:${m.surface}`, `--muted:${m.muted}`, `--text:${m.text}`, `--ink:${m.text}`, `--text-2:${m.text2}`,
      `--line:${m.line}`, `--line-strong:${m.lineStrong}`,
      `--grant:${s.grant}`, `--grant-bg:${s.grantBg}`, `--grant-ink:${s.grantInk}`, `--grant-line:${s.grantLine}`,
      `--deny:${s.deny}`, `--deny-bg:${s.denyBg}`, `--deny-ink:${s.denyInk}`, `--deny-line:${s.denyLine}`,
      `--warn:${s.warn}`, `--warn-bg:${s.warnBg}`, `--warn-ink:${s.warnInk}`, `--warn-line:${s.warnLine}`,
      `--info:${s.info}`, `--info-bg:${s.infoBg}`, `--info-ink:${s.infoInk}`, `--info-line:${s.infoLine}`,
      `--danger:${s.danger}`, `--btn:${s.btn}`, `--btn-hover:${s.btnHover}`, `--on-btn:${s.onBtn}`,
      `--code:${s.code}`, `--on-code:${s.onCode}`, `--code-line:${s.codeLine}`,
      `--shadow-rgb:${m.dark ? '0,0,0' : '28,27,24'}`, `--shadow-k:${m.dark ? '.55' : '1'}`, `--overlay:${m.dark ? 'rgba(0,0,0,.66)' : 'rgba(28,27,24,.48)'}`,
    ].join(';');
  };
  const roleVars = (slug: string) => {
    const r = roleTheme(slug);
    return [
      `--role-primary:${r.primary}`, `--role-secondary:${r.secondary}`, `--role-accent:${r.accent}`,
      `--role-hero-from:${r.heroFrom}`, `--role-hero-to:${r.heroTo}`, `--role-on-hero:${r.onHero}`,
      `--role-ink-light:${r.inkLight}`, `--role-ink-dark:${r.inkDark}`, `--role-tint-rgb:${r.tint.join(',')}`,
    ].join(';');
  };
  const dark = COLOR_MODES.filter((m) => m.dark).map((m) => `[data-color-mode="${m.id}"]`);
  return [
    `:root{${modeVars('cream')};${roleVars('brand')}}`,
    ...COLOR_MODES.map((m) => `[data-color-mode="${m.id}"]{${modeVars(m.id)}}`),
    ...ROLE_THEMES.map((r) => `[data-role="${r.slug}"]{${roleVars(r.slug)}}`),
    // derived per element, so a nested [data-role] (the role previewer) recomputes with its own colours
    `:root,[data-role],[data-color-mode]{--accent:var(--role-ink-light);--primary:var(--accent);--role-gradient:linear-gradient(125deg,var(--role-hero-from) 0%,var(--role-hero-to) 100%);--role-tint:rgba(var(--role-tint-rgb),.10);--role-tint-strong:rgba(var(--role-tint-rgb),.16);--primary-soft:var(--role-tint)}`,
    `${dark.join(',')},${dark.map((d) => `${d} [data-role]`).join(',')}{--accent:var(--role-ink-dark)}`,
  ].join('\n');
}

let injected = false;
function ensureThemeStyles() {
  if (injected || typeof document === 'undefined') return;
  injected = true;
  const el = document.createElement('style');
  el.id = 'kiu-themes';
  el.textContent = buildThemeCss();
  document.head.appendChild(el);
}

// ───────────────────────── colour mode ─────────────────────────

const isMode = (v: unknown): v is ColorModeId => COLOR_MODES.some((m) => m.id === v);
export function savedColorMode(): ColorModeId {
  try { const v = localStorage.getItem(MODE_KEY); return isMode(v) ? v : 'cream'; } catch { return 'cream'; }
}
function applyColorMode(mode: ColorModeId) {
  document.documentElement.dataset.colorMode = mode;
}

/** Call once before the first render: injects the theme rules and applies the saved (or default cream) mode. */
export function initTheme() {
  ensureThemeStyles();
  applyColorMode(savedColorMode());
  if (!document.documentElement.dataset.role) document.documentElement.dataset.role = 'brand';
  // another tab (or another KIU app on this domain) changed the mode
  window.addEventListener('storage', (e) => { if (e.key === MODE_KEY) { const m = savedColorMode(); applyColorMode(m); window.dispatchEvent(new CustomEvent(MODE_EVENT, { detail: m })); } });
}

export function useColorMode(): [ColorModeId, (m: ColorModeId) => void] {
  const [mode, setMode] = useState<ColorModeId>(() => (typeof document !== 'undefined' && isMode(document.documentElement.dataset.colorMode) ? document.documentElement.dataset.colorMode as ColorModeId : savedColorMode()));
  useEffect(() => {
    const on = (e: Event) => setMode((e as CustomEvent<ColorModeId>).detail);
    window.addEventListener(MODE_EVENT, on);
    return () => window.removeEventListener(MODE_EVENT, on);
  }, []);
  const set = useCallback((m: ColorModeId) => {
    try { localStorage.setItem(MODE_KEY, m); } catch { /* private mode: still applies for this visit */ }
    applyColorMode(m);
    window.dispatchEvent(new CustomEvent(MODE_EVENT, { detail: m }));
  }, []);
  return [mode, set];
}

// ───────────────────────── role identity ─────────────────────────

/** Binds the page's role colours (data-role on <html>). `null` = the system brand; `undefined` leaves them alone. */
export function useRoleTheme(slug: string | null | undefined) {
  useEffect(() => {
    if (slug === undefined) return;
    const root = document.documentElement;
    root.dataset.role = slug ?? 'brand';
    const meta = document.querySelector('meta[name="theme-color"]');
    meta?.setAttribute('content', roleTheme(slug ?? 'brand').heroFrom);
  }, [slug]);
}

// ───────────────────────── components ─────────────────────────

/** The KIU Smart Card System logo with an optional wordmark. */
export function BrandLogo({ size = 40, title = 'KIU Smart Card System', subtitle, wordmark = true, className }: { size?: number; title?: string; subtitle?: ReactNode; wordmark?: boolean; className?: string }) {
  return (
    <span className={`kiu-brand${className ? ` ${className}` : ''}`}>
      <img src={logoUrl} width={size} height={size} alt={wordmark ? '' : title} className="kiu-brand-logo" decoding="async" />
      {wordmark && (
        <span className="kiu-brand-text">
          <strong>{title}</strong>
          {subtitle && <span>{subtitle}</span>}
        </span>
      )}
    </span>
  );
}

/** Picks one of the five eye-comfort modes; remembered on this device and shared by every KIU app on the domain. */
export function ColorModeSwitcher({ compact = false, align = 'right' }: { compact?: boolean; align?: 'left' | 'right' }) {
  const [mode, setMode] = useColorMode();
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', esc);
    box.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', esc); };
  }, [open]);
  const current = COLOR_MODES.find((m) => m.id === mode)!;
  return (
    <div className="kiu-modes" ref={box} data-align={align}>
      <button type="button" className="kiu-iconbtn kiu-modes-btn" aria-haspopup="true" aria-expanded={open} aria-controls={id} onClick={() => setOpen((o) => !o)} data-testid="color-mode-btn" title="Colour mode">
        <Palette size={18} aria-hidden />{!compact && <span className="kiu-hide-sm">{current.label}</span>}
        <span className="sr-only">Colour mode: {current.label}. Change</span>
      </button>
      {open && (
        <div className="kiu-modes-pop kiu-pop" id={id}>
          <p className="kiu-modes-title">Eye-comfort colour mode</p>
          <div role="radiogroup" aria-label="Colour mode">
            {COLOR_MODES.map((m) => (
              <button key={m.id} type="button" role="radio" aria-checked={m.id === mode} data-testid={`color-mode-${m.id}`} onClick={() => { setMode(m.id); setOpen(false); }}>
                <span className="kiu-swatch" aria-hidden style={{ background: m.canvas, borderColor: m.lineStrong }}><i style={{ background: m.surface }} /><b style={{ background: m.text }} /></span>
                <span className="kiu-modes-label"><strong>{m.label}</strong><span>{m.hint}</span></span>
                {m.id === mode && <Check size={16} aria-hidden />}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

export function RolePill({ slug, children }: { slug: string; children?: ReactNode }) {
  return <span className="kiu-rolepill" data-role={slug}><i aria-hidden />{children ?? roleTheme(slug).name}</span>;
}

/** Colour-blocked banner in the role's signature gradient, with a scalloped edge into the page. */
export function RoleHero({ eyebrow, title, subtitle, slug, compact, children, testId }: { eyebrow?: ReactNode; title: ReactNode; subtitle?: ReactNode; slug?: string; compact?: boolean; children?: ReactNode; testId?: string }) {
  return (
    <section className={`kiu-hero${compact ? ' compact' : ''}`} data-role={slug} data-testid={testId}>
      <img src={logoUrl} alt="" aria-hidden className="kiu-hero-mark" decoding="async" />
      <div className="kiu-hero-body">
        {eyebrow && <div className="kiu-hero-eyebrow">{eyebrow}</div>}
        <div className="kiu-hero-title">{title}</div>
        {subtitle && <p className="kiu-hero-sub">{subtitle}</p>}
        {children && <div className="kiu-hero-kpis">{children}</div>}
      </div>
    </section>
  );
}

/** A floating KPI pill for the hero banner. */
export function HeroStat({ label, value }: { label: string; value: ReactNode }) {
  return <div className="kiu-hero-stat"><span>{label}</span><strong>{value}</strong></div>;
}

/** Super Administrator tool: shows every role's identity, under the current colour mode. */
export function RoleThemePreviewer() {
  return (
    <div className="kiu-grid cols-3" data-testid="role-previewer">
      {ROLE_THEMES.filter((r) => r.slug !== 'brand').map((r) => (
        <div key={r.slug} data-role={r.slug} className="kiu-preview">
          <div className="kiu-preview-hero">
            <span className="kiu-preview-name">{r.name}</span>
            <span className="kiu-preview-scope">{r.scope}</span>
          </div>
          <div className="kiu-preview-body">
            <div className="kiu-row" style={{ gap: 6 }}>
              {[r.primary, r.secondary, r.accent].map((c, i) => <span key={i} className="kiu-dot" style={{ background: c }} title={c} aria-hidden />)}
              <span className="muted" style={{ fontSize: '.8rem' }}>{r.palette}</span>
            </div>
            <div className="kiu-row" style={{ gap: 8 }}>
              <span className="kiu-preview-nav" aria-hidden>Active page</span>
              <RolePill slug={r.slug}>/?role={r.slug}</RolePill>
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}

// ───────────────────────── row actions ─────────────────────────

export interface RowAction {
  key: string; label: string; icon?: ReactNode; onSelect: () => void;
  danger?: boolean; quick?: boolean; disabled?: boolean; hint?: string;
}

/**
 * Per-record actions: quick buttons on wide screens plus a ⋮ menu that becomes a thumb-reachable bottom sheet on
 * phones. Only actions the caller passes are shown, so callers filter by the signed-in person's permissions.
 */
export function RowActions({ actions, label = 'Actions', testId }: { actions: RowAction[]; label?: string; testId?: string }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const btn = useRef<HTMLButtonElement>(null);
  const id = useId();
  const close = useCallback(() => { setOpen(false); btn.current?.focus(); }, []);
  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
        const items = [...(box.current?.querySelectorAll<HTMLButtonElement>('[role="menuitem"]:not(:disabled)') ?? [])];
        const at = items.indexOf(document.activeElement as HTMLButtonElement);
        items[(at + (e.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length]?.focus();
        e.preventDefault();
      }
    };
    document.addEventListener('mousedown', away);
    document.addEventListener('keydown', key);
    box.current?.querySelector<HTMLButtonElement>('[role="menuitem"]:not(:disabled)')?.focus();
    return () => { document.removeEventListener('mousedown', away); document.removeEventListener('keydown', key); };
  }, [open, close]);
  if (!actions.length) return null;
  const quick = actions.filter((a) => a.quick);
  return (
    // clicks here must not also open the row (clickable DataTable rows)
    <div className="kiu-actions" ref={box} data-testid={testId} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      {quick.map((a) => (
        <button key={a.key} type="button" className={`kiu-qa kiu-hide-sm${a.danger ? ' danger' : ''}`} onClick={a.onSelect} disabled={a.disabled} title={a.hint ?? a.label} data-testid={`action-${a.key}`}>
          {a.icon}<span>{a.label}</span>
        </button>
      ))}
      <button ref={btn} type="button" className="kiu-iconbtn kiu-actions-btn" aria-haspopup="menu" aria-expanded={open} aria-controls={id} aria-label={label} onClick={() => setOpen((o) => !o)} data-testid="row-actions">
        <MoreVertical size={18} aria-hidden />
      </button>
      {open && (
        <>
          <div className="kiu-sheet-backdrop" aria-hidden onClick={() => setOpen(false)} />
          <div className="kiu-menu kiu-pop" role="menu" id={id} aria-label={label}>
            <div className="kiu-menu-head"><strong>{label}</strong><button type="button" className="kiu-iconbtn" aria-label="Close" onClick={close}><X size={18} aria-hidden /></button></div>
            {actions.map((a) => (
              <button key={a.key} type="button" role="menuitem" className={a.danger ? 'danger' : undefined} disabled={a.disabled} title={a.hint} data-testid={`menu-${a.key}`} onClick={() => { setOpen(false); a.onSelect(); }}>
                {a.icon}<span>{a.label}</span>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

// ───────────────────────── toasts ─────────────────────────

const TOAST_EVENT = 'kiu:toast';
/** Short confirmation ("Changes saved successfully") shown by <Toaster />, announced to screen readers. */
export function toast(message: string, tone: 'grant' | 'deny' | 'info' = 'grant') {
  window.dispatchEvent(new CustomEvent(TOAST_EVENT, { detail: { message, tone } }));
}
export function Toaster() {
  const [items, setItems] = useState<{ id: number; message: string; tone: string }[]>([]);
  useEffect(() => {
    let n = 0;
    const on = (e: Event) => {
      const { message, tone } = (e as CustomEvent<{ message: string; tone: string }>).detail;
      const id = ++n;
      setItems((x) => [...x.slice(-2), { id, message, tone }]);
      setTimeout(() => setItems((x) => x.filter((i) => i.id !== id)), 4200);
    };
    window.addEventListener(TOAST_EVENT, on);
    return () => window.removeEventListener(TOAST_EVENT, on);
  }, []);
  return (
    <div className="kiu-toasts" role="status" aria-live="polite">
      {items.map((i) => <div key={i.id} className={`kiu-toast kiu-pop ${i.tone}`} data-testid="toast"><Check size={16} aria-hidden />{i.message}</div>)}
    </div>
  );
}
