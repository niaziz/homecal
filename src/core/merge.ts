import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToHex, utf8ToBytes } from '@noble/hashes/utils.js';
import type { Rec } from './types';

export const newer = (a: Rec, b: Rec) => a.updatedAt > b.updatedAt || (a.updatedAt === b.updatedAt && a.by > b.by);

export const isRec = (r: any): r is Rec =>
  !!r && typeof r.id === 'string' && Number.isFinite(r.updatedAt) && typeof r.by === 'string' &&
  ((r.type === 'cal' && typeof r.name === 'string') ||
    (r.type === 'event' && typeof r.start === 'string' && typeof r.end === 'string' && Array.isArray(r.reminders)));

/** Last writer wins per record. Returns what changed; order of merging never matters. */
export function mergeInto(map: Map<string, Rec>, incoming: Rec[]): Rec[] {
  const changed = incoming.filter((r) => {
    const mine = map.get(r.id);
    return isRec(r) && (!mine || newer(r, mine));
  });
  for (const r of changed) map.set(r.id, r);
  return changed;
}

/** Stamp local changes later than anything seen, so a slow clock can't lose an edit. */
export function stamp(map: Map<string, Rec>, recs: Rec[], by: string): Rec[] {
  let t = Date.now();
  for (const r of map.values()) if (r.updatedAt >= t) t = r.updatedAt + 1;
  return recs.map((r) => ({ ...r, updatedAt: t, by }));
}

export const stateHash = (map: Map<string, Rec>) =>
  bytesToHex(sha256(utf8ToBytes([...map.values()].map((r) => `${r.id}:${r.updatedAt}:${r.by}`).sort().join('\n'))));
