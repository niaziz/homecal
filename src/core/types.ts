/** Every record carries the fields needed to merge two devices without a server. */
interface Base {
  id: string;
  updatedAt: number;
  /** Device that made the last change; breaks ties between equal timestamps. */
  by: string;
  deleted?: boolean;
}

export interface Calendar extends Base {
  type: 'cal';
  name: string;
  color: string;
}

export interface Rule {
  freq: 'daily' | 'weekly' | 'monthly' | 'yearly';
  interval: number;
  /** Weekly only. 0 = Sunday. */
  byDay?: number[];
  /** Monthly only: same date, or same weekday position ("third Friday"). */
  monthlyBy?: 'date' | 'weekday';
  /** Last allowed date, inclusive (YYYY-MM-DD). */
  until?: string;
  count?: number;
}

export interface Event extends Base {
  type: 'event';
  calId: string;
  title: string;
  allDay: boolean;
  /** Wall-clock time in `tz`: YYYY-MM-DD if all-day, else YYYY-MM-DDTHH:mm. */
  start: string;
  /** Same format. For all-day events this is the last day, inclusive. */
  end: string;
  tz: string;
  location?: string;
  notes?: string;
  color?: string;
  /** Minutes before start. */
  reminders: number[];
  rule?: Rule;
  task?: boolean;
  done?: boolean;
  /** Set on a changed or cancelled single occurrence of a repeating event. */
  parentId?: string;
  origDate?: string;
  cancelled?: boolean;
}

export type Rec = Calendar | Event;

/** What the user can edit; the rest is bookkeeping. */
export type Draft = Omit<Event, 'type' | 'id' | 'updatedAt' | 'by' | 'deleted' | 'parentId' | 'origDate' | 'cancelled'>;

export interface Occurrence {
  key: string;
  ev: Event;
  /** Date of this occurrence in the event's own time zone. */
  date: string;
  start: Date;
  /** Exclusive. */
  end: Date;
  allDay: boolean;
}

export type Scope = 'one' | 'following' | 'all';

/** Fixed ids and timestamps, so a new Mac and a new phone agree before their first sync. */
export const DEFAULT_CALENDARS: Calendar[] = [
  { type: 'cal', id: 'cal-personal', name: 'Personal', color: '#039be5', updatedAt: 1, by: '' },
  { type: 'cal', id: 'cal-work', name: 'Work', color: '#3f51b5', updatedAt: 1, by: '' },
  { type: 'cal', id: 'cal-family', name: 'Family', color: '#0b8043', updatedAt: 1, by: '' },
];
