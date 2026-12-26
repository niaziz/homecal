import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { Calendar, Draft, Occurrence, Rec, Scope } from '../core/types';
import { createEvent, deleteEvent, editEvent, newId, sameRule, toDraft } from '../core/edit';
import { expand } from '../core/recur';
import { addDays, dateStr, localTz, startOfDay, wallStr } from '../core/time';
import { isPhone, store } from '../store';
import { Editor, ScopeDialog } from './Editor';
import { CalendarDialog, SettingsDialog, syncLabel, SyncDialog } from './Panels';
import { TimeGrid } from './TimeGrid';
import { MiniMonth, MonthView, Schedule, YearView } from './Views';
import { ALLDAY_REMINDERS, colorOf, COLORS, DEFAULTS, fmt, Icon, IconBtn, Modal, range, REMINDERS, ruleText, weekOf, when, type Settings, type View } from './util';

const VIEWS: [View, string, string][] = [['day', 'Day', 'D'], ['4day', '4 days', 'X'], ['week', 'Week', 'W'], ['month', 'Month', 'M'], ['year', 'Year', 'Y'], ['schedule', 'Schedule', 'A']];
type Pt = { x: number; y: number };
type Open =
  | { k: 'edit'; d: Draft; occ?: Occurrence; quick?: boolean; at?: Pt }
  | { k: 'view'; occ: Occurrence; at: Pt }
  | { k: 'scope'; verb: 'Edit' | 'Delete'; allowOne: boolean; run: (s: Scope) => void }
  | { k: 'cal'; cal?: Calendar }
  | { k: 'sync' | 'settings' };

const small = () => innerWidth <= 720;
const saved = <T,>(key: string, fallback: T): T => {
  try { return { ...fallback, ...JSON.parse(localStorage.getItem(key) ?? '{}') }; } catch { return fallback; }
};

export function App() {
  const version = useSyncExternalStore(store.subscribe, () => store.version);
  const { events, calendars: cals } = store;
  const [s, setS] = useState<Settings>(() => saved('settings', DEFAULTS));
  const [view, setView] = useState<View>(() => (localStorage.getItem('view') as View) || (small() ? 'schedule' : 'week'));
  const [date, setDate] = useState(() => startOfDay(new Date()));
  const [open, setOpen] = useState<Open | null>(null);
  const [side, setSide] = useState(!small());
  const [query, setQuery] = useState<string | null>(null);
  const [toast, setToast] = useState<{ text: string; undo?: Rec[] } | null>(null);
  const [miniMonth, setMiniMonth] = useState(date);
  const swipe = useRef<Pt | null>(null);

  const set = (p: Partial<Settings>) => setS((x) => ({ ...x, ...p }));
  useEffect(() => localStorage.setItem('settings', JSON.stringify(s)), [s]);
  useEffect(() => localStorage.setItem('view', view), [view]);
  useEffect(() => { document.documentElement.dataset.theme = s.theme; }, [s.theme]);
  useEffect(() => setMiniMonth(date), [date]);
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 6000);
    return () => clearTimeout(t);
  }, [toast]);
  useEffect(() => {
    const f = () => setOpen({ k: 'sync' });
    window.addEventListener('homecal-paired', f);
    return () => window.removeEventListener('homecal-paired', f);
  }, []);

  const days = useMemo(() => {
    if (view === 'day') return [date];
    if (view === '4day') return range(date, 4);
    return range(weekOf(date, s.weekStart), 7).filter((d) => s.weekends || d.getDay() % 6);
  }, [view, date, s.weekStart, s.weekends]);

  const occs = useMemo(() => {
    const [from, to] =
      query !== null ? [addDays(startOfDay(new Date()), -365), addDays(new Date(), 730)]
      : view === 'month' ? [addDays(new Date(date.getFullYear(), date.getMonth(), 1), -7), new Date(date.getFullYear(), date.getMonth() + 1, 8)]
      : view === 'year' ? [new Date(date.getFullYear(), 0, 1), new Date(date.getFullYear() + 1, 0, 1)]
      : view === 'schedule' ? [date, addDays(date, 90)]
      : [days[0], addDays(days[days.length - 1], 1)];
    const q = query?.trim().toLowerCase();
    const list = events.filter((e) => !s.hidden.includes(e.calId));
    const found = expand(list, from, to);
    if (query === null) return found;
    return q ? found.filter((o) => [o.ev.title, o.ev.location, o.ev.notes].some((t) => t?.toLowerCase().includes(q))).slice(0, 200) : [];
  }, [version, view, date, days, s.hidden, query]);

  const commit = useCallback((recs: Rec[], text: string) => {
    const undo = store.before(recs);
    store.put(recs).then(() => setToast({ text, undo }), (e) => setToast({ text: `Could not save: ${e.message ?? e}` }));
    setOpen(null);
  }, []);
  const undo = () => {
    if (toast?.undo) void store.put(toast.undo);
    setToast(null);
  };

  const create = (start: Date, end: Date, allDay: boolean, at?: Pt) => setOpen({
    k: 'edit', quick: true, at,
    d: {
      calId: cals.find((c) => c.id === localStorage.getItem('last-cal'))?.id ?? (cals.find((c) => c.id === 'cal-personal') ?? cals[0]).id,
      title: '', allDay, tz: localTz(),
      start: allDay ? dateStr(start) : wallStr(start), end: allDay ? dateStr(end) : wallStr(end),
      reminders: allDay || s.reminder === null ? [] : [s.reminder],
    },
  });
  const createNow = () => {
    const now = new Date();
    const base = new Date(date);
    base.setHours(now.getHours() + 1, 0);
    create(base, new Date(+base + s.duration * 6e4), false);
  };
  const save = (d: Draft, occ?: Occurrence) => {
    localStorage.setItem('last-cal', d.calId);
    const noun = d.task ? 'Task' : 'Event';
    // Show the calendar it went into, or a new event would seem to vanish.
    if (s.hidden.includes(d.calId)) set({ hidden: s.hidden.filter((h) => h !== d.calId) });
    if (!occ) return commit(createEvent(d), `${noun} saved`);
    const run = (scope: Scope) => commit(editEvent(store.events, occ, d, scope), `${noun} saved`);
    if (!occ.ev.rule) return run('all');
    setOpen({ k: 'scope', verb: 'Edit', allowOne: sameRule(d.rule, occ.ev.rule), run });
  };
  const move = (o: Occurrence, start: Date, end: Date) =>
    save({ ...toDraft(o), start: o.allDay ? dateStr(start) : wallStr(start), end: o.allDay ? dateStr(addDays(end, -1)) : wallStr(end) }, o);
  const remove = (occ: Occurrence) => {
    const run = (scope: Scope) => commit(deleteEvent(store.events, occ, scope), `${occ.ev.task ? 'Task' : 'Event'} deleted`);
    if (occ.ev.rule) setOpen({ k: 'scope', verb: 'Delete', allowOne: true, run });
    else run('all');
  };

  const go = (dir: number) => setDate((d) => {
    if (view === 'month') return new Date(d.getFullYear(), d.getMonth() + dir, 1);
    if (view === 'year') return new Date(d.getFullYear() + dir, 0, 1);
    return addDays(d, dir * { day: 1, '4day': 4, week: 7, schedule: 30 }[view as 'day']);
  });
  const today = () => { setQuery(null); setDate(startOfDay(new Date())); };
  const toDay = (d: Date) => { setQuery(null); setDate(startOfDay(d)); setView('day'); };
  const pickView = (v: View) => { setQuery(null); setView(v); if (small()) setSide(false); };

  const keys = useRef<(e: KeyboardEvent) => void>(() => {});
  keys.current = (e) => {
    if (open || /^(INPUT|SELECT|TEXTAREA)$/.test((e.target as HTMLElement).tagName)) return;
    if ((e.metaKey || e.ctrlKey) && e.key === 'z' && toast?.undo) { e.preventDefault(); return undo(); }
    if (e.metaKey || e.ctrlKey || e.altKey) return;
    const v = VIEWS.find(([, , k]) => k.toLowerCase() === e.key);
    if (v) pickView(v[0]);
    else if (e.key === 't') today();
    else if (e.key === 'c') createNow();
    else if (e.key === 'j' || e.key === 'n') go(1);
    else if (e.key === 'k' || e.key === 'p') go(-1);
    else if (e.key === '/') setQuery('');
    else return;
    e.preventDefault();
  };
  useEffect(() => {
    const f = (e: KeyboardEvent) => keys.current(e);
    window.addEventListener('keydown', f);
    return () => window.removeEventListener('keydown', f);
  }, []);

  const title = (() => {
    if (view === 'year') return String(date.getFullYear());
    if (view === 'day' && !small()) return fmt(date, { month: 'long', day: 'numeric', year: 'numeric' });
    const a = days[0], b = days[days.length - 1];
    if ((view === 'week' || view === '4day') && a.getMonth() !== b.getMonth()) return `${fmt(a, { month: 'short' })} – ${fmt(b, { month: 'short', year: 'numeric' })}`;
    return fmt(view === 'week' ? a : date, small() ? { month: 'long' } : { month: 'long', year: 'numeric' });
  })();
  const view_ = { occs, cals, s, onDay: toDay, onOpen: (occ: Occurrence, at: Pt) => setOpen({ k: 'view', occ, at }) };
  const newBtn = <><Icon n="add" /><span>Create</span></>;

  return (
    <div className={'app' + (side ? ' side-open' : '')}>
      <header className="top">
        <IconBtn n="menu" label="Menu" onClick={() => setSide(!side)} />
        {query === null ? (
          <>
            <span className="brand"><Icon n="cal" />HomeCal</span>
            <button className="outline today-btn" onClick={today}>Today</button>
            <IconBtn n="left" label="Previous" onClick={() => go(-1)} />
            <IconBtn n="right" label="Next" onClick={() => go(1)} />
            <h1>{title}</h1>
            <IconBtn n="search" label="Search" onClick={() => setQuery('')} />
            <IconBtn n="tune" label="Settings" className="wide" onClick={() => setOpen({ k: 'settings' })} />
            <select className="outline wide" aria-label="View" value={view} onChange={(e) => pickView(e.target.value as View)}>
              {VIEWS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}
            </select>
          </>
        ) : (
          <div className="search">
            <Icon n="search" />
            <input autoFocus placeholder="Search events" aria-label="Search events" value={query} onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => e.key === 'Escape' && setQuery(null)} />
            <IconBtn n="close" label="Close search" onClick={() => setQuery(null)} />
          </div>
        )}
      </header>

      <div className="scrim" onClick={() => setSide(false)} />
      <aside inert={!side}>
        <button className="create" onClick={createNow}>{newBtn}</button>
        <nav className="views">{VIEWS.map(([v, l]) => <button key={v} aria-current={view === v} onClick={() => pickView(v)}>{l}</button>)}</nav>
        <div className="mini-head">
          <b>{fmt(miniMonth, { month: 'long', year: 'numeric' })}</b>
          <IconBtn n="left" label="Previous month" onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() - 1, 1))} />
          <IconBtn n="right" label="Next month" onClick={() => setMiniMonth(new Date(miniMonth.getFullYear(), miniMonth.getMonth() + 1, 1))} />
        </div>
        <MiniMonth month={miniMonth} selected={date} s={s} onPick={(d) => { setQuery(null); setDate(d); if (small()) setSide(false); }} />
        <div className="mini-head"><b>My calendars</b><IconBtn n="add" label="Add calendar" onClick={() => setOpen({ k: 'cal' })} /></div>
        {cals.map((c) => (
          <div className="cal-row" key={c.id}>
            <label><input type="checkbox" style={{ accentColor: c.color }} checked={!s.hidden.includes(c.id)}
              onChange={(e) => set({ hidden: e.target.checked ? s.hidden.filter((h) => h !== c.id) : [...s.hidden, c.id] })} />{c.name}</label>
            <IconBtn n="edit" label={`Edit ${c.name}`} onClick={() => setOpen({ k: 'cal', cal: c })} />
          </div>
        ))}
        <button className="side-link" onClick={() => setOpen({ k: 'sync' })}><Icon n="sync" /><span>Sync<small data-state={store.sync}>{syncLabel()}</small></span></button>
        <button className="side-link narrow" onClick={() => setOpen({ k: 'settings' })}><Icon n="tune" /><span>Settings</span></button>
      </aside>

      <main
        onTouchStart={(e) => { swipe.current = e.touches.length === 1 ? { x: e.touches[0].clientX, y: e.touches[0].clientY } : null; }}
        onTouchEnd={(e) => {
          const a = swipe.current, b = e.changedTouches[0];
          swipe.current = null;
          // Dragging an event sideways calls preventDefault, so it never gets here as a swipe.
          if (!a || query !== null || view === 'schedule' || view === 'year' || document.querySelector('.lifted, .ghost')) return;
          const dx = b.clientX - a.x;
          if (Math.abs(dx) > 60 && Math.abs(dx) > 2 * Math.abs(b.clientY - a.y)) go(dx < 0 ? 1 : -1);
        }}>
        {query !== null ? <Schedule {...view_} empty={query.trim() ? 'No matching events' : 'Search titles, places and descriptions'} />
          : view === 'month' ? <MonthView {...view_} date={date} onMove={move} onCreate={(d) => create(d, d, true)} />
          : view === 'year' ? <YearView {...view_} date={date} onMonth={(d) => { setDate(d); setView('month'); }} />
          : view === 'schedule' ? <Schedule {...view_} from={date} empty="Nothing planned for the next 90 days" />
          : <TimeGrid {...view_} days={days} onMove={move} onCreate={(a, b, all) => create(a, b, all)} />}
      </main>

      <button className="fab" aria-label="Create" onClick={createNow}><Icon n="add" /></button>

      {open?.k === 'edit' && <Editor initial={open.d} occ={open.occ} quick={open.quick} at={open.at} cals={cals} s={s} onClose={() => setOpen(null)} onSave={(d) => save(d, open.occ)} />}
      {open?.k === 'scope' && <ScopeDialog verb={open.verb} allowOne={open.allowOne} onPick={open.run} onClose={() => setOpen(null)} />}
      {open?.k === 'sync' && <SyncDialog onClose={() => setOpen(null)} />}
      {open?.k === 'settings' && <SettingsDialog s={s} set={set} onClose={() => setOpen(null)} />}
      {open?.k === 'cal' && (
        <CalendarDialog cal={open.cal ?? { name: '', color: COLORS[cals.length % COLORS.length][1] }} canDelete={!!open.cal && cals.length > 1} onClose={() => setOpen(null)}
          onSave={(name, color) => commit([{ type: 'cal', updatedAt: 0, by: '', id: newId(), ...open.cal, name, color }], 'Calendar saved')}
          onDelete={() => commit([open.cal!, ...events.filter((e) => e.calId === open.cal!.id)].map((r) => ({ ...r, deleted: true })), 'Calendar deleted')} />
      )}
      {open?.k === 'view' && (() => {
        const { occ } = open, ev = occ.ev;
        const labels = occ.allDay ? ALLDAY_REMINDERS : REMINDERS;
        return (
          <Modal label={ev.title || 'Event'} className="popover" at={open.at} onClose={() => setOpen(null)}>
            <div className="actions">
              <IconBtn n="edit" label="Edit" onClick={() => setOpen({ k: 'edit', d: toDraft(occ), occ })} />
              <IconBtn n="copy" label="Duplicate" onClick={() => setOpen({ k: 'edit', d: { ...toDraft(occ), rule: undefined, done: undefined } })} />
              <IconBtn n="trash" label="Delete" onClick={() => remove(occ)} />
              <IconBtn n="close" label="Close" onClick={() => setOpen(null)} />
            </div>
            <div className="row"><i className="chip" style={{ background: colorOf(ev, cals).bg }} />
              <div><h2>{ev.title || '(No title)'}</h2><p>{when(occ, s)}</p>{ev.rule && <p>{ruleText(ev.rule, ev.start)}</p>}</div></div>
            {ev.location && <div className="row"><Icon n="place" /><p>{ev.location}</p></div>}
            {ev.notes && <div className="row"><Icon n="notes" /><p className="pre">{ev.notes}</p></div>}
            {ev.reminders.length > 0 && <div className="row"><Icon n="bell" /><p>{ev.reminders.map((m) => labels.find(([v]) => v === m)?.[1] ?? `${m} minutes before`).join(', ')}</p></div>}
            <div className="row"><Icon n="cal" /><p>{cals.find((c) => c.id === ev.calId)?.name}</p></div>
            {ev.task && <footer><button className="primary" onClick={() => commit([{ ...ev, done: !ev.done }], ev.done ? 'Task reopened' : 'Task completed')}>{ev.done ? 'Mark uncompleted' : 'Mark completed'}</button></footer>}
          </Modal>
        );
      })()}
      {toast && <div className="toast" role="status">{toast.text}{toast.undo && <button onClick={undo}>Undo</button>}</div>}
      {isPhone && store.sync === 'wrong-code' && !open && <div className="toast">Pairing code changed<button onClick={() => setOpen({ k: 'sync' })}>Fix</button></div>}
    </div>
  );
}
