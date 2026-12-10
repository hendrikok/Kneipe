// Poker-Abend: Der Betreiber plant ihn (Name, Start, Buy-in, Plätze), alle sehen ihn oben blinkend und melden sich an.
// Zur Startzeit beginnt ein Texas-Hold'em-Turnier: alle mit 1000 Spielchips, Blinds steigen alle 5 Minuten,
// wer keine Chips mehr hat, scheidet aus. Die Besten teilen sich Buy-ins + Extra-Preisgeld (in Korken).
// Alles läuft zeitgesteuert über pokerTick(now) – ohne eigene Zeitgeber, damit Tests die Zeit vorspulen können.
// Der ganze Stand liegt in poker.json und überlebt so auch einen Neustart.
import { randomInt, randomUUID } from 'node:crypto';
import { POKER, bestHand, handName, pokerSplit, type PokerAction, type PokerState, type PokerView } from '../shared/poker';
import { Account, AuthError, addKorken, avatarUrl, byId, takeKorken } from './accounts';
import { jsonStore } from './store';

interface Seat {
  id: string; name: string; chips: number; cards: number[]; bet: number; total: number;
  folded: boolean; allin: boolean; out: boolean; acted: boolean; away: number; inHand: boolean;
  place?: number; last?: string;
}
type Street = 'preflop' | 'flop' | 'turn' | 'river' | 'showdown';
interface Hand {
  no: number; dealer: number; sb: number; bb: number; deck: number[]; board: number[]; street: Street;
  turn: number; deadline: number; toCall: number; minRaise: number;
  result: { winners: { seat: number; amount: number; hand: string }[]; text: string; shown: number[] } | null;
  /** Wann die nächste Hand beginnt (nach dem Ergebnis). */
  nextAt: number;
}
interface Abend {
  id: string; name: string; text: string; start: number; buyIn: number; bonus: number; max: number; state: PokerState; created: number;
  players: string[]; names: Record<string, string>;
  seats: Seat[]; hand: Hand | null; handNo: number; startedAt: number;
  result: { id: string; name: string; place: number; prize: number }[];
  log: string[];
}
const store = jsonStore<{ list: Abend[] }>('poker.json', { list: [] });
const list = () => store.data.list;
const save = () => store.save();

let notify: { emitTo: (id: string, ev: string, data: unknown) => void; changed: () => void } = { emitTo: () => {}, changed: () => {} };
export function setPokerNotify(n: typeof notify) { notify = n; }
let rng = (n: number) => randomInt(n);
export function setPokerRng(fn: (n: number) => number) { rng = fn; }

const active = (p: Abend) => p.state === 'geplant' || p.state === 'laeuft';
function find(id: unknown): Abend {
  const p = list().find((x) => x.id === String(id ?? ''));
  if (!p) throw new AuthError('Diesen Poker-Abend gibt es nicht (mehr).');
  return p;
}
function changed(p?: Abend) {
  save();
  notify.changed();
  if (p) for (const id of new Set([...p.players, ...p.seats.map((s) => s.id)])) notify.emitTo(id, 'poker', { id: p.id });
}
const say = (p: Abend, text: string) => { p.log = [...p.log, text].slice(-30); };

// ---------------------------------------------------------------- Planen, anmelden
export function createPoker(d: Record<string, unknown>, now = Date.now()): Abend {
  const name = String(d.name ?? '').trim().slice(0, 40) || 'Poker-Abend';
  const start = Number(d.start);
  if (!Number.isFinite(start) || start < now - 60_000) throw new AuthError('Der Start muss in der Zukunft liegen.');
  if (start > now + 60 * 86_400_000) throw new AuthError('Höchstens 60 Tage im Voraus planen.');
  const max = Number(d.max);
  if (!POKER.sizes.includes(max)) throw new AuthError(`Plätze: ${POKER.minPlayers} bis ${POKER.maxPlayers}.`);
  const buyIn = Math.floor(Number(d.buyIn ?? 0));
  if (!(buyIn >= 0 && buyIn <= POKER.buyInMax)) throw new AuthError(`Buy-in: 0 bis ${POKER.buyInMax} Korken.`);
  const bonus = Math.floor(Number(d.bonus ?? 0));
  if (!(bonus >= 0 && bonus <= POKER.bonusMax)) throw new AuthError(`Extra-Preisgeld: 0 bis ${POKER.bonusMax} Korken.`);
  if (list().filter(active).length >= 3) throw new AuthError('Höchstens 3 geplante Poker-Abende gleichzeitig.');
  const p: Abend = {
    id: randomUUID().slice(0, 8), name, text: String(d.text ?? '').trim().slice(0, 200), start: Math.max(start, now), buyIn, bonus, max,
    state: 'geplant', created: now, players: [], names: {}, seats: [], hand: null, handNo: 0, startedAt: 0, result: [], log: [],
  };
  store.data.list = [p, ...list().filter(active), ...list().filter((x) => !active(x)).slice(0, 10)];
  changed();
  return p;
}

export function joinPoker(a: Account, id: unknown) {
  const p = find(id);
  if (p.state !== 'geplant') throw new AuthError('Anmelden geht nur vor dem Start.');
  if (p.players.includes(a.id)) return;
  if (p.players.length >= p.max) throw new AuthError('Alle Plätze am Pokertisch sind weg.');
  if (p.buyIn) takeKorken(a, p.buyIn, `Buy-in ${p.name}`);
  p.players.push(a.id);
  p.names[a.id] = a.name;
  changed(p);
}
export function leavePoker(a: Account, id: unknown) {
  const p = find(id);
  if (!p.players.includes(a.id)) return;
  if (p.state !== 'geplant') throw new AuthError('Der Abend läuft schon – abmelden geht nicht mehr.');
  p.players = p.players.filter((x) => x !== a.id);
  if (p.buyIn) { const acc = byId(a.id); if (acc) addKorken(acc, p.buyIn, `Buy-in zurück: ${p.name}`); }
  changed(p);
}
function refundAll(p: Abend, why: string) {
  for (const id of p.players) { const acc = byId(id); if (acc && p.buyIn) addKorken(acc, p.buyIn, `Buy-in zurück: ${p.name} (${why})`); }
}
export function cancelPoker(id: unknown) {
  const p = find(id);
  if (!active(p)) throw new AuthError('Der Abend ist schon vorbei.');
  refundAll(p, 'abgesagt');
  p.state = 'abgesagt';
  p.hand = null;
  for (const x of p.players) notify.emitTo(x, 'notice', { text: `🃏 „${p.name}“ wurde abgesagt – dein Buy-in ist zurück.` });
  changed(p);
}
/** Betreiber: sofort starten (z. B. zum Testen). */
export function startPokerNow(id: unknown, now = Date.now()) {
  const p = find(id);
  if (p.state !== 'geplant') throw new AuthError('Der Abend läuft schon.');
  if (p.players.length < POKER.minPlayers) throw new AuthError(`Es braucht mindestens ${POKER.minPlayers} Spieler.`);
  begin(p, now);
}

function begin(p: Abend, now: number) {
  p.state = 'laeuft';
  p.startedAt = now;
  // Sitzplätze auslosen
  const ids = [...p.players];
  for (let i = ids.length - 1; i > 0; i--) { const j = rng(i + 1); [ids[i], ids[j]] = [ids[j], ids[i]]; }
  p.seats = ids.map((id) => ({
    id, name: byId(id)?.name ?? p.names[id] ?? '?', chips: POKER.chips, cards: [], bet: 0, total: 0,
    folded: false, allin: false, out: false, acted: false, away: 0, inHand: false,
  }));
  say(p, `🃏 ${p.name} beginnt mit ${p.seats.length} Spielern!`);
  for (const id of ids) notify.emitTo(id, 'notice', { text: `🃏 „${p.name}“ geht los – ab an den Pokertisch!` });
  newHand(p, now, rng(p.seats.length));
}

// ---------------------------------------------------------------- Ablauf einer Hand
const level = (p: Abend, now: number) => Math.min(POKER.blinds.length - 1, Math.floor(Math.max(0, now - p.startedAt) / POKER.levelMs));
const alive = (p: Abend) => p.seats.filter((s) => !s.out);
/** Nächster Sitz nach i, der die Bedingung erfüllt. */
function nextSeat(p: Abend, i: number, ok: (s: Seat) => boolean): number {
  for (let k = 1; k <= p.seats.length; k++) { const j = (i + k) % p.seats.length; if (ok(p.seats[j])) return j; }
  return -1;
}
const canAct = (s: Seat) => s.inHand && !s.folded && !s.allin;

function pay(s: Seat, n: number) {
  const x = Math.min(n, s.chips);
  s.chips -= x; s.bet += x; s.total += x;
  if (!s.chips) s.allin = true;
  return x;
}

function newHand(p: Abend, now: number, dealerStart?: number) {
  const live = alive(p);
  if (live.length < 2) return finish(p, now);
  const prev = p.hand;
  const dealer = dealerStart ?? nextSeat(p, prev ? prev.dealer : 0, (s) => !s.out);
  const deck = Array.from({ length: 52 }, (_, i) => i);
  for (let i = deck.length - 1; i > 0; i--) { const j = rng(i + 1); [deck[i], deck[j]] = [deck[j], deck[i]]; }
  for (const s of p.seats) Object.assign(s, { cards: [], bet: 0, total: 0, folded: false, allin: false, acted: false, inHand: !s.out, last: undefined });
  const heads = live.length === 2;
  const sb = heads ? dealer : nextSeat(p, dealer, (s) => !s.out);
  const bb = nextSeat(p, sb, (s) => !s.out);
  const [small, big] = POKER.blinds[level(p, now)];
  p.handNo++;
  const h: Hand = { no: p.handNo, dealer, sb, bb, deck, board: [], street: 'preflop', turn: -1, deadline: 0, toCall: big, minRaise: big, result: null, nextAt: 0 };
  p.hand = h;
  pay(p.seats[sb], small); p.seats[sb].last = `Small Blind ${small}`;
  pay(p.seats[bb], big); p.seats[bb].last = `Big Blind ${big}`;
  for (let r = 0; r < 2; r++) for (const s of p.seats) if (s.inHand) s.cards.push(deck.pop()!);
  setTurn(p, nextSeat(p, bb, canAct), now);
  // Niemand kann mehr setzen (alle bis auf einen all-in durch die Blinds)
  if (h.turn < 0 || roundDone(p)) endStreet(p, now);
}

function setTurn(p: Abend, i: number, now: number) {
  const h = p.hand!;
  h.turn = i;
  h.deadline = i < 0 ? 0 : now + (p.seats[i].away >= 2 ? POKER.awayMs : POKER.turnMs);
}

/** Setzrunde fertig: alle, die noch setzen können, haben gehandelt und den Höchstbetrag gebracht. */
function roundDone(p: Abend) {
  const h = p.hand!;
  return p.seats.every((s) => !canAct(s) || (s.acted && s.bet === h.toCall))
    // nur noch einer kann setzen und muss nichts mehr bringen
    || (p.seats.filter(canAct).length === 1 && p.seats.filter(canAct).every((s) => s.bet >= h.toCall) && p.seats.filter((s) => s.inHand && !s.folded).length > 1 && p.seats.filter(canAct)[0].acted);
}

export function pokerAct(a: Account, id: unknown, action: unknown, amount?: unknown, now = Date.now()) {
  const p = find(id);
  const h = p.hand;
  if (p.state !== 'laeuft' || !h || h.result) throw new AuthError('Gerade ist niemand am Zug.');
  const i = p.seats.findIndex((s) => s.id === a.id);
  if (i < 0) throw new AuthError('Du sitzt nicht an diesem Tisch.');
  if (h.turn !== i) throw new AuthError('Du bist nicht am Zug.');
  p.seats[i].away = 0;
  act(p, i, String(action) as PokerAction, Number(amount), now);
  changed(p);
}

function act(p: Abend, i: number, action: PokerAction, amount: number, now: number) {
  const h = p.hand!;
  const s = p.seats[i];
  const owe = h.toCall - s.bet;
  switch (action) {
    case 'fold':
      s.folded = true; s.last = 'Fold';
      break;
    case 'check':
      if (owe > 0) throw new AuthError('Schieben geht nicht – du musst mitgehen oder passen.');
      s.last = 'Check';
      break;
    case 'call':
      if (owe <= 0) { s.last = 'Check'; break; }
      s.last = `Call ${pay(s, owe)}`;
      break;
    case 'raise':
    case 'allin': {
      const to = action === 'allin' ? s.bet + s.chips : Math.floor(amount);
      if (!Number.isFinite(to)) throw new AuthError('Ungültiger Betrag.');
      if (to > s.bet + s.chips) throw new AuthError('So viele Chips hast du nicht.');
      if (to <= h.toCall) {
        // All-in, das nicht einmal zum Mitgehen reicht (oder genau mitgeht)
        if (to !== s.bet + s.chips) throw new AuthError(`Erhöhen auf mindestens ${h.toCall + h.minRaise}.`);
        s.last = `All-in ${pay(s, to - s.bet)}`;
        break;
      }
      if (to < h.toCall + h.minRaise && to !== s.bet + s.chips) throw new AuthError(`Erhöhen auf mindestens ${h.toCall + h.minRaise}.`);
      const raise = to - h.toCall;
      pay(s, to - s.bet);
      if (raise >= h.minRaise) {
        h.minRaise = raise;
        // volle Erhöhung: alle anderen müssen wieder handeln
        for (const o of p.seats) if (o !== s) o.acted = false;
      }
      h.toCall = to;
      s.last = s.allin ? `All-in ${to}` : `Raise auf ${to}`;
      break;
    }
    default: throw new AuthError('Unbekannter Zug.');
  }
  s.acted = true;
  advance(p, i, now);
}

function advance(p: Abend, from: number, now: number) {
  const h = p.hand!;
  const left = p.seats.filter((s) => s.inHand && !s.folded);
  if (left.length === 1) return award(p, now);
  if (roundDone(p)) return endStreet(p, now);
  const next = nextSeat(p, from, (s) => canAct(s) && (!s.acted || s.bet < h.toCall));
  if (next < 0) return endStreet(p, now);
  setTurn(p, next, now);
}

function endStreet(p: Abend, now: number) {
  const h = p.hand!;
  for (const s of p.seats) { s.bet = 0; s.acted = false; }
  h.toCall = 0;
  h.minRaise = POKER.blinds[level(p, now)][1];
  const deal = (n: number) => { h.deck.pop(); for (let k = 0; k < n; k++) h.board.push(h.deck.pop()!); };
  if (h.street === 'preflop') { h.street = 'flop'; deal(3); }
  else if (h.street === 'flop') { h.street = 'turn'; deal(1); }
  else if (h.street === 'turn') { h.street = 'river'; deal(1); }
  else return award(p, now);
  // Können noch mindestens zwei setzen? Sonst Karten bis zum River aufdecken
  if (p.seats.filter(canAct).length < 2) {
    setTurn(p, -1, now);
    return endStreet(p, now);
  }
  setTurn(p, nextSeat(p, h.dealer, canAct), now);
}

function award(p: Abend, now: number) {
  const h = p.hand!;
  h.turn = -1;
  const contenders = p.seats.map((s, i) => ({ s, i })).filter(({ s }) => s.inHand && !s.folded);
  const winners = new Map<number, { amount: number; hand: string }>();
  const add = (i: number, n: number, hand: string) => { const w = winners.get(i) ?? { amount: 0, hand }; w.amount += n; winners.set(i, w); };
  let shown: number[] = [];
  if (contenders.length === 1) {
    const pot = p.seats.reduce((n, s) => n + s.total, 0);
    add(contenders[0].i, pot, '');
  } else {
    h.street = 'showdown';
    shown = contenders.map((c) => c.i);
    const value = new Map(contenders.map(({ s, i }) => [i, bestHand([...s.cards, ...h.board]).value]));
    // Haupt- und Nebentöpfe aus den Gesamteinsätzen
    const levels = [...new Set(p.seats.map((s) => s.total).filter((t) => t > 0))].sort((a, b) => a - b);
    let prev = 0;
    for (const lv of levels) {
      const amount = p.seats.reduce((n, s) => n + Math.max(0, Math.min(s.total, lv) - prev), 0);
      const elig = contenders.filter(({ s }) => s.total >= lv).map((c) => c.i);
      const pool = elig.length ? elig : contenders.map((c) => c.i);
      const best = Math.max(...pool.map((i) => value.get(i)!));
      const win = pool.filter((i) => value.get(i) === best);
      // Rest-Chip an den ersten Gewinner links vom Dealer
      win.sort((x, y) => ((x - h.dealer - 1 + p.seats.length) % p.seats.length) - ((y - h.dealer - 1 + p.seats.length) % p.seats.length));
      const share = Math.floor(amount / win.length);
      win.forEach((i, k) => add(i, share + (k < amount - share * win.length ? 1 : 0), handName(best)));
      prev = lv;
    }
  }
  for (const [i, w] of winners) p.seats[i].chips += w.amount;
  const text = [...winners].map(([i, w]) => `${p.seats[i].name} gewinnt ${w.amount}${w.hand ? ` mit ${w.hand}` : ''}`).join(' · ');
  h.result = { winners: [...winners].map(([seat, w]) => ({ seat, amount: w.amount, hand: w.hand })), text, shown };
  say(p, `Hand ${h.no}: ${text}`);
  // Ausgeschieden: wer ohne Chips dasteht (mehrere gleichzeitig: wer mit mehr in die Hand ging, landet weiter vorn)
  const bust = p.seats.filter((s) => !s.out && s.chips === 0).sort((x, y) => x.total - y.total);
  let place = alive(p).length;
  for (const s of bust) { s.out = true; s.place = place--; say(p, `💀 ${s.name} ist raus (Platz ${s.place}).`); }
  h.nextAt = now + POKER.pauseMs;
}

function finish(p: Abend, now: number) {
  const win = alive(p)[0];
  if (win) win.place = 1;
  p.state = 'fertig';
  const pot = p.buyIn * p.seats.length + p.bonus;
  const split = pokerSplit(p.seats.length);
  p.result = [...p.seats].sort((x, y) => (x.place ?? 99) - (y.place ?? 99)).map((s) => {
    const pct = split[(s.place ?? 99) - 1] ?? 0;
    const prize = Math.floor((pot * pct) / 100);
    const acc = byId(s.id);
    if (acc && prize) addKorken(acc, prize, `${p.name}: Platz ${s.place}`);
    return { id: s.id, name: s.name, place: s.place ?? p.seats.length, prize };
  });
  // Rundungsrest an den Sieger
  const rest = pot - p.result.reduce((n, r) => n + r.prize, 0);
  if (rest > 0 && pot && p.result[0]) { p.result[0].prize += rest; const acc = byId(p.result[0].id); if (acc) addKorken(acc, rest, `${p.name}: Platz 1`); }
  say(p, `🏆 ${win?.name ?? '?'} gewinnt ${p.name}!`);
  for (const s of p.seats) notify.emitTo(s.id, 'notice', { text: `🃏 ${win?.name ?? '?'} gewinnt „${p.name}“!` });
  if (p.hand) p.hand.nextAt = 0;
  void now;
}

/** Zeitsteuerung (jede Sekunde): Start, Bedenkzeit abgelaufen, nächste Hand. */
export function pokerTick(now = Date.now()) {
  for (const p of list()) {
    if (p.state === 'geplant' && now >= p.start) {
      if (p.players.length < POKER.minPlayers) {
        refundAll(p, 'zu wenige Spieler');
        p.state = 'abgesagt';
        for (const x of p.players) notify.emitTo(x, 'notice', { text: `🃏 „${p.name}“ fällt aus – zu wenige Spieler. Buy-in ist zurück.` });
      } else begin(p, now);
      changed(p);
      continue;
    }
    if (p.state !== 'laeuft' || !p.hand) continue;
    const h = p.hand;
    if (h.result) {
      if (h.nextAt && now >= h.nextAt) { newHand(p, now); changed(p); }
      continue;
    }
    if (h.turn >= 0 && now >= h.deadline) {
      const s = p.seats[h.turn];
      s.away++;
      act(p, h.turn, h.toCall > s.bet ? 'fold' : 'check', 0, now);
      changed(p);
    }
  }
}

/** Beim Serverstart: Bedenkzeit neu starten (die Zeit ohne Server zählt nicht). */
export function recoverPoker(now = Date.now()) {
  for (const p of list()) if (p.state === 'laeuft' && p.hand) {
    if (p.hand.turn >= 0) p.hand.deadline = now + POKER.turnMs;
    if (p.hand.result) p.hand.nextAt = now + POKER.pauseMs;
  }
}

// ---------------------------------------------------------------- Ansicht
function view(p: Abend, forId: string | null, now: number): PokerView {
  const h = p.hand;
  const lv = p.state === 'laeuft' ? level(p, now) : 0;
  const mySeat = forId ? p.seats.findIndex((s) => s.id === forId) : -1;
  const shown = h?.result?.shown ?? [];
  let you: PokerView['you'] = null;
  if (mySeat >= 0) {
    const s = p.seats[mySeat];
    const myTurn = !!h && !h.result && h.turn === mySeat;
    you = {
      seat: mySeat,
      canCheck: myTurn && h!.toCall <= s.bet,
      callAmount: myTurn ? Math.min(s.chips, Math.max(0, h!.toCall - s.bet)) : 0,
      minRaiseTo: myTurn ? Math.min(s.bet + s.chips, h!.toCall + h!.minRaise) : 0,
      maxRaiseTo: myTurn ? s.bet + s.chips : 0,
    };
  }
  return {
    id: p.id, name: p.name, text: p.text, start: p.start, state: p.state, buyIn: p.buyIn, bonus: p.bonus, max: p.max,
    players: p.players.map((id) => ({ id, name: byId(id)?.name ?? p.names[id] ?? '?' })),
    me: !!forId && p.players.includes(forId),
    prize: p.buyIn * (p.seats.length || p.players.length) + p.bonus,
    split: pokerSplit(p.seats.length || Math.max(p.players.length, 2)),
    level: lv, blinds: POKER.blinds[lv],
    nextLevel: p.state === 'laeuft' && lv < POKER.blinds.length - 1 ? p.startedAt + (lv + 1) * POKER.levelMs : 0,
    seats: p.seats.map((s, i) => ({
      id: s.id, name: s.name, avatar: (() => { const acc = byId(s.id); return acc ? avatarUrl(acc) : null; })(),
      chips: s.chips, bet: s.bet, folded: s.folded, allin: s.allin, out: s.out, away: s.away >= 2, inHand: s.inHand,
      cards: s.inHand && (i === mySeat || shown.includes(i)) ? s.cards : null,
      ...(s.place ? { place: s.place } : {}), ...(s.last ? { last: s.last } : {}),
    })),
    hand: h && p.state === 'laeuft' ? {
      no: h.no, dealer: h.dealer, sb: h.sb, bb: h.bb, board: h.board, street: h.street, turn: h.turn, deadline: h.deadline,
      pot: p.seats.reduce((n, s) => n + s.total, 0), toCall: h.toCall,
      result: h.result ? { winners: h.result.winners, text: h.result.text } : null,
    } : null,
    you, result: p.result, log: p.log.slice(-12),
  };
}
export function pokerList(a: Account | null, now = Date.now()): PokerView[] {
  return list().slice(0, 10).map((p) => view(p, a?.id ?? null, now));
}
export function pokerView(a: Account | null, id: unknown, now = Date.now()): PokerView { return view(find(id), a?.id ?? null, now); }
/** Für die Leiste oben: der nächste oder laufende Poker-Abend. */
export function pokerTicker(a: Account | null) {
  const p = list().filter(active).sort((x, y) => (x.state === 'laeuft' ? 0 : 1) - (y.state === 'laeuft' ? 0 : 1) || x.start - y.start)[0];
  if (!p) return null;
  return { id: p.id, name: p.name, start: p.start, state: p.state, count: p.players.length, max: p.max, buyIn: p.buyIn, me: !!a && (p.players.includes(a.id)), myTurn: !!a && !!p.hand && !p.hand.result && p.seats[p.hand.turn]?.id === a.id };
}
/** Sitzt das Konto gerade an einem laufenden Poker-Abend (und ist noch nicht raus)? */
export function pokerPlaying(id: string): boolean {
  return list().some((p) => p.state === 'laeuft' && p.seats.some((s) => s.id === id && !s.out));
}
/** Für Tests. */
export function resetPoker() { store.data.list = []; }
export const pokerRaw = (id: string) => find(id);
