import { AssistantPanel, Banner, Button, OfflineBar, Skeleton, type AssistantIntro, type AssistantReply, type AssistantTurn } from '@kiu/ui';
import { Activity, Bell, CreditCard, GraduationCap, LogOut, Menu, Radio, ScrollText, ShieldCheck, Users as UsersIcon, X, ClipboardList, Wallet, BookOpen, Building2, Utensils, CalendarDays, Upload, BarChart3, FileCheck2, ScanFace, Settings as SettingsIcon, ShieldAlert, Landmark } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, offline } from './lib/api';
import { can, type Me } from './lib/auth';
import { ROUTE_META } from './lib/nav';
import { Cards } from './pages/Cards';
import { Login } from './pages/Login';
import { Overview } from './pages/Overview';
import { Readers } from './pages/Readers';
import { Alerts, Audit, Logs, Users } from './pages/Records';
import { Rules } from './pages/Rules';
import { Students } from './pages/Students';
import { Academic, Hostels, Meals, Timetable } from './pages/Campus';
import { Imports } from './pages/Imports';
import { Reports } from './pages/Reports';
import { Exams } from './pages/Exams';
import { Biometrics } from './pages/Biometrics';
import { Settings } from './pages/Settings';
import { Overrides } from './pages/Overrides';
import { Finance, Library } from './pages/University';

const ICONS: Record<string, ReactNode> = {
  '/': <Activity size={18} aria-hidden />, '/academic': <Landmark size={18} aria-hidden />, '/students': <GraduationCap size={18} aria-hidden />, '/cards': <CreditCard size={18} aria-hidden />,
  '/readers': <Radio size={18} aria-hidden />, '/rules': <ClipboardList size={18} aria-hidden />, '/finance': <Wallet size={18} aria-hidden />, '/library': <BookOpen size={18} aria-hidden />,
  '/hostels': <Building2 size={18} aria-hidden />, '/meals': <Utensils size={18} aria-hidden />, '/timetable': <CalendarDays size={18} aria-hidden />,
  '/imports': <Upload size={18} aria-hidden />, '/reports': <BarChart3 size={18} aria-hidden />, '/exams': <FileCheck2 size={18} aria-hidden />, '/face': <ScanFace size={18} aria-hidden />, '/settings': <SettingsIcon size={18} aria-hidden />, '/overrides': <ShieldAlert size={18} aria-hidden />,
  '/logs': <ScrollText size={18} aria-hidden />,
  '/alerts': <Bell size={18} aria-hidden />, '/audit': <ShieldCheck size={18} aria-hidden />, '/users': <UsersIcon size={18} aria-hidden />,
};
const PAGES: Record<string, (me: Me) => ReactNode> = {
  '/': () => <Overview />, '/academic': (me) => <Academic me={me} />, '/students': (me) => <Students me={me} />, '/cards': (me) => <Cards me={me} />, '/readers': (me) => <Readers me={me} />,
  '/rules': (me) => <Rules me={me} />, '/finance': (me) => <Finance me={me} />, '/library': (me) => <Library me={me} />, '/hostels': (me) => <Hostels me={me} />, '/meals': (me) => <Meals me={me} />, '/timetable': (me) => <Timetable me={me} />, '/imports': (me) => <Imports me={me} />, '/reports': (me) => <Reports me={me} />, '/exams': (me) => <Exams me={me} />, '/face': (me) => <Biometrics me={me} />, '/settings': () => <Settings />, '/overrides': (me) => <Overrides me={me} />, '/logs': () => <Logs />, '/alerts': (me) => <Alerts me={me} />, '/audit': () => <Audit />, '/users': (me) => <Users me={me} />,
};
const ROUTES = ROUTE_META.map((m) => ({ ...m, icon: ICONS[m.path], render: PAGES[m.path]! }));

const assistantIntro = () => api<AssistantIntro>('GET', '/assistant/intro');
const assistantSend = (messages: AssistantTurn[]) => api<AssistantReply>('POST', '/assistant/chat', { messages });

const hash = () => location.hash.slice(1) || '/';

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [path, setPath] = useState(hash());
  const [menu, setMenu] = useState(false);

  // offline, /auth/me comes from this device's saved copy, so a signed-in officer keeps working
  const load = useCallback(async () => { try { const m = await api<Me>('GET', '/auth/me'); offline.setOwner(m.id); setMe(m); } catch { setMe(null); } }, []);
  useEffect(() => { void load(); }, [load]);
  useEffect(() => {
    const on = () => { setPath(hash()); setMenu(false); };
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  if (me === undefined) return <main className="kiu-page"><Skeleton h={120} /></main>;
  if (me === null || me.userType !== 'STAFF') return <Login onDone={() => void load()} />;

  const allowed = ROUTES.filter((r) => can(me, ...r.perms));
  const fallback = allowed[0];
  // the home address opens the first page the role may use (a card officer has no Overview)
  const current = allowed.find((r) => r.path === path) ?? (path === '/' ? fallback : undefined) ?? null;

  return (
    <div className="kiu-shell">
      <aside className="kiu-side" data-open={menu} aria-label="Sidebar">
        <div className="kiu-row" style={{ justifyContent: 'space-between', padding: '6px 12px 14px' }}>
          <div className="kiu-row" style={{ gap: 10, flexWrap: 'nowrap' }}>
            <span aria-hidden style={{ display: 'grid', placeItems: 'center', width: 36, height: 36, borderRadius: 9, background: 'var(--gold)', color: 'var(--ink)', fontWeight: 700, fontSize: '.85rem' }}>KIU</span>
            <span style={{ display: 'grid', lineHeight: 1.2 }}><strong style={{ fontSize: '1rem' }}>KIU Admin</strong><span style={{ fontSize: '.75rem', color: '#9FB0D0' }}>Smart Card Console</span></span>
          </div>
          <button type="button" className="kiu-iconbtn kiu-menu-btn" aria-label="Close menu" onClick={() => setMenu(false)}><X size={20} aria-hidden /></button>
        </div>
        <nav aria-label="Primary">
          {allowed.map((r) => <a key={r.path} href={`#${r.path}`} aria-current={current?.path === r.path ? 'page' : undefined}>{r.icon}{r.label}</a>)}
        </nav>
      </aside>
      <div>
        <header className="kiu-top">
          <button type="button" className="kiu-iconbtn kiu-menu-btn" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)} data-testid="menu-btn"><Menu size={20} aria-hidden /></button>
          <div data-testid="whoami" className="kiu-row" style={{ marginLeft: 'auto', gap: 10, flexWrap: 'nowrap', minWidth: 0 }}>
            <span aria-hidden style={{ display: 'grid', placeItems: 'center', width: 36, height: 36, flex: 'none', borderRadius: '50%', background: 'var(--aqua)', color: 'var(--primary)', fontWeight: 700, fontSize: '.85rem' }}>{me.displayName.split(/s+/).map((w) => w[0]).slice(0, 2).join('').toUpperCase()}</span>
            <span className="kiu-hide-sm" style={{ display: 'grid', lineHeight: 1.25, minWidth: 0 }}>
              <strong style={{ fontSize: '.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{me.displayName}</strong>
              <span className="muted" style={{ fontSize: '.76rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{me.roles.map((r) => r.replace(/_/g, ' ').toLowerCase().replace(/w/g, (c) => c.toUpperCase())).join(', ')}</span>
            </span>
          </div>
          <Button variant="secondary" aria-label="Sign out" data-testid="signout" onClick={async () => { await api('POST', '/auth/logout', {}).catch(() => undefined); await offline.forget(); setMe(null); }}><LogOut size={16} aria-hidden /><span className="kiu-hide-sm">Sign out</span></Button>
        </header>
        <main className="kiu-main" id="main">
          <OfflineBar onSync={() => void offline.syncNow()} onDismiss={(id) => void offline.dismiss(id)} />
          {current ? current.render(me)
            : fallback ? <Banner tone="warn">You do not have access to that page. <a href={`#${fallback.path}`}>Go to {fallback.label}</a>.</Banner>
            : <Banner tone="warn">Your account has no console permissions yet. Ask an administrator.</Banner>}
        </main>
      </div>
      <AssistantPanel key={me.id} intro={assistantIntro} send={assistantSend} />
      {menu && <div className="kiu-backdrop" style={{ zIndex: 30 }} aria-hidden onClick={() => setMenu(false)} />}
    </div>
  );
}
