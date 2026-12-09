// Poker-Abend (Texas Hold'em, Turnier-Modus): Typen, Regeln und Handbewertung – geteilt von Server und Browser.
// Karten sind Zahlen 0–51: Rang = c % 13 (0 = Zwei … 12 = Ass), Farbe = Math.floor(c / 13).

export const POKER = {
  /** Startchips jedes Spielers (nur Spielchips, keine Korken). */
  chips: 1000,
  minPlayers: 2,
  maxPlayers: 8,
  sizes: [2, 3, 4, 5, 6, 7, 8],
  buyInMax: 500,
  bonusMax: 5000,
  /** Bedenkzeit pro Zug; wer zweimal nicht reagiert, gilt als abwesend und wird schnell weitergeschoben. */
  turnMs: 25_000,
  awayMs: 1500,
  /** Pause zwischen zwei Händen. */
  pauseMs: 5000,
  /** Blinds steigen alle 5 Minuten. */
  levelMs: 5 * 60_000,
  blinds: [[10, 20], [15, 30], [25, 50], [50, 100], [75, 150], [100, 200], [150, 300], [200, 400], [300, 600], [500, 1000], [750, 1500], [1000, 2000], [2000, 4000], [5000, 10000]] as [number, number][],
};
/** Preisgeld-Aufteilung nach Spielerzahl (Platz 1, 2, 3 in Prozent). */
export const pokerSplit = (n: number): number[] => (n <= 3 ? [100] : n <= 5 ? [70, 30] : [60, 30, 10]);

export type PokerState = 'geplant' | 'laeuft' | 'fertig' | 'abgesagt';
export type PokerAction = 'fold' | 'check' | 'call' | 'raise' | 'allin';

export interface PokerSeatView {
  id: string;
  name: string;
  avatar: string | null;
  chips: number;
  /** Einsatz in dieser Setzrunde. */
  bet: number;
  folded: boolean;
  allin: boolean;
  out: boolean;
  away: boolean;
  /** Karten: eigene immer, fremde nur beim Showdown; null = verdeckt. */
  cards: number[] | null;
  /** Hat Karten (spielt diese Hand mit). */
  inHand: boolean;
  place?: number;
  last?: string;
}
export interface PokerHandView {
  no: number;
  dealer: number;
  sb: number;
  bb: number;
  board: number[];
  street: 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
  /** Sitz am Zug, -1 = niemand. */
  turn: number;
  deadline: number;
  pot: number;
  toCall: number;
  result: { winners: { seat: number; amount: number; hand: string }[]; text: string } | null;
}
export interface PokerYou {
  seat: number;
  /** Was ich gerade tun darf (nur wenn ich am Zug bin). */
  canCheck: boolean;
  callAmount: number;
  minRaiseTo: number;
  maxRaiseTo: number;
}
export interface PokerView {
  id: string;
  name: string;
  text: string;
  start: number;
  state: PokerState;
  buyIn: number;
  bonus: number;
  max: number;
  /** Angemeldete (vor dem Start). */
  players: { id: string; name: string }[];
  me: boolean;
  prize: number;
  split: number[];
  level: number;
  blinds: [number, number];
  nextLevel: number;
  seats: PokerSeatView[];
  hand: PokerHandView | null;
  you: PokerYou | null;
  result: { id: string; name: string; place: number; prize: number }[];
  log: string[];
}

// ---------------------------------------------------------------- Karten
export const RANKS = ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K', 'A'];
export const SUITS = ['♠', '♥', '♦', '♣'];
export const rankOf = (c: number) => c % 13;
export const suitOf = (c: number) => Math.floor(c / 13);
export const cardText = (c: number) => `${RANKS[rankOf(c)]}${SUITS[suitOf(c)]}`;

export const HAND_NAMES = ['Höchste Karte', 'Ein Paar', 'Zwei Paare', 'Drilling', 'Straße', 'Flush', 'Full House', 'Vierling', 'Straight Flush'];

/** Wert von genau 5 Karten: höher = besser. Kategorie × 13^5 + Rangfolge. */
export function eval5(cs: number[]): number {
  const ranks = cs.map(rankOf).sort((a, b) => b - a);
  const flush = cs.every((c) => suitOf(c) === suitOf(cs[0]));
  const uniq = [...new Set(ranks)];
  let straightHigh = -1;
  if (uniq.length === 5) {
    if (uniq[0] - uniq[4] === 4) straightHigh = uniq[0];
    else if (uniq.join() === '12,3,2,1,0') straightHigh = 3; // A-2-3-4-5
  }
  const counts = new Map<number, number>();
  for (const r of ranks) counts.set(r, (counts.get(r) ?? 0) + 1);
  // nach Anzahl, dann Rang sortiert
  const groups = [...counts].sort((a, b) => b[1] - a[1] || b[0] - a[0]);
  const order = groups.map((g) => g[0]);
  let cat: number;
  if (straightHigh >= 0 && flush) cat = 8;
  else if (groups[0][1] === 4) cat = 7;
  else if (groups[0][1] === 3 && groups[1][1] === 2) cat = 6;
  else if (flush) cat = 5;
  else if (straightHigh >= 0) cat = 4;
  else if (groups[0][1] === 3) cat = 3;
  else if (groups[0][1] === 2 && groups[1][1] === 2) cat = 2;
  else if (groups[0][1] === 2) cat = 1;
  else cat = 0;
  const tie = straightHigh >= 0 && (cat === 8 || cat === 4) ? [straightHigh] : order;
  let v = cat;
  for (let i = 0; i < 5; i++) v = v * 13 + (tie[i] ?? 0);
  return v;
}
/** Beste 5 aus 5–7 Karten. */
export function bestHand(cs: number[]): { value: number; cards: number[] } {
  let best = { value: -1, cards: [] as number[] };
  const pick: number[] = [];
  const go = (from: number) => {
    if (pick.length === 5) { const value = eval5(pick); if (value > best.value) best = { value, cards: [...pick] }; return; }
    for (let i = from; i <= cs.length - (5 - pick.length); i++) { pick.push(cs[i]); go(i + 1); pick.pop(); }
  };
  go(0);
  return best;
}
export const handName = (value: number) => HAND_NAMES[Math.floor(value / 13 ** 5)];
