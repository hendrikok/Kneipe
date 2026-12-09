// Kneipen-Lotto: 5 aus 30, jeden Abend um 20 Uhr. Scheine kosten 10 Korken (zählt zum Tageslimit der Automaten),
// 30 % davon wandern in den Jackpot. 2–4 Richtige zahlt die Bank fest, 5 Richtige teilen sich den Jackpot.
// Gespeichert in lotto.json, damit Scheine und Jackpot einen Neustart überleben.
import { randomUUID } from 'node:crypto';
import { LOTTO, lottoNext, lottoPrize, type LottoDraw, type LottoView } from '../shared/korken';
import { Account, AuthError, addKorken, byId } from './accounts';
import { rng, stake } from './casino';
import { jsonStore } from './store';

interface Ticket { id: string; acc: string; name: string; nums: number[]; draw: number; hits?: number; win?: number }
interface Db { next: number; jackpot: number; tickets: Ticket[]; history: LottoDraw[] }
const store = jsonStore<Db>('lotto.json', { next: 0, jackpot: LOTTO.seed, tickets: [], history: [] });
const db = () => store.data;

let notify: (id: string, text: string) => void = () => {};
export function setLottoNotify(fn: (id: string, text: string) => void) { notify = fn; }

function ensureNext(now: number) {
  if (!db().next) { db().next = lottoNext(now); store.save(); }
}

function cleanNums(raw: unknown): number[] {
  if (!Array.isArray(raw)) throw new AuthError(`Kreuz ${LOTTO.pick} Zahlen an.`);
  const nums = [...new Set(raw.map(Number))].filter((n) => Number.isInteger(n) && n >= 1 && n <= LOTTO.max).sort((a, b) => a - b);
  if (nums.length !== LOTTO.pick || raw.length !== LOTTO.pick) throw new AuthError(`Kreuz genau ${LOTTO.pick} verschiedene Zahlen von 1 bis ${LOTTO.max} an.`);
  return nums;
}

/** Zufällige Zahlen (Quicktipp und Ziehung). */
export function drawNums(): number[] {
  const pool = Array.from({ length: LOTTO.max }, (_, i) => i + 1);
  const out: number[] = [];
  for (let i = 0; i < LOTTO.pick; i++) out.push(pool.splice(rng(pool.length), 1)[0]);
  return out.sort((a, b) => a - b);
}

export function buyLotto(a: Account, raw: unknown, now = Date.now()) {
  sweepLotto(now);
  ensureNext(now);
  const nums = raw === 'quick' ? drawNums() : cleanNums(raw);
  const mine = db().tickets.filter((t) => t.acc === a.id && t.draw === db().next);
  if (mine.length >= LOTTO.perDraw) throw new AuthError(`Höchstens ${LOTTO.perDraw} Scheine pro Ziehung.`);
  if (mine.some((t) => t.nums.join() === nums.join())) throw new AuthError('Diesen Tipp hast du schon abgegeben.');
  stake(a, LOTTO.price, '');
  db().jackpot += Math.round(LOTTO.price * LOTTO.jackpotShare);
  db().tickets.push({ id: randomUUID().slice(0, 8), acc: a.id, name: a.name, nums, draw: db().next });
  store.save();
  return lottoView(a, now);
}

/** Ziehung, wenn es so weit ist. Gibt die Ziehung zurück (für Tests). */
export function sweepLotto(now = Date.now(), forceNums?: number[]): LottoDraw | null {
  ensureNext(now);
  if (now < db().next) return null;
  const draw = db().next;
  const nums = forceNums ?? drawNums();
  const tickets = db().tickets.filter((t) => t.draw === draw);
  for (const t of tickets) t.hits = t.nums.filter((n) => nums.includes(n)).length;
  const jackpotWinners = tickets.filter((t) => t.hits === LOTTO.pick);
  const jackpot = db().jackpot;
  const winners: LottoDraw['winners'] = [];
  for (const t of tickets) {
    t.win = t.hits === LOTTO.pick ? Math.floor(jackpot / jackpotWinners.length) : lottoPrize(t.hits!);
    if (!t.win) continue;
    const a = byId(t.acc);
    if (a) addKorken(a, t.win, `Kneipen-Lotto: ${t.hits} Richtige`);
    winners.push({ name: t.name, hits: t.hits!, win: t.win });
    notify(t.acc, `🎱 Kneipen-Lotto: ${t.hits} Richtige – du gewinnst ${t.win} Korken!`);
  }
  if (jackpotWinners.length) db().jackpot = LOTTO.seed;
  winners.sort((x, y) => y.hits - x.hits || y.win - x.win);
  const d: LottoDraw = { draw, nums, jackpot, tickets: tickets.length, winners: winners.slice(0, 20) };
  db().history = [d, ...db().history].slice(0, 14);
  // Alte Scheine wegräumen (die der letzten Ziehung bleiben zum Nachschauen)
  db().tickets = db().tickets.filter((t) => t.draw >= draw);
  db().next = lottoNext(now);
  store.save();
  return d;
}

export function lottoView(a: Account, now = Date.now()): LottoView {
  ensureNext(now);
  const last = db().history[0]?.draw ?? -1;
  return {
    next: db().next,
    jackpot: db().jackpot,
    sold: db().tickets.filter((t) => t.draw === db().next).length,
    tickets: db().tickets.filter((t) => t.acc === a.id && (t.draw === db().next || t.draw === last))
      .map(({ id, nums, draw, hits, win }) => ({ id, nums, draw, ...(hits !== undefined ? { hits, win } : {}) })),
    history: db().history,
  };
}

/** Für Tests. */
export function resetLotto() { store.reset({ next: 0, jackpot: LOTTO.seed, tickets: [], history: [] }); }
export const lottoJackpot = () => db().jackpot;
