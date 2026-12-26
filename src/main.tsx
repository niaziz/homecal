import { App as Native } from '@capacitor/app';
import { createRoot } from 'react-dom/client';
import { parsePairing } from './core/sync';
import { isPhone, store } from './store';
import { App } from './ui/App';
import './ui/style.css';

const root = createRoot(document.getElementById('root')!);

async function pairFrom(url?: string) {
  const p = url && parsePairing(url);
  // iOS repeats the launch link after a reload; don't re-pair for the same code.
  if (!p || p.code === store.pairing?.code) return;
  if (store.pairing && !confirm('Pair with this computer instead of the current one?')) return;
  void store.pair(p);
  window.dispatchEvent(new Event('homecal-paired'));
}

store.init().then(async () => {
  root.render(<App />);
  if (isPhone) {
    void Native.addListener('appUrlOpen', (e) => void pairFrom(e.url));
    setTimeout(async () => pairFrom((await Native.getLaunchUrl())?.url), 300);
  } else if (import.meta.env.PROD) {
    void navigator.serviceWorker?.register('/sw.js');
    void navigator.storage?.persist?.(); // ask the browser not to evict the offline copy
  }
}, (e) => {
  root.render(<p className="fatal">HomeCal could not open: {String(e?.message ?? e)} Nothing has been overwritten. Close and reopen the app to try again.</p>);
});
