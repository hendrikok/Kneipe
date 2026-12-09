// Hausbrauerei unter dem Tresen: Sud ansetzen (Rezept + Malz, Hopfen, Temperatur), warten, abfüllen.
// Fertiges Bier verkaufen (Korken nach Güte) oder an den Zapfhahn hängen: Dann geben die nächsten Gäste am
// Zapfmeister mehr Trinkgeld. Der Stand liegt im Konto (a.brau) und wird mit den Konten gespeichert.
import { BIERE, BRAU, brauQuality, brauSell, tapBonus, type BrauView } from '../shared/korken';
import { Account, AuthError, addKorken, saveAccounts, takeKorken } from './accounts';
import { rng } from './casino';

const brauOf = (a: Account): BrauView => (a.brau ??= { kessel: 1, sude: [], brewed: 0, tap: null, best: {} });

export function brauView(a: Account): BrauView {
  const b = brauOf(a);
  return structuredClone(b);
}

export function brew(a: Account, raw: Record<string, unknown>, now = Date.now()): BrauView {
  const b = brauOf(a);
  const r = BIERE.find((x) => x.id === raw.bier);
  if (!r) throw new AuthError('Dieses Rezept gibt es nicht.');
  if (b.brewed < r.unlock) throw new AuthError(`${r.name} kannst du erst nach ${r.unlock} Suden brauen.`);
  const slot = Number(raw.slot);
  if (!Number.isInteger(slot) || slot < 0 || slot >= b.kessel) throw new AuthError('Diesen Sudkessel hast du nicht.');
  if (b.sude.some((s) => s.slot === slot)) throw new AuthError('In diesem Kessel braut schon etwas.');
  const malz = Number(raw.malz), hopfen = Number(raw.hopfen), temp = Number(raw.temp);
  if (![malz, hopfen].every((x) => Number.isInteger(x) && x >= 1 && x <= 5)) throw new AuthError('Malz und Hopfen: 1 bis 5.');
  if (!(Number.isInteger(temp) && temp >= BRAU.temp.min && temp <= BRAU.temp.max)) throw new AuthError(`Temperatur: ${BRAU.temp.min} bis ${BRAU.temp.max} °C.`);
  takeKorken(a, r.cost, `Hausbrauerei: Zutaten ${r.name}`);
  // Etwas Glück gehört dazu (±5)
  const quality = Math.max(40, Math.min(100, brauQuality(r, malz, hopfen, temp) + rng(11) - 5));
  b.sude.push({ slot, bier: r.id, quality, started: now, ready: now + r.hours * 3600_000 });
  saveAccounts();
  return brauView(a);
}

export function bottle(a: Account, rawSlot: unknown, mode: unknown, now = Date.now()): { view: BrauView; got: number } {
  const b = brauOf(a);
  const s = b.sude.find((x) => x.slot === Number(rawSlot));
  if (!s) throw new AuthError('In diesem Kessel ist nichts.');
  if (now < s.ready) throw new AuthError('Das Bier ist noch nicht fertig.');
  const r = BIERE.find((x) => x.id === s.bier)!;
  b.sude = b.sude.filter((x) => x !== s);
  b.brewed++;
  b.best[r.id] = Math.max(b.best[r.id] ?? 0, s.quality);
  let got = 0;
  if (mode === 'zapfen') {
    b.tap = { bier: r.id, quality: s.quality, left: BRAU.tapServes };
  } else {
    got = brauSell(r, s.quality);
    addKorken(a, got, `Hausbrauerei: ${r.name} verkauft`);
  }
  saveAccounts();
  return { view: brauView(a), got };
}

/** Sud wegschütten (Zutaten sind weg). */
export function dump(a: Account, rawSlot: unknown): BrauView {
  const b = brauOf(a);
  const before = b.sude.length;
  b.sude = b.sude.filter((x) => x.slot !== Number(rawSlot));
  if (b.sude.length === before) throw new AuthError('In diesem Kessel ist nichts.');
  saveAccounts();
  return brauView(a);
}

export function buyKessel(a: Account): BrauView {
  const b = brauOf(a);
  const price = BRAU.kessel[b.kessel];
  if (price === undefined) throw new AuthError('Mehr Sudkessel passen nicht unter den Tresen.');
  takeKorken(a, price, `Hausbrauerei: ${b.kessel + 1}. Sudkessel`);
  b.kessel++;
  saveAccounts();
  return brauView(a);
}

/** Zapfmeister: Extra-Trinkgeld durch Hausbier am Hahn (zählt einen Gast herunter). */
export function tapExtra(a: Account, tip: number): number {
  const b = brauOf(a);
  if (!b.tap || tip <= 0) return 0;
  const extra = Math.round(tip * tapBonus(b.tap.quality));
  b.tap.left--;
  if (b.tap.left <= 0) b.tap = null;
  return extra;
}

/** Konto zurückgesetzt. */
export function resetBrau(a: Account) { a.brau = undefined; }
