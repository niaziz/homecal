import { useEffect, useMemo, useState } from 'react';
import qrcode from 'qrcode-generator';
import type { Calendar } from '../core/types';
import { parsePairing, PORT } from '../core/sync';
import { cleanCode } from '../core/secure';
import { helperInfo, isPhone, store, type HelperInfo } from '../store';
import { COLORS, Icon, IconBtn, Modal, REMINDERS, type Settings } from './util';

export const ago = (t: number) => {
  const m = Math.floor((Date.now() - t) / 6e4);
  return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : new Date(t).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
};

export function syncLabel(): string {
  if (isPhone) {
    const name = store.pairing?.name ?? 'computer';
    return {
      unpaired: 'Not paired', syncing: 'Connecting…', ok: `Synced with ${name}`,
      away: store.lastSync ? `Offline. Last synced ${ago(store.lastSync)}` : `Can't reach ${name}`, 'wrong-code': 'Pair again',
    }[store.sync];
  }
  return store.sync === 'away' ? 'Saved in this browser. Helper not running' : store.sync === 'ok' ? 'Phone sync is on' : 'Starting…';
}

function Qr({ text }: { text: string }) {
  const svg = useMemo(() => {
    const q = qrcode(0, 'M');
    q.addData(text);
    q.make();
    return q.createSvgTag({ cellSize: 5, margin: 12, scalable: true });
  }, [text]);
  return <div className="qr" role="img" aria-label="Pairing QR code" dangerouslySetInnerHTML={{ __html: svg }} />;
}

function ComputerSide() {
  const [info, setInfo] = useState<HelperInfo | null>();
  useEffect(() => {
    const load = () => helperInfo().then(setInfo, () => setInfo(null));
    void load();
    const t = setInterval(load, 4000); // the address changes when the Wi-Fi does
    return () => clearInterval(t);
  }, []);
  if (info === undefined) return <p>Loading…</p>;
  if (!info) return <p>The HomeCal helper isn't running on this computer. Your changes are saved in this browser and will sync once you start it.</p>;
  if (!info.online) return <p>This computer isn't on a network. Join the same Wi-Fi as your iPhone.</p>;
  return (
    <>
      <ol>
        <li>Install HomeCal on your iPhone and join the same Wi-Fi.</li>
        <li>Point the iPhone Camera at this code and tap the HomeCal link.</li>
      </ol>
      <Qr text={info.link} />
      <details>
        <summary>Enter it by hand</summary>
        <p>In HomeCal on the iPhone, open the menu, then Sync.</p>
        <dl><dt>Address</dt><dd>{info.hosts[0]}</dd><dt>Code</dt><dd>{info.code}</dd></dl>
      </details>
      <p className="hint">Anyone with this code who is on your Wi-Fi can read and change your calendar.</p>
    </>
  );
}

function PhoneSide() {
  const [host, setHost] = useState('');
  const [code, setCode] = useState('');
  const [error, setError] = useState('');
  if (store.pairing) {
    return (
      <>
        <p><b>{syncLabel()}</b></p>
        {store.sync === 'away' && <p>Check that both devices are on the same Wi-Fi, HomeCal is running on the computer, and Local Network is on for HomeCal in iPhone Settings.</p>}
        {store.sync === 'wrong-code' && <p>The computer has a new pairing code. Unpair, then scan it again.</p>}
        <footer>
          <button className="text danger" onClick={() => void store.pair(undefined)}>Unpair</button>
          <button className="primary" onClick={() => void store.syncNow()}>Sync now</button>
        </footer>
      </>
    );
  }
  return (
    <form onSubmit={(e) => {
      e.preventDefault();
      const [h, p] = host.trim().split(':');
      const pairing = parsePairing(host) ?? { hosts: [h], port: Number(p) || PORT, code: cleanCode(code) };
      if (!/^[\w.-]+$/.test(pairing.hosts[0]) || cleanCode(pairing.code).length !== 20) return setError('Enter the address and the 20-character code shown on your computer.');
      void store.pair(pairing);
    }}>
      <p>On your computer, open HomeCal, then Sync. Scan the QR code with the iPhone Camera, or type in what it shows:</p>
      <label className="field">Address<input value={host} onChange={(e) => setHost(e.target.value)} placeholder="192.168.1.20" autoCapitalize="off" autoCorrect="off" spellCheck={false} /></label>
      <label className="field">Code<input value={code} onChange={(e) => setCode(e.target.value)} placeholder="ABCD-EFGH-…" autoCapitalize="characters" autoCorrect="off" spellCheck={false} /></label>
      {error && <p className="error">{error}</p>}
      <footer><button className="primary">Pair</button></footer>
    </form>
  );
}

export const SyncDialog = ({ onClose }: { onClose: () => void }) => (
  <Modal label="Sync" className="small" onClose={onClose}>
    <div className="dialog-head"><h2>{isPhone ? 'Sync with your computer' : 'Sync with your iPhone'}</h2><IconBtn n="close" label="Close" onClick={onClose} /></div>
    {isPhone ? <PhoneSide /> : <ComputerSide />}
  </Modal>
);

export function SettingsDialog({ s, set, onClose }: { s: Settings; set: (p: Partial<Settings>) => void; onClose: () => void }) {
  const [perm, setPerm] = useState('Notification' in window ? Notification.permission : 'denied');
  return (
    <Modal label="Settings" className="small" onClose={onClose}>
      <div className="dialog-head"><h2>Settings</h2><IconBtn n="close" label="Close" onClick={onClose} /></div>
      <label className="field">Theme<select value={s.theme} onChange={(e) => set({ theme: e.target.value as Settings['theme'] })}><option value="auto">Same as device</option><option value="light">Light</option><option value="dark">Dark</option></select></label>
      <label className="field">Week starts on<select value={s.weekStart} onChange={(e) => set({ weekStart: +e.target.value as 0 })}><option value={0}>Sunday</option><option value={1}>Monday</option><option value={6}>Saturday</option></select></label>
      <label className="field">Default length<select value={s.duration} onChange={(e) => set({ duration: +e.target.value })}>{[15, 30, 45, 60, 90, 120].map((m) => <option key={m} value={m}>{m} minutes</option>)}</select></label>
      <label className="field">Default reminder<select value={s.reminder ?? ''} onChange={(e) => set({ reminder: e.target.value === '' ? null : +e.target.value })}><option value="">None</option>{REMINDERS.map(([v, l]) => <option key={v} value={v}>{l}</option>)}</select></label>
      <label className="check"><input type="checkbox" checked={s.h24} onChange={(e) => set({ h24: e.target.checked })} /> 24-hour time</label>
      <label className="check"><input type="checkbox" checked={s.weekends} onChange={(e) => set({ weekends: e.target.checked })} /> Show weekends</label>
      {!isPhone && (perm === 'default'
        ? <button className="text" onClick={async () => setPerm(await Notification.requestPermission())}>Turn on reminders in this browser</button>
        : <p className="hint">{perm === 'granted' ? 'Reminders appear while HomeCal is open in this browser.' : 'Reminders are blocked in this browser’s site settings.'}</p>)}
    </Modal>
  );
}

export function CalendarDialog({ cal, canDelete, onSave, onDelete, onClose }: {
  cal: Pick<Calendar, 'name' | 'color'>; canDelete: boolean; onSave: (name: string, color: string) => void; onDelete: () => void; onClose: () => void;
}) {
  const [name, setName] = useState(cal.name), [color, setColor] = useState(cal.color);
  return (
    <Modal label="Calendar" className="small" onClose={onClose}>
      <form onSubmit={(e) => { e.preventDefault(); if (name.trim()) onSave(name.trim(), color); }}>
        <h2>{cal.name ? 'Edit calendar' : 'New calendar'}</h2>
        <label className="field">Name<input autoFocus value={name} onChange={(e) => setName(e.target.value)} /></label>
        <div className="swatches">{COLORS.map(([n, c]) => <button type="button" key={c} aria-label={n} title={n} aria-pressed={color === c} style={{ background: c }} onClick={() => setColor(c)} />)}</div>
        <footer>
          {canDelete && <button type="button" className="text danger" onClick={onDelete}><Icon n="trash" /> Delete with its events</button>}
          <span /><button className="primary" disabled={!name.trim()}>Save</button>
        </footer>
      </form>
    </Modal>
  );
}
