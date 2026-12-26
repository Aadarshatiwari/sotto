import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { Directory, File, Paths } from 'expo-file-system';
import * as Network from 'expo-network';
import * as SQLite from 'expo-sqlite';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppRegistry, AppState } from 'react-native';
import service from '../../modules/call-service';
import core from '../../modules/secure-core';
import { HttpApi, OfflineError, type Registered } from '../core/api.ts';
import { type Arg, type Db, migrate } from '../core/db.ts';
import { type CallSignal, Engine } from '../core/engine.ts';
import { share } from '../core/share.ts';
import { dropPhoto, dropPhotos } from './photos.ts';

export const apiUrl = Constants.expoConfig?.extra?.apiUrl as string;
export type Me = Registered;
export type Net = 'connecting' | 'online' | 'offline';
type State = { phase: 'loading' | 'signedOut' | 'ready' | 'broken'; me: Me | null; net: Net; signedOutRemotely: boolean };

let state: State = { phase: 'loading', me: null, net: 'connecting', signedOutRemotely: false };
const subs = new Set<() => void>();
const set = (p: Partial<State>) => { state = { ...state, ...p }; subs.forEach((f) => f()); };
export const useApp = () => useSyncExternalStore((f) => { subs.add(f); return () => subs.delete(f); }, () => state);

const dataSubs = new Set<(peer?: string) => void>();
/** Recent results, so a screen that opens again has something to show at once. Any change removes what it touches: deleted messages must not flash up. */
const recent = new Map<string, { v: unknown; peer?: string }>(); let version = 0;
const remember = (key: string, v: unknown, peer?: string) => { recent.delete(key); recent.set(key, { v, peer }); for (const k of recent.keys()) { if (recent.size <= 40) break; recent.delete(k); } };
const changed = (peer?: string) => { version++; for (const [k, x] of recent) if (!peer || !x.peer || x.peer === peer) recent.delete(k); dataSubs.forEach((f) => f(peer)); };
/** Runs a query ahead of time for the screen that is about to open. */
export function warm<T>(key: string, q: () => Promise<T>, peer?: string): void { if (recent.has(key)) return; const at = version; void q().then((v) => { if (at === version) remember(key, v, peer); }, () => {}); }

export const api = new HttpApi(apiUrl, () => state.me?.session ?? null, () => { void signedOut(); });
let sql: SQLite.SQLiteDatabase | null = null;
export let db: Db;
export let engine: Engine;

let callSignal: (s: CallSignal) => void = () => {}, erasing: () => void = () => {}, moved: () => void = () => {}, news: (what: 'message' | 'request') => void = () => {};
/** The call code registers itself here, so that this file does not depend on it. */
export const onCallSignal = (f: (s: CallSignal) => void) => { callSignal = f; };
export const onErase = (f: () => void) => { erasing = f; };
/** Runs when something arrived that the person should be told about. */
export const onNews = (f: typeof news) => { news = f; };
/** Runs when the phone has a new network and the old connections are closed. */
export const onMoved = (f: () => void) => { moved = f; };

const mediaDir = new Directory(Paths.document, 'media');
/** Decrypted copies for the video player and other apps live here only while they are open. */
export const openDir = new Directory(Paths.cache, 'open');
export const mediaFile = (name: string) => new File(mediaDir, name);

async function openDb(): Promise<void> {
  if (sql) return;
  const s = await SQLite.openDatabaseAsync('messages.db');
  // Without SQLCipher the key would be silently ignored and messages stored in the clear, so refuse to go on.
  if (!(await s.getFirstAsync<{ cipher_version: string }>('PRAGMA cipher_version'))?.cipher_version) { await s.closeAsync(); throw new Error('no cipher'); }
  await s.execAsync(`PRAGMA key = "x'${await core.messageDbKey()}'"`);
  await s.execAsync('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA temp_store = MEMORY;');
  // Transactions queue behind each other. Single statements may interleave; the engine only relies on transactions for atomicity.
  let chain: Promise<unknown> = Promise.resolve();
  const next: Db = {
    run: async (q, ...a) => (await s.runAsync(q, a as Arg[])).changes,
    all: (q, ...a) => s.getAllAsync(q, a as Arg[]),
    get: (q, ...a) => s.getFirstAsync(q, a as Arg[]),
    tx: <T,>(fn: () => Promise<T>) => { const p = chain.then(async () => { await s.execAsync('BEGIN'); try { const r = await fn(); await s.execAsync('COMMIT'); return r; } catch (e) { await s.execAsync('ROLLBACK'); throw e; } }); chain = p.catch(() => {}); return p; },
  };
  await migrate(next, (q) => s.execAsync(q));
  if (!mediaDir.exists) mediaDir.create({ intermediates: true });
  sql = s; db = next;
  engine = new Engine({ db, api, crypto: core, uuid: Crypto.randomUUID, now: Date.now, changed, onCall: (s) => callSignal(s), onNews: (what) => news(what), files: {
    uri: (n) => mediaFile(n).uri, remove: async (n) => { dropPhoto(n); const f = mediaFile(n); if (f.exists) f.delete(); },
    freeBytes: () => Paths.availableDiskSpace, size: (n) => { const f = mediaFile(n); return f.exists ? (f.size ?? -1) : -1; } } });
}
/** Removes decrypted leftovers, for example after a crash while a video was open. The library caches should stay empty; clearing them is a second line. */
export function clearTemporary(): void {
  for (const n of ['http-cache', 'image_manager_disk_cache', 'open', 'ImagePicker', 'ImageManipulator', 'DocumentPicker', 'Audio', 'Camera']) { try { const d = new Directory(Paths.cache, n); if (d.exists) d.delete(); } catch {} }
}

let booting: Promise<void> | null = null;
export function boot(): Promise<void> {
  booting ??= (async () => {
    try {
      clearTemporary();
      const saved = await core.getSecret('me');
      if (!saved) return set({ phase: 'signedOut' });
      await openDb(); set({ me: JSON.parse(saved) as Me, phase: 'ready' }); start();
    } catch { set({ phase: 'broken' }); }
  })();
  return booting;
}
/** Also used to sign in again on the same phone: the identity already exists then, so history and safety numbers stay. */
export async function finishSignUp(setupToken: string, username?: string, invite?: string): Promise<void> {
  const id = await core.createIdentity();
  const me = await api.register({ setupToken, ...(username ? { username } : {}), ...(invite ? { invite } : {}), registrationId: id.registrationId, identityKey: id.identityKey, keys: await core.generateKeys(100) });
  await core.setSecret('account_id', me.accountId); await core.setSecret('me', JSON.stringify(me));
  await openDb(); set({ me, phase: 'ready', signedOutRemotely: false, net: 'connecting' }); start();
}
/** Contacts keep the chat: people are known by their account, not by their name. */
export async function rename(username: string): Promise<void> {
  await api.rename(username); if (!state.me) return;
  const me = { ...state.me, username }; await core.setSecret('me', JSON.stringify(me)); set({ me });
}
/** The server no longer accepts this phone. History stays readable. */
async function signedOut() { stop(); set({ signedOutRemotely: true, net: 'offline' }); }
export async function eraseEverything(): Promise<void> {
  erasing(); stop(); recent.clear(); dropPhotos(); version++;
  if (sql) { await sql.closeAsync(); sql = null; await SQLite.deleteDatabaseAsync('messages.db').catch(() => {}); }
  clearTemporary(); if (mediaDir.exists) mediaDir.delete();
  await core.wipe(); booting = null; set({ phase: 'signedOut', me: null, signedOutRemotely: false });
}

// ---- Connection: a socket for hints, HTTP for data, growing pauses between attempts. ----
let ws: WebSocket | null = null, retry: ReturnType<typeof setTimeout> | null = null, sweepTimer: ReturnType<typeof setTimeout> | null = null, wait = 1000, active = false, epoch = 0;
let appSub: { remove(): void } | null = null, netSub: { remove(): void } | null = null, left = 0, network = '', renewing: Promise<void> | null = null;
/** Android closes or freezes connections of apps in the background without telling them. */
const AWAY_MS = 20_000;
function start() {
  if (active) return; active = true; connect(); void sweep(); void engine.replenishKeys().catch(() => {});
  appSub = AppState.addEventListener('change', (s) => { if (s === 'background') { dropPhotos(); left = Date.now(); if (!told) rest(); } if (s === 'active') { resting = false; returned(); wait = 1000; if (!ws || (left && Date.now() - left > AWAY_MS)) void renew(false); else void syncNow(); left = 0; void sweep(); } });
  network = ''; netSub = Network.addNetworkStateListener(onNetwork); void Network.getNetworkStateAsync().then((n) => { network ||= name(n); }, () => {});
}
function stop() { active = false; epoch++; if (retry) clearTimeout(retry); if (sweepTimer) clearTimeout(sweepTimer); ws?.close(); ws = null; appSub?.remove(); appSub = null; netSub?.remove(); netSub = null; }
const name = (n: Network.NetworkState) => (n.isConnected ? String(n.type) : 'none');
/** Android reports every change of signal strength too. Only another network, or having one again, matters here. */
function onNetwork(n: Network.NetworkState) {
  const now = name(n), before = network; if (now === before) return; network = now;
  if (now === 'none') return set({ net: 'offline' }); if (before) void renew(true);
}
/** Leaves the old connections, which may be dead without looking it, and starts again on the network the phone has now. */
function renew(files: boolean): Promise<void> {
  return (renewing ??= (async () => {
    wait = 1000; epoch++; if (retry) clearTimeout(retry); const old = ws; ws = null; old?.close();
    await core.renewConnections(files).catch(() => {}); await engine.idle();
  })().finally(() => { renewing = null; if (!active) return; connect(); void syncNow(); if (files) moved(); }));
}
// ---- In the background. With push, an open socket does harm: Android freezes the app, and the server would believe that it still listens. ----
let push = false, resting = false, busy = () => false;
export const usePush = () => { push = true; };
/** Tells whether there is a call, which needs the socket even in the background. */
export const onBusy = (f: () => boolean) => { busy = f; };
export function rest() { if (!push || AppState.currentState === 'active' || busy()) return; resting = true; epoch++; if (retry) clearTimeout(retry); ws?.close(); ws = null; }
/** A call rings or runs: listen again, so that the other side can answer or hang up. */
export function unrest() { if (!resting) return; resting = false; connect(); }
function connect() {
  if (!active || ws || renewing || resting || !state.me) return; if (retry) clearTimeout(retry); const mine = ++epoch;
  // React Native accepts headers here; the token must never go in the URL.
  const s = new (WebSocket as unknown as new (u: string, p: undefined, o: object) => WebSocket)(apiUrl.replace(/^http/, 'ws') + '/v1/ws', undefined, { headers: { authorization: `Bearer ${state.me.session}` } });
  ws = s;
  s.onopen = () => { if (mine !== epoch) return; wait = 1000; void syncNow(); };
  s.onmessage = (e) => { try { const m = JSON.parse(String(e.data)) as { what?: string }; if (m.what === 'keys') void engine.replenishKeys().catch(() => {}); else void syncNow(); } catch {} };
  s.onclose = (e) => {
    if (mine !== epoch) return; ws = null; if (e.code === 4001) return void signedOut(); set({ net: 'offline' });
    if (active) { retry = setTimeout(connect, wait * (0.7 + Math.random() * 0.6)); wait = Math.min(wait * 2, 60_000); }
  };
  s.onerror = () => {};
}
export async function syncNow(): Promise<boolean> { try { return await syncOnce(); } finally { void checkUnsent(); } }
async function syncOnce(): Promise<boolean> { let reached = false; try { await engine.sync(); reached = true; if (!state.signedOutRemotely) set({ net: 'online' }); await engine.transfers(); return true; } catch (e) { if (renewing) return false; if (!reached && e instanceof OfflineError && !e.answered) await core.renewConnections(false).catch(() => {}); if (!state.signedOutRemotely) { if (!reached) set({ net: 'offline' }); if (active && !resting) { if (retry) clearTimeout(retry); retry = setTimeout(() => { if (ws) void syncNow(); else connect(); }, wait); wait = Math.min(wait * 2, 60_000); } } return false; } }

// ---- Leaving the app while something is still being sent. ----
let preparing = 0, returned = () => {};
/** Work on a file before it is in the queue: shrinking a photo, converting a video. */
export async function preparingFile<T>(f: () => Promise<T>): Promise<T> { preparing++; tellUnsent(true); try { return await f(); } finally { preparing--; } }
let told = false;
/** The native side must know before the app is left. Saying it too often is harmless: the task then ends at once. */
function tellUnsent(on: boolean) { if (on !== told) { told = on; service?.unsent(on); } }
async function checkUnsent(): Promise<void> { try { tellUnsent(preparing > 0 || (await engine.unsent()) > 0); } catch { /* the last answer stays */ } }
const GIVE_UP_MS = 30 * 60_000, pause = (ms: number) => new Promise<void>((r) => setTimeout(r, ms));
/** Runs inside the service, which ends when this does. */
AppRegistry.registerHeadlessTask('send', () => async () => {
  await boot(); const end = Date.now() + GIVE_UP_MS; let gap = 500, empty = 0, back = false;
  const home = new Promise<void>((r) => { returned = () => { back = true; r(); }; });
  // Looks twice, because a file that was just prepared needs a moment to get into the queue.
  while (active && !back && Date.now() < end && empty < 2) {
    if (!preparing && !(await engine.unsent())) { empty++; await Promise.race([home, pause(400)]); continue; }
    empty = 0; const ok = preparing ? true : await Promise.race([home.then(() => true), syncNow()]);
    gap = ok ? 500 : Math.min(gap * 2, 20_000); await Promise.race([home, pause(gap)]);
  }
  if (!back) rest();
});
async function sweep() { if (!active) return; if (sweepTimer) clearTimeout(sweepTimer); const next = await engine.sweep().catch(() => null); sweepTimer = setTimeout(sweep, Math.max(500, Math.min(next ? next - Date.now() : 60_000, 60_000))); }
/** Runs an engine action, then sends in the background. */
export async function act<T>(f: () => Promise<T>): Promise<T> { const r = await f(); tellUnsent(true); void syncNow(); return r; }

/** Re-runs a query whenever the database changes. undefined means still loading. Parts that did not change keep their identity. With `key`, the last result is shown first. */
export function useQuery<T>(q: () => Promise<T>, deps: unknown[], peer?: string, key?: string): T | undefined {
  const [v, setV] = useState<T | undefined>(() => (key ? (recent.get(key)?.v as T | undefined) : undefined));
  useEffect(() => {
    let live = true, busy = false, dirty = false;
    const run = async () => { if (busy) { dirty = true; return; } busy = true; try { do { dirty = false; const at = version; const r = await q(); if (live) { if (key && at === version) remember(key, r, peer); setV((old) => share(old, r)); } } while (dirty && live); } catch {} finally { busy = false; } };
    const f = (p?: string) => { if (!peer || !p || p === peer) void run(); };
    dataSubs.add(f); void run(); return () => { live = false; dataSubs.delete(f); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  return v;
}
export async function getSetting(k: string) { return (await db.get<{ v: string }>('SELECT v FROM settings WHERE k = ?', k))?.v ?? null; }
export async function setSetting(k: string, v: string) { await db.run('INSERT OR REPLACE INTO settings (k, v) VALUES (?,?)', k, v); changed(); }
