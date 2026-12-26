import type { Calendar, Occurrence } from '../core/types';
import { addDays, dateStr } from '../core/time';
import { colorOf, time, type Settings } from './util';

/** Long events sit in the all-day row, as in Google Calendar. */
export const isBar = (o: Occurrence) => o.allDay || +o.end - +o.start >= 864e5;

export interface Bar { o: Occurrence; from: number; to: number; lane: number; left: boolean; right: boolean }

export function lanes(occs: Occurrence[], days: Date[]): Bar[] {
  const taken: boolean[][] = [];
  const longFirst = [...occs].sort((a, b) => Number(isBar(b)) - Number(isBar(a)) || +a.start - +b.start || +b.end - +a.end);
  const out: Bar[] = [];
  for (const o of longFirst) {
    // A short event belongs to the day it starts, even if it runs past midnight.
    const on = days.map((d) => (isBar(o) ? o.start < addDays(d, 1) && o.end > d : dateStr(o.start) === dateStr(d)));
    const from = on.indexOf(true), to = on.lastIndexOf(true);
    if (from < 0) continue;
    let lane = 0;
    while (taken[lane]?.slice(from, to + 1).some(Boolean)) lane++;
    taken[lane] ??= days.map(() => false);
    taken[lane].fill(true, from, to + 1);
    out.push({ o, from, to, lane, left: o.start < days[from], right: o.end > addDays(days[to], 1) });
  }
  return out;
}

/** Horizontal event bars over a row of days: the all-day row, or one week of a month. */
export function Bars({ days, occs, cals, s, max = Infinity, onOpen, onEmpty, onMore, onGrab }: {
  days: Date[]; occs: Occurrence[]; cals: Calendar[]; s: Settings; max?: number;
  onOpen: (o: Occurrence, at: { x: number; y: number }) => void;
  onEmpty?: (d: Date) => void;
  onMore?: (d: Date) => void;
  onGrab?: (e: React.PointerEvent, o: Occurrence) => void;
}) {
  const bars = lanes(occs, days);
  const n = days.length;
  const on = (i: number) => bars.filter((b) => b.from <= i && b.to >= i);
  // Crowded days give up their last row to "+N more"; a bar shows only if it fits on all its days.
  const limit = days.map((_, i) => (on(i).some((b) => b.lane >= max) ? max - 1 : max));
  const visible = bars.filter((b) => limit.slice(b.from, b.to + 1).every((l) => b.lane < l));
  const rows = Math.max(1, ...visible.map((b) => b.lane + 1));
  return (
    <div className="bars" style={{ '--days': n, minHeight: rows * 22 + 4 } as React.CSSProperties}>
      {onEmpty && days.map((d) => <div key={+d} className="bar-day" onClick={() => onEmpty(d)} />)}
      {visible.map(({ o, from, to, lane, left, right }) => {
        const c = colorOf(o.ev, cals), solid = isBar(o);
        return (
          <button key={o.key}
            className={'bar' + (solid ? '' : ' dot') + (left ? ' cut-l' : '') + (right ? ' cut-r' : '') + (o.ev.done ? ' done' : '') + (+o.end < Date.now() ? ' past' : '')}
            style={{ top: lane * 22, left: `${(from / n) * 100}%`, width: `calc(${((to - from + 1) / n) * 100}% - 4px)`, ...(solid ? { background: c.bg, color: c.fg } : { '--dot': c.bg }) } as React.CSSProperties}
            onPointerDown={(e) => onGrab?.(e, o)}
            onClick={(e) => { e.stopPropagation(); const r = e.currentTarget.getBoundingClientRect(); onOpen(o, { x: e.clientX || r.right, y: e.clientY || r.top }); }}>
            {!solid && <time>{time(o.start, s)}</time>}
            {o.ev.task && (o.ev.done ? '✓ ' : '○ ')}{o.ev.title || '(No title)'}
          </button>
        );
      })}
      {onMore && days.map((d, i) => {
        const more = on(i).length - visible.filter((b) => b.from <= i && b.to >= i).length;
        return more > 0 && (
          <button key={'m' + +d} className="more" style={{ top: (max - 1) * 22, left: `${(i / n) * 100}%`, width: `calc(${100 / n}% - 4px)` }}
            onClick={(e) => { e.stopPropagation(); onMore(d); }}>+{more}<span> more</span></button>
        );
      })}
    </div>
  );
}
