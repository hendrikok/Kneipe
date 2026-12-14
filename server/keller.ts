// Keller: jeden Tag ein neuer Raum pro Konto. Was in welcher Ecke liegt, steht am Morgen fest (aus Konto und Datum
// ausgewürfelt) – neu laden ändert also nichts. 3 Batterien am Tag. Gefundene Stammgäste trinken danach am Tresen.
import { createHash } from 'node:crypto';
import { GUESTS, dayKey } from '../shared/korken';
import { KELLER_ECKEN, KELLER_LAMPE, KELLER_RAEUME, KELLER_SPOTS, type Fund, type KellerView } from '../shared/keller';
import { Account, AuthError, addKorken, saveAccounts, takeKorken } from './accounts';

export const KELLER_GAESTE = GUESTS.filter((g) => g.keller);
/** Wie oft ein Raum einen verschollenen Stammgast versteckt. */
const GAST_CHANCE = 0.45;
let secret = 'kneipe-keller';
/** Für Tests: anderes Würfelglück. */
export function setKellerSecret(s: string) { secret = s; }

/** Fester Zufall für einen Tag (Zahlen 0 … 1). */
function dice(seed: string) {
  let h = createHash('sha256').update(seed).digest();
  let i = 0;
  return () => {
    if (i + 4 > h.length) { h = createHash('sha256').update(h).digest(); i = 0; }
    const v = h.readUInt32BE(i) / 0x1_0000_0000;
    i += 4;
    return v;
  };
}

interface Plan { raum: number; ecken: string[]; funde: Fund[] }
function plan(a: Account, day: string, found: string[]): Plan {
  const r = dice(`${secret}|${a.id}|${day}`);
  const raum = Math.floor(r() * KELLER_RAEUME.length);
  const pool = [...KELLER_ECKEN];
  const ecken = Array.from({ length: KELLER_SPOTS }, () => pool.splice(Math.floor(r() * pool.length), 1)[0]);
  const funde: Fund[] = ecken.map(() => {
    const x = r();
    if (x < 0.3) return { art: 'nichts', icon: '🕸️', text: ['Nur Spinnweben.', 'Staub. Viel Staub.', 'Eine leere Chipstüte von 1994.', 'Ein einzelner Socke. Igitt.'][Math.floor(r() * 4)] };
    if (x < 0.6) { const n = 5 + Math.floor(r() * 26); return { art: 'korken', icon: '🍾', korken: n, text: `${n} alte Korken in einer Dose!` }; }
    if (x < 0.72) { const n = 20 + Math.floor(r() * 41); return { art: 'fass', icon: '🛢️', korken: n, text: `Ein vergessenes Fass – der Wirt kauft es dir ab: ${n} Korken.` }; }
    if (x < 0.97) return { art: 'ratte', icon: '🐀', korken: 10, text: 'Eine Ratte! Sie schnappt sich 10 Korken und haut ab.' };
    const n = 150 + Math.floor(r() * 251);
    return { art: 'schatz', icon: '💰', korken: n, text: `Eine Schatztruhe! ${n} Korken!` };
  });
  // Verschollener Stammgast: höchstens einer pro Tag, nur solange noch welche fehlen
  const missing = KELLER_GAESTE.filter((g) => !found.includes(g.id));
  if (missing.length && r() < GAST_CHANCE) {
    const g = missing[Math.floor(r() * missing.length)];
    funde[Math.floor(r() * KELLER_SPOTS)] = { art: 'gast', icon: g.icon, gast: g.id, text: `${g.name}! Verschollen geglaubt – ab jetzt Stammgast am Tresen.` };
  }
  return { raum, ecken, funde };
}

const stateOf = (a: Account) => {
  const k = (a.keller ??= { day: '', open: [], found: [], foundAtStart: [] });
  const d = dayKey();
  // Neuer Tag: neuer Raum. Ausgewürfelt wird mit den Gästen vom Tagesanfang, damit ein Fund nichts umwürfelt.
  if (k.day !== d) { k.day = d; k.open = []; k.foundAtStart = [...k.found]; }
  return k;
};

export function kellerView(a: Account): KellerView {
  const k = stateOf(a);
  const p = plan(a, k.day, k.foundAtStart);
  return {
    day: k.day,
    raum: KELLER_RAEUME[p.raum],
    ecken: p.ecken.map((label, i) => ({ label, fund: k.open.includes(i) ? p.funde[i] : null })),
    lampe: Math.max(0, KELLER_LAMPE - k.open.length),
    found: [...k.found],
  };
}

export function leuchten(a: Account, rawSpot: unknown): { view: KellerView; fund: Fund } {
  const k = stateOf(a);
  const i = Number(rawSpot);
  if (!Number.isInteger(i) || i < 0 || i >= KELLER_SPOTS) throw new AuthError('Diese Ecke gibt es nicht.');
  if (k.open.includes(i)) throw new AuthError('Da hast du schon hingeleuchtet.');
  if (k.open.length >= KELLER_LAMPE) throw new AuthError('Die Batterien sind leer. Morgen gibt es einen neuen Raum. 🔦');
  const fund = plan(a, k.day, k.foundAtStart).funde[i];
  k.open.push(i);
  if (fund.art === 'korken' || fund.art === 'fass' || fund.art === 'schatz') addKorken(a, fund.korken!, `Keller: ${fund.art === 'schatz' ? 'Schatz' : fund.art === 'fass' ? 'altes Fass' : 'Korken gefunden'}`);
  else if (fund.art === 'ratte') {
    const n = Math.min(fund.korken!, a.korken);
    if (n > 0) takeKorken(a, n, 'Keller: Ratte');
  } else if (fund.art === 'gast' && fund.gast && !k.found.includes(fund.gast)) {
    k.found.push(fund.gast);
    if (!a.tresen.guests.includes(fund.gast)) a.tresen.guests.push(fund.gast);
  }
  saveAccounts(true);
  return { view: kellerView(a), fund };
}
