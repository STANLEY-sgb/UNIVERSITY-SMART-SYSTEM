import { expect, test, type Page } from '@playwright/test';
import { ADMIN_URL, API, PASSWORD, activateInWallet, adminApiToken, adminUiLogin, bearer, issueCard, operatorToken, retireCards, student, walletLogin, walletToken } from './helpers';

/**
 * Offline-first behaviour with the network really cut (Playwright offline emulation): the apps load from the device,
 * show saved data, keep working, queue allowed changes, and sync them exactly once when the connection returns.
 * (The reader's offline decisions are covered in reader.spec.ts, TC-07.)
 */

/** The service worker must have stored the app before the network goes away (as on a real phone after one visit). */
async function installedForOffline(page: Page) {
  await page.evaluate(async () => { await navigator.serviceWorker.ready; });
  await page.reload();
  await page.waitForFunction(async () => (await caches.keys()).length > 0 && !!navigator.serviceWorker.controller);
}

test.describe.configure({ mode: 'serial' });

test.describe('offline', () => {
  test('wallet: the card, its QR code and the student\'s own records open with no connection', async ({ page, context, request }) => {
    const s = student(11);
    const op = await operatorToken(request);
    await retireCards(request, op, s.regNo); // suites run in one database: start from, and leave, no active card
    const card = await issueCard(request, op, s.regNo);
    await walletLogin(page, s);
    await activateInWallet(page, card.code);
    for (const r of ['/#/access', '/#/history', '/#/notifications', '/#/card']) { await page.goto(`http://localhost:3001${r}`); await page.waitForLoadState('networkidle'); }
    await installedForOffline(page);
    const online = await walletToken(page);

    await context.setOffline(true);
    await page.reload();
    const bar = page.getByTestId('offline-bar');
    await expect(bar).toHaveAttribute('data-online', 'false');
    await expect(bar).toContainText('QR code still works offline');
    await expect(page.getByTestId('card-number')).toHaveText(card.cardNumber);
    await expect(page.getByTestId('qr-canvas')).toBeVisible();
    await expect.poll(() => walletToken(page)).not.toBe(online); // a fresh code, signed on the phone
    expect(await walletToken(page)).toMatch(/^KIU1\./);

    await page.goto('http://localhost:3001/#/access');
    await expect(page.getByText(/Campus Gate/).first()).toBeVisible();
    await page.goto('http://localhost:3001/#/history');
    await expect(page.getByRole('heading', { name: 'Access history' })).toBeVisible();

    // actions that must reach the server say so instead of pretending
    await page.goto('http://localhost:3001/#/account');
    await page.getByTestId('report-lost').click();
    await page.getByLabel(/What happened/).fill('Phone stolen at the market');
    await page.getByTestId('confirm-lost').click();
    await expect(page.getByText(/You are offline\. This action needs a connection/)).toBeVisible();

    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByTestId('offline-bar')).toHaveCount(0, { timeout: 15_000 });
    await retireCards(request, op, s.regNo);
  });

  test('console: pages open offline, a Finance change is kept on the device and synced exactly once', async ({ page, context, request }) => {
    const finance = { email: 'finance-officer@kiu-demo.test', password: PASSWORD };
    await adminUiLogin(page, finance);
    await page.goto(`${ADMIN_URL}/#/finance`);
    const edit = page.locator('[data-testid^="finance-edit-"]').first();
    await expect(edit).toBeVisible();
    const regNo = (await edit.getAttribute('data-testid'))!.replace('finance-edit-', '');
    await installedForOffline(page);
    await expect(page.locator('[data-testid^="finance-edit-"]').first()).toBeVisible();

    const token = (await (await request.post(`${API}/auth/login`, { headers: { 'X-Token-Delivery': 'body' }, data: finance })).json()).accessToken as string;
    const cleared = async () => (await (await request.get(`${API}/finance/students?q=${regNo}`, { headers: bearer(token) })).json()).data[0].examCleared as boolean;
    const before = await cleared();
    const reason = `Offline e2e ${Date.now()}`;

    await context.setOffline(true);
    await page.reload(); // the console itself loads from the device
    await expect(page.getByTestId('offline-bar')).toHaveAttribute('data-online', 'false');
    await page.getByTestId(`finance-edit-${regNo}`).click();
    await page.getByTestId('cleared-toggle').setChecked(!before);
    await page.getByLabel(/Reason/).fill(reason);
    await page.getByTestId('finance-save').click();
    await expect(page.getByTestId('pending-count')).toContainText('1 change saved on this device');
    expect(await cleared()).toBe(before); // nothing reached the server yet

    await page.reload(); // still queued after a reload (IndexedDB, not memory)
    await expect(page.getByTestId('pending-count')).toContainText('1 change saved on this device');

    await context.setOffline(false);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await expect(page.getByTestId('offline-bar')).toHaveCount(0, { timeout: 20_000 });
    expect(await cleared()).toBe(!before);
    const audit = await (await request.get(`${API}/audit?pageSize=100`, { headers: bearer(await adminApiToken(request)) })).json();
    expect(audit.data.filter((a: { reason?: string }) => a.reason === reason)).toHaveLength(1); // applied once, however often it was sent
  });

  test("online but the server does not answer: the sign-in retries once, then says the server is unreachable (not \"offline\")", async ({ page }) => {
    let attempts = 0;
    await page.route("**/api/v1/auth/login", (r) => { attempts++; return r.abort("connectionfailed"); });
    await page.goto(ADMIN_URL);
    await page.getByLabel("Staff email").fill("anyone@kiu-demo.test");
    await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
    await page.getByTestId("login").click();
    await expect(page.getByText(/Could not reach the KIU server. Your internet connection is working/)).toBeVisible();
    await expect(page.getByText(/You are offline/)).toHaveCount(0);
    expect(attempts).toBe(2);
  });
});
