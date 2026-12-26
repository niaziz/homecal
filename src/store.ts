import { Capacitor, CapacitorHttp } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { LocalNotifications } from '@capacitor/local-notifications';
import { DEFAULT_CALENDARS, type Calendar, type Event, type Occurrence, type Rec } from './core/types';
import { newId } from './core/edit';
import { mergeInto, stamp } from './core/merge';
import { reminders } from './core/recur';
import { syncWith, WrongCode, type Pairing } from './core/sync';
import { addDays } from './core/time';

export interface HelperInfo { hosts: string[]; name: string; code: string; port: number; link: string; online: boolean }

const native = Capacitor.isNativePlatform();
/** `?phone` shows the phone version in a browser, for development. */
export const isPhone = native || new URLSearchParams(location.search).has('phone');
export const helperInfo = async (): Promise<HelperInfo> => (await fetch('/api/info', { signal: AbortSignal.timeout(4000) })).json();

export type SyncState = 'unpaired' | 'syncing' | 'ok' | 'away' | 'wrong-code';
interface Saved { device: string; pairing?: Pairing; lastSync?: number; records: Rec[] }

const MAIN = 'calendar.json', BACKUP = 'calendar.backup.json';
const where = { directory: Directory.Library, encoding: Encoding.UTF8 };

const idb = new Promise<IDBDatabase>((ok, fail) => {
  if (native) return;
  const r = indexedDB.open(isPhone ? 'homecal-phone' : 'homecal', 1);
  r.onupgradeneeded = () => r.result.createObjectStore('kv');
  r.onsuccess = () => ok(r.result);
  r.onerror = () => fail(r.error);
});

async function readSaved(): Promise<Saved | null> {
  if (!native) {
    const db = await idb;
    return new Promise((ok, fail) => {
      const r = db.transaction('kv').objectStore('kv').get('state');
      r.onsuccess = () => ok(r.result ?? null);
      r.onerror = () => fail(r.error);
    });
  }
  for (const path of [MAIN, BACKUP]) {
    try {
      return JSON.parse((await Filesystem.readFile({ path, ...where })).data as string);
    } catch { /* missing or cut off mid-write: try the backup */ }
  }
  const { files } = await Filesystem.readdir({ path: '', directory: Directory.Library });
  // Never start empty on top of a calendar that exists but can't be read.
  if (files.some((f) => f.name === MAIN)) throw new Error('Your saved calendar could not be read.');
  return null;
}

/** `map` also picks up anything another browser tab saved in the meantime. */
async function writeSaved(s: Omit<Saved, 'records'>, map: Map<string, Rec>) {
  if (!native) {
    const db = await idb;
    return new Promise<void>((ok, fail) => {
      const t = db.transaction('kv', 'readwrite'), kv = t.objectStore('kv');
      const r = kv.get('state');
      r.onsuccess = () => {
        mergeInto(map, r.result?.records ?? []);
        kv.put({ ...s, records: [...map.values()] }, 'state');
      };
      t.oncomplete = () => ok();
      t.onerror = t.onabort = () => fail(t.error);
    });
  }
  const data = JSON.stringify({ ...s, records: [...map.values()] });
  // One file at a time, so an interrupted write always leaves the other intact.
  await Filesystem.writeFile({ path: BACKUP, data, ...where });
  await Filesystem.writeFile({ path: MAIN, data, ...where });
}

const describe = (o: Occurrence) => ({
  title: o.ev.title || '(No title)',
  body: [
    o.start.toLocaleString([], o.allDay ? { weekday: 'long', month: 'long', day: 'numeric' } : { weekday: 'short', hour: 'numeric', minute: '2-digit' }),
    o.ev.location,
  ].filter(Boolean).join(' · '),
});

class Store {
  private map = new Map<string, Rec>();
  private listeners = new Set<() => void>();
  private device = newId();
  private writing: Promise<void> | null = null;
  private dirty = false;
  private busy = false;
  private again = false;
  private soon = 0;
  events: Event[] = [];
  calendars: Calendar[] = [];
  pairing?: Pairing;
  lastSync = 0;
  sync: SyncState = 'unpaired';
  error = '';
  /** Changes whenever anything above does; React re-renders on it. */
  version = 0;

  subscribe = (f: () => void) => {
    this.listeners.add(f);
    return () => void this.listeners.delete(f);
  };

  private emit() {
    const live = [...this.map.values()].filter((r) => !r.deleted);
    this.events = live.filter((r): r is Event => r.type === 'event');
    this.calendars = live.filter((r): r is Calendar => r.type === 'cal').sort((a, b) => a.name.localeCompare(b.name));
    this.version++;
    this.listeners.forEach((f) => f());
  }

  async init() {
    mergeInto(this.map, DEFAULT_CALENDARS);
    const saved = await readSaved();
    if (saved) {
      this.device = saved.device;
      this.pairing = saved.pairing;
      this.lastSync = saved.lastSync ?? 0;
      mergeInto(this.map, saved.records);
    }
    this.emit();
    const visible = () => document.visibilityState === 'visible';
    const wake = () => {
      if (!visible()) return;
      void this.syncNow();
      void this.schedule();
    };
    document.addEventListener('visibilitychange', wake);
    setInterval(() => visible() && void this.syncNow(), isPhone ? 10_000 : 4000);
    if (!isPhone) this.remindInBrowser();
    wake();
  }

  async put(recs: Rec[]) {
    mergeInto(this.map, stamp(this.map, recs, this.device));
    this.emit();
    await this.persist();
    void this.schedule();
    clearTimeout(this.soon);
    this.soon = window.setTimeout(() => void this.syncNow(), 300);
  }

  /** Current versions of records about to change, for undo. */
  before(recs: Rec[]): Rec[] {
    return recs.map((r) => this.map.get(r.id) ?? { ...r, deleted: true });
  }

  private persist(): Promise<void> {
    this.dirty = true;
    this.writing ??= (async () => {
      try {
        while (this.dirty) {
          this.dirty = false;
          await writeSaved({ device: this.device, pairing: this.pairing, lastSync: this.lastSync }, this.map);
        }
      } finally {
        this.writing = null;
      }
    })();
    return this.writing;
  }

  async pair(p: Pairing | undefined) {
    this.pairing = p;
    this.sync = 'unpaired';
    this.lastSync = 0;
    await this.persist();
    this.emit();
    await this.syncNow();
  }

  async syncNow(): Promise<void> {
    if (isPhone && !this.pairing) return;
    if (this.busy) {
      this.again = true;
      return;
    }
    this.busy = true;
    const using = this.pairing;
    if (this.sync === 'unpaired') {
      this.sync = 'syncing';
      this.emit();
    }
    try {
      // The browser pairs itself with the helper on its own computer.
      const target = isPhone ? using! : { hosts: [location.hostname], port: Number(location.port), code: (await helperInfo()).code };
      const { changed, pairing } = await syncWith(target, this.map, async (url, data) => {
        const r = await CapacitorHttp.post({
          url, data, headers: { 'Content-Type': 'text/plain' }, responseType: 'text', connectTimeout: 4000, readTimeout: 15000,
        });
        return { status: r.status, text: String(r.data) };
      });
      if (this.pairing !== using) return; // unpaired or re-paired meanwhile
      const save = changed.length > 0 || (isPhone && JSON.stringify(using) !== JSON.stringify(pairing));
      if (isPhone) this.pairing = pairing;
      this.lastSync = Date.now();
      this.sync = 'ok';
      this.error = '';
      if (save) await this.persist();
      if (changed.length) void this.schedule();
    } catch (e) {
      if (this.pairing !== using) return;
      this.sync = e instanceof WrongCode ? 'wrong-code' : 'away';
      this.error = e instanceof Error ? e.message : String(e);
    } finally {
      this.busy = false;
      this.emit();
      if (this.again) {
        this.again = false;
        void this.syncNow();
      }
    }
  }

  private remindInBrowser() {
    let checked = new Date();
    setInterval(() => {
      const now = new Date();
      // After sleep, catch up on the last hour only.
      const due = reminders(this.events, new Date(Math.max(+checked, +now - 36e5)), now);
      checked = now;
      if (!('Notification' in window) || Notification.permission !== 'granted') return;
      for (const r of due) {
        const { title, body } = describe(r.occ);
        new Notification(title, { body, tag: r.key }); // the tag keeps two tabs from both showing it
      }
    }, 10_000);
  }

  /** iOS keeps at most 64 pending notifications, so queue the next 60 each time. */
  private async schedule() {
    if (!native) return;
    try {
      const now = new Date();
      const next = reminders(this.events, now, addDays(now, 60)).slice(0, 60);
      const { notifications } = await LocalNotifications.getPending();
      if (notifications.length) await LocalNotifications.cancel({ notifications });
      if (!next.length || (await LocalNotifications.requestPermissions()).display !== 'granted') return;
      await LocalNotifications.schedule({
        notifications: next.map((r, i) => ({ id: i + 1, ...describe(r.occ), schedule: { at: r.at } })),
      });
    } catch (e) {
      console.error('Could not schedule reminders', e);
    }
  }
}

export const store = new Store();
