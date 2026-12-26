import fs from 'node:fs';

/** Write to a temporary file, then rename, so a crash can't leave half a calendar. */
export function writeJson(file: string, value: unknown) {
  const tmp = file + '.tmp';
  const fd = fs.openSync(tmp, 'w', 0o600);
  try {
    fs.writeFileSync(fd, JSON.stringify(value));
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(tmp, file);
}

export function readJson<T>(file: string, fallback: T): T {
  let text: string;
  try {
    text = fs.readFileSync(file, 'utf8');
  } catch (e: any) {
    if (e.code === 'ENOENT') return fallback;
    throw e;
  }
  try {
    return JSON.parse(text);
  } catch {
    fs.renameSync(file, `${file}.damaged-${Date.now()}`); // keep it for recovery
    return fallback;
  }
}
