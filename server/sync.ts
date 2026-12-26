import http from 'node:http';
import os from 'node:os';
import type { Rec } from '../src/core/types';
import { answer } from '../src/core/sync';

const MAX_BODY = 32 * 1024 * 1024;
const toInt = (ip: string) => ip.split('.').reduce((n, x) => n * 256 + Number(x), 0);

export const lanAddresses = () =>
  Object.values(os.networkInterfaces()).flat().filter((i) => i && i.family === 'IPv4' && !i.internal).map((i) => i!);

/** True only for callers on a network this computer is directly attached to. */
export function onSameNetwork(remote: string | undefined, nets = lanAddresses()): boolean {
  const ip = remote?.replace(/^::ffff:/, '') ?? '';
  if (!/^\d+\.\d+\.\d+\.\d+$/.test(ip)) return false;
  if (ip.startsWith('127.')) return true;
  return nets.some((n) => {
    const mask = toInt(n.netmask);
    // >>> keeps the comparison unsigned.
    return (toInt(ip) & mask) >>> 0 === (toInt(n.address) & mask) >>> 0;
  });
}

/** Checking Host too stops a website from reaching us through a domain that points at 127.0.0.1. */
export const isLocal = (req: http.IncomingMessage) =>
  /^(::ffff:)?127\./.test(req.socket.remoteAddress ?? '') && /^(localhost|127\.0\.0\.1)(:\d+)?$/.test(req.headers.host ?? '');

export function createSyncServer(o: {
  key: () => Uint8Array;
  records: Map<string, Rec>;
  me: () => { hosts: string[]; name: string };
  onSync: (changed: Rec[]) => void;
  /** Everything else (the web app). Only ever called for this computer's own browser. */
  local?: (path: string, res: http.ServerResponse) => void;
}) {
  return http.createServer((req, res) => {
    const end = (status: number, body = '') => {
      // Any origin may call: without the pairing key a request gets nothing.
      res.writeHead(status, {
        'Content-Type': 'text/plain', 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': '*',
      });
      res.end(body);
    };
    if (!onSameNetwork(req.socket.remoteAddress)) return void req.socket.destroy();
    if (req.method === 'OPTIONS') return end(204);
    if (req.method === 'GET' && o.local && isLocal(req)) return o.local(req.url ?? '/', res);
    if (req.method !== 'POST' || req.url !== '/sync') return end(404);

    const parts: Buffer[] = [];
    let size = 0;
    req.on('data', (c: Buffer) => {
      size += c.length;
      if (size > MAX_BODY) req.destroy();
      else parts.push(c);
    });
    req.on('end', () => {
      let out;
      try {
        out = answer(o.key(), Buffer.concat(parts).toString('utf8'), o.records, o.me());
      } catch {
        return end(401);
      }
      try {
        o.onSync(out.changed); // saves to disk before the phone is told it worked
      } catch (e) {
        console.error(e);
        return end(500);
      }
      end(200, out.reply);
    });
  });
}
