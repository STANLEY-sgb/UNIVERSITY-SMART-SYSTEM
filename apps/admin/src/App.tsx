import { AssistantPanel, Banner, BrandLogo, Toaster, Button, ColorModeSwitcher, OfflineBar, UpdateNotice, RolePill, Skeleton, roleSlugFor, roleTheme, useRoleTheme, type AssistantIntro, type AssistantReply, type AssistantTurn } from '@kiu/ui';
import { Activity, Bell, CreditCard, GraduationCap, LogOut, Menu, Radio, ScrollText, ShieldCheck, Users as UsersIcon, X, ClipboardList, Wallet, BookOpen, Building2, Utensils, CalendarDays, Upload, BarChart3, FileCheck2, ScanFace, Settings as SettingsIcon, ShieldAlert, Landmark, LayoutGrid } from 'lucide-react';
import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { api, offline } from './lib/api';
import { can, type Me } from './lib/auth';
import { ROUTE_META } from './lib/nav';
import { MeContext } from './components/Common';
import { TasksBell } from './components/Batch';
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

const hash = () => location.hash.slice(1).split('?')[0] || '/';
/** Roles that work on handheld devices at doors and desks get a bottom quick bar on phones and tablets. */
const FIELD_ROLES = ['SECURITY_OFFICER', 'CAFETERIA_OPERATOR', 'INVIGILATOR', 'BIOMETRIC_OFFICER', 'HOSTEL_WARDEN'];
const OFFICE_ROLES = ['SUPER_ADMIN', 'ICT_ADMIN', 'REGISTRY_OFFICER', 'FINANCE_OFFICER', 'CARD_OFFICER', 'MANAGEMENT', 'LIBRARIAN'];
const initials = (name: string) => name.split(/\s+/).filter(Boolean).map((w) => w[0]).slice(0, 2).join('').toUpperCase();
const roleName = (code: string) => code.replace(/_/g, ' ').toLowerCase().replace(/\b\w/g, (c) => c.toUpperCase());

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [path, setPath] = useState(hash());
  const [menu, setMenu] = useState(false);

  // offline, /auth/me comes from this device's saved copy, so a signed-in officer keeps working
  const load = useCallback(async () => { try { const m = await api<Me>('GET', '/auth/me'); offline.setOwner(m.id); setMe(m); } catch { setMe(null); } }, []);
  useEffect(() => { void load(); }, [load]);
  const staff = me && me.userType === 'STAFF' ? me : null;
  // signed in: the person's role colours; signed out: the sign-in page picks its own portal colours
  useRoleTheme(staff ? roleSlugFor(staff.roles) : undefined);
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

  const slug = roleSlugFor(me.roles);
  const field = me.roles.some((r) => FIELD_ROLES.includes(r)) && !me.roles.some((r) => OFFICE_ROLES.includes(r));
  const quick = allowed.slice(0, 4);
  const signOut = async () => { await api('POST', '/auth/logout', {}).catch(() => undefined); await offline.forget(); setMe(null); };

  return (
    <MeContext.Provider value={me}>
    <div className="kiu-shell">
      <aside className="kiu-side" data-open={menu} aria-label="Sidebar">
        <div className="kiu-side-head">
          <a href="#/" className="kiu-brand" style={{ textDecoration: 'none' }} title="Home"><BrandLogo size={42} subtitle="Staff console" /></a>
          <button type="button" className="kiu-iconbtn kiu-menu-btn" aria-label="Close menu" onClick={() => setMenu(false)}><X size={20} aria-hidden /></button>
        </div>
        <nav aria-label="Primary">
          {allowed.map((r) => <a key={r.path} href={`#${r.path}`} aria-current={current?.path === r.path ? 'page' : undefined}>{r.icon}{r.label}</a>)}
        </nav>
        <div className="kiu-side-foot kiu-stack" style={{ display: 'grid', gap: 8 }}>
          <RolePill slug={slug} />
          <span>{roleTheme(slug).scope}</span>
        </div>
      </aside>
      <div>
        <header className="kiu-top">
          <button type="button" className="kiu-iconbtn kiu-menu-btn" aria-label="Open menu" aria-expanded={menu} onClick={() => setMenu(true)} data-testid="menu-btn"><Menu size={20} aria-hidden /></button>
          <a href="#/" className="kiu-top-brand" title="Home"><BrandLogo size={36} wordmark={false} /></a>
          <div data-testid="whoami" className="kiu-row" style={{ marginLeft: 'auto', gap: 10, flexWrap: 'nowrap', minWidth: 0 }}>
            <span className="kiu-avatar" aria-hidden>{initials(me.displayName)}</span>
            <span className="kiu-hide-sm" style={{ display: 'grid', lineHeight: 1.25, minWidth: 0 }}>
              <strong style={{ fontSize: '.9rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{me.displayName}</strong>
              <span className="muted" style={{ fontSize: '.76rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{me.roles.map(roleName).join(', ')}</span>
            </span>
          </div>
          <TasksBell key={path} />
          <ColorModeSwitcher compact />
          <Button variant="secondary" aria-label="Sign out" data-testid="signout" onClick={() => void signOut()}><LogOut size={16} aria-hidden /><span className="kiu-hide-sm">Sign out</span></Button>
        </header>
        <main className="kiu-main" id="main">
          <UpdateNotice />
          <OfflineBar onSync={() => void offline.syncNow()} onDismiss={(id) => void offline.dismiss(id)} />
          {current ? current.render(me)
            : fallback ? <Banner tone="warn">You do not have access to that page. <a href={`#${fallback.path}`}>Go to {fallback.label}</a>.</Banner>
            : <Banner tone="warn">Your account has no console permissions yet. Ask an administrator.</Banner>}
        </main>
      </div>
      {field && quick.length > 0 && (
        <nav className="kiu-quicknav" aria-label="Quick actions" data-testid="quicknav">
          {quick.map((r) => <a key={r.path} href={`#${r.path}`} aria-current={current?.path === r.path ? 'page' : undefined}>{r.icon}<span>{r.label}</span></a>)}
          <button type="button" onClick={() => setMenu(true)}><LayoutGrid size={18} aria-hidden /><span>More</span></button>
        </nav>
      )}
      <AssistantPanel key={me.id} intro={assistantIntro} send={assistantSend} />
      <Toaster />
      {menu && <div className="kiu-backdrop" style={{ zIndex: 30 }} aria-hidden onClick={() => setMenu(false)} />}
    </div>
    </MeContext.Provider>
  );
}
