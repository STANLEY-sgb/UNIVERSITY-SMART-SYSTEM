import { expect, test } from '@playwright/test';
import { API, adminApiToken, adminUiLogin, bearer, fillDate } from './helpers';

test.describe.configure({ mode: 'serial' });

/**
 * Settings → Academic calendar and Venues, typed the way a person types: key by key, inside dialogs, on a phone and on
 * a desktop. Covers adding, correcting (edit) and removing sessions, semesters and venues.
 */
test.describe('settings: academic calendar and venues (real browser, real API)', () => {
  const year = 2050 + (Date.now() % 40);
  const code = `${year}/${year + 1}`;

  test.afterAll(async ({ request }) => {
    const token = await adminApiToken(request);
    const sessions = await (await request.get(`${API}/settings/sessions`, { headers: bearer(token) })).json() as { id: string; code: string; semesters: { id: string }[] }[];
    for (const s of sessions.filter((x) => x.code.startsWith(`${year}/`))) {
      for (const m of s.semesters) await request.post(`${API}/settings/semesters/${m.id}/remove`, { headers: bearer(token), data: { reason: 'Clean up after e2e run' } });
      await request.post(`${API}/settings/sessions/${s.id}/remove`, { headers: bearer(token), data: { reason: 'Clean up after e2e run' } });
    }
  });

  test('a session and its semesters are added by typing dates, then corrected and removed', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 860 });
    await adminUiLogin(page);
    await page.goto(page.url().replace(/#.*$/, '#/settings'));
    await expect(page.getByRole('heading', { level: 1, name: 'Settings' })).toBeVisible();

    // the button says what is still missing
    await expect(page.getByTestId('session-add')).toBeDisabled();
    await expect(page.getByTestId('session-needs')).toContainText('the session years');
    await page.getByLabel('Session', { exact: true }).fill(`${year}-${String(year + 1).slice(2)}`); // 2050-51 is understood
    await page.getByLabel('Session', { exact: true }).blur();
    await expect(page.getByLabel('Session', { exact: true })).toHaveValue(code);

    // typing a year stays in the year box (the old browser date box jumped about)
    const starts = page.getByRole('group', { name: 'Starts', exact: true });
    await starts.getByLabel('Starts: day').pressSequentially('1');
    await starts.getByLabel('Starts: month').selectOption('8');
    await starts.getByLabel('Starts: year').pressSequentially(String(year));
    await expect(starts.getByLabel('Starts: year')).toBeFocused();
    await expect(starts.getByLabel('Starts: year')).toHaveValue(String(year));
    await expect(starts).toContainText(`1 August ${year}`);
    // an impossible date is explained, not silently accepted
    await fillDate(page, 'Ends', `${year + 1}-02-31`);
    await expect(page.getByRole('group', { name: 'Ends', exact: true })).toContainText('That date does not exist');
    await page.getByLabel('Ends: day').fill('31');
    await page.getByLabel('Ends: month').selectOption('7');
    await page.locator('#s-reason').fill('Senate approved the calendar');
    await expect(page.getByTestId('session-needs')).toHaveCount(0);
    await page.getByTestId('session-add').click();
    const block = page.getByTestId(`session-${code}`);
    await expect(block).toContainText(`1 Aug ${year} to 31 Jul ${year + 1}`);

    // add a semester in a dialog: the cursor must stay where the person is typing
    await block.getByTestId(`add-semester-${code}`).click();
    const dlg = page.getByRole('dialog');
    const day = dlg.getByLabel('Starts: day');
    await day.pressSequentially('15');
    await expect(day).toBeFocused();
    await dlg.getByLabel('Starts: month').selectOption('8');
    const y = dlg.getByLabel('Starts: year');
    await y.click();
    for (const ch of String(year)) { await page.keyboard.type(ch); await expect(y).toBeFocused(); }
    await fillDate(dlg, 'Ends', `${year}-12-20`);
    await dlg.getByLabel(/^Reason/).fill('Semester one dates');
    await dlg.getByTestId('edit-save').click();
    await expect(dlg).toHaveCount(0);
    await expect(block.getByRole('row', { name: /Semester 1/ })).toContainText(`15 Aug ${year} to 20 Dec ${year}`);

    // a semester outside its session is refused with a clear reason, and the dialog stays open to fix it
    await block.getByTestId(`add-semester-${code}`).click();
    await fillDate(dlg, 'Starts', `${year + 2}-01-10`);
    await fillDate(dlg, 'Ends', `${year + 2}-05-15`);
    await dlg.getByLabel(/^Reason/).fill('Semester two dates');
    await dlg.getByTestId('edit-save').click();
    await expect(dlg).toContainText('must fall inside its academic session');
    await dlg.getByLabel('Starts: year').fill(String(year + 1));
    await dlg.getByLabel('Ends: year').fill(String(year + 1));
    await dlg.getByTestId('edit-save').click();
    await expect(dlg).toHaveCount(0);
    await expect(block.getByRole('row', { name: /Semester 2/ })).toBeVisible();

    // correct semester 1's end date
    await block.getByRole('row', { name: /Semester 1/ }).getByTestId('row-actions').click();
    await page.getByTestId('menu-edit').click();
    await expect(dlg.getByLabel('Ends: day')).toHaveValue('20');
    await dlg.getByLabel('Ends: day').fill('');
    await dlg.getByLabel('Ends: day').pressSequentially('22');
    await dlg.getByLabel(/^Reason/).fill('Senate moved the exams');
    await dlg.getByTestId('edit-save').click();
    await expect(dlg).toHaveCount(0);
    await expect(block.getByRole('row', { name: /Semester 1/ })).toContainText(`22 Dec ${year}`);

    // correct the session itself
    await block.getByTestId('row-actions').first().click();
    await page.getByTestId('menu-edit').click();
    await dlg.getByLabel('Ends: day').fill('15');
    await dlg.getByLabel('Ends: month').selectOption('8');
    await dlg.getByLabel(/^Reason/).fill('Year extended by two weeks');
    await dlg.getByTestId('edit-save').click();
    await expect(dlg).toHaveCount(0);
    await expect(block).toContainText(`15 Aug ${year + 1}`);

    // a session with semesters cannot be deleted; removing semesters first works
    await block.getByTestId('row-actions').first().click();
    await page.getByTestId('menu-delete').click();
    await dlg.getByLabel(/^Reason/).fill('Entered by mistake');
    await page.getByTestId('delete-confirm').click();
    await expect(dlg).toContainText('still has 2 semester');
    await dlg.getByRole('button', { name: 'Cancel' }).click();
    for (const n of [2, 1]) {
      await block.getByRole('row', { name: new RegExp(`Semester ${n}`) }).getByTestId('row-actions').click();
      await page.getByTestId('menu-delete').click();
      await dlg.getByLabel(/^Reason/).fill('Entered by mistake');
      await page.getByTestId('delete-confirm').click();
      await expect(dlg).toHaveCount(0);
    }
    await expect(block).toContainText('No semesters yet');
  });

  test('venues: codes are tidied as typed, hours and kind can be set and corrected', async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 900 });
    await adminUiLogin(page);
    await page.goto(page.url().replace(/#.*$/, '#/settings'));
    const vcode = `SR-${Date.now() % 100000}`;
    await page.getByLabel('Code', { exact: true }).fill(vcode.toLowerCase().replace('-', ' '));
    await expect(page.getByLabel('Code', { exact: true })).toHaveValue(vcode);
    await page.getByLabel('Name', { exact: true }).fill('Seminar Room');
    await page.getByLabel('Kind', { exact: true }).selectOption('OTHER');
    await page.getByLabel('Opens (optional)').fill('08:00');
    await expect(page.getByTestId('venue-needs')).toContainText('both opening and closing times');
    await page.getByLabel('Closes (optional)').fill('18:00');
    await page.locator('#v-reason').fill('New seminar room');
    await page.getByTestId('venue-add').click();
    const row = page.getByTestId('venues').getByRole('row', { name: new RegExp(vcode) });
    await expect(row).toContainText('08:00–18:00');
    await expect(row).toContainText('Other');

    await row.getByTestId('row-actions').click();
    await page.getByTestId('menu-edit').click();
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Kind').selectOption('LAB');
    await dlg.getByLabel('Closes').fill('20:00');
    await dlg.getByLabel(/^Reason/).fill('It is a computer lab now');
    await dlg.getByTestId('edit-save').click();
    await expect(dlg).toHaveCount(0);
    await expect(row).toContainText('Lab');
    await expect(row).toContainText('08:00–20:00');

    await row.getByTestId('row-actions').click();
    await page.getByTestId('menu-delete').click();
    await dlg.getByLabel(/^Reason/).fill('Test venue removed');
    await page.getByTestId('delete-confirm').click();
    await expect(dlg).toHaveCount(0);
    await expect(page.getByTestId('venues')).not.toContainText(vcode);
  });
});
