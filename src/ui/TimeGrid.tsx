import { useEffect, useMemo, useRef, useState } from 'react';
import type { Calendar, Occurrence } from '../core/types';
import { addDays, dateStr } from '../core/time';
import { Bars, isBar } from './Bars';
import { colorOf, fmt, time, type Settings } from './util';

const HOUR = 48, SNAP = 15;
const mins = (d: Date) => d.getHours() * 60 + d.getMinutes();
const at = (day: Date, min: number) => new Date(day.getFullYear(), day.getMonth(), day.getDate(), 0, min);

interface Placed { o: Occurrence; top: number; bottom: number; col: number; cols: number }

/** Side-by-side columns for events that overlap. */
function layout(list: Occurrence[], day: Date): Placed[] {
  const next = addDays(day, 1), out: Placed[] = [];
  let group: Placed[] = [], ends: number[] = [];
  const flush = () => {
    group.forEach((p) => (p.cols = ends.length));
    out.push(...group);
    group = [];
    ends = [];
  };
  for (const o of list) {
    const top = o.start < day ? 0 : mins(o.start);
    const bottom = Math.max(o.end >= next ? 1440 : mins(o.end), top + 20);
    if (group.length && ends.every((e) => e <= top)) flush();
    let col = ends.findIndex((e) => e <= top);
    if (col < 0) col = ends.length;
    ends[col] = bottom;
    group.push({ o, top, bottom, col, cols: 1 });
  }
  flush();
  return out;
}

interface Drag { mode: 'create' | 'move' | 'resize'; o?: Occurrence; day: number; from: number; grab: number; start: Date; end: Date; moved: boolean }

export function TimeGrid({ days, occs, cals, s, onCreate, onOpen, onMove, onDay }: {
  days: Date[]; occs: Occurrence[]; cals: Calendar[]; s: Settings;
  onCreate: (start: Date, end: Date, allDay: boolean) => void;
  onOpen: (o: Occurrence, at: { x: number; y: number }) => void;
  onMove: (o: Occurrence, start: Date, end: Date) => void;
  onDay: (d: Date) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null), cols = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(new Date());
  const [drag, setDrag] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const suppressClick = useRef(false);
  const update = (d: Drag | null) => { dragRef.current = d; setDrag(d); };

  useEffect(() => {
    scroller.current!.scrollTop = Math.max(0, (new Date().getHours() - 2) * HOUR);
    const t = setInterval(() => setNow(new Date()), 30_000);
    // Once a long press has started a drag, keep the page from scrolling instead.
    const block = (e: TouchEvent) => { if (dragRef.current) e.preventDefault(); };
    document.addEventListener('touchmove', block, { passive: false });
    return () => { clearInterval(t); document.removeEventListener('touchmove', block); };
  }, []);

  const placed = useMemo(() => {
    const timed = occs.filter((o) => !isBar(o));
    return days.map((d) => layout(timed.filter((o) => o.start < addDays(d, 1) && (o.end > d || +o.start === +d)), d));
  }, [occs, days]);

  const point = (e: { clientX: number; clientY: number }) => {
    const r = cols.current!.getBoundingClientRect();
    return {
      day: Math.max(0, Math.min(days.length - 1, Math.floor(((e.clientX - r.left) / r.width) * days.length))),
      min: Math.max(0, Math.min(1440, ((e.clientY - r.top) / HOUR) * 60)),
    };
  };
  const snap = (m: number) => Math.round(m / SNAP) * SNAP;

  function down(e: React.PointerEvent, mode: Drag['mode'], o?: Occurrence) {
    if (e.button !== 0 || !e.isPrimary) return;
    e.stopPropagation();
    suppressClick.current = false;
    const p = point(e), x0 = e.clientX, y0 = e.clientY, touch = e.pointerType !== 'mouse';
    const from = Math.min(1440 - SNAP, Math.floor(p.min / SNAP) * SNAP);
    const begin = () => update({
      mode, o, day: p.day, from, moved: false,
      grab: o ? (+at(days[p.day], p.min) - +o.start) / 6e4 : 0,
      start: o ? o.start : at(days[p.day], from), end: o ? o.end : at(days[p.day], from + SNAP),
    });
    // A finger that moves right away is scrolling; one that rests is dragging.
    const hold = touch ? window.setTimeout(begin, 350) : 0;

    const move = (ev: PointerEvent) => {
      const far = Math.hypot(ev.clientX - x0, ev.clientY - y0) > (touch ? 8 : 4);
      if (!dragRef.current) {
        if (!far) return;
        if (touch) return stop();
        begin();
      }
      if (!far && !dragRef.current!.moved) return;
      const d = dragRef.current!, q = point(ev);
      if (d.mode === 'create') {
        const m = snap(q.min), day = days[d.day];
        update({ ...d, moved: true, start: at(day, Math.min(d.from, m)), end: at(day, Math.max(d.from + SNAP, m)) });
      } else if (d.mode === 'move') {
        const start = at(days[q.day], snap(q.min - d.grab));
        update({ ...d, moved: true, start, end: new Date(+start + +d.o!.end - +d.o!.start) });
      } else {
        const end = at(days[q.day], snap(q.min));
        update({ ...d, moved: true, end: new Date(Math.max(+end, +d.o!.start + SNAP * 6e4)) });
      }
    };
    const stop = () => {
      clearTimeout(hold);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', stop);
      window.removeEventListener('keydown', esc);
      update(null);
    };
    const esc = (ev: KeyboardEvent) => {
      if (ev.key !== 'Escape') return;
      suppressClick.current = true;
      stop();
    };
    const up = () => {
      const d = dragRef.current;
      stop();
      if (mode === 'create') {
        // A plain click or tap makes an event of the default length.
        const half = Math.floor(from / 30) * 30;
        if (d?.moved) onCreate(d.start, d.end, false);
        else onCreate(at(days[p.day], half), at(days[p.day], half + s.duration), false);
      } else if (d?.moved) {
        suppressClick.current = true;
        if (+d.start !== +o!.start || +d.end !== +o!.end) onMove(o!, d.start, d.end);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', stop);
    window.addEventListener('keydown', esc);
  }

  const today = dateStr(now);
  return (
    <div className="grid" style={{ '--days': days.length } as React.CSSProperties}>
      <div className="grid-head">
        <div className="gutter tz">{fmt(now, { timeZoneName: 'short' }).split(', ').pop()}</div>
        <div className="day-heads">
          {days.map((d) => (
            <button key={+d} className={'day-head' + (dateStr(d) === today ? ' today' : '')} onClick={() => onDay(d)}>
              <span>{fmt(d, { weekday: 'short' })}</span><b>{d.getDate()}</b>
            </button>
          ))}
        </div>
      </div>
      <div className="allday">
        <div className="gutter" />
        <Bars days={days} occs={occs.filter(isBar)} cals={cals} s={s} onOpen={onOpen} onEmpty={(d) => onCreate(d, d, true)} />
      </div>
      <div className="grid-scroll" ref={scroller}>
        <div className="gutter hours">
          {Array.from({ length: 23 }, (_, i) => i + 1).map((h) => (
            <span key={h} style={{ top: h * HOUR }}>{s.h24 ? `${String(h).padStart(2, '0')}:00` : `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`}</span>
          ))}
        </div>
        <div className="cols" ref={cols} style={{ height: 24 * HOUR }}>
          {days.map((day, i) => {
            const next = addDays(day, 1);
            const ghost = drag && (drag.moved || drag.mode === 'create') && drag.start < next && drag.end > day ? drag : null;
            const gTop = ghost && (ghost.start < day ? 0 : mins(ghost.start));
            const gBottom = ghost && (ghost.end >= next ? 1440 : mins(ghost.end));
            const gColor = ghost?.o ? colorOf(ghost.o.ev, cals) : { bg: 'var(--accent)', fg: 'var(--on-accent)' };
            return (
              <div key={+day} className="col" onPointerDown={(e) => down(e, 'create')}>
                {placed[i].map(({ o, top, bottom, col, cols: n }) => {
                  const c = colorOf(o.ev, cals), h = ((bottom - top) / 60) * HOUR;
                  return (
                    <button key={o.key}
                      className={'block' + (h < 40 ? ' short' : '') + (o.ev.done ? ' done' : '') + (o.end < now ? ' past' : '') + (drag?.moved && drag.o?.key === o.key ? ' lifted' : '')}
                      style={{ top: (top / 60) * HOUR, height: h - 2, left: `${(col / n) * 100}%`, width: `calc(${100 / n}% - 3px)`, background: c.bg, color: c.fg }}
                      onPointerDown={(e) => down(e, 'move', o)}
                      onClick={(e) => {
                        if (suppressClick.current) return;
                        const r = e.currentTarget.getBoundingClientRect();
                        onOpen(o, { x: e.clientX || r.right, y: e.clientY || r.top });
                      }}>
                      <b>{o.ev.task && (o.ev.done ? '✓ ' : '○ ')}{o.ev.title || '(No title)'}</b>
                      <span>{h < 40 ? `, ${time(o.start, s)}` : `${time(o.start, s)} – ${time(o.end, s)}`}</span>
                      {h > 60 && o.ev.location && <span>{o.ev.location}</span>}
                      <i className="handle" onPointerDown={(e) => down(e, 'resize', o)} />
                    </button>
                  );
                })}
                {ghost && (
                  <div className="block ghost" style={{ top: (gTop! / 60) * HOUR, height: ((gBottom! - gTop!) / 60) * HOUR - 2, left: 0, width: 'calc(100% - 3px)', background: gColor.bg, color: gColor.fg }}>
                    <b>{ghost.o?.ev.title || '(No title)'}</b>
                    <span>{time(ghost.start, s)} – {time(ghost.end, s)}</span>
                  </div>
                )}
                {dateStr(day) === today && <div className="now" style={{ top: (mins(now) / 60) * HOUR }} />}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
