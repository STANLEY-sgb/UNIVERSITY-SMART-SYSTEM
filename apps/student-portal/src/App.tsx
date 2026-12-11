import { AssistantPanel, Banner, BrandLogo, Card, ColorModeSwitcher, HeroStat, Nav, OfflineBar, RoleHero, UpdateNotice, SYNCED_EVENT, Skeleton, useRoleTheme, type AssistantIntro, type AssistantReply, type AssistantTurn, type NavItem } from '@kiu/ui';
import { Bell, History, Home, ShieldCheck, User, Wallet } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { api, offline } from './lib/api';
import { CardPage } from './pages/Card';
import { AccessPage, AccountPage, FaceNeedBanner, HistoryPage, Login, NotificationsPage, Register } from './pages/Pages';

interface Me { id: string; email: string; displayName: string; userType: string; student: { id: string; regNo: string; fullName: string } | null }

const assistantIntro = () => api<AssistantIntro>('GET', '/assistant/intro');
const assistantSend = (messages: AssistantTurn[]) => api<AssistantReply>('POST', '/assistant/chat', { messages });

const ROUTES = ['/', '/card', '/access', '/history', '/notifications', '/account'] as const;
const route = () => (ROUTES as readonly string[]).includes(location.hash.slice(1)) ? location.hash.slice(1) : '/';

export function App() {
  const [me, setMe] = useState<Me | null | undefined>(undefined);
  const [path, setPath] = useState(route());
  const [unread, setUnread] = useState(0);
  const [signedOutView, setSignedOutView] = useState<'login' | 'register'>('login');
  // the wallet always wears the student identity: sign-in screens included
  useRoleTheme('student');

  const loadMe = useCallback(async () => {
    // offline this is the copy saved on the phone, so a signed-in student still sees their card
    try { const m = await api<Me>('GET', '/auth/me'); offline.setOwner(m.id); setMe(m); }
    catch { setMe(null); }
  }, []);
  const loadUnread = useCallback(() => { api<{ unread: number }>('GET', '/me/notifications?pageSize=1').then((r) => setUnread(r.unread)).catch(() => undefined); }, []);

  useEffect(() => { void loadMe(); }, [loadMe]);
  useEffect(() => { if (me) loadUnread(); }, [me, loadUnread]);
  // back online, or saved changes sent: refresh the details from the server
  useEffect(() => {
    const again = () => { void loadMe(); loadUnread(); };
    window.addEventListener('online', again);
    window.addEventListener(SYNCED_EVENT, again);
    return () => { window.removeEventListener('online', again); window.removeEventListener(SYNCED_EVENT, again); };
  }, [loadMe, loadUnread]);
  useEffect(() => {
    const on = () => setPath(route());
    window.addEventListener('hashchange', on);
    return () => window.removeEventListener('hashchange', on);
  }, []);

  if (me === undefined) return <main className="kiu-page"><Skeleton h={120} /></main>;
  if (me === null) {
    return signedOutView === 'register'
      ? <Register onRegistered={() => void loadMe()} onBack={() => setSignedOutView('login')} />
      : <Login onLoggedIn={() => void loadMe()} onCreateAccount={() => setSignedOutView('register')} />;
  }

  const go = (to: string) => { location.hash = to; };
  const items: NavItem[] = [
    { to: '/', label: 'Home', icon: <Home size={20} aria-hidden /> },
    { to: '/card', label: 'My card', icon: <Wallet size={20} aria-hidden /> },
    { to: '/access', label: 'My access', icon: <ShieldCheck size={20} aria-hidden /> },
    { to: '/history', label: 'History', icon: <History size={20} aria-hidden /> },
    { to: '/notifications', label: unread ? `Alerts (${unread})` : 'Alerts', icon: <Bell size={20} aria-hidden /> },
    { to: '/account', label: 'Account', icon: <User size={20} aria-hidden /> },
  ];
  const logout = async () => { await api('POST', '/auth/logout', {}).catch(() => undefined); await offline.forget(); setMe(null); };

  return (
    <>
      <header className="kiu-apptop">
        <BrandLogo size={36} subtitle="Student wallet" />
        <ColorModeSwitcher compact align="right" />
      </header>
      <Nav items={items} current={path} onNavigate={go} brand={<BrandLogo size={36} subtitle="Student wallet" />} trailing={<ColorModeSwitcher compact align="right" />} />
      <main className="kiu-page">
        <UpdateNotice />
        <OfflineBar offlineNote="Your card's QR code still works offline." onSync={() => void offline.syncNow()} onDismiss={(id) => void offline.dismiss(id)} />
        {path === '/' && (
          <div className="kiu-stack">
            <RoleHero slug="student" eyebrow={<span>{me.student?.regNo ?? 'Student'}</span>} title={<h1>Hello, {(me.student?.fullName ?? me.displayName).split(' ')[0]}</h1>}
              subtitle="Your KIU smart card lives on this phone. Show its QR code at gates, the library, exams, hostels and the cafeteria." testId="home-hero">
              <HeroStat label="Unread alerts" value={unread} />
              <div className="kiu-row kiu-hero-actions"><a href="#/card" className="kiu-btn" style={{ textDecoration: 'none' }} data-testid="hero-card">Show my card</a></div>
            </RoleHero>
            <FaceNeedBanner />
            <Card className="kiu-stack" accent="aqua">
              <h2>Your access today</h2>
              <AccessPage summary />
              <a href="#/access" className="kiu-btn secondary" style={{ textDecoration: 'none', width: 'fit-content' }}>See all services</a>
            </Card>
            {unread > 0 && <Banner tone="info">You have {unread} unread notification{unread === 1 ? '' : 's'}.</Banner>}
          </div>
        )}
        {path === '/card' && <><h1>My card</h1><CardPage me={me} /></>}
        {path === '/access' && <><h1>My access</h1><AccessPage /></>}
        {path === '/history' && <><h1>Access history</h1><HistoryPage /></>}
        {path === '/notifications' && <><h1>Notifications</h1><NotificationsPage onRead={loadUnread} /></>}
        {path === '/account' && <><h1>Account</h1><AccountPage me={me} onLogout={() => void logout()} /></>}
      </main>
      <AssistantPanel key={me.id} lift intro={assistantIntro} send={assistantSend} />
    </>
  );
}
