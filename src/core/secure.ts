import { xchacha20poly1305 } from '@noble/ciphers/chacha.js';
import { sha256 } from '@noble/hashes/sha2.js';
import { bytesToUtf8, concatBytes, randomBytes, utf8ToBytes } from '@noble/ciphers/utils.js';

// Pure JS instead of WebCrypto, which browsers hide from pages not served over HTTPS.
const ALPHABET = '0123456789ABCDEFGHJKMNPQRSTVWXYZ';

/** 100 random bits, short enough to type if the QR code can't be scanned. */
export const newCode = () =>
  Array.from(randomBytes(20), (b) => ALPHABET[b & 31]).join('').replace(/.{4}(?=.)/g, '$&-');

export const cleanCode = (s: string) =>
  s.toUpperCase().replace(/O/g, '0').replace(/[IL]/g, '1').replace(/[^0-9A-Z]/g, '');

export const codeToKey = (code: string) => sha256(utf8ToBytes('homecal-v1:' + cleanCode(code)));

/** `dir` ties a message to its direction, so a request can't be echoed back as a reply. */
export function seal(key: Uint8Array, dir: 'req' | 'res', value: unknown): string {
  const nonce = randomBytes(24);
  const ct = xchacha20poly1305(key, nonce, utf8ToBytes(dir)).encrypt(utf8ToBytes(JSON.stringify(value)));
  const all = concatBytes(nonce, ct);
  let s = '';
  for (let i = 0; i < all.length; i += 8192) s += String.fromCharCode(...all.subarray(i, i + 8192));
  return btoa(s);
}

export function unseal(key: Uint8Array, dir: 'req' | 'res', text: string): any {
  const all = Uint8Array.from(atob(text), (c) => c.charCodeAt(0));
  return JSON.parse(bytesToUtf8(xchacha20poly1305(key, all.subarray(0, 24), utf8ToBytes(dir)).decrypt(all.subarray(24))));
}
