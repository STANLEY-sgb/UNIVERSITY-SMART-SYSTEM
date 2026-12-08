import 'reflect-metadata';
import type { IncomingMessage, ServerResponse } from 'node:http';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { createApp } from './bootstrap';
import { loadDotenv } from './config/dotenv';
import { loadEnv } from './config/env';

// Vercel entry point. Deliberately compiled by the normal `nest build` (tsc), not re-transformed
// by Vercel's esbuild function bundler: esbuild doesn't support `emitDecoratorMetadata`, which
// Nest's DI relies on, so decorated classes must already be plain JS before Vercel touches them.
// The thin shim at apps/api/api/index.js just requires this file's compiled dist/ output.

let appPromise: Promise<NestExpressApplication> | undefined;

async function getApp(): Promise<NestExpressApplication> {
  if (!appPromise) {
    appPromise = (async () => {
      loadDotenv(); // no-op on Vercel (no .env is deployed); env vars come from the project settings
      const app = await createApp(loadEnv());
      await app.init(); // no app.listen() here — Vercel owns the socket
      return app as NestExpressApplication;
    })();
  }
  return appPromise;
}

// vercel.json rewrites /api/:path* to this one function and appends the match as `?path=…`; drop it so
// it doesn't reach the strict query validation (forbidNonWhitelisted). Only removed when it is exactly
// the value Vercel added, so a genuine `path` query parameter survives.
function stripRewriteParam(req: IncomingMessage): void {
  const url = new URL(req.url ?? '/', 'http://local');
  const added = url.pathname.replace(/^\/api\/?/, '');
  if (url.searchParams.getAll('path').at(-1) !== added) return;
  const values = url.searchParams.getAll('path').slice(0, -1);
  url.searchParams.delete('path');
  for (const v of values) url.searchParams.append('path', v);
  req.url = url.pathname + url.search;
}

export default async function handler(req: IncomingMessage, res: ServerResponse): Promise<void> {
  stripRewriteParam(req);
  const app = await getApp();
  app.getHttpAdapter().getInstance()(req, res);
}
