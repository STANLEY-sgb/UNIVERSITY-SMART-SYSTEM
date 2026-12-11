/**
 * Cookie-session API client for browsers: HttpOnly cookies carry the tokens (never readable by this script),
 * and unsafe requests echo the double-submit CSRF cookie in X-CSRF-Token.
 * Offline-first: the student's own records are kept on the phone, so the card, access and history open with no
 * connection (the QR code is signed on the phone itself and never needs the network).
 */
import { createOfflineClient } from '@kiu/ui';

export const BASE_URL: string = (import.meta.env.VITE_API_URL as string | undefined) ?? 'http://localhost:4000';

export class ApiError extends Error {
  constructor(readonly status: number, readonly code: string, message: string, readonly details?: unknown) { super(message); }
}

const csrf = () => document.cookie.split('; ').find((c) => c.startsWith('kiu_csrf='))?.split('=')[1] ?? '';

const REQUEST_TIMEOUT_MS = 20_000;

async function raw(method: string, path: string, body?: unknown, extra: Record<string, string> = {}): Promise<Response> {
  const unsafe = method !== 'GET';
  return fetch(`${BASE_URL}/api/v1${path}`, {
    method, credentials: 'include',
    headers: { ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}), ...(unsafe ? { 'X-CSRF-Token': csrf() } : {}), ...extra },
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
    // a server that does not answer within 20 s is treated as unreachable (the client retries once)
    signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });
}

let refreshing: Promise<boolean> | null = null;
async function refresh(): Promise<boolean> {
  refreshing ??= raw('POST', '/auth/refresh', {}).then((r) => r.ok).catch(() => false).finally(() => { refreshing = null; });
  return refreshing;
}

export const offline = createOfflineClient({
  dbName: 'kiu-wallet-offline',
  send: raw,
  refresh,
  toError: (status, json) => new ApiError(status, json?.code ?? 'ERROR', json?.message ?? `Request failed (${status})`, json?.details),
  offlineError: (message) => new ApiError(0, 'OFFLINE', message),
  // Marking notifications read can wait. Reporting a card lost, activating and signing in must reach the server now.
  queueLabel: (method, path) => (method === 'POST' && path === '/me/notifications/read-all' ? 'Mark notifications read' : null),
  maxAgeMs: 30 * 24 * 3600_000,
});

export function api<T = any>(method: 'GET' | 'POST', path: string, body?: unknown): Promise<T> {
  return offline.request<T>(method, path, body);
}
