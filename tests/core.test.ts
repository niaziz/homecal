import { describe, expect, it } from 'vitest';
import type { AddressInfo } from 'node:net';
import type { Draft, Event, Occurrence, Rec, Scope } from '../src/core/types';
import { createEvent, deleteEvent, editEvent, toDraft } from '../src/core/edit';
import { expand, reminders, ruleDates } from '../src/core/recur';
import { localTz, msToWall, shiftDate, wallToMs } from '../src/core/time';
import { mergeInto, stamp, stateHash } from '../src/core/merge';
import { codeToKey, newCode, seal, unseal } from '../src/core/secure';
import { pairingLink, parsePairing, syncWith, WrongCode, type Post } from '../src/core/sync';
import { createSyncServer, onSameNetwork } from '../server/sync';

const draft = (o: Partial<Draft> = {}): Draft => ({
  calId: 'c', title: 'x', allDay: false, start: '2026-01-05T09:00', end: '2026-01-05T10:00',
  tz: localTz(), reminders: [], ...o,
});
const dates = (g: Iterable<string>) => [...g];

class Store {
  map = new Map<string, Rec>();
  constructor(public by = 'a') {}
  put(r: Rec[]) { mergeInto(this.map, stamp(this.map, r, this.by)); }
  get events() { return [...this.map.values()].filter((r): r is Event => r.type === 'event'); }
  occ(from = '2026-01-01', to = '2026-03-01') { return expand(this.events, new Date(from + 'T00:00'), new Date(to + 'T00:00')); }
  days(from?: string, to?: string) { return this.occ(from, to).map((o) => msToWall(+o.start, localTz()).slice(5)); }
  at(day: string): Occurrence { return this.occ().find((o) => o.date === day)!; }
  edit(day: string, patch: Partial<Draft>, scope: Scope) {
    const o = this.at(day);
    this.put(editEvent(this.events, o, { ...toDraft(o), ...patch }, scope));
  }
  del(day: string, scope: Scope) { this.put(deleteEvent(this.events, this.at(day), scope)); }
}
const weekly = (count = 5) => {
  const s = new Store();
  s.put(createEvent(draft({ rule: { freq: 'weekly', interval: 1, byDay: [1], count } })));
  return s;
};

describe('rules', () => {
  it('weekly on several days, every second week', () =>
    expect(dates(ruleDates('2026-01-07', { freq: 'weekly', interval: 2, byDay: [5, 1, 3] }, '2026-01-31')))
      .toEqual(['2026-01-07', '2026-01-09', '2026-01-19', '2026-01-21', '2026-01-23']));
  it('monthly on the 31st skips short months', () =>
    expect(dates(ruleDates('2026-01-31', { freq: 'monthly', interval: 1, count: 3 }, '2027-01-01')))
      .toEqual(['2026-01-31', '2026-03-31', '2026-05-31']));
  it('monthly on the third Friday and the last Friday', () => {
    expect(dates(ruleDates('2026-01-16', { freq: 'monthly', interval: 1, monthlyBy: 'weekday' }, '2026-03-31')))
      .toEqual(['2026-01-16', '2026-02-20', '2026-03-20']);
    expect(dates(ruleDates('2026-01-30', { freq: 'monthly', interval: 1, monthlyBy: 'weekday' }, '2026-03-31')))
      .toEqual(['2026-01-30', '2026-02-27', '2026-03-27']);
  });
  it('29 February only in leap years', () =>
    expect(dates(ruleDates('2024-02-29', { freq: 'yearly', interval: 1 }, '2033-01-01'))).toEqual(['2024-02-29', '2028-02-29', '2032-02-29']));
  it('until is inclusive', () =>
    expect(dates(ruleDates('2026-01-01', { freq: 'daily', interval: 1, until: '2026-01-03' }, '2027-01-01'))).toHaveLength(3));
});

describe('time zones', () => {
  it('keeps wall time across DST', () => {
    const at = (w: string) => new Date(wallToMs(w, 'America/New_York')).toISOString().slice(0, 16);
    expect(at('2026-03-07T09:00')).toBe('2026-03-07T14:00');
    expect(at('2026-03-09T09:00')).toBe('2026-03-09T13:00');
  });
  it('round-trips an edit made in another zone', () => {
    const s = new Store();
    s.put(createEvent(draft({ tz: 'Asia/Tokyo' })));
    s.edit('2026-01-05', { title: 'y' }, 'all');
    expect(s.events[0]).toMatchObject({ title: 'y', start: '2026-01-05T09:00', tz: 'Asia/Tokyo' });
  });
});

describe('editing a series', () => {
  it('one occurrence', () => {
    const s = weekly();
    s.edit('2026-01-12', { start: '2026-01-13T11:00', end: '2026-01-13T12:00' }, 'one');
    expect(s.days()).toEqual(['01-05T09:00', '01-13T11:00', '01-19T09:00', '01-26T09:00', '02-02T09:00']);
  });
  it('this and following keeps the total count', () => {
    const s = weekly();
    s.edit('2026-01-19', { start: '2026-01-20T08:00', end: '2026-01-20T09:00' }, 'following');
    expect(s.days()).toEqual(['01-05T09:00', '01-12T09:00', '01-20T08:00', '01-27T08:00', '02-03T08:00']);
  });
  it('all, moving the weekday, carries changed occurrences along', () => {
    const s = weekly();
    s.del('2026-01-12', 'one');
    s.edit('2026-01-19', { start: '2026-01-21T09:00', end: '2026-01-21T10:00' }, 'all');
    expect(s.days()).toEqual(['01-07T09:00', '01-21T09:00', '01-28T09:00', '02-04T09:00']);
  });
  it('turning repeat off keeps the edited occurrence', () => {
    const s = weekly();
    s.edit('2026-01-19', { rule: undefined }, 'all');
    expect(s.days()).toEqual(['01-19T09:00']);
  });
  it('deletes one, following and all', () => {
    const s = weekly();
    s.del('2026-01-12', 'one');
    expect(s.days()).toHaveLength(4);
    s.del('2026-01-26', 'following');
    expect(s.days()).toEqual(['01-05T09:00', '01-19T09:00']);
    s.del('2026-01-05', 'all');
    expect(s.days()).toEqual([]);
  });
  it('deleting a changed occurrence does not bring the original back', () => {
    const s = weekly();
    s.edit('2026-01-12', { title: 'moved' }, 'one');
    s.del('2026-01-12', 'one');
    expect(s.days()).toHaveLength(4);
  });
  it('starts on a day the weekly rule includes', () => {
    const s = new Store();
    s.put(createEvent(draft({ rule: { freq: 'weekly', interval: 1, byDay: [3], count: 2 } })));
    expect(s.days()).toEqual(['01-07T09:00', '01-14T09:00']);
  });
  it('multi-day all-day events overlap later days', () => {
    const s = new Store();
    s.put(createEvent(draft({ allDay: true, start: '2026-01-05', end: '2026-01-08' })));
    expect(s.occ('2026-01-08', '2026-01-09')).toHaveLength(1);
    expect(s.occ('2026-01-09', '2026-01-10')).toHaveLength(0);
    expect(toDraft(s.occ()[0]).end).toBe(shiftDate('2026-01-05', 3));
  });
});

it('reminders fall at the right time, including on the day of an all-day event', () => {
  const s = new Store();
  s.put(createEvent(draft({ reminders: [10] })));
  s.put(createEvent(draft({ allDay: true, start: '2026-01-05', end: '2026-01-05', reminders: [-540] })));
  const r = reminders(s.events, new Date('2026-01-05T08:30'), new Date('2026-01-05T09:30'));
  expect(r.map((x) => msToWall(+x.at, localTz()).slice(11))).toEqual(['08:50', '09:00']);
});

describe('sync over real HTTP', () => {
  const setup = async () => {
    const mac = new Store('mac'), code = newCode();
    const server = createSyncServer({ key: () => codeToKey(code), records: mac.map, me: () => ({ hosts: ['mac.local'], name: 'Mac' }), onSync() {} });
    await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
    const log: string[] = [];
    const post: Post = async (url, body) => {
      log.push(body);
      const res = await fetch(url, { method: 'POST', body });
      return { status: res.status, text: await res.text() };
    };
    const pairing = { hosts: ['127.0.0.1'], port: (server.address() as AddressInfo).port, code };
    return { mac, post, pairing, log, close: () => server.close() };
  };

  it('converges after both sides changed offline', async () => {
    const t = await setup(), phone = new Store('phone');
    t.mac.put(createEvent(draft({ title: 'shared' })));
    await syncWith(t.pairing, phone.map, t.post);
    expect(phone.events[0].title).toBe('shared');

    t.mac.put([{ ...t.mac.events[0], title: 'from mac' }]);
    phone.put([{ ...phone.events[0], title: 'from phone, later' }]);
    phone.put(createEvent(draft({ title: 'phone only' })));
    t.mac.put(createEvent(draft({ title: 'mac only ünï' })));
    const r = await syncWith(t.pairing, phone.map, t.post);
    expect(stateHash(phone.map)).toBe(stateHash(t.mac.map));
    expect(phone.events).toHaveLength(3);
    expect(r.pairing.hosts).toEqual(['127.0.0.1', 'mac.local']);

    t.mac.put(t.mac.events.map((e) => ({ ...e, deleted: true })));
    await syncWith(t.pairing, phone.map, t.post);
    expect(phone.occ()).toEqual([]);

    t.log.length = 0;
    await syncWith(t.pairing, phone.map, t.post);
    expect(t.log).toHaveLength(1); // nothing changed: fingerprint only
    t.close();
  });

  it('rejects the wrong code and never sends readable data', async () => {
    const t = await setup(), phone = new Store('phone');
    phone.put(createEvent(draft({ title: 'SECRET' })));
    await expect(syncWith({ ...t.pairing, code: newCode() }, phone.map, t.post)).rejects.toBeInstanceOf(WrongCode);
    expect(t.mac.map.size).toBe(0);
    await syncWith(t.pairing, phone.map, t.post);
    expect(t.log.some((b) => b.includes('SECRET') || atob(b).includes('SECRET'))).toBe(false);
    t.close();
  });

  it('merges the same way in either order', () => {
    const s = new Store('a');
    s.put(createEvent(draft()));
    const e = s.events[0], x = { ...e, title: 'X', by: 'x' }, y = { ...e, title: 'Y', by: 'y' };
    const m1 = new Map<string, Rec>(), m2 = new Map<string, Rec>();
    mergeInto(m1, [x]); mergeInto(m1, [y]); mergeInto(m2, [y]); mergeInto(m2, [x]);
    expect([...m1]).toEqual([...m2]);
  });

  it('accepts callers only from the same network', () => {
    const nets = [{ address: '192.168.1.5', netmask: '255.255.255.0' }] as any;
    expect(onSameNetwork('::ffff:192.168.1.40', nets)).toBe(true);
    expect(onSameNetwork('192.168.2.40', nets)).toBe(false);
    expect(onSameNetwork('8.8.8.8', nets)).toBe(false);
  });

  it('pairing link and typed code survive the trip', () => {
    const p = { hosts: ['192.168.1.5', 'My-Mac.local'], port: 1234, code: newCode() };
    expect(parsePairing(pairingLink(p))).toEqual(p);
    expect(parsePairing('https://evil.example')).toBeNull();
    const typed = p.code.toLowerCase().replace(/-/g, ' ');
    expect(unseal(codeToKey(typed), 'req', seal(codeToKey(p.code), 'req', 1))).toBe(1);
  });
});
