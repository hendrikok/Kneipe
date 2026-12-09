// Zuschauer-Wetten: In den ersten 90 Sekunden eines Online-Spiels (Leberschuss, Spieltische) können Zuschauer
// Korken auf einen Ausgang setzen. Totalisator: Die Gewinner teilen sich den Topf aller Wetten (5 % an die Bank).
// Liegt nur auf einem Ausgang Geld, gibt es keine Gegenwette – dann bekommt jeder seinen Einsatz zurück.
// Mitspieler wetten nicht. Einsätze zählen gegen das Tageslimit der Automaten.
import { WETTE, type WettView } from '../shared/korken';
import { Account, AuthError, addKorken, byId } from './accounts';
import { stake } from './casino';

interface Bet { id: string; name: string; option: string; amount: number; win?: number }
interface Market {
  title: string;
  options: { id: string; label: string }[];
  closes: number;
  players: Set<string>;
  bets: Bet[];
  result: string | null;
}
const markets = new Map<string, Market>();

/** Neue Wette aufmachen (eine alte unter demselben Schlüssel wird vorher abgerechnet bzw. erstattet). */
export function openMarket(key: string, title: string, options: { id: string; label: string }[], players: string[], now = Date.now()) {
  dropMarket(key);
  if (options.length < 2) return;
  markets.set(key, { title, options, closes: now + WETTE.openMs, players: new Set(players), bets: [], result: null });
}

export function placeBet(a: Account, key: string, option: unknown, rawAmount: unknown, now = Date.now()) {
  const m = markets.get(key);
  if (!m || m.result !== null) throw new AuthError('Hier läuft gerade keine Wette.');
  if (now > m.closes) throw new AuthError('Die Wetten sind schon geschlossen.');
  if (m.players.has(a.id)) throw new AuthError('Wer mitspielt, wettet nicht.');
  if (m.bets.some((b) => b.id === a.id)) throw new AuthError('Du hast schon gewettet.');
  const amount = Number(rawAmount);
  if (!WETTE.stakes.includes(amount)) throw new AuthError('Ungültiger Einsatz.');
  const o = m.options.find((x) => x.id === option);
  if (!o) throw new AuthError('Darauf kann man nicht wetten.');
  stake(a, amount, `Wette: ${o.label}`);
  m.bets.push({ id: a.id, name: a.name, option: o.id, amount });
}

/** Abrechnen: result = Gewinner-Option, null = abgebrochen (alle bekommen ihren Einsatz zurück). */
export function settleMarket(key: string, result: string | null) {
  const m = markets.get(key);
  if (!m || m.result !== null) return;
  const pool = m.bets.reduce((n, b) => n + b.amount, 0);
  const sides = new Set(m.bets.map((b) => b.option)).size;
  const winSum = m.bets.filter((b) => b.option === result).reduce((n, b) => n + b.amount, 0);
  if (result === null || sides < 2) {
    m.result = '';
    for (const b of m.bets) { b.win = b.amount; pay(b, b.amount, result === null ? 'Wette zurück: Spiel abgebrochen' : 'Wette zurück: keine Gegenwette'); }
    return;
  }
  m.result = result;
  const share = pool * (1 - WETTE.cut);
  for (const b of m.bets) {
    b.win = b.option === result && winSum ? Math.floor((share * b.amount) / winSum) : 0;
    if (b.win) pay(b, b.win, `Wette gewonnen: ${m.options.find((o) => o.id === result)?.label ?? ''}`);
  }
}
function pay(b: Bet, n: number, why: string) {
  const a = byId(b.id);
  if (a && n > 0) addKorken(a, n, why);
}

/** Wette wegräumen; läuft sie noch, gibt es alles zurück. */
export function dropMarket(key: string) {
  if (markets.get(key)?.result === null) settleMarket(key, null);
  markets.delete(key);
}

export function wettView(key: string): WettView | null {
  const m = markets.get(key);
  if (!m) return null;
  const pool = m.bets.reduce((n, b) => n + b.amount, 0);
  // Quote erst, wenn es eine Gegenwette gibt (sonst gäbe es den Einsatz zurück)
  const sides = new Set(m.bets.map((b) => b.option)).size;
  return {
    title: m.title,
    closes: m.closes,
    result: m.result,
    options: m.options.map((o) => {
      const on = m.bets.filter((b) => b.option === o.id);
      const sum = on.reduce((n, b) => n + b.amount, 0);
      return { ...o, n: on.length, sum, quote: sum && sides > 1 ? Math.round(((pool * (1 - WETTE.cut)) / sum) * 100) / 100 : null };
    }),
    bets: m.bets.map(({ name, option, amount, win }) => ({ name, option, amount, win })),
  };
}

/** Für Tests. */
export function resetWetten() { markets.clear(); }
