// Wettbüro im Hinterzimmer: Hier stehen alle laufenden Online-Spiele, Turnierspiele, Turniersieger und Fehden,
// auf die man wetten kann. Totalisator: Die Gewinner teilen sich den Topf aller Wetten (5 % an die Bank).
// Liegt nur auf einem Ausgang Geld, gibt es keine Gegenwette – dann bekommt jeder seinen Einsatz zurück.
// Wer mitspielt (bzw. bei einer Fehde an einem der beiden Stammtische sitzt), wettet nicht.
// Einsätze zählen gegen das Tageslimit der Automaten.
import { WETTE, type WettKind, type WettMarket } from '../shared/korken';
import { Account, AuthError, addKorken, byId } from './accounts';
import { stake } from './casino';
import { jsonStore } from './store';

interface Bet { id: string; name: string; option: string; amount: number; win?: number }
interface Market {
  kind: WettKind;
  title: string;
  sub: string;
  watch?: WettMarket['watch'];
  options: { id: string; label: string }[];
  opened: number;
  closes: number;
  /** Wer nicht wetten darf (Mitspieler, Mitglieder der Fehde-Stammtische). */
  players: string[];
  bets: Bet[];
  result: string | null;
  settledAt: number;
}
// Gespeichert, damit Wetten auf Fehden und Turniersieger einen Neustart überleben
const store = jsonStore<{ markets: Record<string, Market> }>('wetten.json', { markets: {} });
const markets = {
  get: (k: string): Market | undefined => store.data.markets[k],
  set: (k: string, m: Market) => { store.data.markets[k] = m; },
  delete: (k: string) => { delete store.data.markets[k]; },
  entries: () => Object.entries(store.data.markets),
  clear: () => { store.data.markets = {}; },
};
const save = () => store.save();
/** Abgerechnete Wetten bleiben noch so lange in der Liste stehen. */
const KEEP_MS = 30 * 60_000;

export interface MarketInfo { kind: WettKind; title: string; sub?: string; watch?: WettMarket['watch']; /** Wie lange gewettet werden darf (Standard: WETTE.openMs). */ openMs?: number }

/** Neue Wette aufmachen (eine alte unter demselben Schlüssel wird vorher erstattet). players = wer nicht wetten darf. */
export function openMarket(key: string, info: MarketInfo, options: { id: string; label: string }[], players: string[], now = Date.now()) {
  dropMarket(key);
  if (options.length < 2) return;
  markets.set(key, {
    kind: info.kind, title: info.title, sub: info.sub ?? '', ...(info.watch ? { watch: info.watch } : {}), options, opened: now, closes: now + (info.openMs ?? WETTE.openMs),
    players: [...new Set(players)], bets: [], result: null, settledAt: 0,
  });
  save();
}

export function placeBet(a: Account, key: string, option: unknown, rawAmount: unknown, now = Date.now()) {
  const m = markets.get(key);
  if (!m || m.result !== null) throw new AuthError('Hier läuft gerade keine Wette.');
  if (now > m.closes) throw new AuthError('Die Wetten sind schon geschlossen.');
  if (m.players.includes(a.id)) throw new AuthError(m.kind === 'fehde' ? 'Wer an einem der beiden Stammtische sitzt, wettet nicht.' : 'Wer mitspielt, wettet nicht.');
  if (m.bets.some((b) => b.id === a.id)) throw new AuthError('Du hast schon gewettet.');
  const amount = Number(rawAmount);
  if (!WETTE.stakes.includes(amount)) throw new AuthError('Ungültiger Einsatz.');
  const o = m.options.find((x) => x.id === option);
  if (!o) throw new AuthError('Darauf kann man nicht wetten.');
  stake(a, amount, `Wettbüro: ${o.label}`);
  m.bets.push({ id: a.id, name: a.name, option: o.id, amount });
  save();
}

/** Abrechnen: result = Gewinner-Option, null = abgebrochen (alle bekommen ihren Einsatz zurück). */
export function settleMarket(key: string, result: string | null, now = Date.now()) {
  const m = markets.get(key);
  if (!m || m.result !== null) return;
  m.settledAt = now;
  const pool = m.bets.reduce((n, b) => n + b.amount, 0);
  const sides = new Set(m.bets.map((b) => b.option)).size;
  const winSum = m.bets.filter((b) => b.option === result).reduce((n, b) => n + b.amount, 0);
  if (result === null || sides < 2 || !winSum) {
    m.result = '';
    for (const b of m.bets) { b.win = b.amount; pay(b, b.amount, result === null ? 'Wette zurück: abgebrochen' : 'Wette zurück: keine Gegenwette'); }
    save();
    return;
  }
  m.result = result;
  const share = pool * (1 - WETTE.cut);
  for (const b of m.bets) {
    b.win = b.option === result ? Math.floor((share * b.amount) / winSum) : 0;
    if (b.win) pay(b, b.win, `Wette gewonnen: ${m.options.find((o) => o.id === result)?.label ?? ''}`);
  }
  save();
}
function pay(b: Bet, n: number, why: string) {
  const a = byId(b.id);
  if (a && n > 0) addKorken(a, n, why);
}

/** Spiel/Tisch ist weg: läuft die Wette noch, gibt es alles zurück. Das Ergebnis bleibt noch eine Weile im Wettbüro stehen. */
export function dropMarket(key: string) {
  if (markets.get(key)?.result === null) settleMarket(key, null);
}

/** Beim Serverstart: Spiele und Turnierspiele gibt es nach einem Neustart nicht mehr – deren offene Wetten gehen zurück. */
export function recoverWetten() {
  for (const [k, m] of markets.entries()) if (m.result === null && (k.startsWith('room:') || k.startsWith('table:'))) settleMarket(k, null);
}

function view(key: string, m: Market, forId: string | null): WettMarket {
  const pool = m.bets.reduce((n, b) => n + b.amount, 0);
  const sides = new Set(m.bets.map((b) => b.option)).size;
  const mine = forId ? m.bets.find((b) => b.id === forId) : undefined;
  return {
    key, kind: m.kind, title: m.title, sub: m.sub, opened: m.opened, closes: m.closes, result: m.result, pool,
    options: m.options.map((o) => {
      const on = m.bets.filter((b) => b.option === o.id);
      const sum = on.reduce((n, b) => n + b.amount, 0);
      // Quote erst, wenn es eine Gegenwette gibt (sonst gäbe es den Einsatz zurück)
      return { ...o, n: on.length, sum, quote: sum && sides > 1 ? Math.round(((pool * (1 - WETTE.cut)) / sum) * 100) / 100 : null };
    }),
    mine: mine ? { option: mine.option, amount: mine.amount, ...(mine.win !== undefined ? { win: mine.win } : {}) } : null,
    player: !!forId && m.players.includes(forId),
    ...(m.watch && m.result === null ? { watch: m.watch } : {}),
  };
}

export function marketView(key: string, forId: string | null = null): WettMarket | null {
  const m = markets.get(key);
  return m ? view(key, m, forId) : null;
}

/** Alles fürs Wettbüro: offene Wetten zuerst (die bald schließen oben), dann laufende, dann die zuletzt abgerechneten. */
export function wettbuero(forId: string | null, now = Date.now()): WettMarket[] {
  let gone = false;
  for (const [k, m] of markets.entries()) if (m.result !== null && now - m.settledAt > KEEP_MS) { markets.delete(k); gone = true; }
  if (gone) save();
  const rank = (m: Market) => (m.result !== null ? 2 : now <= m.closes ? 0 : 1);
  return markets.entries()
    .sort(([, a], [, b]) => rank(a) - rank(b) || (rank(a) === 0 ? a.closes - b.closes : b.opened - a.opened))
    .slice(0, 60)
    .map(([k, m]) => view(k, m, forId));
}

/** Für Tests. */
export function resetWetten() { markets.clear(); }
