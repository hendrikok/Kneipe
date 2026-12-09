// Kleiner JSON-Speicher für eine Datei im Datenordner (mit .bak, schreibt über eine Zwischendatei).
import fs from 'node:fs';
import path from 'node:path';
import { DATA_DIR, MEMORY_ONLY } from './datadir';

export function jsonStore<T extends object>(name: string, def: T): { data: T; save: () => void; reset: (d: T) => void } {
  const file = path.join(DATA_DIR, name);
  const store = { data: structuredClone(def), save, reset: (d: T) => { store.data = d; } };
  if (!MEMORY_ONLY) {
    for (const f of [file, file + '.bak']) {
      try { store.data = { ...structuredClone(def), ...JSON.parse(fs.readFileSync(f, 'utf8')) }; break; } catch { /* nächste Datei */ }
    }
  }
  function save() {
    if (MEMORY_ONLY) return;
    fs.mkdirSync(DATA_DIR, { recursive: true });
    const tmp = file + '.tmp';
    fs.writeFileSync(tmp, JSON.stringify(store.data));
    if (fs.existsSync(file)) fs.copyFileSync(file, file + '.bak');
    fs.renameSync(tmp, file);
  }
  return store;
}
