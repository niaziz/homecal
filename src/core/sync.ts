import type { Rec } from './types';
import { mergeInto, stateHash } from './merge';
import { codeToKey, seal, unseal } from './secure';

export const PORT = 47321;

export interface Pairing { hosts: string[]; port: number; code: string; name?: string }

export const pairingLink = (p: Pairing) =>
  `homecal://pair?h=${p.hosts.map(encodeURIComponent).join(',')}&p=${p.port}&k=${p.code}`;

export function parsePairing(link: string): Pairing | null {
  const m = /^homecal:\/\/pair\/?\?(.*)$/.exec(link.trim());
  if (!m) return null;
  const q = new URLSearchParams(m[1]);
  const hosts = (q.get('h') ?? '').split(',').filter((h) => /^[\w.-]+$/.test(h));
  const code = q.get('k') ?? '', port = Number(q.get('p')) || PORT;
  return hosts.length && code ? { hosts, port, code } : null;
}

interface Request { id: string; hash: string; records?: Rec[] }
interface Reply { id: string; same?: boolean; records?: Rec[]; hosts: string[]; name: string }

/** Computer side. Throws if the message wasn't sealed with our key. */
export function answer(
  key: Uint8Array, body: string, map: Map<string, Rec>, me: { hosts: string[]; name: string },
): { reply: string; changed: Rec[] } {
  const req: Request = unseal(key, 'req', body);
  const send = (r: Partial<Reply>) => seal(key, 'res', { id: req.id, ...me, ...r });
  if (!req.records) return { reply: send({ same: req.hash === stateHash(map) }), changed: [] };
  const changed = mergeInto(map, req.records);
  return { reply: send({ records: [...map.values()] }), changed };
}

export type Post = (url: string, body: string) => Promise<{ status: number; text: string }>;

export class WrongCode extends Error {}

/** Phone side: compare fingerprints first, and exchange records only if they differ. */
export async function syncWith(p: Pairing, map: Map<string, Rec>, post: Post): Promise<{ changed: Rec[]; pairing: Pairing }> {
  const key = codeToKey(p.code);
  const call = async (host: string, r: Omit<Request, 'id'>): Promise<Reply> => {
    const id = Math.random().toString(36).slice(2);
    const res = await post(`http://${host}:${p.port}/sync`, seal(key, 'req', { id, ...r }));
    if (res.status === 401) throw new WrongCode();
    if (res.status !== 200) throw new Error(`HTTP ${res.status}`);
    const reply: Reply = unseal(key, 'res', res.text);
    if (reply.id !== id) throw new Error('Reply does not match request');
    return reply;
  };

  let last: unknown = new Error('No address');
  for (const host of p.hosts) {
    try {
      let reply = await call(host, { hash: stateHash(map) });
      let changed: Rec[] = [];
      if (!reply.same) {
        reply = await call(host, { hash: '', records: [...map.values()] });
        changed = mergeInto(map, reply.records ?? []);
      }
      // Remember the address that worked, plus any the computer has now.
      const hosts = [...new Set([host, ...reply.hosts])];
      return { changed, pairing: { ...p, hosts, name: reply.name } };
    } catch (e) {
      // Another device may have taken an old address, so keep trying the others.
      if (!(last instanceof WrongCode)) last = e;
    }
  }
  throw last;
}
