import { Banner, BrandLogo, Button, Card, ColorModeSwitcher, Field, PasswordField, RoleHero, RolePill, STAFF_ROLE_SLUGS, normaliseRoleSlug, roleTheme, useRoleTheme } from '@kiu/ui';
import QRCode from 'qrcode';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { ApiError, api } from '../lib/api';
import { SecretModal } from '../components/Common';

/** The authenticator enrolment QR (an otpauth:// URI). Rendered locally; the secret never leaves the browser. */
function OtpQr({ url }: { url: string }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    if (canvas.current) void QRCode.toCanvas(canvas.current, url, { errorCorrectionLevel: 'M', margin: 2, width: 220, color: { dark: '#111111', light: '#ffffff' } });
  }, [url]);
  return <canvas ref={canvas} role="img" aria-label="QR code for your authenticator app" data-testid="mfa-qr" style={{ alignSelf: 'center' }} />;
}

const PORTAL_KEY = 'kiu-staff-portal';
/** The portal comes from /?role=<role> (bookmarkable per department), else this device's last choice, else the unified portal. */
function initialPortal() {
  const fromUrl = normaliseRoleSlug(new URLSearchParams(location.search).get('role'));
  if (fromUrl) return fromUrl;
  try { return normaliseRoleSlug(localStorage.getItem(PORTAL_KEY)) ?? 'brand'; } catch { return 'brand'; }
}

/** Branded frame shared by every sign-in step: logo, colour mode, and the chosen portal's colour-blocked hero. */
function AuthLayout({ portal, title, subtitle, wide, children }: { portal: string; title: string; subtitle?: ReactNode; wide?: boolean; children: ReactNode }) {
  return (
    <div className="kiu-auth">
      <header className="kiu-auth-top">
        <BrandLogo size={44} subtitle="Staff console" />
        <ColorModeSwitcher />
      </header>
      <main className={`kiu-auth-main${wide ? ' wide' : ''}`}>
        <RoleHero slug={portal} eyebrow={<RolePill slug={portal}>{portal === 'brand' ? 'All staff' : roleTheme(portal).name}</RolePill>} title={<h1>{title}</h1>} subtitle={subtitle} testId="login-hero" />
        {children}
      </main>
    </div>
  );
}

/**
 * Staff sign-in. Handles the three real states: password only, password + TOTP/recovery code, and the forced first-time
 * MFA enrolment that privileged roles must finish before anything else is reachable.
 */
export function Login({ onDone }: { onDone: () => void }) {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [mfaCode, setMfaCode] = useState('');
  const [needCode, setNeedCode] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [setup, setSetup] = useState<{ secret: string; otpauthUrl: string } | null>(null);
  const [code, setCode] = useState('');
  const [recovery, setRecovery] = useState<string[] | null>(null);
  const [changing, setChanging] = useState(false);
  const [newPassword, setNewPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [portal, setPortal] = useState(initialPortal);
  useRoleTheme(portal === 'brand' ? null : portal);
  // A department chosen by link or remembered from last time may sit past the edge of a phone screen: bring it into view.
  const portalsRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const row = portalsRef.current; const chip = row?.querySelector<HTMLElement>('[aria-pressed="true"]');
    if (row && chip) row.scrollLeft = Math.max(0, chip.offsetLeft - row.offsetLeft - 8);
  }, [portal]);
  const choosePortal = (slug: string) => {
    setPortal(slug);
    try { localStorage.setItem(PORTAL_KEY, slug); } catch { /* not remembered in private mode */ }
    const url = new URL(location.href);
    if (slug === 'brand') url.searchParams.delete('role'); else url.searchParams.set('role', slug);
    history.replaceState(null, '', url);
  };

  // Accounts given a temporary password (new staff, or an administrator reset) must replace it before using the console.
  const finish = async () => {
    try {
      const me = await api<{ mustChangePassword: boolean }>('GET', '/auth/me');
      if (me.mustChangePassword) { setRecovery(null); setSetup(null); setChanging(true); return; }
    } catch { /* fall through: the console itself will ask to sign in again if the session is gone */ }
    onDone();
  };

  const change = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (newPassword !== confirm) { setErr('The two new passwords do not match.'); return; }
    setBusy(true);
    try { await api('POST', '/auth/change-password', { currentPassword: password, newPassword }); onDone(); }
    catch (x) { setErr(x instanceof ApiError ? x.message : 'Could not change the password.'); } finally { setBusy(false); }
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try {
      const r = await api<{ mfaSetupRequired: boolean; user: { userType: string } }>('POST', '/auth/login', { email, password, ...(needCode ? { mfaCode } : {}) });
      if (r.user.userType !== 'STAFF') { await api('POST', '/auth/logout', {}); throw new ApiError(403, 'NOT_STAFF', 'This console is for staff. Students use the wallet app.'); }
      if (r.mfaSetupRequired) setSetup(await api('POST', '/auth/mfa/setup', {}));
      else await finish();
    } catch (x) {
      if (x instanceof ApiError && x.code === 'MFA_REQUIRED') { setNeedCode(true); setErr(null); }
      else setErr(x instanceof ApiError ? (x.status === 429 ? 'Too many attempts. Wait a minute and try again.' : x.status === 423 ? 'This account is temporarily locked. Try again later or reset your password.' : x.message) : 'Could not reach the server.');
    } finally { setBusy(false); }
  };

  const enable = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null); setBusy(true);
    try { setRecovery((await api<{ recoveryCodes: string[] }>('POST', '/auth/mfa/enable', { code })).recoveryCodes); }
    catch (x) { setErr(x instanceof ApiError ? x.message : 'Could not enable MFA.'); } finally { setBusy(false); }
  };

  if (recovery) {
    return (
      <AuthLayout portal={portal} title="Save your recovery codes">
        <SecretModal title="Save your recovery codes" note="Each code works once if you lose your authenticator. They are shown only now."
          secrets={[{ label: 'Recovery codes', value: recovery.join('   ') }]} onClose={() => void finish()} />
      </AuthLayout>
    );
  }

  if (changing) {
    return (
      <AuthLayout portal={portal} title="Choose your password">
        <Card className="kiu-stack kiu-auth-card">
          <Banner tone="warn">You signed in with a temporary password. Choose your own before continuing.</Banner>
          <form className="kiu-stack" onSubmit={change}>
            <PasswordField id="new-password" label="New password" autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} hint="At least 12 characters, not containing your email name." />
            <PasswordField id="confirm-password" label="Repeat new password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            {err && <Banner tone="deny">{err}</Banner>}
            <Button type="submit" block disabled={newPassword.length < 12 || !confirm || busy} data-testid="change-password">{busy ? 'Saving…' : 'Save and continue'}</Button>
          </form>
        </Card>
      </AuthLayout>
    );
  }

  if (setup) {
    return (
      <AuthLayout portal={portal} title="Secure your account" wide>
        <Card className="kiu-stack kiu-auth-card">
          <Banner tone="warn">Your role requires multi-factor authentication before you can use the console.</Banner>
          <ol style={{ margin: 0, paddingLeft: '1.25rem' }}>
            <li>On your phone, install an authenticator app (Google Authenticator, Microsoft Authenticator or Authy).</li>
            <li>In the app, tap <strong>+</strong> then <strong>Scan a QR code</strong>, and point the camera at this code.</li>
            <li>Type the 6-digit code the app shows below.</li>
          </ol>
          <OtpQr url={setup.otpauthUrl} />
          <p className="kiu-hint">Using this phone? <a href={setup.otpauthUrl}>Open in your authenticator app</a>, or choose <strong>Enter a setup key</strong> in the app and type this key:</p>
          <div className="kiu-code" data-testid="mfa-secret">{setup.secret}</div>
          <form className="kiu-stack" onSubmit={enable}>
            <Field id="mfa-enable" label="6-digit code" inputMode="numeric" autoComplete="one-time-code" value={code} onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))} error={err} />
            <Button type="submit" disabled={code.length !== 6 || busy} data-testid="mfa-enable">{busy ? 'Checking…' : 'Turn on MFA'}</Button>
          </form>
        </Card>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout portal={portal} title="Staff sign-in" subtitle={portal === 'brand' ? 'One sign-in for every office. Choose your department to see its workspace colours.' : roleTheme(portal).scope}>
      <Card className="kiu-stack kiu-auth-card">
        <div className="kiu-portal-pick">
          <span id="portal-label">Your department <small aria-hidden>Swipe for more →</small></span>
          <div className="kiu-portals" role="group" aria-labelledby="portal-label" data-testid="portals" ref={portalsRef}>
            {['brand', ...STAFF_ROLE_SLUGS].map((s) => (
              <button key={s} type="button" data-role={s} aria-pressed={portal === s} onClick={() => choosePortal(s)} data-testid={`portal-${s}`}>
                <i aria-hidden />{s === 'brand' ? 'All staff' : roleTheme(s).name}
              </button>
            ))}
          </div>
        </div>
        <form className="kiu-stack" onSubmit={submit}>
          <Field id="email" label="Staff email" type="email" autoComplete="username" value={email} onChange={(e) => setEmail(e.target.value)} />
          <PasswordField id="password" label="Password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} />
          {needCode && <Field id="mfa" label="Authenticator or recovery code" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setMfaCode(e.target.value)} hint="6 digits, or one of your recovery codes" />}
          {err && <Banner tone="deny">{err}</Banner>}
          <Button type="submit" block disabled={!email || !password || (needCode && !mfaCode) || busy} data-testid="login">{busy ? 'Signing in…' : needCode ? 'Verify and sign in' : 'Sign in'}</Button>
        </form>
        <p className="kiu-hint">Your workspace opens in your role's colours. Prototype with fictional data; not an official KIU system.</p>
      </Card>
    </AuthLayout>
  );
}
