import { CloudOff, RefreshCw, Sparkles, TriangleAlert, X } from 'lucide-react';
import { useEffect, useState, useSyncExternalStore } from 'react';

/**
 * Offline support shared by the console and the wallet.
 * - LocalStore: IndexedDB on this device (memory if the browser refuses storage, e.g. some private windows).
 * - net: what the screen should say about the connection, saved data and changes waiting to sync.
 * - OfflineBar: that message, plus "Sync now" and the changes the server refused.
 */

export class LocalStore {
  private dbp: Promise<IDBDatabase> | null = null;
  private memory = new Map<string, unknown>();
  constructor(private readonly name: string) {}

  private db(): Promise<IDBDatabase> {
    this.dbp ??= new Promise((resolve, reject) => {
      if (typeof indexedDB === 'undefined') { reject(new Error('no indexedDB')); return; }
      const r = indexedDB.open(this.name, 1);
      r.onupgradeneeded = () => { for (const s of ['cache', 'outbox', 'failed']) r.result.createObjectStore(s); };
      r.onsuccess = () => resolve(r.result);
      r.onerror = () => reject(r.error);
    });
    return this.dbp;
  }
  private async run<T>(store: string, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest): Promise<T> {
    const db = await this.db();
    return new Promise<T>((resolve, reject) => {
      const req = fn(db.transaction(store, mode).objectStore(store));
      req.onsuccess = () => resolve(req.result as T);
      req.onerror = () => reject(req.error);
    });
  }
  async get<T>(store: string, key: string): Promise<T | undefined> {
    try { return await this.run<T | undefined>(store, 'readonly', (s) => s.get(key)); } catch { return this.memory.get(`${store}|${key}`) as T | undefined; }
  }
  async put(store: string, key: string, value: unknown): Promise<void> {
    try { await this.run(store, 'readwrite', (s) => s.put(value, key)); } catch { this.memory.set(`${store}|${key}`, value); }
  }
  async del(store: string, key: string): Promise<void> {
    try { await this.run(store, 'readwrite', (s) => s.delete(key)); } catch { this.memory.delete(`${store}|${key}`); }
  }
  async values<T>(store: string): Promise<T[]> {
    try { return await this.run<T[]>(store, 'readonly', (s) => s.getAll()); } catch { return [...this.memory.entries()].filter(([k]) => k.startsWith(`${store}|`)).map(([, v]) => v as T); }
  }
  async clear(store: string): Promise<void> {
    try { await this.run(store, 'readwrite', (s) => s.clear()); } catch { for (const k of [...this.memory.keys()]) if (k.startsWith(`${store}|`)) this.memory.delete(k); }
  }
}

/** A change made while offline, sent later with its id as the Idempotency-Key so it can never apply twice. */
export interface OutboxItem { id: string; owner: string; method: string; path: string; body?: unknown; label: string; at: number; error?: string }

export interface NetState {
  online: boolean;
  /** When the oldest saved copy currently on screen was downloaded (null when everything is live). */
  savedAt: number | null;
  pending: number;
  failed: OutboxItem[];
  syncing: boolean;
  lastSync: number | null;
}

function createNet() {
  let state: NetState = { online: typeof navigator === 'undefined' ? true : navigator.onLine, savedAt: null, pending: 0, failed: [], syncing: false, lastSync: null };
  const subs = new Set<() => void>();
  return {
    get: () => state,
    set(patch: Partial<NetState>) { state = { ...state, ...patch }; subs.forEach((f) => f()); },
    subscribe(f: () => void) { subs.add(f); return () => { subs.delete(f); }; },
    /** A request reached the server. */
    reached() { if (!state.online || state.savedAt !== null) this.set({ online: true, savedAt: null }); },
    /** A request could not reach the server; `savedAt` is the age of the copy shown instead, if any. */
    unreachable(savedAt?: number) { this.set({ online: false, savedAt: savedAt === undefined ? state.savedAt : Math.min(savedAt, state.savedAt ?? savedAt) }); },
  };
}
export const net = createNet();
export const useNet = (): NetState => useSyncExternalStore(net.subscribe, net.get, net.get);

/** fetch() rejects (TypeError) only when the server could not be reached at all; a timed-out request counts too. */
export const isNetworkFailure = (e: unknown) => e instanceof TypeError || (e instanceof DOMException && (e.name === 'AbortError' || e.name === 'TimeoutError'));

/** The device has a connection, so a failure means the KIU server (or the route to it) did not answer, not that we are offline. */
const deviceOnline = () => typeof navigator === 'undefined' || navigator.onLine;
const UNREACHABLE = 'Could not reach the KIU server. Your internet connection is working, but the server did not answer in time (a slow or unstable network). Please try again in a moment.';

export const newIdempotencyKey = () =>
  (typeof crypto !== 'undefined' && 'randomUUID' in crypto ? crypto.randomUUID() : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`).replace(/[^A-Za-z0-9_-]/g, '');

/** Fired after queued changes reach the server, so open pages reload their data. */
export const SYNCED_EVENT = 'kiu:synced';

const time = (ms: number) => new Date(ms).toLocaleString([], { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

/** Connection banner: offline notice, how old the shown data is, changes waiting, and refused changes. */
/** The bundle this page is running: Vite fingerprints it, so a new deploy has a different file name. */
const runningBundle = () => (document.querySelector<HTMLScriptElement>('script[type="module"][src]')?.getAttribute('src') ?? '');

/**
 * Updates go live without stopping the system: a new deploy replaces the old one atomically while requests keep being
 * served. A page that was already open keeps the old code, so this checks every few minutes (and when the tab comes
 * back into view) whether a newer version is published and offers a one-click reload. Nothing is lost: saved and
 * queued changes live on the device.
 */
export function UpdateNotice({ everyMs = 5 * 60_000 }: { everyMs?: number }) {
  const [fresh, setFresh] = useState(false);
  useEffect(() => {
    const mine = runningBundle();
    if (!mine || !/-[\w-]{6,}\.js$/.test(mine)) return; // development server: nothing to compare
    let alive = true;
    const check = async () => {
      if (document.hidden || !navigator.onLine) return;
      try {
        const html = await (await fetch(location.pathname.replace(/[^/]*$/, ''), { cache: 'no-store', headers: { accept: 'text/html' } })).text();
        const live = /<script[^>]+type="module"[^>]+src="([^"]+)"/.exec(html)?.[1];
        if (alive && live && live !== mine) setFresh(true);
      } catch { /* offline or server busy: try again later */ }
    };
    const id = window.setInterval(() => void check(), everyMs);
    const vis = () => { if (!document.hidden) void check(); };
    document.addEventListener('visibilitychange', vis);
    return () => { alive = false; clearInterval(id); document.removeEventListener('visibilitychange', vis); };
  }, [everyMs]);
  if (!fresh) return null;
  return (
    <div className="kiu-offline" role="status" aria-live="polite" data-testid="update-notice">
      <p><Sparkles size={18} aria-hidden /> <span><strong>A new version of KIU is available.</strong> Reload to get the latest features and fixes.</span>
        <button type="button" className="kiu-btn" onClick={() => location.reload()}>Reload now</button></p>
    </div>
  );
}

export function OfflineBar({ onSync, onDismiss, offlineNote }: { onSync: () => void; onDismiss: (id: string) => void; offlineNote?: string }) {
  const s = useNet();
  const [, tick] = useState(0);
  useEffect(() => { const id = window.setInterval(() => tick((n) => n + 1), 60_000); return () => clearInterval(id); }, []);
  if (s.online && !s.pending && !s.failed.length && !s.syncing) return null;
  return (
    <div className="kiu-offline" role="status" aria-live="polite" data-testid="offline-bar" data-online={s.online} data-pending={s.pending}>
      {!s.online && (
        <p><CloudOff size={18} aria-hidden /> <span><strong>{deviceOnline() ? 'The KIU server is not answering right now.' : "You're offline."}</strong> {s.savedAt ? `Showing information saved on this device (${time(s.savedAt)}).` : 'Showing what is saved on this device.'} {offlineNote}</span></p>
      )}
      {(s.pending > 0 || s.syncing) && (
        <p>
          <RefreshCw size={18} aria-hidden className={s.syncing ? 'kiu-spin' : undefined} />
          <span data-testid="pending-count">{s.syncing ? 'Sending saved changes…' : `${s.pending} change${s.pending === 1 ? '' : 's'} saved on this device, sent automatically when the connection returns.`}</span>
          {!s.syncing && s.online && <button type="button" className="kiu-btn secondary" onClick={onSync}>Sync now</button>}
        </p>
      )}
      {s.failed.map((f) => (
        <p key={f.id} className="failed" data-testid="sync-failed">
          <TriangleAlert size={18} aria-hidden />
          <span><strong>Not saved: {f.label}</strong> ({time(f.at)}). The server refused it: {f.error}. Please make this change again.</span>
          <button type="button" className="kiu-iconbtn" aria-label={`Dismiss: ${f.label}`} onClick={() => onDismiss(f.id)}><X size={16} aria-hidden /></button>
        </p>
      ))}
    </div>
  );
}

/** What a queued write resolves to: the change is stored on the device and will be sent later. */
export const QUEUED = Object.freeze({ queued: true as const });
export const isQueued = (x: unknown): x is typeof QUEUED => !!x && typeof x === 'object' && (x as { queued?: unknown }).queued === true;

interface Cached { data: unknown; at: number }

/**
 * Wraps an app's HTTP client with offline behaviour:
 * - every successful GET is saved on this device (per signed-in person) and served when the server cannot be reached;
 * - writes listed by `queueLabel` are kept in an outbox when offline and sent in order once the connection returns,
 *   each with its own Idempotency-Key, so a resend can never apply a change twice;
 * - everything else that needs the server says so plainly instead of failing silently.
 */
export function createOfflineClient(o: {
  dbName: string;
  send: (method: string, path: string, body: unknown, headers: Record<string, string>) => Promise<Response>;
  refresh: () => Promise<boolean>;
  toError: (status: number, json: { code?: string; message?: string; details?: unknown } | null) => Error;
  offlineError: (message: string) => Error;
  queueLabel: (method: string, path: string) => string | null;
  maxAgeMs: number;
  cacheable?: (path: string) => boolean;
}) {
  const store = new LocalStore(o.dbName);
  let owner: string | null = null;
  let syncing = false;
  const cacheable = (path: string) => !path.startsWith('/assistant') && (o.cacheable?.(path) ?? true);
  const cacheKey = (path: string) => (path === '/auth/me' ? 'me' : owner ? `${owner}|${path}` : null);

  const sendRetrying = async (method: string, path: string, body: unknown, headers: Record<string, string>) => {
    try { return await o.send(method, path, body, headers); } catch (e) {
      // writes carry an Idempotency-Key, so a resend can never apply a change twice
      if (!isNetworkFailure(e) || !deviceOnline()) throw e;
      await new Promise((r) => setTimeout(r, 1200));
      return o.send(method, path, body, headers);
    }
  };
  const fetchWithRefresh = async (method: string, path: string, body: unknown, headers: Record<string, string> = {}) => {
    let res = await sendRetrying(method, path, body, headers);
    // access tokens are short-lived: rotate once on an expired token
    if (res.status === 401 && !path.startsWith('/auth/') && (await o.refresh())) res = await sendRetrying(method, path, body, headers);
    return res;
  };
  const parse = async (res: Response) => {
    if (res.status === 204) return undefined;
    const text = await res.text();
    const json = text ? JSON.parse(text) : null;
    if (!res.ok) throw o.toError(res.status, json);
    return json;
  };

  async function counts() {
    const mine = <T extends OutboxItem>(xs: T[]) => xs.filter((x) => x.owner === owner).sort((a, b) => a.at - b.at);
    net.set({ pending: mine(await store.values<OutboxItem>('outbox')).length, failed: mine(await store.values<OutboxItem>('failed')) });
  }

  async function request<T>(method: string, path: string, body?: unknown): Promise<T> {
    if (method === 'GET') {
      let res: Response;
      try { res = await fetchWithRefresh(method, path, body); } catch (e) {
        if (!isNetworkFailure(e)) throw e;
        const key = cacheKey(path);
        const hit = key ? await store.get<Cached>('cache', key) : undefined;
        if (hit && Date.now() - hit.at < o.maxAgeMs) { net.unreachable(hit.at); return hit.data as T; }
        net.unreachable();
        throw o.offlineError(deviceOnline() ? UNREACHABLE : 'You are offline, and this has not been saved on this device yet. Open it once while online and it will be available offline next time.');
      }
      net.reached();
      const data = await parse(res);
      const key = cacheKey(path);
      if (key && cacheable(path)) void store.put('cache', key, { data, at: Date.now() } satisfies Cached);
      if (net.get().pending && !syncing) void syncNow();
      return data as T;
    }
    const id = newIdempotencyKey();
    let res: Response;
    try { res = await fetchWithRefresh(method, path, body, { 'Idempotency-Key': id }); } catch (e) {
      if (!isNetworkFailure(e)) throw e;
      net.unreachable();
      const label = o.queueLabel(method, path);
      if (label && owner) {
        await store.put('outbox', id, { id, owner, method, path, body, label, at: Date.now() } satisfies OutboxItem);
        await counts();
        return QUEUED as T;
      }
      throw o.offlineError(deviceOnline() ? UNREACHABLE : 'You are offline. This action needs a connection to the server; please try again when you are back online.');
    }
    net.reached();
    return (await parse(res)) as T;
  }

  /** Sends saved changes in the order they were made. Stops at the first sign of no connection and tries again later. */
  async function syncNow(): Promise<void> {
    if (syncing || !owner) return;
    const items = (await store.values<OutboxItem>('outbox')).filter((i) => i.owner === owner).sort((a, b) => a.at - b.at);
    if (!items.length) { await counts(); return; }
    syncing = true;
    net.set({ syncing: true });
    let sent = 0;
    try {
      for (const it of items) {
        let res: Response;
        try { res = await fetchWithRefresh(it.method, it.path, it.body, { 'Idempotency-Key': it.id }); } catch (e) {
          if (isNetworkFailure(e)) { net.unreachable(); break; }
          throw e;
        }
        net.reached();
        if (res.ok) { await store.del('outbox', it.id); sent++; continue; }
        const j = (await res.json().catch(() => null)) as { code?: string; message?: string } | null;
        // not signed in any more, server trouble, rate limit, or the same change still running: keep it and retry later
        if (res.status === 401 || res.status === 429 || res.status >= 500 || j?.code === 'REQUEST_IN_PROGRESS') break;
        // refused on its merits (validation, permission, conflict): it will never succeed as is, so tell the person
        await store.del('outbox', it.id);
        await store.put('failed', it.id, { ...it, error: j?.message ?? `HTTP ${res.status}` } satisfies OutboxItem);
      }
    } finally {
      syncing = false;
      net.set({ syncing: false, lastSync: Date.now() });
      await counts();
      if (sent && typeof window !== 'undefined') window.dispatchEvent(new Event(SYNCED_EVENT));
    }
  }

  if (typeof window !== 'undefined') {
    window.addEventListener('online', () => void syncNow());
    window.setInterval(() => { if (net.get().pending) void syncNow(); }, 30_000);
  }

  return {
    request, syncNow,
    /** Who is signed in: saved data and queued changes belong to one person. */
    setOwner(id: string | null) { owner = id; void counts().then(() => syncNow()); },
    async dismiss(id: string) { await store.del('failed', id); await counts(); },
    /** On sign-out: remove the saved copies of records from this device. Unsent changes stay, for the same person's next sign-in. */
    async forget() { owner = null; await store.clear('cache'); net.set({ pending: 0, failed: [], savedAt: null }); },
  };
}
