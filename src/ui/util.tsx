import { useEffect, useRef, type ReactNode } from 'react';
import type { Calendar, Event, Occurrence, Rule } from '../core/types';
import { weekdayPosition } from '../core/recur';
import { addDays, dateStr, parseDate, startOfDay } from '../core/time';

export type View = 'day' | '4day' | 'week' | 'month' | 'year' | 'schedule';
export interface Settings {
  weekStart: 0 | 1 | 6; h24: boolean; theme: 'auto' | 'light' | 'dark';
  duration: number; reminder: number | null; weekends: boolean; hidden: string[];
}
export const DEFAULTS: Settings = { weekStart: 0, h24: false, theme: 'auto', duration: 60, reminder: 30, weekends: true, hidden: [] };

const PATHS = {
  menu: 'M3 18h18v-2H3v2zm0-5h18v-2H3v2zm0-7v2h18V6H3z',
  left: 'M15.41 7.41L14 6l-6 6 6 6 1.41-1.41L10.83 12z',
  right: 'M10 6L8.59 7.41 13.17 12l-4.58 4.59L10 18l6-6z',
  down: 'M7 10l5 5 5-5z',
  search: 'M15.5 14h-.79l-.28-.27A6.47 6.47 0 0 0 16 9.5 6.5 6.5 0 1 0 9.5 16c1.61 0 3.09-.59 4.23-1.57l.27.28v.79l5 4.99L20.49 19l-4.99-5zm-6 0C7.01 14 5 11.99 5 9.5S7.01 5 9.5 5 14 7.01 14 9.5 11.99 14 9.5 14z',
  add: 'M19 13h-6v6h-2v-6H5v-2h6V5h2v6h6v2z',
  close: 'M19 6.41L17.59 5 12 10.59 6.41 5 5 6.41 10.59 12 5 17.59 6.41 19 12 13.41 17.59 19 19 17.59 13.41 12z',
  edit: 'M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zM20.71 7.04a1 1 0 0 0 0-1.41l-2.34-2.34a1 1 0 0 0-1.41 0l-1.83 1.83 3.75 3.75 1.83-1.83z',
  trash: 'M6 19c0 1.1.9 2 2 2h8c1.1 0 2-.9 2-2V7H6v12zM19 4h-3.5l-1-1h-5l-1 1H5v2h14V4z',
  place: 'M12 2C8.13 2 5 5.13 5 9c0 5.25 7 13 7 13s7-7.75 7-13c0-3.87-3.13-7-7-7zm0 9.5a2.5 2.5 0 0 1 0-5 2.5 2.5 0 0 1 0 5z',
  notes: 'M3 18h12v-2H3v2zM3 6v2h18V6H3zm0 7h18v-2H3v2z',
  bell: 'M12 22c1.1 0 2-.9 2-2h-4a2 2 0 0 0 2 2zm6-6v-5c0-3.07-1.64-5.64-4.5-6.32V4a1.5 1.5 0 0 0-3 0v.68C7.63 5.36 6 7.92 6 11v5l-2 2v1h16v-1l-2-2z',
  cal: 'M19 3h-1V1h-2v2H8V1H6v2H5a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h14c1.1 0 2-.9 2-2V5a2 2 0 0 0-2-2zm0 16H5V8h14v11z',
  clock: 'M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20zm0 18a8 8 0 1 1 0-16 8 8 0 0 1 0 16zm.5-13H11v6l5.25 3.15.75-1.23-4.5-2.67z',
  repeat: 'M7 7h10v3l4-4-4-4v3H5v6h2V7zm10 10H7v-3l-4 4 4 4v-3h12v-6h-2v4z',
  sync: 'M12 4V1L8 5l4 4V6a6 6 0 0 1 5.3 8.8l1.46 1.46A8 8 0 0 0 12 4zm0 14a6 6 0 0 1-5.3-8.8L5.24 7.74A8 8 0 0 0 12 20v3l4-4-4-4v3z',
  tune: 'M3 17v2h6v-2H3zM3 5v2h10V5H3zm10 16v-2h8v-2h-8v-2h-2v6h2zM7 9v2H3v2h4v2h2V9H7zm14 4v-2H11v2h10zm-6-4h2V7h4V5h-4V3h-2v6z',
  copy: 'M16 1H4a2 2 0 0 0-2 2v14h2V3h12V1zm3 4H8a2 2 0 0 0-2 2v14c0 1.1.9 2 2 2h11c1.1 0 2-.9 2-2V7a2 2 0 0 0-2-2zm0 16H8V7h11v14z',
};
export type IconName = keyof typeof PATHS;
export const Icon = ({ n }: { n: IconName }) => <svg className="icon" viewBox="0 0 24 24" aria-hidden><path d={PATHS[n]} /></svg>;
export const IconBtn = ({ n, label, onClick, className = '' }: { n: IconName; label: string; onClick: () => void; className?: string }) => (
  <button type="button" className={'icon-btn ' + className} aria-label={label} title={label} onClick={onClick}><Icon n={n} /></button>
);

export const COLORS: [string, string][] = [
  ['Tomato', '#d50000'], ['Flamingo', '#e67c73'], ['Tangerine', '#f4511e'], ['Banana', '#f6bf26'],
  ['Sage', '#33b679'], ['Basil', '#0b8043'], ['Peacock', '#039be5'], ['Blueberry', '#3f51b5'],
  ['Lavender', '#7986cb'], ['Grape', '#8e24aa'], ['Graphite', '#616161'],
];
export function colorOf(ev: Event, cals: Calendar[]) {
  const bg = ev.color ?? cals.find((c) => c.id === ev.calId)?.color ?? '#616161';
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(bg.slice(i, i + 2), 16));
  return { bg, fg: r * 0.299 + g * 0.587 + b * 0.114 > 165 ? '#1f1f1f' : '#fff' };
}

export const fmt = (d: Date, o: Intl.DateTimeFormatOptions) => d.toLocaleDateString(undefined, o);
export const time = (d: Date, s: Settings) =>
  s.h24
    ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    : `${d.getHours() % 12 || 12}${d.getMinutes() ? ':' + String(d.getMinutes()).padStart(2, '0') : ''}${d.getHours() < 12 ? 'am' : 'pm'}`;
export function when(o: Occurrence, s: Settings) {
  const day = (d: Date) => fmt(d, { weekday: 'long', month: 'long', day: 'numeric' });
  if (o.allDay) {
    const last = addDays(o.end, -1);
    return +last > +o.start ? `${day(o.start)} – ${day(last)}` : day(o.start);
  }
  if (dateStr(o.start) === dateStr(o.end)) return `${day(o.start)} · ${time(o.start, s)} – ${time(o.end, s)}`;
  return `${day(o.start)}, ${time(o.start, s)} – ${day(o.end)}, ${time(o.end, s)}`;
}

export const weekOf = (d: Date, ws: number) => addDays(startOfDay(d), -((d.getDay() - ws + 7) % 7));
export const range = (from: Date, n: number) => Array.from({ length: n }, (_, i) => addDays(from, i));

const NTH: Record<string, string> = { '1': 'first', '2': 'second', '3': 'third', '4': 'fourth', '-1': 'last' };
export const weekdayName = (i: number, style: 'long' | 'short' | 'narrow' = 'long') => fmt(new Date(2023, 0, 1 + i), { weekday: style });
export function ruleText(r: Rule | undefined, start: string): string {
  if (!r) return 'Does not repeat';
  const n = r.interval > 1;
  const unit = { daily: 'day', weekly: 'week', monthly: 'month', yearly: 'year' }[r.freq];
  let t = n ? `Every ${r.interval} ${unit}s` : { daily: 'Daily', weekly: 'Weekly', monthly: 'Monthly', yearly: 'Annually' }[r.freq];
  if (r.freq === 'weekly') {
    const days = [...(r.byDay ?? [parseDate(start).getDay()])].sort();
    if (days.join() === '1,2,3,4,5') t = n ? `${t} on weekdays` : 'Every weekday (Monday to Friday)';
    else t += ' on ' + days.map((d) => weekdayName(d, days.length > 1 ? 'short' : 'long')).join(', ');
  } else if (r.freq === 'monthly') {
    const p = weekdayPosition(start);
    t += r.monthlyBy === 'weekday' ? ` on the ${NTH[p.nth]} ${weekdayName(p.day)}` : ` on day ${+start.slice(8, 10)}`;
  } else if (r.freq === 'yearly') t += ' on ' + fmt(parseDate(start), { month: 'long', day: 'numeric' });
  if (r.count) t += `, ${r.count} times`;
  if (r.until) t += `, until ${fmt(parseDate(r.until), { month: 'short', day: 'numeric', year: 'numeric' })}`;
  return t;
}

export const REMINDERS: [number, string][] = [
  [0, 'At start time'], [5, '5 minutes before'], [10, '10 minutes before'], [15, '15 minutes before'], [30, '30 minutes before'],
  [60, '1 hour before'], [120, '2 hours before'], [1440, '1 day before'], [10080, '1 week before'],
];
export const ALLDAY_REMINDERS: [number, string][] = [
  [-540, 'On the day at 9:00'], [900, 'The day before at 9:00'], [420, 'The day before at 17:00'], [9540, 'A week before at 9:00'],
];

/** A native <dialog>: focus trapping and Escape come with it. */
export function Modal({ onClose, className = '', label, children, at }: {
  onClose: () => void; className?: string; label: string; children: ReactNode; at?: { x: number; y: number };
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current!;
    if (!d.open) d.showModal();
    if (at && innerWidth > 720) {
      const r = d.getBoundingClientRect();
      d.style.margin = '0';
      d.style.left = Math.max(8, Math.min(at.x + 12, innerWidth - r.width - 8)) + 'px';
      d.style.top = Math.max(8, Math.min(at.y - 40, innerHeight - r.height - 8)) + 'px';
    }
  }, []);
  return (
    <dialog ref={ref} className={className} aria-label={label}
      onCancel={(e) => { e.preventDefault(); onClose(); }}
      onPointerDown={(e) => { if (e.target === ref.current) onClose(); }}>
      <div className="dialog-body">{children}</div>
    </dialog>
  );
}
