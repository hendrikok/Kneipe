// Kronkorken („Korken“) – die Währung der Kneipe. Im Browser mit gezeichnetem Kronkorken (KK in client/ui.ts),
// in Texten einfach „Korken“ (es gibt kein Kronkorken-Emoji; 🧢 wäre eine Baseball-Cap).
// Verdient in Leberschuss, an den Automaten, beim Dart, am Tresen und im Kneipenquiz;
// ausgegeben im Korken-Shop, am Tresen und in der Stammtisch-Kasse.
// Korken kann man nie für echtes Geld kaufen und nie auszahlen lassen – es bleibt ein Spiel.

export const START_KORKEN = 100;
/** Tagesbonus: einmal pro Tag abholen. */
export const DAILY_BONUS = 50;
/** Höchstens so viele Korken pro Tag aus Dart-Spielen (gegen Bots und online). */
export const DART_CAP_DAY = 250;

/** Korken für Leberschuss-Spiele. */
export const LS_REWARD = { online: 10, onlineWin: 15, pointsCap: 20, solo: 3, soloWin: 5 };
export function leberschussKorken(online: boolean, won: boolean, points: number): number {
  return online ? LS_REWARD.online + (won ? LS_REWARD.onlineWin : 0) + Math.max(0, Math.min(LS_REWARD.pointsCap, Math.round(points)))
    : LS_REWARD.solo + (won ? LS_REWARD.soloWin : 0);
}

export const fmtKorken = (n: number) => `${Math.round(n).toLocaleString('de-DE')} Korken`;
/** Nur die Zahl (neben dem gezeichneten Kronkorken). */
export const numKorken = (n: number) => Math.round(n).toLocaleString('de-DE');
/** Tag (für Tagesbonus und Tageslimits), in deutscher Zeit. */
export const dayKey = (d = new Date()) => d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Berlin' });

// ---------------------------------------------------------------- Shop
export type ShopKind = 'cork' | 'bottle' | 'theme' | 'deko' | 'wimpel' | 'slots';
export interface ShopItem { id: string; kind: ShopKind; icon: string; name: string; text: string; price: number; /** Kauft der Wirt aus der Stammtisch-Kasse. */ tisch?: boolean }
export const SHOP: ShopItem[] = [
  { id: 'cork-gold', kind: 'cork', icon: '🥇', name: 'Goldkorken', text: 'Dein Kronkorken in Gold – glänzt in Leberschuss für alle am Tisch.', price: 750 },
  { id: 'bottle-sekt', kind: 'bottle', icon: '🍾', name: 'Sektflaschen', text: 'Sekt statt Bier: deine Flasche am Leberknaller.', price: 600 },
  { id: 'theme-neon', kind: 'theme', icon: '🌃', name: 'Tisch-Look „Neon-Kellerbar“', text: 'Neonlicht im Keller – wählbar in deinen Lobbys und im Solo-Spiel.', price: 1100 },
  { id: 'deko-hut', kind: 'deko', icon: '🎩', name: 'Profil-Rahmen + Hut', text: 'Goldrahmen und Zylinder an deinem Profilbild – überall in der Kneipe.', price: 450 },
  { id: 'wimpel', kind: 'wimpel', icon: '🚩', name: 'Stammtisch-Wimpel', text: 'Eigene Farbe am Stammtisch-Schild und exklusive Zeichen. Kauft der Wirt aus der Stammtisch-Kasse.', price: 1500, tisch: true },
  { id: 'slots-wiesn', kind: 'slots', icon: '🥨', name: 'Walzen „Wiesn“', text: 'Rauten, Brezn und Maßkrug auf dem Spielautomaten.', price: 400 },
  { id: 'slots-neon', kind: 'slots', icon: '🌈', name: 'Walzen „Neon“', text: 'Leuchtende Walzen im Neon-Look.', price: 550 },
  { id: 'slots-gold', kind: 'slots', icon: '👑', name: 'Walzen „Gold“', text: 'Der Automat ganz in Gold – für Großkopferte.', price: 900 },
];
export const shopItem = (id: string) => SHOP.find((x) => x.id === id) ?? null;

// ---------------------------------------------------------------- Slots
export type SlotSym = 'bier' | 'brezel' | 'korken' | 'hufeisen' | 'glocke' | 'leber' | 'joker' | 'ticket';
export const SLOT_SYMS: SlotSym[] = ['bier', 'brezel', 'korken', 'hufeisen', 'glocke', 'leber', 'joker', 'ticket'];
// Die drei Walzenstreifen (je 33 Felder, zu sehen sind immer 3 untereinander). Freirunden-Tickets liegen nie
// näher als 3 Felder beieinander – pro Walze ist also höchstens eins zu sehen.
const SLOT_CODE: Record<string, SlotSym> = { bi: 'bier', br: 'brezel', ko: 'korken', hu: 'hufeisen', gl: 'glocke', le: 'leber', jo: 'joker', ti: 'ticket' };
export const SLOT_STRIPS: SlotSym[][] = [
  'hu bi bi bi bi ko bi br br ko jo hu ko br ko hu gl gl le bi br gl br ti le br br hu ko bi ko ti bi',
  'le bi gl gl le bi ti br hu bi hu ko bi br br ko bi gl br ti ko ko bi ko br ko hu br hu bi br bi jo',
  'hu jo bi gl hu bi bi br ko br br ko ko br ko ti br le ko br ti gl bi br bi bi gl ko bi hu hu bi le',
].map((s) => s.split(' ').map((c) => SLOT_CODE[c]));
/** Gewinnlinien (Zeile je Walze); mit 1 Linie zählt nur die mittlere, mit 3 die drei Zeilen, mit 5 auch die Diagonalen. */
export const SLOT_LINES = [[1, 1, 1], [0, 0, 0], [2, 2, 2], [0, 1, 2], [2, 1, 0]];
export const SLOT_LINE_COUNTS = [1, 3, 5];
/** Drei Gleiche auf einer Linie (mal Linien-Einsatz); der Joker ersetzt jedes Zeichen außer dem Ticket. */
export const SLOT_PAY: Record<Exclude<SlotSym, 'ticket'>, number> = { bier: 8, brezel: 12, korken: 18, hufeisen: 36, glocke: 75, leber: 160, joker: 500 };
/** Drei Tickets irgendwo = so viele Freirunden (mit gleichem Einsatz). */
export const SLOT_FREE = 7;
/** Einsatz pro Linie. */
export const SLOT_BETS = [1, 2, 5, 10, 25];
/** Risikoleiter: Gewinne bis zu diesem Betrag dürfen verdoppelt werden (rot oder schwarz, 50:50). */
export const SLOT_RISK_MAX = 1000;
export type SlotSkin = 'klassik' | 'wiesn' | 'neon' | 'gold';
export const SLOT_SKINS: SlotSkin[] = ['klassik', 'wiesn', 'neon', 'gold'];
export const SLOT_FACE: Record<SlotSkin, Record<SlotSym, string>> = {
  klassik: { bier: '🍺', brezel: '🥨', korken: '🍾', hufeisen: '🍀', glocke: '🔔', leber: '💥', joker: '🃏', ticket: '🎟️' },
  wiesn: { bier: '🍻', brezel: '🥨', korken: '🎡', hufeisen: '🐓', glocke: '💙', leber: '👑', joker: '🥳', ticket: '🎫' },
  neon: { bier: '🍸', brezel: '🌀', korken: '💿', hufeisen: '⚡', glocke: '🌟', leber: '🔥', joker: '🌈', ticket: '🎟️' },
  gold: { bier: '🏆', brezel: '💰', korken: '🪙', hufeisen: '💍', glocke: '🔔', leber: '💎', joker: '⭐', ticket: '🎟️' },
};
/** Sichtbares Fenster: [Walze][Zeile] für die Haltepositionen. */
export function slotGrid(stops: number[]): SlotSym[][] {
  return stops.map((s, r) => [0, 1, 2].map((row) => SLOT_STRIPS[r][(s + row) % SLOT_STRIPS[r].length]));
}
/** Gewinn einer Linie (mal Linien-Einsatz) und welches Zeichen gezählt hat. */
export function slotLineWin(xs: SlotSym[]): { sym: SlotSym; pay: number } | null {
  if (xs.includes('ticket')) return null;
  const non = xs.filter((s) => s !== 'joker');
  if (!non.length) return { sym: 'joker', pay: SLOT_PAY.joker };
  if (non.every((s) => s === non[0])) return { sym: non[0], pay: SLOT_PAY[non[0] as Exclude<SlotSym, 'ticket'>] };
  return null;
}
/** Auswertung eines Drehs: Gewinnlinien, Tickets, Summe (mal Linien-Einsatz). */
export function slotEval(grid: SlotSym[][], lines: number) {
  const wins: { line: number; sym: SlotSym; pay: number }[] = [];
  SLOT_LINES.slice(0, lines).forEach((l, i) => {
    const w = slotLineWin(l.map((row, r) => grid[r][row]));
    if (w) wins.push({ line: i, ...w });
  });
  const tickets = grid.flat().filter((s) => s === 'ticket').length;
  return { wins, tickets, pay: wins.reduce((s, w) => s + w.pay, 0) };
}

// ---------------------------------------------------------------- Roulette (europäisch, eine Null)
/** Reihenfolge der Zahlen auf dem Kessel. */
export const ROU_WHEEL = [0, 32, 15, 19, 4, 21, 2, 25, 17, 34, 6, 27, 13, 36, 11, 30, 8, 23, 10, 5, 24, 16, 33, 1, 20, 14, 31, 9, 22, 18, 29, 7, 28, 12, 35, 3, 26];
export const ROU_RED = new Set([1, 3, 5, 7, 9, 12, 14, 16, 18, 19, 21, 23, 25, 27, 30, 32, 34, 36]);
export const ROU_CHIPS = [1, 5, 10, 25, 50];
/** Höchstens so viel auf dem ganzen Tisch pro Dreh. */
export const ROU_MAX = 500;
export type RouKind = 'zahl' | 'rot' | 'schwarz' | 'gerade' | 'ungerade' | 'tief' | 'hoch' | 'dutzend' | 'kolonne';
export interface RouBet { k: RouKind; n?: number; amount: number }
/** Auszahlung (mal Einsatz, Einsatz inklusive) – 0 = verloren. Bei der Null verlieren alle einfachen Chancen. */
export function rouPay(b: { k: RouKind; n?: number }, x: number): number {
  const z = x === 0;
  switch (b.k) {
    case 'zahl': return b.n === x ? 36 : 0;
    case 'rot': return !z && ROU_RED.has(x) ? 2 : 0;
    case 'schwarz': return !z && !ROU_RED.has(x) ? 2 : 0;
    case 'gerade': return !z && x % 2 === 0 ? 2 : 0;
    case 'ungerade': return x % 2 === 1 ? 2 : 0;
    case 'tief': return x >= 1 && x <= 18 ? 2 : 0;
    case 'hoch': return x >= 19 ? 2 : 0;
    case 'dutzend': return !z && Math.ceil(x / 12) === b.n ? 3 : 0;
    case 'kolonne': return !z && ((x - 1) % 3) + 1 === b.n ? 3 : 0;
  }
}
/** Schlüssel eines Feldes auf dem Tisch (zum Zusammenfassen gleicher Einsätze). */
export const rouKey = (b: { k: RouKind; n?: number }) => (b.n === undefined ? b.k : `${b.k}-${b.n}`);

// ---------------------------------------------------------------- Blackjack
export interface Card { r: number; s: '♠' | '♥' | '♦' | '♣' }
export const BJ_BETS = [5, 10, 25, 50, 100];
export const cardLabel = (c: Card) => `${c.r === 1 ? 'A' : c.r === 11 ? 'B' : c.r === 12 ? 'D' : c.r === 13 ? 'K' : c.r}${c.s}`;
/** Wert einer Hand; Asse zählen 11, solange es passt. */
export function handValue(cards: Card[]): { total: number; soft: boolean } {
  let total = 0, aces = 0;
  for (const c of cards) { total += c.r === 1 ? 11 : Math.min(10, c.r); if (c.r === 1) aces++; }
  while (total > 21 && aces) { total -= 10; aces--; }
  return { total, soft: aces > 0 };
}
export const isBlackjack = (cards: Card[]) => cards.length === 2 && handValue(cards).total === 21;
export interface BlackjackView {
  bet: number;
  player: Card[];
  /** Karten der Bank; solange die Hand läuft, nur die erste offen. */
  dealer: Card[];
  done: boolean;
  canDouble: boolean;
  /** Ergebnis am Ende: Auszahlung (inkl. Einsatz) und Text. */
  payout?: number;
  result?: string;
}

// ---------------------------------------------------------------- Mäxchen
/** Rang eines Wurfs: 31 ist der kleinste, dann Päsche (11 … 66), ganz oben Mäxchen (21). */
export function maexRank(v: number): number {
  if (v === 21) return 1000;
  const hi = Math.floor(v / 10), lo = v % 10;
  return hi === lo ? 100 + hi : v;
}
export const maexValue = (a: number, b: number) => Math.max(a, b) * 10 + Math.min(a, b);
/** Alle ansagbaren Werte, vom kleinsten zum größten. */
export const MAEX_VALUES: number[] = (() => {
  const v: number[] = [];
  for (let hi = 1; hi <= 6; hi++) for (let lo = 1; lo <= hi; lo++) v.push(hi * 10 + lo);
  return v.sort((a, b) => maexRank(a) - maexRank(b));
})();
export const maexName = (v: number) => (v === 21 ? 'Mäxchen' : Math.floor(v / 10) === v % 10 ? `${v % 10}er-Pasch` : String(v));
export const MAEX_LIVES = 3;

// ---------------------------------------------------------------- Dart
/** Reihenfolge der Felder im Uhrzeigersinn, oben die 20. */
export const DART_SEGMENTS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
/** Radien relativ zum äußeren Doppelring (170 mm). */
export const DART_R = { bull: 6.35 / 170, outerBull: 15.9 / 170, tripleIn: 99 / 170, tripleOut: 107 / 170, doubleIn: 162 / 170, doubleOut: 1, board: 225 / 170 };
export interface DartHit { score: number; mult: 0 | 1 | 2 | 3; seg: number; label: string }
/** Treffer an der Stelle (x, y) – Mitte (0, 0), y nach unten, 1 = äußerer Doppelring. */
export function dartScore(x: number, y: number): DartHit {
  const r = Math.hypot(x, y);
  if (r <= DART_R.bull) return { score: 50, mult: 2, seg: 25, label: 'Bull' };
  if (r <= DART_R.outerBull) return { score: 25, mult: 1, seg: 25, label: '25' };
  if (r > DART_R.doubleOut) return { score: 0, mult: 0, seg: 0, label: 'daneben' };
  const deg = ((Math.atan2(x, -y) * 180) / Math.PI + 360 + 9) % 360;
  const seg = DART_SEGMENTS[Math.floor(deg / 18) % 20];
  if (r >= DART_R.doubleIn) return { score: seg * 2, mult: 2, seg, label: `D${seg}` };
  if (r >= DART_R.tripleIn && r <= DART_R.tripleOut) return { score: seg * 3, mult: 3, seg, label: `T${seg}` };
  return { score: seg, mult: 1, seg, label: String(seg) };
}
/** Mitte eines Feldes (zum Zielen der Bots). mult 3 = Triple, 2 = Doppel, 1 = großes Einzelfeld. */
export function dartTarget(seg: number, mult: 1 | 2 | 3): { x: number; y: number } {
  if (seg === 25) return { x: 0, y: 0 };
  const i = DART_SEGMENTS.indexOf(seg);
  const a = (i * 18 * Math.PI) / 180;
  const r = mult === 3 ? (DART_R.tripleIn + DART_R.tripleOut) / 2 : mult === 2 ? (DART_R.doubleIn + 1) / 2 : 0.78;
  return { x: Math.sin(a) * r, y: -Math.cos(a) * r };
}
export type DartMode = 'uhr' | '301';
/** Dart-Schwierigkeit: wie schnell Linien und Kraftbalken laufen. Gilt für den ganzen Tisch, wird beim Erstellen festgelegt. */
export type DartTempo = 'langsam' | 'mittel' | 'schnell';
export const DART_TEMPOS: DartTempo[] = ['langsam', 'mittel', 'schnell'];
export const DART_START = 301;
/** Rund um die Uhr: Ziele 1 … 20, dann Bull. */
export const UHR_TARGETS = [...Array.from({ length: 20 }, (_, i) => i + 1), 25];

// ---------------------------------------------------------------- Spieltische (Mäxchen, Dart)
export type TableGame = 'maexchen' | 'dart' | 'billard' | 'werbinich' | 'kegeln';
export const TABLE_STAKES = [0, 5, 10, 25, 50, 100];
export type BotSkill = 'leicht' | 'mittel' | 'schwer';
export interface TablePlayer {
  id: string;
  name: string;
  avatar: string | null;
  bot: boolean;
  connected: boolean;
  /** Kopfgeld auf diesen Spieler (0 = nicht gesucht). */
  wanted?: number;
  /** Mäxchen: Leben (Bierdeckel). */
  lives?: number;
  /** Dart: Restpunkte (301) bzw. nächstes Ziel (Rund um die Uhr, Index in UHR_TARGETS). */
  rest?: number;
  darts?: number;
  /** Kegeln: Punkte jeder Kugel (der Reihe nach). */
  kegel?: number[];
}
export interface DartThrow { x: number; y: number; hit: DartHit; by: string }
export type WerAnswer = 'ja' | 'nein' | 'egal';
export interface TableView {
  /** Dart: Schwierigkeit (Tempo der Linien), fest für das ganze Spiel. */
  dTempo?: DartTempo;
  /** Letzter Spruch eines Bots (Sprechblase). */
  talk?: { n: number; by: string; text: string; at: number } | null;
  /** Billard: Kugeln (0 = Weiße, null = versenkt), Farben je Spieler, Ball in der Hand, letzter Stoß zum Abspielen. */
  bBalls?: ({ x: number; y: number } | null)[];
  bGroups?: Record<string, 'voll' | 'halb'> | null;
  bInHand?: boolean;
  bKitchen?: boolean;
  bBroken?: boolean;
  bShot?: { seq: number; by: string; frames: number[][]; dt: number } | null;
  bLast?: string | null;
  /** Kegeln: letzter Wurf zum Abspielen, laufende Runde (über KEGEL_RUNDEN = Stechen). */
  kShot?: { seq: number; by: string; frames: number[][]; dt: number; fall: number[]; dir: number[]; gutter: number; holz: number; kranz: boolean } | null;
  kRunde?: number;
  /** Wer bin ich?: Schritt, Figuren (eigene = null, solange nicht erraten), für wen ich mir eine ausdenke, laufende Frage, Ergebnis, eigene Notizen, Reihenfolge der Erratenen. */
  wStep?: 'pick' | 'ask' | 'answer' | 'vote';
  wChars?: Record<string, string | null>;
  wPickFor?: string | null;
  wPicked?: string[];
  wQ?: { by: string; text: string; guess: boolean; answers: Record<string, WerAnswer> } | null;
  wLast?: { by: string; text: string; result: WerAnswer | 'richtig' | 'falsch' | 'aufgegeben' } | null;
  wNotes?: { q: string; a: WerAnswer | 'falsch' }[];
  wDone?: string[];
  /** Turnierspiel: Name des Turniers (dann startet der Tisch von selbst, sobald beide da sind). */
  tourney?: string | null;
  /** Zuschauer: wie viele schauen zu, schaue ich nur zu? */
  watchers?: number;
  watching?: boolean;
  code: string;
  game: TableGame;
  mode?: DartMode;
  host: string;
  stake: number;
  pot: number;
  phase: 'lobby' | 'play' | 'over';
  players: TablePlayer[];
  /** Wer dran ist (Spieler-ID). */
  turn: string | null;
  /** Zeit bis zum automatischen Zug (ms seit 1970). */
  deadline: number | null;
  winner: string | null;
  log: string[];
  /** Nur gegen Bots (privat, Einsatz gegen die Bank). */
  solo: boolean;
  /** Steht in der Liste der offenen Tische (sonst nur mit Code, Link, QR oder Einladung). */
  isPublic: boolean;
  /** Höchstzahl am Tisch. */
  max: number;
  // Mäxchen
  /** Letzte Ansage (Wert) und wer sie gemacht hat. */
  said?: { value: number; by: string } | null;
  /** Was der Spieler, der dran ist, als Nächstes tun muss. */
  step?: 'roll' | 'announce' | 'decide';
  /** Eigener Wurf (nur für dich sichtbar, solange du ansagen musst). */
  myDice?: [number, number] | null;
  /** Aufgedeckter Wurf nach „Aufdecken“. */
  reveal?: { dice: [number, number]; said: number; by: string; loser: string; lost: number } | null;
  // Dart
  /** Würfe der laufenden Aufnahme. */
  throws?: DartThrow[];
  lastTurn?: { by: string; throws: DartThrow[]; bust: boolean } | null;
}

/** Eintrag in der Liste offener Spieltische. */
export interface TableInfo { /** Läuft schon – man kann nur noch zuschauen. */ running?: boolean; code: string; game: TableGame; mode?: DartMode; host: string; hostAvatar: string | null; players: number; bots: number; max: number; stake: number }

// ---------------------------------------------------------------- Tresen
export type Drink = 'pils' | 'weizen' | 'radler';
export const DRINK_NAME: Record<Drink, string> = { pils: 'Pils', weizen: 'Weizen', radler: 'Radler' };
export interface Guest { id: string; icon: string; name: string; text: string; drinks: Drink[]; tip: number; price: number; /** Mindest-Qualität, sonst gibt es nichts. */ picky?: number;
  /** Verschollen im Keller: nicht zu kaufen, nur zu finden (Text = Hinweis). */ keller?: string }
export const GUESTS: Guest[] = [
  { id: 'erwin', icon: '🧔', name: 'Erwin', text: 'Trinkt seit 30 Jahren Pils. Immer.', drinks: ['pils'], tip: 2, price: 0 },
  { id: 'gabi', icon: '👩‍🦰', name: 'Gabi', text: 'Radler nach der Radtour – mit Trinkgeld.', drinks: ['radler', 'pils'], tip: 3, price: 150 },
  { id: 'bernd', icon: '👨‍🦲', name: 'Bernd', text: 'Weizen-Fan. Sieht die Schaumkrone ganz genau an.', drinks: ['weizen'], tip: 4, price: 300 },
  { id: 'doris', icon: '👵', name: 'Doris', text: 'Trinkt alles und gibt gern.', drinks: ['pils', 'weizen', 'radler'], tip: 5, price: 500 },
  { id: 'kalle', icon: '🧑‍🎤', name: 'Kalle', text: 'Bandprobe vorbei, Durst groß – Pils oder Radler.', drinks: ['pils', 'radler'], tip: 7, price: 800 },
  { id: 'prof', icon: '🧐', name: 'Der Professor', text: 'Großzügig – aber nur für ein perfektes Weizen oder Pils.', drinks: ['weizen', 'pils'], tip: 10, price: 1200, picky: 0.75 },
  // Verschollen im Keller – nur mit der Taschenlampe zu finden
  { id: 'heinz', icon: '👴', name: 'Opa Heinz', text: 'Seit 1987 im Weinkeller verschollen. Hat viel nachzuholen.', drinks: ['pils', 'weizen'], tip: 9, price: 0, keller: 'Soll irgendwo zwischen den Weinflaschen sitzen.' },
  { id: 'ralf', icon: '🐀', name: 'Ratten-Ralf', text: 'Kein Mensch, aber zahlt pünktlich. Meistens in Krümeln, manchmal in Korken.', drinks: ['radler'], tip: 7, price: 0, keller: 'Man hört ihn nachts unter den Bierkisten.' },
  { id: 'klaus', icon: '🧑‍✈️', name: 'Kapitän Klaus', text: 'Kam mit dem Ruderboot durch den Gully. Trinkt wie ein Seemann.', drinks: ['pils', 'radler'], tip: 11, price: 0, keller: 'Irgendwo unten riecht es nach Meer.' },
  { id: 'gespenst', icon: '👻', name: 'Das Kellergespenst', text: 'Das Bier läuft durch es hindurch. Gibt trotzdem großzügig.', drinks: ['weizen', 'radler'], tip: 13, price: 0, picky: 0.6, keller: 'Spukt angeblich in den alten Gewölben.' },
  { id: 'braumeister', icon: '🧙', name: 'Der alte Braumeister', text: 'Hat 40 Jahre im Keller gebraut. Merkt jeden Fehler beim Zapfen.', drinks: ['weizen', 'pils'], tip: 16, price: 0, picky: 0.8, keller: 'Der Letzte, der ihn sah, war im Fasslager.' },
];
export interface Upgrade { id: string; icon: string; name: string; levels: { price: number; text: string }[] }
export const UPGRADES: Upgrade[] = [
  { id: 'zapfhahn', icon: '🚰', name: 'Bessere Zapfanlage', levels: [
    { price: 200, text: 'Weniger Schaum, etwas mehr Spielraum' },
    { price: 500, text: 'Noch ruhiger – mehr Spielraum' },
    { price: 1000, text: 'Profi-Anlage: viel Spielraum' }] },
  { id: 'glaeser', icon: '🍺', name: 'Glas-Designs', levels: [
    { price: 150, text: '+10 % Trinkgeld' }, { price: 400, text: '+20 % Trinkgeld' }, { price: 900, text: '+35 % Trinkgeld' }] },
  { id: 'aushilfe', icon: '🧑‍🍳', name: 'Aushilfe', levels: [
    { price: 400, text: 'Zapft für dich: 5 Korken pro Stunde' }, { price: 900, text: '12 Korken pro Stunde' }, { price: 1800, text: '25 Korken pro Stunde' }] },
];
export const TIP_BONUS = [0, 0.1, 0.2, 0.35];
export const AUSHILFE_PER_HOUR = [0, 5, 12, 25];
/** Die Aushilfe sammelt höchstens so lange, dann muss man abholen. */
export const AUSHILFE_MAX_H = 8;
/** Spielraum beim Zapfen je Stufe der Zapfanlage (1 = normal). */
export const ZAPF_TOLERANCE = [1, 1.25, 1.5, 1.8];
/** Schicht: so viele Bestellungen, mindestens so viel Zeit pro Bier. */
export const SHIFT_ORDERS = 8;
export const SERVE_MIN_MS = 2500;
export interface Order { id: number; guest: string; drink: Drink }
export interface TresenView {
  guests: string[];
  up: Record<string, number>;
  /** Was die Aushilfe gerade bereithält. */
  pending: number;
  shift: { id: string; orders: Order[]; served: number[]; tips: number } | null;
}
/** Trinkgeld für ein Bier (Qualität 0 … 1). */
export function tipFor(g: Guest, quality: number, glaeser: number): number {
  const q = Math.max(0, Math.min(1, quality));
  if (q < 0.25 || (g.picky && q < g.picky)) return 0;
  return Math.max(1, Math.round(g.tip * (0.4 + 0.6 * q) * (1 + (TIP_BONUS[glaeser] ?? 0))));
}

// ---------------------------------------------------------------- Kneipenquiz
export const QUIZ_QUESTIONS = 10;
export const QUIZ_SECONDS = 20;
/** Startgeld pro Woche aus der Stammtisch-Kasse. */
export const QUIZ_FEE = 50;
/** Die Kneipe legt jede Woche so viel in den Topf. */
export const QUIZ_HOUSE = 100;
/** Anteile am Topf für Platz 1–3 und Ranglisten-Punkte für den Stammtisch. */
export const QUIZ_SHARE = [0.5, 0.3, 0.2];
export const QUIZ_POINTS = [30, 20, 10];
/** Für den Stammtisch zählen die besten 3 Ergebnisse seiner Leute. */
export const QUIZ_BEST = 3;
/** Korken für jede richtige Antwort (persönlich). */
export const QUIZ_KORKEN = 3;
export interface QuizQuestionView { n: number; of: number; q: string; a: string[]; deadline: number; cat: string }
export interface QuizTeamRow { id: string; name: string; icon: string; score: number; players: number }
export interface QuizView {
  /** Uhrzeit des Servers (für die Restzeit im Browser). */
  now: number;
  week: string;
  endsAt: number;
  pot: number;
  teams: QuizTeamRow[];
  /** Eigenes Ergebnis diese Woche (null = noch nicht gespielt). */
  mine: { score: number; correct: number } | null;
  /** Stand der laufenden Runde (null = keine Runde offen). */
  progress: { score: number; correct: number; answered: number } | null;
  /** Läuft gerade eine Frage? */
  current: QuizQuestionView | null;
  registered: boolean;
  last: { week: string; rows: (QuizTeamRow & { won: number; points: number })[] } | null;
}

// ---------------------------------------------------------------- Stammtisch-Kasse
/** Ab diesem Betrag muss der Stammtisch zustimmen. */
export const VOTE_FROM = 500;
export const FREIBIER_PRICE = 300;
export const FREIBIER_MS = 60 * 60_000;
export const SEATS_PRICE = 500;
export const SEATS_STEP = 10;
export const SEATS_MAX = 60;
export const RUNDE_EACH = [5, 10, 25];
export const WIMPEL_COLORS = ['#e0322a', '#2f6fc4', '#2a8a3a', '#d98a1c', '#8a3ac4', '#1aa3a3', '#d43a8a', '#222222'];
export const WIMPEL_ICONS = ['🦄', '💎', '🏴‍☠️', '🐉', '🎩', '🌈', '⚡', '🦁'];
export type KasseAction =
  | { kind: 'runde'; each: number }
  | { kind: 'freibier' }
  | { kind: 'wimpel'; color: string }
  | { kind: 'platz' }
  | { kind: 'quiz' };
export interface KasseEntry { at: number; name: string; text: string; amount: number }
export interface Antrag { id: number; action: KasseAction; cost: number; by: string; byName: string; yes: string[]; no: string[]; until: number; text: string }

// ---------------------------------------------------------------- Wochen (Kneipenquiz)
/** Woche nach ISO (Montag bis Sonntag, UTC), z. B. „2026-W50“. */
export function weekKey(d = new Date()): string {
  const t = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  const day = t.getUTCDay() || 7;
  t.setUTCDate(t.getUTCDate() + 4 - day);
  const y = t.getUTCFullYear();
  const w = Math.ceil(((t.getTime() - Date.UTC(y, 0, 1)) / 86_400_000 + 1) / 7);
  return `${y}-W${String(w).padStart(2, '0')}`;
}
/** Ende der laufenden Woche (Montag 0 Uhr UTC). */
export function weekEnd(d = new Date()): number {
  const t = Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  const day = new Date(t).getUTCDay() || 7;
  return t + (8 - day) * 86_400_000;
}

// ---------------------------------------------------------------- Klauen & Schlägerei
// ---------------------------------------------------------------- Stammtisch-Fehde
/** Einsatz je Stammtisch (aus der Kasse), Dauer in Stunden, so lange gilt eine Herausforderung, Ranglisten-Punkte für den Sieger. */
export const FEHDE_STAKES = [50, 100, 250, 400];
export const FEHDE_HOURS = [24, 48, 72];
export const FEHDE_OFFER_MS = 24 * 3600_000;
export const FEHDE_POINTS = 25;
export interface FehdeView {
  id: string; state: 'offen' | 'laeuft';
  /** Der andere Stammtisch. */
  other: { id: string; name: string; icon: string; color: string | null };
  /** Wir haben angesagt (true) oder wurden herausgefordert (false). */
  ours: boolean;
  stake: number; hours: number; created: number; end: number;
  /** Punkte in der Fehde: wir / die anderen. */
  mine: number; theirs: number;
}

export type KlauKind = 'spieler' | 'tisch';
export type KlauGame = 'code' | 'simon' | 'rechnen' | 'huetchen' | 'tresor';
export const KLAU_GAMES: KlauGame[] = ['code', 'simon', 'rechnen', 'huetchen', 'tresor'];
export const KLAU_GAME_INFO: Record<KlauGame, { icon: string; name: string; text: string }> = {
  code: { icon: '🔢', name: 'Zahlenschloss', text: 'Merk dir den Code – er ist nur ganz kurz zu sehen.' },
  simon: { icon: '🚨', name: 'Alarmanlage', text: 'Tipp die Lichter in genau der Reihenfolge nach.' },
  rechnen: { icon: '🧮', name: 'Kassensturz', text: 'Rechne schnell nach, bevor jemand kommt.' },
  huetchen: { icon: '🥤', name: 'Hütchenspiel', text: 'Unter welchem Becher liegt der Kronkorken?' },
  tresor: { icon: '🔐', name: 'Tresor', text: 'Stopp die Nadel genau im grünen Feld.' },
};
/** Klauen: Beute (Anteil, min, max), Verlust bei Pech (wird vorher als Kaution einbehalten), Schutz des Opfers danach. */
export const KLAU = {
  spieler: { pct: 0.12, min: 5, max: 80, loss: 15, minTarget: 20, protectMs: 2 * 3600_000 },
  tisch: { pct: 0.2, min: 20, max: 250, loss: 40, minTarget: 60, protectMs: 4 * 3600_000 },
} as const;
/** Nach einem Versuch so lange warten. */
export const KLAU_COOLDOWN_MS = 20 * 60_000;
/** So lange kann der Beklaute eine Schlägerei anzetteln. */
export const BRAWL_WINDOW_MS = 24 * 3600_000;
export const BRAWL_ROUNDS = 3;
/** Chance, dass die Schlägerei durchgeht: Grundchance + je Treffer. */
export const BRAWL_BASE = 0.25;
export const BRAWL_PER_HIT = 0.2;

/** Aufgabe eines Minispiels (ohne Lösung – außer dort, wo man sie sehen muss, um sie sich zu merken). */
export type KlauTask =
  | { game: 'code'; digits: string; showMs: number }
  | { game: 'simon'; seq: number[]; stepMs: number }
  | { game: 'rechnen'; tasks: string[] }
  | { game: 'huetchen'; cups: number; start: number; swaps: [number, number][]; stepMs: number }
  | { game: 'tresor'; speed: number; windows: [number, number][] };
/** stage zählt ab 0; deadline/now = Serverzeit (Restzeit = deadline − now). target = Name des Opfers. */
export interface KlauChallenge { id: string; stage: number; of: number; kind: KlauKind; target: string; deadline: number; now: number; task: KlauTask }
export interface KlauTarget { id: string; name: string; avatar?: string | null; icon?: string; ok: boolean; why?: string }
export interface KlauEvent {
  id: string; at: number; kind: KlauKind; thief: string; victim: string; tisch?: { name: string; icon: string } | null;
  amount: number; brawl: null | 'won' | 'lost';
  /** Bis wann eine Schlägerei möglich ist. */
  until: number;
  /** Kopfgeld auf den Dieb wegen dieses Diebstahls (0 = keins) und ob ich (noch) eins aussetzen bzw. erhöhen kann. */
  bounty: number;
  canBounty: boolean;
  /** Ich bin der Dieb. */
  mine: boolean;
  /** Ich darf (noch) eine Schlägerei anzetteln. */
  canBrawl: boolean;
}
export interface KlauView {
  now: number; korken: number; cooldownUntil: number;
  friends: KlauTarget[]; tische: KlauTarget[];
  /** Gegen mich (oder meinen Stammtisch) – Schlägerei noch möglich. */
  open: KlauEvent[];
  recent: KlauEvent[];
  heist: KlauChallenge | null;
  /** Nach einem Spiel mit einem Gesuchten: Schlägerei ums Kopfgeld möglich. */
  chances: KopfgeldChance[];
  /** Kopfgeld auf mich selbst (0 = keins) und bis wann. */
  myBounty: { pot: number; until: number } | null;
}
/** Kopfgeld: min/max pro Einzahlung, wie lange jemand gesucht wird, Anteil der Dieb-Korken für die Beklauten, Frist nach dem Spiel. */
export const KOPFGELD = { min: 10, max: 500, ms: 48 * 3600_000, pct: 0.2, chanceMs: 30 * 60_000 } as const;
export interface Wanted { name: string; avatar: string | null; pot: number; until: number; thefts: number }
export interface KopfgeldChance { id: string; wanted: string; avatar: string | null; pot: number; until: number }
/** Schlägerei: Je Runde läuft ein Zeiger hin und her (0–100, eine Strecke dauert sweepMs); windows = [Start, Breite] des Trefferfelds. */
export interface BrawlChallenge {
  id: string; rounds: number; sweepMs: number; windows: [number, number][]; thief: string; victim: string; deadline: number; now: number;
  /** theft = Beklauter gegen Dieb, kopfgeld = Kopfgeldjagd nach einem Spiel (pot = Kopfgeld). */
  kind: 'theft' | 'kopfgeld'; pot?: number;
}
/** Position des Brawl-Zeigers (0–100) nach t ms. */
export function brawlPos(t: number, sweepMs: number) {
  const p = (Math.max(0, t) / sweepMs) % 2;
  return (p <= 1 ? p : 2 - p) * 100;
}
/** Winkel der Tresor-Nadel (0–360) nach t ms. */
export const tresorAngle = (t: number, speed: number) => ((Math.max(0, t) * speed) / 1000) % 360;
export const BRAWL_ROUND_MS = 6000;
export interface KlauResult { ok: boolean; next: KlauChallenge | null; amount?: number; lost?: number; why?: string; view: KlauView }
/** amount = zurückgeholt bzw. Kopfgeld, back = an die Beklauten zurück (nur Kopfgeld). */
export interface BrawlResult { won: boolean; hits: number; chance: number; amount: number; back?: number; view: KlauView }

// ---------------------------------------------------------------- Wettbüro (Totalisator)
/** Im Wettbüro wettet man auf laufende Online-Spiele, Turniere und Fehden. Wer richtig liegt, teilt sich den ganzen Topf
 *  (die Bank behält 5 %). Es entstehen keine neuen Korken – gewettet wird nur untereinander.
 *  openMs: so lange nach Spielbeginn darf gewettet werden; Turniersieger und Fehden haben eigene Fristen. */
export const WETTE = { stakes: [5, 10, 25, 50, 100, 250], openMs: 3 * 60_000, turnierMs: 15 * 60_000, cut: 0.05 };
export type WettKind = 'spiel' | 'turnier' | 'fehde';
/** Eine Wette im Wettbüro. */
export interface WettMarket {
  key: string;
  kind: WettKind;
  title: string;
  sub: string;
  opened: number;
  closes: number;
  /** null = läuft noch, '' = abgebrochen (alles zurück), sonst die Gewinner-Option. */
  result: string | null;
  pool: number;
  options: WettOption[];
  /** Eigene Wette. */
  mine: { option: string; amount: number; win?: number } | null;
  /** Ich spiele mit (darf nicht wetten). */
  player: boolean;
  /** Zum Zuschauen: Raum-/Tischcode und Spiel. */
  watch?: { code: string; game: TableGame | 'leberschuss' };
}
export interface WettOption { id: string; label: string; /** Zahl der Wetten und Summe darauf. */ n: number; sum: number; /** Aktuelle Quote (Auszahlung je Korken), null = noch keiner drauf. */ quote: number | null }

// ---------------------------------------------------------------- Kneipen-Lotto (5 aus 30, jeden Abend um 20 Uhr)
/** Ein Schein kostet 10 Korken; 30 % davon wandern in den Jackpot (5 Richtige), der Rest an die Bank.
 *  2–4 Richtige gibt es fest von der Bank. Liegt bei der Ziehung niemand richtig, wächst der Jackpot weiter. */
export const LOTTO = {
  pick: 5, max: 30, price: 10, perDraw: 5, seed: 1000, jackpotShare: 0.3, drawHour: 20,
  prizes: { 2: 15, 3: 100, 4: 1500 } as Record<number, number>,
};
export interface LottoTicket { id: string; nums: number[]; draw: number; hits?: number; win?: number }
export interface LottoDraw { draw: number; nums: number[]; jackpot: number; tickets: number; winners: { name: string; hits: number; win: number }[] }
export interface LottoView {
  /** Zeitpunkt der nächsten Ziehung. */
  next: number;
  jackpot: number;
  /** Verkaufte Scheine für die nächste Ziehung. */
  sold: number;
  /** Eigene Scheine (nächste Ziehung und die letzte). */
  tickets: LottoTicket[];
  history: LottoDraw[];
}
/** Nächste Ziehung nach `now` (20 Uhr Ortszeit des Servers). */
export function lottoNext(now: number): number {
  const d = new Date(now);
  d.setHours(LOTTO.drawHour, 0, 0, 0);
  if (d.getTime() <= now) d.setDate(d.getDate() + 1);
  return d.getTime();
}
/** Gewinn für so viele Richtige (5 = Jackpot, kommt extra). */
export const lottoPrize = (hits: number) => LOTTO.prizes[hits] ?? 0;

// ---------------------------------------------------------------- Rubbellose
/** Vier Lose: 6 Felder freirubbeln – dreimal derselbe Betrag gewinnt ihn. Gewinnchancen je 100.000 Lose. */
export type RubbelId = 'durst' | 'kronkorken' | 'fass' | 'stammtisch';
export interface RubbelLos { id: RubbelId; name: string; icon: string; price: number; top: number; text: string; prizes: { win: number; per100k: number }[] }
export const RUBBEL: RubbelLos[] = [
  { id: 'durst', name: 'Kleiner Durst', icon: '🍺', price: 5, top: 100, text: 'Das Feierabend-Los · bis 100 Korken',
    prizes: [{ win: 5, per100k: 25_000 }, { win: 10, per100k: 12_000 }, { win: 25, per100k: 2_500 }, { win: 100, per100k: 400 }] },
  { id: 'kronkorken', name: 'Kronkorken-Glück', icon: '🍾', price: 10, top: 500, text: 'Der Klassiker · bis 500 Korken',
    prizes: [{ win: 10, per100k: 20_000 }, { win: 20, per100k: 10_000 }, { win: 50, per100k: 3_000 }, { win: 100, per100k: 1_000 }, { win: 500, per100k: 100 }] },
  { id: 'fass', name: 'Goldenes Fass', icon: '🛢️', price: 25, top: 2500, text: 'Für Mutige · bis 2.500 Korken',
    prizes: [{ win: 25, per100k: 18_000 }, { win: 50, per100k: 12_000 }, { win: 100, per100k: 3_000 }, { win: 500, per100k: 400 }, { win: 2500, per100k: 40 }] },
  { id: 'stammtisch', name: 'Stammtisch-Jackpot', icon: '👑', price: 50, top: 10000, text: 'Das große Los · bis 10.000 Korken',
    prizes: [{ win: 50, per100k: 18_000 }, { win: 100, per100k: 10_000 }, { win: 250, per100k: 3_000 }, { win: 1000, per100k: 500 }, { win: 10000, per100k: 30 }] },
];
/** Erwartete Auszahlung je eingesetztem Korken. */
export const rubbelRtp = (l: RubbelLos) => l.prizes.reduce((s, p) => s + (p.win * p.per100k) / 100_000, 0) / l.price;
export interface RubbelResult { id: RubbelId; cells: number[]; win: number; korken: number }

// ---------------------------------------------------------------- Pferderennen (im Automaten)
/** Sechs Pferde mit festen Quoten (Auszahlung inkl. Einsatz). Gewinnchance ∝ 1/Quote, Bank behält rund 16 %. */
export const HORSES = [
  { name: 'Schaumkrone', quote: 2.5, color: '#ffd27a' },
  { name: 'Hopfenblitz', quote: 3.5, color: '#7be07b' },
  { name: 'Zapfhahn', quote: 5, color: '#3fc6ff' },
  { name: 'Bierdeckel', quote: 7, color: '#ff6b8b' },
  { name: 'Kronkorken', quote: 10, color: '#d38cff' },
  { name: 'Letzte Runde', quote: 15, color: '#ff9a4d' },
];
export const HORSE_BETS = [5, 10, 25, 50, 100];
/** Gewinnchance je Pferd (Summe 1). */
export const horseChance = (i: number) => (1 / HORSES[i].quote) / HORSES.reduce((s, h) => s + 1 / h.quote, 0);
export interface RaceResult {
  horse: number;
  bet: number;
  /** Zieleinlauf: Pferde-Nummern vom Ersten bis zum Letzten. */
  order: number[];
  /** Laufzeit je Pferd in ms (Index = Pferd). */
  times: number[];
  win: number;
  korken: number;
}

// ---------------------------------------------------------------- Hausbrauerei (unter dem Tresen)
/** Eigenes Bier brauen: Rezept wählen, Malz, Hopfen und Maischtemperatur einstellen – je näher am Ideal, desto besser.
 *  Nach der Brauzeit wird abgefüllt: verkaufen (Korken je nach Güte) oder an den Zapfhahn hängen
 *  (die nächsten Gäste am Zapfmeister geben mehr Trinkgeld). Neue Rezepte gibt es mit Erfahrung. */
export type BierId = 'helles' | 'pils' | 'weizen' | 'dunkel' | 'ipa' | 'bock';
export interface BierRezept {
  id: BierId; name: string; icon: string; text: string;
  cost: number; hours: number; sell: number;
  /** Ideal: Malz 1–5, Hopfen 1–5, Temperatur °C. */
  malz: number; hopfen: number; temp: number;
  /** So viele Sude braucht man vorher. */
  unlock: number;
}
export const BIERE: BierRezept[] = [
  { id: 'helles', name: 'Kneipen-Helles', icon: '🍺', text: 'Mild und süffig – das Bier für jeden Tag', cost: 20, hours: 1, sell: 30, malz: 3, hopfen: 2, temp: 66, unlock: 0 },
  { id: 'pils', name: 'Hauspils', icon: '🍻', text: 'Herb und klar', cost: 30, hours: 2, sell: 46, malz: 2, hopfen: 4, temp: 64, unlock: 2 },
  { id: 'weizen', name: 'Hefeweizen', icon: '🌾', text: 'Fruchtig, trüb, Banane im Abgang', cost: 40, hours: 3, sell: 62, malz: 3, hopfen: 1, temp: 68, unlock: 5 },
  { id: 'dunkel', name: 'Dunkles', icon: '🟤', text: 'Malzig mit Röstaroma', cost: 50, hours: 5, sell: 82, malz: 5, hopfen: 2, temp: 70, unlock: 10 },
  { id: 'ipa', name: 'Kneipen-IPA', icon: '🍊', text: 'Viel Hopfen, viel Charakter', cost: 60, hours: 6, sell: 100, malz: 3, hopfen: 5, temp: 65, unlock: 15 },
  { id: 'bock', name: 'Starkbier-Bock', icon: '🐐', text: 'Stark, vollmundig, lange gereift', cost: 90, hours: 10, sell: 160, malz: 5, hopfen: 3, temp: 69, unlock: 25 },
];
export const BRAU = {
  /** Preis für den 2. und 3. Sudkessel. */
  kessel: [0, 300, 800],
  temp: { min: 60, max: 75 },
  /** Hausbier am Zapfhahn: so viele Gäste lang mehr Trinkgeld; Bonus = Güte (50–100 %) → +10 bis +50 %. */
  tapServes: 25,
};
/** Güte 0–100 aus den Einstellungen (ohne Zufall). */
export function brauQuality(r: BierRezept, malz: number, hopfen: number, temp: number): number {
  const miss = Math.abs(malz - r.malz) * 12 + Math.abs(hopfen - r.hopfen) * 12 + Math.abs(temp - r.temp) * 5;
  return Math.max(40, 100 - miss);
}
/** Verkaufspreis eines fertigen Suds. */
export const brauSell = (r: BierRezept, q: number) => Math.round((r.sell * q) / 100);
/** Trinkgeld-Bonus (Anteil) für Hausbier mit Güte q. */
export const tapBonus = (q: number) => Math.round(10 + ((Math.max(50, q) - 50) / 50) * 40) / 100;
export interface BrauSud { slot: number; bier: BierId; quality: number; started: number; ready: number }
export interface BrauView {
  kessel: number;
  sude: BrauSud[];
  brewed: number;
  tap: { bier: BierId; quality: number; left: number } | null;
  best: Partial<Record<BierId, number>>;
}

// ---------------------------------------------------------------- Hinterzimmer: Drogen (rein virtuell)
/** Im Hinterzimmer gibt es Zeug unter der Theke – nur im Spiel, nur für Korken, mit Wirkung auf die Oberfläche.
 *  Nochmal nehmen verlängert die Wirkung. In Turnierspielen wirkt nichts, und wer gerade im Turnier spielt, kriegt nichts. */
export type DrogeId = 'koks' | 'gras' | 'heroin';
/** Nach jeder Droge: so lange Kater (Millisekunden). */
export const KATER_MS = 60_000;
export interface Droge { id: DrogeId; icon: string; name: string; price: number; /** Wirkdauer in Minuten. */ min: number; text: string; warn?: string }
export const DROGEN: Droge[] = [
  { id: 'koks', icon: '❄️', name: 'Koks', price: 1500, min: 10, text: 'Eine Line – 10 Minuten blinkt und leuchtet die ganze Kneipe.', warn: 'Achtung: starkes Blinken und Flackern.' },
  { id: 'gras', icon: '🌿', name: 'Marihuana', price: 1000, min: 20, text: 'Ganz entspannt – 20 Minuten Zielhilfe: Flugbahn bei Leberschuss, ruhigere Linien und Trefferpunkt beim Dart, alle Laufwege beim Billard.' },
  { id: 'heroin', icon: '💉', name: 'Heroin', price: 1200, min: 15, text: '15 Minuten wackelt und schwankt alles ein bisschen.' },
];
