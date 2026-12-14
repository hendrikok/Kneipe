// Wetter: normalerweise aus der Uhrzeit ausgerechnet (shared/wetter.ts). Der Betreiber kann für eine Weile
// ein Wetter für alle einstellen (Datei wetter.json); danach läuft es wieder von selbst.
import { WETTER, WETTER_STUNDEN, wetterAm, type WetterId, type WetterWahl } from '../shared/wetter';
import { AuthError } from './accounts';
import { jsonStore } from './store';

const store = jsonStore<{ wahl: WetterWahl | null }>('wetter.json', { wahl: null });
/** Eingestelltes Wetter (nur solange es noch gilt). */
export const wetterWahl = (now = Date.now()): WetterWahl | null => (store.data.wahl && store.data.wahl.bis > now ? store.data.wahl : null);
/** Wetter zu einer Zeit, mit dem, was der Betreiber eingestellt hat. */
export const wetterJetzt = (t = Date.now()) => wetterAm(t, store.data.wahl);

/** id = null: wieder automatisch. */
export function setWetter(rawId: unknown, rawStunden: unknown, now = Date.now()) {
  if (rawId === null || rawId === '' || rawId === undefined) { store.data.wahl = null; store.save(); return null; }
  const id = String(rawId) as WetterId;
  if (!WETTER[id]) throw new AuthError('Dieses Wetter gibt es nicht.');
  const h = Number(rawStunden);
  if (!WETTER_STUNDEN.includes(h)) throw new AuthError('Ungültige Dauer.');
  store.data.wahl = { id, ab: now, bis: now + h * 3600_000 };
  store.save();
  return store.data.wahl;
}
