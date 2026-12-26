import type { Event, Occurrence, Rule } from './types';
import { addDays, dateStr, dayNum, numDay, parseDate, wallAdd, wallDiff, wallToMs } from './time';

const dow = (n: number) => (((n + 4) % 7) + 7) % 7; // 1970-01-01 was a Thursday

/** Which "nth weekday of the month" a date is; a fifth one means "last". */
export function weekdayPosition(date: string) {
  const nth = Math.ceil(+date.slice(8, 10) / 7);
  return { nth: nth === 5 ? -1 : nth, day: dow(dayNum(date)) };
}

function nthWeekday(year: number, month: number, nth: number, day: number): number {
  if (nth < 0) {
    const last = Date.UTC(year, month + 1, 0) / 864e5;
    return last - ((dow(last) - day + 7) % 7);
  }
  const first = Date.UTC(year, month, 1) / 864e5;
  return first + ((day - dow(first) + 7) % 7) + (nth - 1) * 7;
}

/** Dates a rule produces from `start` up to and including `limit`. */
export function* ruleDates(start: string, rule: Rule, limit: string): Generator<string> {
  const s = dayNum(start);
  const end = Math.min(dayNum(limit), rule.until ? dayNum(rule.until) : Infinity);
  const step = Math.max(1, Math.floor(rule.interval) || 1);
  let left = rule.count ?? Infinity;

  if (rule.freq === 'daily') {
    for (let n = s; n <= end && left-- > 0; n += step) yield numDay(n);
  } else if (rule.freq === 'weekly') {
    const days = rule.byDay?.length ? [...new Set(rule.byDay)].sort((a, b) => a - b) : [dow(s)];
    for (let week = s - dow(s); week <= end; week += 7 * step) {
      for (const d of days) {
        const n = week + d;
        if (n < s) continue;
        if (n > end || left-- <= 0) return;
        yield numDay(n);
      }
    }
  } else {
    const y = +start.slice(0, 4), m = +start.slice(5, 7) - 1, d = +start.slice(8, 10);
    const pos = weekdayPosition(start);
    const months = rule.freq === 'yearly' ? 12 * step : step;
    for (let i = 0; ; i += months) {
      const first = new Date(Date.UTC(y, m + i, 1));
      if (first.getTime() / 864e5 > end) return;
      let n: number;
      if (rule.freq === 'monthly' && rule.monthlyBy === 'weekday') {
        n = nthWeekday(first.getUTCFullYear(), first.getUTCMonth(), pos.nth, pos.day);
      } else {
        n = first.getTime() / 864e5 + d - 1;
        // Months without this date (the 31st, 29 February) are skipped.
        if (new Date(n * 864e5).getUTCMonth() !== first.getUTCMonth()) continue;
      }
      if (n < s) continue;
      if (n > end || left-- <= 0) return;
      yield numDay(n);
    }
  }
}

function occurrence(ev: Event, date: string): Occurrence {
  const key = `${ev.id}@${date}`;
  if (ev.allDay) {
    const start = parseDate(date);
    const span = Math.max(0, dayNum(ev.end) - dayNum(ev.start));
    return { key, ev, date, start, end: addDays(start, span + 1), allDay: true };
  }
  const wall = date + ev.start.slice(10);
  const end = wallAdd(wall, Math.max(0, wallDiff(ev.start, ev.end)));
  return { key, ev, date, start: new Date(wallToMs(wall, ev.tz)), end: new Date(wallToMs(end, ev.tz)), allDay: false };
}

/** Every occurrence overlapping [from, to), sorted by start. */
export function expand(events: Event[], from: Date, to: Date): Occurrence[] {
  const byId = new Map(events.map((e) => [e.id, e]));
  const replaced = new Set<string>();
  for (const e of events) if (e.parentId && !e.deleted) replaced.add(`${e.parentId}@${e.origDate}`);

  const out: Occurrence[] = [];
  const add = (o: Occurrence) => {
    const visible = o.end > from || (+o.end === +o.start && o.start >= from);
    if (o.start < to && visible) out.push(o);
  };
  // A day of slack on each side covers events created in another time zone.
  const limit = dateStr(addDays(to, 1));
  for (const e of events) {
    if (e.deleted || e.cancelled) continue;
    if (e.parentId) {
      const parent = byId.get(e.parentId);
      if (!parent || parent.deleted) continue;
    }
    if (!e.rule) {
      add(occurrence(e, e.start.slice(0, 10)));
      continue;
    }
    const span = dayNum(e.end) - dayNum(e.start);
    const earliest = dateStr(addDays(from, -span - 2));
    for (const d of ruleDates(e.start.slice(0, 10), e.rule, limit)) {
      if (d >= earliest && !replaced.has(`${e.id}@${d}`)) add(occurrence(e, d));
    }
  }
  return out.sort((a, b) => +a.start - +b.start || +b.end - +a.end || a.ev.title.localeCompare(b.ev.title));
}

export interface Reminder { key: string; at: Date; occ: Occurrence }

export function reminders(events: Event[], from: Date, to: Date): Reminder[] {
  // Reminders fire at most four weeks before an event, or during an all-day one.
  return expand(events, addDays(from, -1), addDays(to, 29))
    .filter((o) => !o.ev.done)
    .flatMap((occ) => occ.ev.reminders.map((m) => ({ key: `${occ.key}#${m}`, at: new Date(+occ.start - m * 6e4), occ })))
    .filter((r) => r.at >= from && r.at < to)
    .sort((a, b) => +a.at - +b.at);
}
