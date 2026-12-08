import base from './playwright.config';

/** Same real stack as the browser tests, but runs the documentation walkthrough in e2e/docs (pnpm docs:shots). */
export default { ...base, testDir: './docs', testMatch: '*.shots.ts', outputDir: './.results-docs', use: { ...base.use, actionTimeout: 15_000, navigationTimeout: 30_000 }, timeout: 40 * 60_000 };
