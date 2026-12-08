import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

/**
 * Loads the nearest `.env` (walking up from this file to the workspace root) using Node's built-in
 * loader. Variables already present in the environment win, so real deployments are unaffected.
 * Then applies APP_TIMEZONE (e.g. Africa/Kampala): lecture and meal windows, opening hours and report days are
 * campus wall-clock times, but hosts such as Vercel run in UTC and may not let `TZ` itself be configured.
 */
export function loadDotenv(): void {
  let dir = __dirname;
  for (let i = 0; i < 6; i++) {
    const candidate = join(dir, '.env');
    if (existsSync(candidate)) {
      process.loadEnvFile(candidate);
      break;
    }
    const parent = dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  if (process.env.APP_TIMEZONE) process.env.TZ = process.env.APP_TIMEZONE;
}
