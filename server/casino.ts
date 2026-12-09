// Automaten-Ecke: Kneipen-Walze, Blackjack und Roulette. Alles wird hier auf dem Server ausgewürfelt – der Browser zeigt es nur an.
// Einsätze zählen gegen das Tageslimit (STAKE_LIMIT_DAY), Gewinne kommen sofort in den Geldbeutel.
import { randomInt } from 'node:crypto';
import {
  BJ_BETS, BlackjackView, Card, HORSES, HORSE_BETS, RUBBEL, horseChance, type RaceResult, type RubbelResult, ROU_MAX, RouBet, RouKind, SLOT_BETS, SLOT_FREE, SLOT_LINE_COUNTS, SLOT_RISK_MAX, SLOT_STRIPS, STAKE_LIMIT_DAY, fmtKorken, handValue, isBlackjack, rouPay, slotEval, slotGrid,
} from '../shared/korken';
import { Account, AuthError, addKorken, saveAccounts, takeKorken, today } from './accounts';

/** Zufall 0 … n-1 (für Tests austauschbar). */
export let rng = (n: number) => randomInt(n);
export function setRng(fn: (n: number) => number) { rng = fn; }

/** Einsatz abbuchen – mit Tageslimit. */
export function stake(a: Account, bet: number, what: string) {
  const eco = today(a);
  if (eco.staked + bet > STAKE_LIMIT_DAY) throw new AuthError(`Tageslimit erreicht: höchstens ${fmtKorken(STAKE_LIMIT_DAY)} Einsatz pro Tag. Morgen geht es weiter.`);
  takeKorken(a, bet, what);
  eco.staked += bet;
  saveAccounts();
}

// ---------------------------------------------------------------- Kneipen-Walze
// 3 Walzen × 3 Zeilen, 1/3/5 Gewinnlinien, Joker, Freirunden (3 Tickets) und Risikoleiter (rot/schwarz).
interface SlotState { free: number; freeBet: number; freeLines: number; risk: number }
const slotStates = new Map<string, SlotState>();
const slotState = (a: Account) => { let s = slotStates.get(a.id); if (!s) { s = { free: 0, freeBet: 0, freeLines: 0, risk: 0 }; slotStates.set(a.id, s); } return s; };
export const slotView = (a: Account) => { const s = slotState(a); return { free: s.free, freeBet: s.freeBet, freeLines: s.freeLines, risk: s.risk }; };

export function spin(a: Account, rawBet: unknown, rawLines: unknown = 1) {
  const st = slotState(a);
  let bet = Number(rawBet), lines = Number(rawLines);
  const free = st.free > 0;
  if (free) { bet = st.freeBet; lines = st.freeLines; st.free--; }
  else {
    if (!SLOT_BETS.includes(bet)) throw new AuthError('Ungültiger Einsatz.');
    if (!SLOT_LINE_COUNTS.includes(lines)) throw new AuthError('Ungültige Linienzahl.');
    stake(a, bet * lines, '');
  }
  const stops = SLOT_STRIPS.map((strip) => rng(strip.length));
  const grid = slotGrid(stops);
  const ev = slotEval(grid, lines);
  const win = ev.pay * bet;
  if (win) addKorken(a, win, '');
  let freeWon = 0;
  if (ev.tickets >= 3) { freeWon = SLOT_FREE; st.free += SLOT_FREE; st.freeBet = bet; st.freeLines = lines; }
  st.risk = win;
  return { stops, grid, win, wins: ev.wins, tickets: ev.tickets, freeSpin: free, freeWon, free: st.free, bet, lines, risk: st.risk, korken: a.korken };
}

/** Risikoleiter: den letzten Gewinn auf Rot oder Schwarz setzen – richtig verdoppelt, falsch weg. */
export function risiko(a: Account, choice: unknown) {
  const st = slotState(a);
  const amount = st.risk;
  if (!amount) throw new AuthError('Gerade gibt es keinen Gewinn zum Riskieren.');
  if (amount > SLOT_RISK_MAX) throw new AuthError(`Ab ${fmtKorken(SLOT_RISK_MAX)} ist Schluss mit Risiko – eingesackt!`);
  if (choice !== 'rot' && choice !== 'schwarz') throw new AuthError('Rot oder Schwarz?');
  stake(a, amount, ''); // zählt wie jeder Einsatz gegen das Tageslimit
  const red = rng(2) === 0;
  const card: Card = { r: 1 + rng(13), s: red ? (rng(2) ? '♥' : '♦') : (rng(2) ? '♠' : '♣') };
  const won = (choice === 'rot') === red;
  st.risk = won ? amount * 2 : 0;
  if (won) addKorken(a, amount * 2, '');
  return { card, won, risk: st.risk, korken: a.korken };
}
/** Gewinn behalten (Risikoleiter beenden). */
export function collectRisk(a: Account) { slotState(a).risk = 0; return slotView(a); }

// ---------------------------------------------------------------- Roulette
const rouLast = new Map<string, number[]>();
export const rouletteView = (a: Account) => ({ last: rouLast.get(a.id) ?? [] });
export function roulette(a: Account, raw: unknown) {
  if (!Array.isArray(raw) || !raw.length) throw new AuthError('Erst Chips setzen.');
  if (raw.length > 60) throw new AuthError('Zu viele Einsätze.');
  const bets: RouBet[] = raw.map((x) => {
    const b = x as Record<string, unknown>;
    const k = String(b.k) as RouKind;
    const amount = Math.floor(Number(b.amount));
    if (!['zahl', 'rot', 'schwarz', 'gerade', 'ungerade', 'tief', 'hoch', 'dutzend', 'kolonne'].includes(k)) throw new AuthError('Ungültiges Feld.');
    if (!(amount >= 1 && amount <= ROU_MAX)) throw new AuthError('Ungültiger Einsatz.');
    const n = b.n === undefined ? undefined : Number(b.n);
    if (k === 'zahl' && !(Number.isInteger(n) && n! >= 0 && n! <= 36)) throw new AuthError('Ungültige Zahl.');
    if ((k === 'dutzend' || k === 'kolonne') && ![1, 2, 3].includes(n!)) throw new AuthError('Ungültiges Feld.');
    return { k, n: k === 'zahl' || k === 'dutzend' || k === 'kolonne' ? n : undefined, amount };
  });
  const total = bets.reduce((s, b) => s + b.amount, 0);
  if (total > ROU_MAX) throw new AuthError(`Höchstens ${fmtKorken(ROU_MAX)} pro Dreh.`);
  stake(a, total, '');
  const x = rng(37);
  const win = bets.reduce((s, b) => s + rouPay(b, x) * b.amount, 0);
  if (win) addKorken(a, win, '');
  const last = [x, ...(rouLast.get(a.id) ?? [])].slice(0, 12);
  rouLast.set(a.id, last);
  return { number: x, win, total, last, korken: a.korken };
}

// ---------------------------------------------------------------- Blackjack
interface Hand { bet: number; deck: Card[]; player: Card[]; dealer: Card[]; done: boolean; doubled: boolean; payout?: number; result?: string }
const hands = new Map<string, Hand>();

function shoe(): Card[] {
  const suits: Card['s'][] = ['♠', '♥', '♦', '♣'];
  const d: Card[] = [];
  for (let n = 0; n < 6; n++) for (const s of suits) for (let r = 1; r <= 13; r++) d.push({ r, s });
  for (let i = d.length - 1; i > 0; i--) { const j = rng(i + 1); [d[i], d[j]] = [d[j], d[i]]; }
  return d;
}
const draw = (h: Hand) => h.deck.pop()!;

function bjView(h: Hand): BlackjackView {
  return {
    bet: h.bet, player: h.player, dealer: h.done ? h.dealer : h.dealer.slice(0, 1), done: h.done,
    canDouble: !h.done && h.player.length === 2 && !h.doubled, payout: h.payout, result: h.result,
  };
}
function settle(a: Account, h: Hand) {
  const p = handValue(h.player).total;
  const bjP = isBlackjack(h.player), bjD = isBlackjack(h.dealer);
  if (p <= 21 && !bjP) while (handValue(h.dealer).total < 17) h.dealer.push(draw(h));
  const d = handValue(h.dealer).total;
  let pay = 0, result: string;
  if (p > 21) result = `Über 21 – verloren.`;
  else if (bjP && !bjD) { pay = Math.floor(h.bet * 2.5); result = 'Blackjack! 🃏'; }
  else if (bjD && !bjP) result = 'Die Bank hat Blackjack.';
  else if (d > 21) { pay = h.bet * 2; result = `Die Bank hat sich überkauft (${d}) – gewonnen!`; }
  else if (p > d) { pay = h.bet * 2; result = `${p} gegen ${d} – gewonnen!`; }
  else if (p === d) { pay = h.bet; result = `${p} gegen ${d} – unentschieden, Einsatz zurück.`; }
  else result = `${p} gegen ${d} – die Bank gewinnt.`;
  h.done = true;
  h.payout = pay;
  h.result = result;
  if (pay) addKorken(a, pay, '');
}

/** Offene Hand, Freirunden, Risiko und Roulette-Verlauf eines Kontos vergessen (Konto zurückgesetzt). */
export function forgetCasino(id: string) { slotStates.delete(id); hands.delete(id); rouLast.delete(id); }
export const blackjackState = (a: Account) => { const h = hands.get(a.id); return h ? bjView(h) : null; };

export function bjDeal(a: Account, rawBet: unknown): BlackjackView {
  const old = hands.get(a.id);
  if (old && !old.done) throw new AuthError('Spiel erst die laufende Hand zu Ende.');
  const bet = Number(rawBet);
  if (!BJ_BETS.includes(bet)) throw new AuthError('Ungültiger Einsatz.');
  stake(a, bet, '');
  const h: Hand = { bet, deck: shoe(), player: [], dealer: [], done: false, doubled: false };
  h.player.push(draw(h)); h.dealer.push(draw(h)); h.player.push(draw(h)); h.dealer.push(draw(h));
  hands.set(a.id, h);
  if (isBlackjack(h.player) || isBlackjack(h.dealer)) settle(a, h);
  return bjView(h);
}

function running(a: Account): Hand {
  const h = hands.get(a.id);
  if (!h || h.done) throw new AuthError('Gerade läuft keine Hand – erst setzen.');
  return h;
}
export function bjHit(a: Account): BlackjackView {
  const h = running(a);
  h.player.push(draw(h));
  if (handValue(h.player).total >= 21) settle(a, h);
  return bjView(h);
}
export function bjStand(a: Account): BlackjackView {
  const h = running(a);
  settle(a, h);
  return bjView(h);
}
export function bjDouble(a: Account): BlackjackView {
  const h = running(a);
  if (h.player.length !== 2 || h.doubled) throw new AuthError('Verdoppeln geht nur mit den ersten zwei Karten.');
  stake(a, h.bet, '');
  h.bet *= 2;
  h.doubled = true;
  h.player.push(draw(h));
  settle(a, h);
  return bjView(h);
}

// ---------------------------------------------------------------- Rubbellose
/** Los kaufen: Der Server legt Gewinn und die 6 Felder fest (dreimal derselbe Betrag = Gewinn), der Browser rubbelt nur frei. */
export function rubbel(a: Account, rawId: unknown): RubbelResult {
  const los = RUBBEL.find((l) => l.id === rawId);
  if (!los) throw new AuthError('Dieses Los gibt es nicht.');
  stake(a, los.price, '');
  let r = rng(100_000);
  let win = 0;
  for (const p of los.prizes) { if (r < p.per100k) { win = p.win; break; } r -= p.per100k; }
  const amounts = los.prizes.map((p) => p.win);
  const cells: number[] = [];
  const count = new Map<number, number>();
  const put = (x: number) => { cells.push(x); count.set(x, (count.get(x) ?? 0) + 1); };
  if (win) for (let i = 0; i < 3; i++) put(win);
  // Rest auffüllen: jeder andere Betrag höchstens zweimal (sonst wäre es ein zweiter Gewinn)
  while (cells.length < 6) {
    const free = amounts.filter((x) => x !== win && (count.get(x) ?? 0) < 2);
    put(free[rng(free.length)]);
  }
  for (let i = cells.length - 1; i > 0; i--) { const j = rng(i + 1); [cells[i], cells[j]] = [cells[j], cells[i]]; }
  // still buchen: Der Gewinn soll sich erst beim Freirubbeln zeigen
  if (win) addKorken(a, win, '');
  return { id: los.id, cells, win, korken: a.korken };
}

// ---------------------------------------------------------------- Pferderennen
/** Auf ein Pferd setzen; der Server lost den Zieleinlauf (Gewinnchance ∝ 1/Quote) und die Laufzeiten aus. */
export function horseRace(a: Account, rawHorse: unknown, rawBet: unknown): RaceResult {
  const horse = Number(rawHorse);
  const bet = Number(rawBet);
  if (!Number.isInteger(horse) || horse < 0 || horse >= HORSES.length) throw new AuthError('Dieses Pferd gibt es nicht.');
  if (!HORSE_BETS.includes(bet)) throw new AuthError('Ungültiger Einsatz.');
  stake(a, bet, '');
  // Zieleinlauf: nacheinander nach Gewinnchance ziehen
  const left = HORSES.map((_, i) => i);
  const order: number[] = [];
  while (left.length) {
    const w = left.map((i) => Math.round(horseChance(i) * 1_000_000));
    let r = rng(w.reduce((s, x) => s + x, 0));
    let k = 0;
    while (r >= w[k]) { r -= w[k]; k++; }
    order.push(left.splice(k, 1)[0]);
  }
  const times: number[] = [];
  let t = 9000 + rng(1500);
  for (const i of order) { times[i] = t; t += 120 + rng(700); }
  const win = order[0] === horse ? Math.floor(bet * HORSES[horse].quote) : 0;
  if (win) addKorken(a, win, ''); // still: zeigt sich erst im Ziel
  return { horse, bet, order, times, win, korken: a.korken };
}
