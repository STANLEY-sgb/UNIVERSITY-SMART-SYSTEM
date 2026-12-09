import { expect, test, type Page } from '@playwright/test';
import path from 'node:path';
import { ADMIN_URL, OPERATOR, adminUiLogin, axe, layoutProblems, operatorToken, provisionReader, readerSetup, student, walletLogin } from './helpers';

/**
 * The KIU Assistant in all three apps. The browser stack has no Gemini key, so answers come from basic mode
 * (the person's own records + the built-in how-to); the AI path and its privacy limits are covered by the API tests.
 */
const SHOTS = path.resolve(__dirname, '../../docs/screenshots');
const shot = (page: Page, name: string) => page.screenshot({ path: path.join(SHOTS, `${name}.jpg`), type: 'jpeg', quality: 70, animations: 'disabled', caret: 'hide' });

async function openAndAsk(page: Page, question: string) {
  await page.getByTestId('assistant-open').click();
  const panel = page.getByTestId('assistant');
  await expect(panel).toBeVisible();
  await page.getByTestId('assistant-input').fill(question);
  await page.getByTestId('assistant-input').press('Enter');
  await expect(panel.locator('.kiu-ai-msg.user')).toHaveText(question);
  await expect(panel.locator('.kiu-ai-msg.model')).toHaveCount(2, { timeout: 20_000 }); // greeting + answer
  return panel;
}

test.describe.configure({ mode: 'serial' });

test.describe('KIU Assistant', () => {
  test('a student is greeted by name and gets answers from their own records', async ({ page }) => {
    const s = student(9);
    await walletLogin(page, s);
    await page.getByTestId('assistant-open').click();
    const panel = page.getByTestId('assistant');
    await expect(panel.locator('.kiu-ai-msg.model').first()).toContainText(s.regNo);
    await expect(panel.getByRole('button', { name: 'Why was I refused?' })).toBeVisible();
    expect(await axe(page)).toEqual([]);
    await shot(page, '80-assistant-wallet-desktop');

    await panel.getByRole('button', { name: 'Why was I refused?' }).click();
    const answer = panel.locator('.kiu-ai-msg.model').nth(1);
    await expect(answer).toContainText(/Services you cannot use right now|eligible for every service/);
    await expect(answer).not.toContainText('student01'); // nobody else's records
    await shot(page, '81-assistant-wallet-answer-desktop');

    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await expect(page.getByTestId('assistant-open')).toBeFocused();
  });

  test('on a phone the panel fills the screen and the button clears the tab bar', async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await walletLogin(page, student(9));
    const fab = await page.getByTestId('assistant-open').boundingBox();
    const nav = await page.getByRole('navigation', { name: 'Primary' }).boundingBox();
    expect(fab!.y + fab!.height).toBeLessThanOrEqual(nav!.y);
    expect(await layoutProblems(page)).toEqual([]);
    await shot(page, '82-assistant-wallet-button-phone');

    const panel = await openAndAsk(page, 'I lost my phone, what do I do?');
    await expect(panel.locator('.kiu-ai-msg.model').nth(1)).toContainText('Report my card lost');
    const box = await panel.boundingBox();
    expect(box).toEqual({ x: 0, y: 0, width: 390, height: 844 });
    expect(await layoutProblems(page)).toEqual([]);
    await shot(page, '83-assistant-wallet-phone');
  });

  test('staff are greeted with their account and role, and pointed to their pages', async ({ page }) => {
    await adminUiLogin(page, OPERATOR);
    const panel = await openAndAsk(page, 'How do I issue a card?');
    await expect(panel.locator('.kiu-ai-msg.model').first()).toContainText(OPERATOR.email);
    await expect(panel.locator('.kiu-ai-msg.model').nth(1)).toContainText('Issue card');
    expect(await axe(page)).toEqual([]);
    await shot(page, '84-assistant-admin-desktop');
    await page.goto(`${ADMIN_URL}/#/students`);
    await expect(page.getByTestId('assistant')).toBeVisible(); // stays open across console pages
  });

  test('a reader asks the operator\'s name, then helps with the device', async ({ page, request }) => {
    const op = await operatorToken(request);
    const reader = await provisionReader(request, op, 'GATE', 'GATE-MAIN');
    await readerSetup(page, reader);
    await page.getByTestId('assistant-open').click();
    const panel = page.getByTestId('assistant');
    await expect(panel.getByText('what is your name?')).toBeVisible();
    await panel.getByLabel('Your name').fill('Okello');
    await panel.getByRole('button', { name: 'Start' }).click();
    await expect(panel.locator('.kiu-ai-msg.model').first()).toContainText('Hello Okello');
    await expect(panel.locator('.kiu-ai-msg.model').first()).toContainText('Campus Gate');
    await page.getByTestId('assistant-input').fill('The camera will not start');
    await page.getByTestId('assistant-input').press('Enter');
    await expect(panel.locator('.kiu-ai-msg.model').nth(1)).toContainText('allow the camera');
    expect(await axe(page)).toEqual([]);
    await shot(page, '85-assistant-reader-desktop');
  });
});
