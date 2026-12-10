import { expect, test } from '@playwright/test';
import { ADMIN_URL, API, PASSWORD, adminApiToken, adminUiLogin, bearer } from './helpers';

test.describe.configure({ mode: 'serial' });

test.describe('record lifecycle in the console: edit, rename, safe delete, read-only roles (real browser, real API)', () => {
  test('the Registry renames a course unit, deletes a mistaken one, and is told to rename instead when it is in use', async ({ page, request }) => {
    const token = await adminApiToken(request);
    const code = `E2E${Date.now().toString(36).slice(-5).toUpperCase()}`;
    const dept = (await (await request.get(`${API}/departments`, { headers: bearer(token) })).json())[0] as { code: string };
    expect((await request.post(`${API}/courses`, { headers: bearer(token), data: { code, title: 'Typo Studies', departmentCode: dept.code, creditUnits: 3 } })).ok()).toBeTruthy();

    await adminUiLogin(page, { email: 'registry-officer@kiu-demo.test', password: PASSWORD });
    await page.goto(`${ADMIN_URL}/#/academic`);
    await expect(page.getByRole('heading', { level: 1, name: 'Academic structure' })).toBeVisible();
    const row = page.getByTestId('courses').getByRole('row', { name: new RegExp(code) });

    // edit and re-save, with an audited reason; a toast confirms
    await row.getByTestId('row-actions').click();
    await page.getByTestId('menu-edit').click();
    await page.getByRole('dialog').getByLabel('Title').fill('Topology Studies');
    await expect(page.getByTestId('edit-save')).toBeDisabled(); // no reason yet
    await page.getByRole('dialog').getByLabel(/Reason for the change/).fill('Title was mistyped at creation');
    await page.getByTestId('edit-save').click();
    await expect(page.getByTestId('toast').filter({ hasText: 'Changes saved successfully' })).toBeVisible();
    await expect(row).toContainText('Topology Studies');

    // a course with an enrolment cannot be deleted: the server says so and the dialog offers the safer action
    const busy = (await (await request.get(`${API}/courses`, { headers: bearer(token) })).json() as { code: string; enrolled: number }[]).find((c) => c.enrolled > 0)!;
    const busyRow = page.getByTestId('courses').getByRole('row', { name: new RegExp(busy.code) });
    await busyRow.getByTestId('row-actions').click();
    await page.getByTestId('menu-delete').click();
    await page.getByRole('dialog').getByLabel(/^Reason/).fill('Trying to delete a live course');
    await page.getByTestId('delete-confirm').click();
    await expect(page.getByRole('dialog')).toContainText(/cannot be deleted/i);
    await expect(page.getByTestId('delete-safer')).toHaveText('Rename instead');
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();

    // the mistaken, unused course is deleted for good
    await row.getByTestId('row-actions').click();
    await page.getByTestId('menu-delete').click();
    await page.getByRole('dialog').getByLabel(/^Reason/).fill('Created by mistake during setup');
    await page.getByTestId('delete-confirm').click();
    await expect(page.getByTestId('toast').filter({ hasText: 'deleted' })).toBeVisible();
    await expect(page.getByTestId('courses').getByRole('row', { name: new RegExp(code) })).toHaveCount(0);

    // both changes are in the audit trail
    const audit = await (await request.get(`${API}/audit?entityType=CourseUnit&pageSize=20`, { headers: bearer(token) })).json() as { data: { reason: string | null }[] };
    const reasons = audit.data.map((a) => a.reason);
    expect(reasons).toEqual(expect.arrayContaining(['Title was mistyped at creation', 'Created by mistake during setup']));
  });

  test('roles that may only view get no edit or delete actions, and Management writes are refused by the API itself', async ({ page, request }) => {
    // a card officer can look students up but not change their records: rows offer "Open record" only
    await adminUiLogin(page, { email: 'card-officer@kiu-demo.test', password: PASSWORD });
    await page.goto(`${ADMIN_URL}/#/students`);
    await expect(page.getByTestId('page-hero')).toBeVisible();
    await page.getByTestId('students').getByTestId('row-actions').first().click();
    await expect(page.getByTestId('menu-open')).toBeVisible();
    await expect(page.getByTestId('menu-edit')).toHaveCount(0);
    await expect(page.getByTestId('menu-delete')).toHaveCount(0);
    await page.keyboard.press('Escape');

    // Management is strictly read-only: hiding buttons is not the control, the server refuses
    const login = await request.post(`${API}/auth/login`, { headers: { 'X-Token-Delivery': 'body' }, data: { email: 'management@kiu-demo.test', password: PASSWORD } });
    const mgmt = (await login.json()).accessToken as string;
    expect((await request.get(`${API}/audit?pageSize=1`, { headers: bearer(mgmt) })).status()).toBe(200); // the token itself works
    const reason = { reason: 'Attempting a change without rights' };
    for (const [method, path] of [['patch', '/departments/CS'], ['post', '/departments/CS/remove'], ['patch', '/students/2026-BCS-0001'], ['post', '/students/2026-BCS-0001/remove']] as const) {
      const res = await request[method](`${API}${path}`, { headers: bearer(mgmt), data: { ...reason, name: 'Renamed' } });
      expect(res.status(), `${method.toUpperCase()} ${path}`).toBe(403);
    }
  });

  test('colour mode is chosen from the top bar, remembered, and the sign-in page offers department portals', async ({ page }) => {
    await page.goto(`${ADMIN_URL}/?role=finance-officer`);
    await expect(page.getByTestId('portal-finance-officer')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.locator('html')).toHaveAttribute('data-role', 'finance-officer');
    await page.getByTestId('color-mode-btn').click();
    await page.getByTestId('color-mode-obsidian').click();
    await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'obsidian');
    await page.reload();
    await expect(page.locator('html')).toHaveAttribute('data-color-mode', 'obsidian');
    await page.getByTestId('portal-brand').click();
    await expect(page).not.toHaveURL(/role=/);
  });
});
