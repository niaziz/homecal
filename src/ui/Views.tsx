import { useEffect, useRef, useState } from 'react';
import type { Calendar, Occurrence } from '../core/types';
import { addDays, dateStr, dayNum, parseDate, startOfDay } from '../core/time';
import { Bars } from './Bars';
import { colorOf, fmt, range, time, weekOf, type Settings } from './util';

interface Common {
  occs: Occurrence[]; cals: Calendar[]; s: Settings;
  onOpen: (o: Occurrence, at: { x: number; y: number }) => void;
  onDay: (d: Date) => void;
}

export function MonthView({ date, occs, cals, s, onOpen, onDay, onCreate, onMove }: Common & {
  date: Date; onCreate: (d: Date) => void; onMove: (o: Occurrence, start: Date, end: Date) => void;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [max, setMax] = useState(4);
  const [over, setOver] = useState('');
  const dragged = useRef(false);
  const last = new Date(date.getFullYear(), date.getMonth() + 1, 0);
  const weeks: Date[][] = [];
  for (let w = weekOf(new Date(date.getFullYear(), date.getMonth(), 1), s.weekStart); w <= last; w = addDays(w, 7)) {
    weeks.push(range(w, 7).filter((d) => s.weekends || d.getDay() % 6));
  }
  useEffect(() => {
    const ro = new ResizeObserver(() => setMax(Math.max(1, Math.floor((ref.current!.clientHeight / weeks.length - 34) / 22))));
    ro.observe(ref.current!);
    return () => ro.disconnect();
  }, [weeks.length]);

  function grab(e: React.PointerEvent, o: Occurrence) {
    dragged.current = false;
    if (e.pointerType !== 'mouse' || e.button) return;
    const { clientX: x, clientY: y } = e;
    const cell = (ev: PointerEvent) =>
      document.elementsFromPoint(ev.clientX, ev.clientY).map((n) => (n as HTMLElement).dataset?.date).find(Boolean) ?? '';
    const from = cell(e.nativeEvent);
    let to = '';
    const move = (ev: PointerEvent) => {
      if (!dragged.current && Math.hypot(ev.clientX - x, ev.clientY - y) < 5) return;
      dragged.current = true;
      setOver((to = cell(ev)));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setOver('');
      if (!dragged.current || !to || to === from) return;
      const days = dayNum(to) - dayNum(from);
      onMove(o, addDays(o.start, days), addDays(o.end, days));
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  }

  const today = dateStr(new Date());
  return (
    <div className="month" style={{ '--days': weeks[0].length } as React.CSSProperties}>
      <div className="month-head">{weeks[0].map((d) => <span key={+d}>{fmt(d, { weekday: 'short' })}</span>)}</div>
      <div className="month-body" ref={ref}>
        {weeks.map((days) => (
          <div className="week-row" key={+days[0]}>
            <div className="cells">
              {days.map((d) => (
                <div key={+d} data-date={dateStr(d)} onClick={() => onCreate(d)}
                  className={'cell' + (d.getMonth() !== date.getMonth() ? ' out' : '') + (dateStr(d) === over ? ' over' : '')}>
                  <button className={'num' + (dateStr(d) === today ? ' today' : '')} aria-label={fmt(d, { dateStyle: 'full' })}
                    onClick={(e) => { e.stopPropagation(); onDay(d); }}>
                    {d.getDate() === 1 ? <>{<em>{fmt(d, { month: 'short' })} </em>}1</> : d.getDate()}
                  </button>
                </div>
              ))}
            </div>
            <Bars days={days} cals={cals} s={s} max={max} onMore={onDay} onGrab={grab}
              occs={occs.filter((o) => o.start < addDays(days[days.length - 1], 1) && o.end >= days[0])}
              onOpen={(o, p) => { if (!dragged.current) onOpen(o, p); }} />
          </div>
        ))}
      </div>
    </div>
  );
}

export function MiniMonth({ month, selected, s, onPick, marks }: {
  month: Date; selected?: Date; s: Settings; onPick: (d: Date) => void; marks?: Set<string>;
}) {
  const first = weekOf(new Date(month.getFullYear(), month.getMonth(), 1), s.weekStart);
  const today = dateStr(new Date()), sel = selected && dateStr(selected);
  return (
    <div className="mini">
      {range(first, 7).map((d) => <span key={+d}>{fmt(d, { weekday: 'narrow' })}</span>)}
      {range(first, 42).map((d) => {
        const k = dateStr(d), out = d.getMonth() !== month.getMonth();
        return (
          <button key={k} aria-label={fmt(d, { dateStyle: 'full' })} onClick={() => onPick(d)}
            className={(out ? 'out ' : '') + (k === today && !out ? 'today ' : k === sel ? 'sel ' : '') + (!out && marks?.has(k) ? 'mark' : '')}>
            {d.getDate()}
          </button>
        );
      })}
    </div>
  );
}

export function YearView({ date, occs, s, onDay, onMonth }: Common & { date: Date; onMonth: (d: Date) => void }) {
  const marks = new Set<string>();
  for (const o of occs) {
    let d = startOfDay(o.start);
    do {
      marks.add(dateStr(d));
      d = addDays(d, 1);
    } while (d < o.end);
  }
  return (
    <div className="year">
      {Array.from({ length: 12 }, (_, m) => new Date(date.getFullYear(), m, 1)).map((m) => (
        <section key={+m}>
          <button className="year-month" onClick={() => onMonth(m)}>{fmt(m, { month: 'long' })}</button>
          <MiniMonth month={m} s={s} onPick={onDay} marks={marks} />
        </section>
      ))}
    </div>
  );
}

export function Schedule({ from, occs, cals, s, onOpen, onDay, empty }: Common & { from?: Date; empty: string }) {
  const groups = new Map<string, Occurrence[]>();
  for (const o of occs) {
    const k = dateStr(from && o.start < from ? from : o.start);
    groups.set(k, [...(groups.get(k) ?? []), o]);
  }
  if (!groups.size) return <div className="empty">{empty}</div>;
  const today = dateStr(new Date()), year = new Date().getFullYear();
  return (
    <div className="schedule">
      {[...groups].map(([k, list]) => {
        const d = parseDate(k);
        return (
          <div className="sched-day" key={k}>
            <button className={'sched-date' + (k === today ? ' today' : '')} onClick={() => onDay(d)}>
              <b>{d.getDate()}</b>
              <span>{fmt(d, { month: 'short' })}{d.getFullYear() !== year && ` ${d.getFullYear()}`}, {fmt(d, { weekday: 'short' })}</span>
            </button>
            <div className="sched-list">
              {list.map((o) => (
                <button key={o.key} className={'sched-item' + (o.ev.done ? ' done' : '') + (+o.end < Date.now() ? ' past' : '')}
                  onClick={(e) => onOpen(o, { x: e.clientX, y: e.clientY })}>
                  <i style={{ background: colorOf(o.ev, cals).bg }} />
                  <time>{o.allDay ? 'All day' : `${time(o.start, s)} – ${time(o.end, s)}`}</time>
                  <span className="t">{o.ev.title || '(No title)'}{o.ev.location && <small>{o.ev.location}</small>}</span>
                </button>
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}
