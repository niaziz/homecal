import type { Draft, Event, Occurrence, Rule, Scope } from './types';
import { dayNum, localTz, msToWall, shiftDate, wallAdd, wallDiff, wallStr } from './time';
import { ruleDates } from './recur';

export const newId = () => {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return Array.from(b, (x) => x.toString(16).padStart(2, '0')).join('');
};

const base = (id: string) => ({ type: 'event' as const, id, updatedAt: 0, by: '' });
const day = (s: string) => s.slice(0, 10);

/** Fields of an occurrence as this device shows them (local time zone). */
export function toDraft(o: Occurrence): Draft {
  const { type, id, updatedAt, by, deleted, parentId, origDate, cancelled, ...rest } = o.ev;
  if (o.allDay) return { ...rest, start: o.date, end: shiftDate(o.date, dayNum(o.ev.end) - dayNum(o.ev.start)) };
  return { ...rest, start: wallStr(o.start), end: wallStr(o.end), tz: localTz() };
}

/** Put a locally edited draft back into the zone the event was created in. */
function inZone(d: Draft, tz: string): Draft {
  if (d.allDay || d.tz === tz) return { ...d, tz };
  const conv = (w: string) => msToWall(new Date(w).getTime(), tz);
  return { ...d, start: conv(d.start), end: conv(d.end), tz };
}

/** Move the series start onto a day the rule really includes. */
function alignStart(d: Draft): Draft {
  if (d.rule?.freq !== 'weekly') return d;
  const { until, count, ...open } = d.rule;
  const first = ruleDates(day(d.start), open, shiftDate(day(d.start), 7 * d.rule.interval + 7)).next().value;
  if (!first) return d;
  const delta = dayNum(first) - dayNum(d.start);
  return { ...d, start: shiftDate(d.start, delta), end: shiftDate(d.end, delta) };
}

const pattern = (r?: Rule) =>
  r ? JSON.stringify([r.freq, r.interval, r.freq === 'weekly' ? [...(r.byDay ?? [])].sort() : 0, r.freq === 'monthly' ? r.monthlyBy ?? 'date' : 0]) : '';
export const sameRule = (a?: Rule, b?: Rule) =>
  pattern(a) === pattern(b) && a?.until === b?.until && a?.count === b?.count;

const shiftRule = (r: Rule, days: number): Rule => ({
  ...r,
  ...(r.byDay && { byDay: r.byDay.map((d) => (((d + days) % 7) + 7) % 7) }),
  ...(r.until && { until: shiftDate(r.until, days) }),
});

const overridesOf = (all: Event[], id: string) => all.filter((e) => e.parentId === id && !e.deleted);

/** Carry changed occurrences along when their series moves or splits. */
function rekey(list: Event[], parentId: string, days: number, keep: boolean): Event[] {
  const moved = keep
    ? list.map((o) => {
        const origDate = shiftDate(o.origDate!, days);
        return { ...o, id: `${parentId}_${origDate}`, parentId, origDate };
      })
    : [];
  const ids = new Set(moved.map((o) => o.id));
  return [...list.filter((o) => !ids.has(o.id)).map((o) => ({ ...o, deleted: true })), ...moved];
}

export const createEvent = (d: Draft): Event[] => [{ ...base(newId()), ...alignStart(d) }];

/** Records to write so that `occ` becomes `draft`. */
export function editEvent(all: Event[], occ: Occurrence, draft: Draft, scope: Scope): Event[] {
  const src = occ.ev;
  const d = inZone(draft, src.tz);
  if (!src.rule) return [{ ...src, ...(src.parentId ? { ...d, rule: undefined } : alignStart(d)) }];

  if (scope === 'one') {
    return [{ ...base(`${src.id}_${occ.date}`), ...d, rule: undefined, parentId: src.id, origDate: occ.date }];
  }

  const first = day(src.start);
  const delta = dayNum(d.start) - dayNum(occ.date);
  const keep = pattern(d.rule) === pattern(src.rule);
  const rule = d.rule && sameRule(d.rule, src.rule) ? shiftRule(d.rule, delta) : d.rule;
  const overrides = overridesOf(all, src.id);

  if (scope === 'all' || occ.date === first) {
    const start = shiftDate(first, delta) + d.start.slice(10);
    const end = d.allDay ? shiftDate(start, dayNum(d.end) - dayNum(d.start)) : wallAdd(start, wallDiff(d.start, d.end));
    // Without a rule only the occurrence being edited survives.
    const next = rule ? alignStart({ ...d, rule, start, end }) : d;
    return [{ ...src, ...next, rule }, ...(keep && delta === 0 ? [] : rekey(overrides, src.id, delta, keep))];
  }

  const before = [...ruleDates(first, src.rule, shiftDate(occ.date, -1))].length;
  const rest = rule?.count && rule.count === src.rule.count ? { ...rule, count: rule.count - before } : rule;
  const next = { ...base(newId()), ...alignStart({ ...d, rule: rest }) };
  return [
    endBefore(src, occ.date),
    next,
    ...rekey(overrides.filter((o) => o.origDate! >= occ.date), next.id, delta, keep && !!rule),
  ];
}

const endBefore = (e: Event, date: string): Event => ({
  ...e,
  rule: { ...e.rule!, count: undefined, until: shiftDate(date, -1) },
});

export function deleteEvent(all: Event[], occ: Occurrence, scope: Scope): Event[] {
  const src = occ.ev;
  // A changed occurrence stays behind as "cancelled", or the original would reappear.
  if (src.parentId) return [{ ...src, cancelled: true }];
  if (!src.rule) return [{ ...src, deleted: true }];
  if (scope === 'one') {
    return [{ ...src, id: `${src.id}_${occ.date}`, rule: undefined, parentId: src.id, origDate: occ.date, cancelled: true }];
  }
  const overrides = overridesOf(all, src.id);
  if (scope === 'all' || occ.date === day(src.start)) return [src, ...overrides].map((e) => ({ ...e, deleted: true }));
  return [
    endBefore(src, occ.date),
    ...overrides.filter((o) => o.origDate! >= occ.date).map((e) => ({ ...e, deleted: true })),
  ];
}
