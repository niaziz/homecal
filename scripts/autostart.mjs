// Start the HomeCal helper at login on a Mac. "off" undoes it. Your calendar data is never touched.
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

if (process.platform !== 'darwin') {
  console.error('Autostart is set up for macOS only. On other systems, add "npm start" to your login programs.');
  process.exit(1);
}
const root = path.join(import.meta.dirname, '..');
const home = path.join(os.homedir(), '.homecal');
const app = path.join(home, 'app');
const label = 'app.homecal.helper';
const plist = path.join(os.homedir(), 'Library/LaunchAgents', label + '.plist');
const domain = `gui/${process.getuid()}`;

try {
  execFileSync('launchctl', ['bootout', `${domain}/${label}`], { stdio: 'ignore' });
} catch { /* it wasn't running */ }

if (process.argv[2] === 'off') {
  fs.rmSync(plist, { force: true });
  console.log('HomeCal no longer starts at login.');
} else {
  // Run from a copy: macOS blocks background programs from Desktop, Documents and Downloads.
  for (const d of ['dist', 'dist-server']) {
    fs.rmSync(path.join(app, d), { recursive: true, force: true });
    fs.cpSync(path.join(root, d), path.join(app, d), { recursive: true });
  }
  const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
  fs.mkdirSync(path.dirname(plist), { recursive: true });
  fs.writeFileSync(plist, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${label}</string>
  <key>ProgramArguments</key><array><string>${esc(process.execPath)}</string><string>${esc(path.join(app, 'dist-server/main.mjs'))}</string></array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><dict><key>SuccessfulExit</key><false/></dict>
  <key>StandardErrorPath</key><string>${esc(path.join(home, 'helper.log'))}</string>
</dict></plist>
`);
  execFileSync('launchctl', ['bootstrap', domain, plist], { stdio: 'inherit' });
  console.log('HomeCal now starts at login: http://localhost:47321');
}
