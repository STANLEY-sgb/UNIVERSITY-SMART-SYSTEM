/**
 * Cookie-session API client for browsers: HttpOnly cookies carry the tokens (never readable by this script),
 * and unsafe requests echo the double-submit CSRF cookie in X-CSRF-Token.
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

/**
 * Everyday record changes a member of staff may make while offline. They are kept on this device and sent, in order,
 * when the connection returns (each with an Idempotency-Key, so a resend never applies twice). Anything that must be
 * answered on the spot (issuing cards and their codes, reader secrets, overrides at a gate, rules, accounts, imports)
 * still needs a connection.
 */
const OFFLINE_WRITES: [string, RegExp, string][] = [
  ['PATCH', /^\/finance\/students\/[^/]+$/, 'Finance update'],
  ['PATCH', /^\/registry\/students\/[^/]+\/registration$/, 'Semester registration'],
  ['PATCH', /^\/students\/[^/]+\/status$/, 'Student status change'],
  ['POST', /^\/students$/, 'New student'],
  ['POST', /^\/enrolments$/, 'Course enrolment'],
  ['POST', /^\/enrolments\/[^/]+\/remove$/, 'Remove enrolment'],
  ['POST', /^\/hostels\/allocations$/, 'Hostel room allocation'],
  ['POST', /^\/hostels\/allocations\/[^/]+\/end$/, 'End hostel allocation'],
  ['POST', /^\/library\/loans$/, 'Library loan'],
  ['POST', /^\/library\/loans\/[^/]+\/return$/, 'Library return'],
  ['POST', /^\/alerts\/[^/]+\/ack$/, 'Alert acknowledgement'],
  ['PATCH', /^\/cafeteria\/sittings\/[^/]+$/, 'Meal sitting times'],
  ['POST', /^\/lectures$/, 'Timetable lecture'],
  ['POST', /^\/lectures\/[^/]+\/remove$/, 'Remove lecture'],
];

export const offline = createOfflineClient({
  dbName: 'kiu-console-offline',
  send: raw,
  refresh,
  toError: (status, json) => new ApiError(status, json?.code ?? 'ERROR', json?.message ?? `Request failed (${status})`, json?.details),
  offlineError: (message) => new ApiError(0, 'OFFLINE', message),
  queueLabel: (method, path) => OFFLINE_WRITES.find(([m, re]) => m === method && re.test(path))?.[2] ?? null,
  maxAgeMs: 7 * 24 * 3600_000, // staff data older than a week is not shown offline
});

/** Calls the API. Offline, a GET returns this device's saved copy and an allowed change is queued (resolves to QUEUED). */
export function api<T = any>(method: 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE', path: string, body?: unknown): Promise<T> {
  return offline.request<T>(method, path, body);
}

/** Download a file from an authenticated GET endpoint (cookies carry the session) and hand it to the browser. */
export async function download(path: string, fallbackName: string): Promise<void> {
  let res = await raw('GET', path);
  if (res.status === 401 && (await refresh())) res = await raw('GET', path);
  if (!res.ok) {
    const j = await res.json().catch(() => null);
    throw new ApiError(res.status, j?.code ?? 'ERROR', j?.message ?? `Download failed (${res.status})`);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get('content-disposition') ?? '')?.[1] ?? fallbackName;
  const url = URL.createObjectURL(await res.blob());
  const a = document.createElement('a');
  a.href = url; a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
