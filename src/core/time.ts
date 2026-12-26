const DAY = 864e5;
const p2 = (n: number) => String(n).padStart(2, '0');

export const localTz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/** Whole days since 1970 for a YYYY-MM-DD string. Safe for arithmetic: no DST. */
export const dayNum = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10)) / DAY;
export const numDay = (n: number) => new Date(n * DAY).toISOString().slice(0, 10);
export const shiftDate = (s: string, days: number) => numDay(dayNum(s) + days) + s.slice(10);

export const dateStr = (d: Date) => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
export const wallStr = (d: Date) => `${dateStr(d)}T${p2(d.getHours())}:${p2(d.getMinutes())}`;
export const parseDate = (s: string) => new Date(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10));
export const addDays = (d: Date, n: number) =>
  new Date(d.getFullYear(), d.getMonth(), d.getDate() + n, d.getHours(), d.getMinutes());
export const startOfDay = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate());

const asUtc = (wall: string) => Date.parse(wall + ':00Z');
/** Minutes between two wall-clock strings, ignoring DST. */
export const wallDiff = (a: string, b: string) => (asUtc(b) - asUtc(a)) / 6e4;
export const wallAdd = (a: string, min: number) => new Date(asUtc(a) + min * 6e4).toISOString().slice(0, 16);

const fmts = new Map<string, Intl.DateTimeFormat>();
export function msToWall(ms: number, tz: string): string {
  let f = fmts.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit',
      day: '2-digit', hour: '2-digit', minute: '2-digit',
    });
    fmts.set(tz, f);
  }
  const p: Record<string, string> = {};
  for (const x of f.formatToParts(ms)) p[x.type] = x.value;
  return `${p.year}-${p.month}-${p.day}T${p.hour}:${p.minute}`;
}

export function wallToMs(wall: string, tz: string): number {
  if (tz === localTz()) {
    const d = parseDate(wall);
    d.setHours(+wall.slice(11, 13), +wall.slice(14, 16));
    return d.getTime();
  }
  const guess = asUtc(wall);
  const offset = (ms: number) => asUtc(msToWall(ms, tz)) - ms;
  // The second pass corrects guesses that landed on the wrong side of a DST change.
  return guess - offset(guess - offset(guess));
}
