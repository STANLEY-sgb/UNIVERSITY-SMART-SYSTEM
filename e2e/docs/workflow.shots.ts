// Walks the whole workflow through the real stack and saves a screenshot of every screen at desktop, tablet and
// phone width into docs/screenshots, for docs/WORKFLOW.md. Run: pnpm docs:shots
import fs from 'node:fs';
import path from 'node:path';
import { expect, test, type Browser, type Page } from '@playwright/test';
import { ROUTE_META } from '../../packages/shared/src/console-pages';
import { ADMIN_URL, PASSWORD, READER, WALLET, adminUiLogin, issueCard, operatorToken, provisionReader, readerSetup, retireCards, scan, settle, student, walletLogin, walletToken } from '../tests/helpers';

const OUT = path.resolve(__dirname, '../../docs/screenshots');
const SIZES = { desktop: { width: 1440, height: 900 }, tablet: { width: 820, height: 1180 }, phone: { width: 390, height: 844 } } as const;
type Size = keyof typeof SIZES;
const ALL: Size[] = ['desktop', 'tablet', 'phone'];

const NEW = { regNo: '2026-BCS-0101', name: 'Jane Achieng', email: 'jane.achieng@students.kiu-demo.test' };
const failures: string[] = [];
const index: string[] = [];

async function snap(page: Page, id: string, sizes: Size[] = ALL, full = false) {
  const original = page.viewportSize();
  for (const s of sizes) {
    await page.setViewportSize(SIZES[s]);
    await page.waitForTimeout(350);
    await settle(page).catch(() => undefined);
    const file = `${id}-${s}.jpg`;
    const opts = { path: path.join(OUT, file), type: 'jpeg' as const, quality: 70, fullPage: full, animations: 'disabled' as const, caret: 'hide' as const, timeout: 30_000 };
    // a full-page capture would paint the wallet's fixed tab bar mid-page; put it at the end of the page instead
    const fix = full ? await page.addStyleTag({ content: '.kiu-nav { position: static !important; }' }) : null;
    await page.screenshot(opts).catch(() => page.screenshot(opts));
    await fix?.evaluate((el) => el.parentNode?.removeChild(el));
    index.push(file);
  }
  if (original) await page.setViewportSize(original);
}

async function step(name: string, fn: () => Promise<void>) {
  try { await fn(); } catch (e) { failures.push(`${name}: ${(e as Error).message.split('\n')[0]}`); console.log('STEP FAILED', name, e); }
}

const secrets = (page: Page) => page.getByRole('dialog').locator('.kiu-code').allTextContents();

/** A second "phone": the wallet in its own browser context, with a way to force a fresh single-use QR. */
async function walletPhone(browser: Browser, creds: { email: string; password: string }) {
  const ctx = await browser.newContext({ viewport: SIZES.phone });
  const page = await ctx.newPage();
  await walletLogin(page, creds);
  const fresh = async () => {
    const before = await walletToken(page);
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => walletToken(page), { timeout: 40_000 }).not.toBe(before);
    return walletToken(page);
  };
  return { ctx, page, fresh };
}

test('workflow screenshots', async ({ browser, request }) => {
  test.setTimeout(40 * 60_000);
  fs.rmSync(OUT, { recursive: true, force: true });
  fs.mkdirSync(OUT, { recursive: true });

  // ── 1. Staff sign-in ──
  await step('admin login + MFA', async () => {
    const ctx = await browser.newContext({ viewport: SIZES.desktop });
    const page = await ctx.newPage();
    await page.goto(ADMIN_URL + '/#/');
    await page.getByLabel('Staff email').waitFor();
    await snap(page, '01-admin-login');
    await page.getByLabel('Staff email').fill('super-admin@kiu-demo.test');
    await page.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await page.getByTestId('login').click();
    await page.getByTestId('mfa-qr').waitFor();
    await snap(page, '02-admin-mfa-setup', ALL, true);
    await ctx.close();
  });

  // ── 2. The console as a full administrator: every page ──
  const ctx = await browser.newContext({ viewport: SIZES.desktop });
  const page = await ctx.newPage();
  await adminUiLogin(page);
  for (const r of ROUTE_META) {
    await step(`page ${r.path}`, async () => {
      await page.goto(ADMIN_URL + '/#' + r.path);
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.waitForTimeout(600);
      const slug = r.path === '/' ? 'overview' : r.path.slice(1);
      await snap(page, `10-admin-${slug}`);
    });
  }
  await step('phone menu', async () => {
    await page.goto(ADMIN_URL + '/#/');
    await page.setViewportSize(SIZES.phone);
    await page.getByTestId('menu-btn').click();
    await page.waitForTimeout(400);
    await snap(page, '11-admin-phone-menu', ['phone']);
    await page.keyboard.press('Escape');
    await page.setViewportSize(SIZES.desktop);
  });

  // ── 3. Student lifecycle: register → issue card ──
  let activation = '';
  await step('register student', async () => {
    await page.goto(ADMIN_URL + '/#/students');
    await page.getByTestId('student-new').click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Registration number').fill(NEW.regNo);
    await dlg.getByLabel('Full name').fill(NEW.name);
    await dlg.getByLabel('Programme').selectOption({ label: 'BCS · BSc Computer Science' });
    await dlg.getByLabel('Year of study (1–7)').fill('1');
    await dlg.getByLabel('Email (optional)').fill(NEW.email);
    await snap(page, '20-register-student');
    await dlg.getByTestId('student-create').click();
    await expect(dlg).toHaveCount(0);
  });
  await step('student detail + issue card', async () => {
    await page.getByLabel('Search name or registration no.').fill(NEW.regNo);
    await page.getByRole('button', { name: NEW.regNo }).first().click();
    await page.getByTestId('student-detail').waitFor();
    await page.waitForTimeout(500);
    await snap(page, '21-student-detail');
    await page.getByTestId('issue-card').click();
    await page.getByRole('dialog').locator('.kiu-code').first().waitFor();
    const codes = await secrets(page);
    activation = codes.find((c) => !/^KIU|^\d{4}-/.test(c)) ?? codes[codes.length - 1]!;
    await snap(page, '22-activation-code');
    await page.getByTestId('secret-done').click();
  });

  // ── 4. The student's wallet ──
  let wallet = null as Awaited<ReturnType<typeof walletPhone>> | null;
  await step('wallet signup', async () => {
    const w = await browser.newContext({ viewport: SIZES.phone });
    const wp = await w.newPage();
    await wp.goto(WALLET + '/#/');
    await wp.getByTestId('login').waitFor();
    await snap(wp, '30-wallet-login');
    await wp.getByTestId('go-register').click();
    await wp.getByLabel('Registration number').fill(NEW.regNo);
    await wp.getByLabel('University email').fill(NEW.email);
    await wp.getByLabel('Password', { exact: true }).fill(PASSWORD);
    await wp.getByLabel('Confirm password').fill(PASSWORD);
    await snap(wp, '31-wallet-create-account');
    await wp.getByTestId('register-submit').click();
    await wp.getByRole('navigation', { name: 'Primary' }).waitFor();
    await w.close();
    wallet = await walletPhone(browser, { email: NEW.email, password: PASSWORD });
    await snap(wallet.page, '32-wallet-home');
    await wallet.page.goto(WALLET + '/#/card');
    await wallet.page.getByLabel('Activation code').waitFor();
    await snap(wallet.page, '33-wallet-activate');
    await wallet.page.getByLabel('Activation code').fill(activation);
    await wallet.page.getByTestId('activate').click();
    await wallet.page.getByTestId('idcard').waitFor();
    await snap(wallet.page, '34-wallet-card', ALL, true);
  });

  // ── 5. Readers: provision in the console, connect the device, scan ──
  let gate: { id: string; keyId: string; secret: string; code: string } | null = null;
  await step('provision reader in console', async () => {
    await page.goto(ADMIN_URL + '/#/readers');
    await page.getByTestId('new-reader').click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Reader code').fill('GATE-MAIN-01');
    await dlg.getByLabel('Display name').fill('Main gate, lane 1');
    await dlg.getByLabel('Service').selectOption('GATE');
    await dlg.getByLabel('Venue').selectOption('GATE-MAIN');
    await snap(page, '40-provision-reader');
    await dlg.getByTestId('reader-create').click();
    await page.getByRole('dialog').locator('.kiu-code').first().waitFor();
    const [id, keyId, secret] = await secrets(page);
    gate = { id: id!, keyId: keyId!, secret: secret!, code: 'GATE-MAIN-01' };
    await snap(page, '41-reader-credentials');
    await page.getByTestId('secret-done').click();
  });

  const rctx = await browser.newContext({ viewport: SIZES.tablet });
  const rp = await rctx.newPage();
  await step('reader setup + ready', async () => {
    await rp.goto(READER);
    await rp.getByLabel('Server address').waitFor();
    await snap(rp, '42-reader-setup');
    await readerSetup(rp, gate!);
    await expect(rp.getByTestId('conn')).toHaveAttribute('data-online', 'true');
    await snap(rp, '43-reader-ready');
  });
  let lastToken = '';
  await step('gate GRANT', async () => {
    lastToken = await wallet!.fresh();
    await scan(rp, lastToken);
    await expect(rp.getByTestId('result')).toHaveAttribute('data-decision', /GRANT|DENY/);
    await snap(rp, '44-reader-result-first-scan');
  });
  await step('replay DENY', async () => {
    await rp.waitForTimeout(5300);
    await scan(rp, lastToken);
    await expect(rp.getByTestId('result')).toHaveAttribute('data-decision', 'DENY');
    await snap(rp, '45-reader-deny-replay');
    await rp.getByText('Diagnostics').click();
    await snap(rp, '46-reader-diagnostics', ALL, true);
  });

  // A rule-based refusal and how an office fixes it: computer lab needs semester registration.
  const op = await operatorToken(request);
  await step('lab DENY → registry fixes → GRANT', async () => {
    const lab = await provisionReader(request, op, 'LAB', 'LAB-1');
    const lc = await browser.newContext({ viewport: SIZES.tablet });
    const lp = await lc.newPage();
    await readerSetup(lp, lab);
    await scan(lp, await wallet!.fresh());
    await expect(lp.getByTestId('result')).toHaveAttribute('data-decision', /GRANT|DENY/);
    await snap(lp, '47-reader-lab-before');
    await page.goto(ADMIN_URL + '/#/students');
    await page.getByLabel('Search name or registration no.').fill(NEW.regNo);
    await page.getByRole('button', { name: NEW.regNo }).first().click();
    await page.getByTestId('toggle-registration').click();
    await page.getByRole('dialog').getByLabel(/Reason/).fill('Semester registration confirmed by Registry');
    await snap(page, '48-registry-mark-registered');
    await page.getByRole('dialog').getByTestId('reason-confirm').click();
    await page.waitForTimeout(800);
    await scan(lp, await wallet!.fresh());
    await expect(lp.getByTestId('result')).toHaveAttribute('data-decision', /GRANT|DENY/);
    await snap(lp, '49-reader-lab-after');
    await lc.close();
  });

  await step('library DENY with reason', async () => {
    const s = student(9); // seeded with overdue loans
    await retireCards(request, op, s.regNo);
    const card = await issueCard(request, op, s.regNo);
    const w9 = await walletPhone(browser, s);
    await w9.page.goto(WALLET + '/#/card');
    await w9.page.getByLabel('Activation code').fill(card.code);
    await w9.page.getByTestId('activate').click();
    await w9.page.getByTestId('idcard').waitFor();
    const lib = await provisionReader(request, op, 'LIBRARY_BORROW', 'LIB-MAIN');
    const lc = await browser.newContext({ viewport: SIZES.tablet });
    const lp = await lc.newPage();
    await readerSetup(lp, lib);
    await scan(lp, await w9.fresh());
    await expect(lp.getByTestId('result')).toHaveAttribute('data-decision', 'DENY');
    await snap(lp, '50-reader-library-deny');
    await w9.page.goto(WALLET + '/#/access');
    await w9.page.waitForTimeout(800);
    await snap(w9.page, '51-wallet-access-with-denials', ALL, true);
    await lc.close();
    await w9.ctx.close();
  });

  // ── 6. The rest of the wallet ──
  for (const [hash, id] of [['/access', '35-wallet-access'], ['/history', '36-wallet-history'], ['/notifications', '37-wallet-alerts'], ['/account', '38-wallet-account']] as const) {
    await step(`wallet ${hash}`, async () => {
      await wallet!.page.goto(WALLET + '/#' + hash);
      await wallet!.page.getByRole('heading', { level: 1 }).first().waitFor();
      await wallet!.page.waitForTimeout(800);
      await snap(wallet!.page, id, ALL, true);
    });
  }
  await step('wallet report lost (not confirmed)', async () => {
    await wallet!.page.getByTestId('report-lost').click();
    await snap(wallet!.page, '39-wallet-report-lost', ['phone']);
  });

  // ── 7. Console pages after the activity, plus key dialogs ──
  for (const [hash, id] of [['/', '60-admin-overview-after'], ['/logs', '61-admin-logs-after'], ['/audit', '62-admin-audit-after'], ['/alerts', '63-admin-alerts-after']] as const) {
    await step(`after ${hash}`, async () => {
      await page.goto(ADMIN_URL + '/#' + hash);
      await page.getByRole('heading', { level: 1 }).first().waitFor();
      await page.waitForLoadState('networkidle').catch(() => undefined);
      await page.waitForTimeout(800);
      await snap(page, id);
    });
  }
  await step('finance dialog', async () => {
    await page.goto(ADMIN_URL + '/#/finance');
    await page.getByLabel('Search name or registration no.').fill(NEW.regNo);
    await page.getByTestId(`finance-edit-${NEW.regNo}`).click();
    await page.getByRole('dialog').waitFor();
    await snap(page, '64-finance-edit');
    await page.keyboard.press('Escape');
  });
  await step('add staff dialog', async () => {
    await page.goto(ADMIN_URL + '/#/users');
    await page.getByTestId('new-user').click();
    await page.getByRole('dialog').waitFor();
    await snap(page, '65-add-staff');
    await page.keyboard.press('Escape');
  });
  await step('rule editor', async () => {
    await page.goto(ADMIN_URL + '/#/rules');
    await page.getByTestId('rule-editor').first().waitFor({ timeout: 5000 }).catch(async () => {
      await page.getByRole('button', { name: /edit|open|exam/i }).first().click();
    });
    await page.waitForTimeout(500);
    await snap(page, '66-rule-editor', ALL, true);
  });
  await ctx.close();

  // ── 8. What each staff role sees ──
  const roles = ['card-officer', 'biometric-officer', 'finance-officer', 'registry-officer', 'librarian', 'security-officer', 'invigilator', 'hostel-warden', 'cafeteria-operator', 'management'];
  for (const role of roles) {
    await step(`role ${role}`, async () => {
      const c = await browser.newContext({ viewport: SIZES.desktop });
      const p = await c.newPage();
      await p.goto(ADMIN_URL + '/#/');
      await p.getByLabel('Staff email').fill(`${role}@kiu-demo.test`);
      await p.getByLabel('Password', { exact: true }).fill(PASSWORD);
      await p.getByTestId('login').click();
      await p.getByTestId('whoami').or(p.getByTestId('mfa-qr')).first().waitFor();
      await p.waitForLoadState('networkidle').catch(() => undefined);
      await p.waitForTimeout(800);
      await snap(p, `70-role-${role}`, ['desktop']);
      await c.close();
    });
  }

  await rctx.close();
  await wallet?.ctx.close();
  fs.writeFileSync(path.join(OUT, 'index.txt'), index.join('\n') + '\n');
  console.log(`${index.length} screenshots; ${failures.length} failed steps`);
  expect(failures, failures.join('\n')).toEqual([]);
});
