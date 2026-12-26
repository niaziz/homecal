import { useState } from 'react';
import type { Calendar, Draft, Occurrence, Rule, Scope } from '../core/types';
import { sameRule } from '../core/edit';
import { dayNum, parseDate, shiftDate, wallAdd, wallDiff } from '../core/time';
import { ALLDAY_REMINDERS, COLORS, Icon, IconBtn, Modal, REMINDERS, ruleText, weekdayName, type Settings } from './util';

const day = (s: string) => s.slice(0, 10);

function RepeatPicker({ d, set, weekStart }: { d: Draft; set: (r?: Rule) => void; weekStart: number }) {
  const start = day(d.start), wd = parseDate(start).getDay();
  const presets: (Rule | undefined)[] = [
    undefined,
    { freq: 'daily', interval: 1 },
    { freq: 'weekly', interval: 1, byDay: [wd] },
    { freq: 'monthly', interval: 1, monthlyBy: 'weekday' },
    { freq: 'monthly', interval: 1, monthlyBy: 'date' },
    { freq: 'yearly', interval: 1 },
    { freq: 'weekly', interval: 1, byDay: [1, 2, 3, 4, 5] },
  ];
  const known = presets.findIndex((p) => sameRule(p, d.rule));
  const [custom, setCustom] = useState(known < 0);
  const r = d.rule;
  return (
    <div className="stack">
      <select aria-label="Repeat" value={custom ? 'custom' : known} onChange={(e) => {
        const c = e.target.value === 'custom';
        setCustom(c);
        if (!c) set(presets[+e.target.value]);
        else if (!r) set(presets[2]);
      }}>
        {presets.map((p, i) => <option key={i} value={i}>{ruleText(p, start)}</option>)}
        <option value="custom">{custom && r ? `Custom: ${ruleText(r, start)}` : 'Custom…'}</option>
      </select>
      {custom && r && (
        <div className="custom">
          <label>Every
            <input type="number" min={1} max={99} value={r.interval} onChange={(e) => set({ ...r, interval: Math.max(1, Math.min(99, +e.target.value || 1)) })} />
            <select aria-label="Unit" value={r.freq} onChange={(e) => {
              const freq = e.target.value as Rule['freq'];
              set({ freq, interval: r.interval, until: r.until, count: r.count, ...(freq === 'weekly' && { byDay: [wd] }), ...(freq === 'monthly' && { monthlyBy: 'date' as const }) });
            }}>
              <option value="daily">day(s)</option><option value="weekly">week(s)</option>
              <option value="monthly">month(s)</option><option value="yearly">year(s)</option>
            </select>
          </label>
          {r.freq === 'weekly' && (
            <div className="weekdays">
              {Array.from({ length: 7 }, (_, i) => (i + weekStart) % 7).map((i) => {
                const on = r.byDay?.includes(i) ?? i === wd;
                return (
                  <button type="button" key={i} aria-pressed={on} aria-label={weekdayName(i)} onClick={() => {
                    const next = on ? r.byDay!.filter((x) => x !== i) : [...(r.byDay ?? []), i];
                    if (next.length) set({ ...r, byDay: next });
                  }}>{weekdayName(i, 'narrow')}</button>
                );
              })}
            </div>
          )}
          {r.freq === 'monthly' && (
            <select aria-label="Monthly on" value={r.monthlyBy ?? 'date'} onChange={(e) => set({ ...r, monthlyBy: e.target.value as 'date' })}>
              {(['date', 'weekday'] as const).map((m) => <option key={m} value={m}>{ruleText({ freq: 'monthly', interval: 1, monthlyBy: m }, start)}</option>)}
            </select>
          )}
          <label>Ends
            <select value={r.until ? 'until' : r.count ? 'count' : 'never'} onChange={(e) => {
              const { until, count, ...open } = r;
              set({ ...open, ...(e.target.value === 'until' && { until: shiftDate(start, 90) }), ...(e.target.value === 'count' && { count: 13 }) });
            }}>
              <option value="never">never</option><option value="until">on date</option><option value="count">after</option>
            </select>
            {r.until && <input type="date" aria-label="End date" min={start} value={r.until} onChange={(e) => e.target.value && set({ ...r, until: e.target.value })} />}
            {r.count && <><input type="number" aria-label="Times" min={1} max={999} value={r.count} onChange={(e) => set({ ...r, count: Math.max(1, Math.min(999, +e.target.value || 1)) })} /> times</>}
          </label>
        </div>
      )}
    </div>
  );
}

export function Editor({ initial, occ, cals, s, quick, at, onSave, onClose }: {
  initial: Draft; occ?: Occurrence; cals: Calendar[]; s: Settings; quick?: boolean; at?: { x: number; y: number };
  onSave: (d: Draft) => void; onClose: () => void;
}) {
  const [d, setD] = useState(initial);
  const [full, setFull] = useState(!quick);
  const set = (p: Partial<Draft>) => setD((x) => ({ ...x, ...p }));

  const setStart = (start: string) => {
    if (d.allDay) return set({ start, end: shiftDate(start, dayNum(d.end) - dayNum(d.start)) });
    set({ start, end: wallAdd(start, wallDiff(d.start, d.end)) }); // keep the length
  };
  const setAllDay = (allDay: boolean) => {
    if (allDay) return set({ allDay, start: day(d.start), end: day(d.end), reminders: [] });
    const start = `${day(d.start)}T09:00`;
    set({ allDay, start, end: day(d.end) > day(start) ? `${day(d.end)}T10:00` : wallAdd(start, s.duration), reminders: s.reminder === null ? [] : [s.reminder] });
  };
  const bad = d.end < d.start;
  const options = d.allDay ? ALLDAY_REMINDERS : REMINDERS;
  const color = d.color ?? cals.find((c) => c.id === d.calId)?.color;
  const noun = d.task ? 'task' : 'event';

  return (
    <Modal label={occ ? `Edit ${noun}` : `New ${noun}`} className={full ? 'editor full' : 'editor'} at={full ? undefined : at} onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (!bad) onSave({ ...d, title: d.title.trim() }); }}>
        <header>
          <IconBtn n="close" label="Close" onClick={onClose} />
          <span />
          <button className="primary" disabled={bad}>Save</button>
        </header>
        <input className="title" placeholder="Add title" aria-label="Title" autoFocus value={d.title} onChange={(e) => set({ title: e.target.value })} />
        {!occ && (
          <div className="tabs">
            <button type="button" aria-pressed={!d.task} onClick={() => set({ task: undefined, done: undefined })}>Event</button>
            <button type="button" aria-pressed={!!d.task} onClick={() => set({ task: true, rule: undefined })}>Task</button>
          </div>
        )}
        <div className="row">
          <Icon n="clock" />
          <div className="stack">
            <div className="times">
              <input type="date" aria-label="Start date" required value={day(d.start)} onChange={(e) => e.target.value && setStart(e.target.value + d.start.slice(10))} />
              {!d.allDay && <input type="time" aria-label="Start time" required value={d.start.slice(11)} onChange={(e) => e.target.value && setStart(`${day(d.start)}T${e.target.value}`)} />}
              <span>to</span>
              {!d.allDay && <input type="time" aria-label="End time" required value={d.end.slice(11)} onChange={(e) => e.target.value && set({ end: `${day(d.end)}T${e.target.value}` })} />}
              <input type="date" aria-label="End date" required value={day(d.end)} onChange={(e) => e.target.value && set({ end: e.target.value + d.end.slice(10) })} />
            </div>
            {bad && <p className="error">The end is before the start.</p>}
            <label className="check"><input type="checkbox" checked={d.allDay} onChange={(e) => setAllDay(e.target.checked)} /> All day</label>
          </div>
        </div>
        {full && !d.task && !occ?.ev.parentId && (
          <div className="row"><Icon n="repeat" /><RepeatPicker d={d} set={(rule) => set({ rule })} weekStart={s.weekStart} /></div>
        )}
        {full && (
          <>
            <div className="row"><Icon n="place" /><input placeholder="Add location" aria-label="Location" value={d.location ?? ''} onChange={(e) => set({ location: e.target.value || undefined })} /></div>
            <div className="row"><Icon n="bell" />
              <div className="stack">
                {d.reminders.map((m, i) => (
                  <div className="reminder" key={i}>
                    <select aria-label="Reminder" value={m} onChange={(e) => set({ reminders: d.reminders.map((x, j) => (j === i ? +e.target.value : x)) })}>
                      {options.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
                    </select>
                    <IconBtn n="close" label="Remove reminder" onClick={() => set({ reminders: d.reminders.filter((_, j) => j !== i) })} />
                  </div>
                ))}
                {d.reminders.length < 5 && (
                  <button type="button" className="text" onClick={() => {
                    const free = options.find(([v]) => !d.reminders.includes(v));
                    if (free) set({ reminders: [...d.reminders, free[0]] });
                  }}>Add reminder</button>
                )}
              </div>
            </div>
          </>
        )}
        <div className="row"><Icon n="cal" />
          <div className="cal-pick">
            <i style={{ background: color }} />
            <select aria-label="Calendar" value={d.calId} onChange={(e) => set({ calId: e.target.value })}>
              {cals.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </div>
        </div>
        {full && (
          <>
            <div className="row"><span className="icon" />
              <div className="swatches">
                <button type="button" aria-label="Calendar colour" title="Calendar colour" aria-pressed={!d.color} style={{ background: cals.find((c) => c.id === d.calId)?.color }} onClick={() => set({ color: undefined })} />
                <span />
                {COLORS.map(([n, c]) => <button type="button" key={c} aria-label={n} title={n} aria-pressed={d.color === c} style={{ background: c }} onClick={() => set({ color: c })} />)}
              </div>
            </div>
            <div className="row"><Icon n="notes" /><textarea rows={4} placeholder="Add description" aria-label="Description" value={d.notes ?? ''} onChange={(e) => set({ notes: e.target.value || undefined })} /></div>
          </>
        )}
        {!full && <button type="button" className="text more-options" onClick={() => setFull(true)}>More options</button>}
      </form>
    </Modal>
  );
}

export function ScopeDialog({ verb, allowOne, onPick, onClose }: {
  verb: 'Edit' | 'Delete'; allowOne: boolean; onPick: (s: Scope) => void; onClose: () => void;
}) {
  const [v, setV] = useState<Scope>(allowOne ? 'one' : 'following');
  const choices: [Scope, string][] = [['one', 'This event'], ['following', 'This and following events'], ['all', 'All events']];
  return (
    <Modal label={`${verb} repeating event`} className="small" onClose={onClose}>
      <h2>{verb} repeating event</h2>
      {choices.filter(([k]) => allowOne || k !== 'one').map(([k, l]) => (
        <label className="check" key={k}><input type="radio" name="scope" checked={v === k} onChange={() => setV(k)} /> {l}</label>
      ))}
      <footer><button className="text" onClick={onClose}>Cancel</button><button className="primary" onClick={() => onPick(v)}>OK</button></footer>
    </Modal>
  );
}
