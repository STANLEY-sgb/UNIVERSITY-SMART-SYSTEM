import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';
import { ADMIN_URL, API, PASSWORD, adminApiToken, adminUiLogin, bearer } from './helpers';

test.describe.configure({ mode: 'serial' });

/**
 * Finance clears a batch in the console; the system clears them for exams, issues their cards and raises a task in the
 * card office's bell, which disappears once the code is handed over.
 */
test.describe('batch clearance, automatic cards and the staff task bell (real browser, real API)', () => {
  const tag = Date.now().toString(36).slice(-5).toUpperCase();
  const regNos = [1, 2, 3].map((i) => `E2E-${tag}-${i}`);

  test.beforeAll(async ({ request }) => {
    const token = await adminApiToken(request);
    const prog = (await (await request.get(`${API}/programmes`, { headers: bearer(token) })).json() as { id: string }[])[0]!;
    for (const regNo of regNos) {
      const r = await request.post(`${API}/students`, { headers: bearer(token), data: { regNo, fullName: `Batch Student ${regNo.slice(-1)}`, programmeId: prog.id, yearOfStudy: 1 } });
      expect(r.ok(), await r.text()).toBeTruthy();
    }
  });

  test('Finance pastes registration numbers, marks fees paid, and every student is cleared with a card', async ({ page, request }) => {
    await adminUiLogin(page, { email: 'finance-officer@kiu-demo.test', password: PASSWORD });
    await page.goto(`${ADMIN_URL}/#/finance`);
    await page.getByTestId('finance-batch-open').click();
    const dlg = page.getByRole('dialog');
    await dlg.getByTestId('batch-scope-list').check();
    await dlg.getByLabel(/Registration numbers/).fill(`${regNos.join('\n')}\nE2E-NOPE-0`);
    await expect(dlg.getByLabel(/Registration numbers/)).toBeVisible();
    await expect(dlg.getByText('4 found')).toBeVisible();
    await dlg.getByTestId('batch-action').selectOption('paid');
    await dlg.getByLabel(/^Reason/).fill('Sponsor paid the batch in full');
    await dlg.getByTestId('batch-run').click();
    const result = dlg.getByTestId('finance-batch-result');
    await expect(result).toContainText('3 students updated; 3 cards issued automatically');
    await expect(result).toContainText('E2E-NOPE-0');
    await dlg.getByRole('button', { name: 'Close', exact: true }).click();

    // the ticked-rows path: search, tick the page, the bar counts them
    await page.getByLabel('Search name or registration no.').fill(`E2E-${tag}`);
    await expect(page.getByTestId(`finance-pick-${regNos[0]}`)).toBeVisible();
    await page.getByTestId('finance-pick-page').check();
    await expect(page.getByTestId('finance-batchbar')).toContainText('3 selected');

    const token = await adminApiToken(request);
    for (const regNo of regNos) {
      const cards = (await (await request.get(`${API}/cards?regNo=${regNo}`, { headers: bearer(token) })).json()).data as { status: string }[];
      expect(cards.map((c) => c.status)).toEqual(['PENDING']);
    }
  });

  test('the card office sees the hand-over tasks in its bell; handing over a code makes the task disappear', async ({ page }) => {
    await adminUiLogin(page, { email: 'card-officer@kiu-demo.test', password: PASSWORD });
    await expect(page.getByTestId('tasks-count')).toBeVisible();
    await page.getByTestId('tasks-bell').click();
    const list = page.getByTestId('tasks-list');
    for (const regNo of regNos) await expect(list).toContainText(regNo);
    const task = list.getByRole('listitem').filter({ hasText: regNos[0]! });
    await task.getByRole('link', { name: 'Open card' }).click();
    await expect(page.getByTestId('cards')).toContainText(regNos[0]!);
    await page.getByTestId('cards').getByRole('button', { name: 'Hand over code' }).first().click();
    await page.getByRole('dialog').getByLabel(/^Reason/).fill('Student collected the card in person');
    await page.getByRole('dialog').getByRole('button', { name: 'Create new code' }).click();
    await expect(page.getByTestId('secret-activation-code')).toBeVisible();
    await page.getByTestId('secret-done').click();

    await page.reload();
    await page.getByTestId('tasks-bell').click();
    await expect(page.getByTestId('tasks-list')).not.toContainText(regNos[0]!);
    await expect(page.getByTestId('tasks-list')).toContainText(regNos[1]!);
    // dismissing by hand also removes it
    await page.getByTestId('tasks-list').getByRole('listitem').filter({ hasText: regNos[1]! }).getByRole('button', { name: /Mark done/ }).click();
    await expect(page.getByTestId('toast').filter({ hasText: 'Done:' })).toBeVisible();
    await expect(page.getByTestId('tasks-list')).not.toContainText(regNos[1]!);
  });

  test('the Registry has the registration tasks; offices that cannot act see none', async ({ page }) => {
    await adminUiLogin(page, { email: 'registry-officer@kiu-demo.test', password: PASSWORD });
    await page.getByTestId('tasks-bell').click();
    await expect(page.getByTestId('tasks-list')).toContainText(regNos[2]!);
    await page.keyboard.press('Escape');
    await page.getByTestId('signout').click();
    await adminUiLogin(page, { email: 'librarian@kiu-demo.test', password: PASSWORD });
    await expect(page.getByTestId('tasks-bell')).toHaveAttribute('aria-label', 'No tasks waiting');
  });

  test('the card office issues cards in bulk and downloads the one-time codes', async ({ page, request }) => {
    const token = await adminApiToken(request);
    const prog = (await (await request.get(`${API}/programmes`, { headers: bearer(token) })).json() as { id: string }[])[0]!;
    const fresh = [`E2E-${tag}-B1`, `E2E-${tag}-B2`];
    for (const regNo of fresh) expect((await request.post(`${API}/students`, { headers: bearer(token), data: { regNo, fullName: 'Bulk Card Student', programmeId: prog.id, yearOfStudy: 1 } })).ok()).toBeTruthy();

    await adminUiLogin(page, { email: 'card-officer@kiu-demo.test', password: PASSWORD });
    await page.goto(`${ADMIN_URL}/#/cards`);
    await page.getByTestId('bulk-issue-open').click();
    const dlg = page.getByRole('dialog');
    await dlg.getByTestId('bulk-mode-list').check();
    await dlg.getByLabel(/Registration numbers/).fill(fresh.join(', '));
    await dlg.getByLabel(/^Reason/).fill('New intake cards');
    await dlg.getByTestId('bulk-issue-run').click();
    await expect(dlg.getByTestId('bulk-issue-result')).toContainText('2 cards issued');
    const download = page.waitForEvent('download');
    await dlg.getByTestId('bulk-issue-download').click();
    const csv = readFileSync((await (await download).path())!, 'utf8');
    expect(csv.split(/\r?\n/)[0]).toBe('Registration no.,Name,Card number,Activation code');
    for (const regNo of fresh) expect(csv).toMatch(new RegExp(`${regNo},Bulk Card Student,KIU[0-9A-F]+,[A-Z2-9]{4}-[A-Z2-9]{4}-[A-Z2-9]{4}`));
  });
});
