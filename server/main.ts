import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { newId } from '../src/core/edit';
import { mergeInto } from '../src/core/merge';
import { codeToKey, newCode } from '../src/core/secure';
import { pairingLink, PORT } from '../src/core/sync';
import { DEFAULT_CALENDARS, type Rec } from '../src/core/types';
import { readJson, writeJson } from './disk';
import { createSyncServer, lanAddresses } from './sync';

const data = process.env.HOMECAL_DATA || path.join(os.homedir(), '.homecal');
const web = path.join(import.meta.dirname, '../dist');
const port = Number(process.env.HOMECAL_PORT) || PORT;
const calendarFile = path.join(data, 'calendar.json'), configFile = path.join(data, 'config.json');

fs.mkdirSync(data, { recursive: true, mode: 0o700 });
const config = readJson(configFile, { code: '', id: newId() });
if (!config.code || process.argv.includes('--new-code')) config.code = newCode();
writeJson(configFile, config);

const records = new Map<string, Rec>();
mergeInto(records, DEFAULT_CALENDARS);
mergeInto(records, readJson<Rec[]>(calendarFile, []));

const localName = (() => {
  try {
    return execFileSync('/usr/sbin/scutil', ['--get', 'LocalHostName'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim();
  } catch {
    return os.hostname().replace(/\.local$/, '');
  }
})();
// The .local name keeps working when the router hands out a new IP address.
const me = () => ({ hosts: [...lanAddresses().map((i) => i.address), `${localName}.local`], name: localName });

const TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml',
  '.png': 'image/png', '.webmanifest': 'application/manifest+json',
};

const server = createSyncServer({
  key: () => codeToKey(config.code),
  records,
  me,
  onSync(changed) {
    if (changed.length) writeJson(calendarFile, [...records.values()]);
  },
  local(url, res) {
    const name = url.split('?')[0];
    if (name === '/api/info') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' });
      return void res.end(JSON.stringify({
        ...me(), port, code: config.code, online: lanAddresses().length > 0,
        link: pairingLink({ hosts: me().hosts, port, code: config.code }),
      }));
    }
    const file = path.join(web, path.normalize(name === '/' ? '/index.html' : name));
    fs.readFile(file, (err, body) => {
      if (err || !file.startsWith(web + path.sep)) {
        res.writeHead(404);
        return res.end('Not found');
      }
      res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-cache' });
      res.end(body);
    });
  },
});
server.on('error', (e: NodeJS.ErrnoException) => {
  console.error(e.code === 'EADDRINUSE' ? `Port ${port} is in use. HomeCal may already be running: http://localhost:${port}` : e.message);
  process.exit(1);
});
server.listen(port, '0.0.0.0', () => console.log(`HomeCal is running: http://localhost:${port}\nYour calendar is saved in ${data}`));
