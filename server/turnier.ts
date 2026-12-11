// Kneipen-Turnier: der Betreiber plant es (Spiel, Zeit, Plätze, Startgeld, Preise),
// alle können sich anmelden; ist es voll, kann man sich zum Zuschauen eintragen.
// Zur Startzeit wird ein K.-o.-Baum gelost, jedes Spiel läuft an einem privaten Spieltisch.
import { randomUUID } from 'node:crypto';
import {
  TURNIER_BONUS_MAX, TURNIER_FEE_MAX, TURNIER_GAMES, TURNIER_GAME_NAME, TURNIER_NOSHOW_MS, TURNIER_SIZES, TURNIER_SPLITS,
  type TickerView, type TurnierGame, type TurnierMatch, type TurnierSplit, type TurnierState, type TurnierView,
} from '../shared/events';
import { Account, AuthError, addKorken, avatarUrl, byId, takeKorken } from './accounts';
import { createTourneyTable, tableByCode, type Table } from './spieltische';
import { jsonStore } from './store';
import { openMarket, settleMarket } from './wetten';
import { WETTE } from '../shared/korken';

interface Turnier {
  id: string;
  name: string;
  game: TurnierGame;
  start: number;
  max: number;
  fee: number;
  bonus: number;
  split: TurnierSplit;
  text: string;
  state: TurnierState;
  /** Angemeldete (Konto-IDs, in Anmelde-Reihenfolge). */
  players: string[];
  watchers: string[];
  /** Eingezahltes Startgeld (für Erstattungen). */
  paid: Record<string, number>;
  rounds: TurnierMatch[][];
  result: { place: number; id: string; name: string; prize: number }[];
  created: number;
}

/** Ein Turnierspiel, egal ob Spieltisch oder Leberschuss-Raum. */
export interface TourneyMatch { code: string; /** Konto-IDs der Spieler, die schon am Tisch sind. */ present(): string[]; /** Spiel ohne Ergebnis schließen. */ walkover(): void }
type MatchDone = (winner: string | null) => void;
type RoomMaker = (name: string, ids: [string, string], done: MatchDone, started: () => void) => TourneyMatch;
/** Leberschuss-Räume macht index.ts auf (dort liegen die Räume). */
let leber: { make: RoomMaker; get: (code: string) => TourneyMatch | null } | null = null;
export function setLeberschussTourney(l: typeof leber) { leber = l; }

const tableMatch = (t: Table): TourneyMatch => ({ code: t.code, present: () => t.players.filter((p) => !p.bot).map((p) => p.id), walkover: () => t.walkover() });
function makeMatch(game: TurnierGame, name: string, ids: [string, string], done: MatchDone, started: () => void): TourneyMatch {
  if (game === 'leberschuss') {
    if (!leber) throw new Error('Leberschuss-Turnierräume sind nicht eingerichtet.');
    return leber.make(name, ids, done, started);
  }
  return tableMatch(createTourneyTable(game, name, ids, done, started));
}
function getMatch(game: TurnierGame, code: string | null): TourneyMatch | null {
  if (!code) return null;
  if (game === 'leberschuss') return leber?.get(code) ?? null;
  const t = tableByCode(code);
  return t ? tableMatch(t) : null;
}

const store = jsonStore<{ list: Turnier[] }>('turniere.json', { list: [] });
const list = () => store.data.list;

/** Benachrichtigungen (setzt index.ts): an ein Konto senden, und „Ticker hat sich geändert". */
let notify = { emitTo: (_id: string, _ev: string, _data: unknown) => {}, changed: () => {} };
export function setTurnierNotify(n: typeof notify) { notify = n; }

const nameOf = (id: string) => byId(id)?.name ?? '?';
const pl = (id: string) => ({ id, name: nameOf(id) });
const find = (id: unknown) => {
  const t = list().find((x) => x.id === id);
  if (!t) throw new AuthError('Dieses Turnier gibt es nicht.');
  return t;
};
const pot = (t: Turnier) => Object.values(t.paid).reduce((s, n) => s + n, 0) + t.bonus;
const active = (t: Turnier) => t.state === 'geplant' || t.state === 'laeuft';

function changed() {
  store.save();
  notify.changed();
}

// ---------------------------------------------------------------- Betreiber
export function createTurnier(d: Record<string, unknown>, now = Date.now()): Turnier {
  const name = String(d.name ?? '').trim().slice(0, 40) || 'Kneipen-Turnier';
  const game = TURNIER_GAMES.includes(d.game as TurnierGame) ? (d.game as TurnierGame) : null;
  if (!game) throw new AuthError('Bitte ein Spiel auswählen.');
  const start = Number(d.start);
  if (!Number.isFinite(start) || start < now - 60_000) throw new AuthError('Der Start muss in der Zukunft liegen.');
  if (start > now + 60 * 86_400_000) throw new AuthError('Höchstens 60 Tage im Voraus planen.');
  const max = Number(d.max);
  if (!TURNIER_SIZES.includes(max)) throw new AuthError(`Spielerzahl: ${TURNIER_SIZES.join(', ')}.`);
  const fee = Math.floor(Number(d.fee ?? 0));
  if (!(fee >= 0 && fee <= TURNIER_FEE_MAX)) throw new AuthError(`Startgeld: 0 bis ${TURNIER_FEE_MAX} Korken.`);
  const bonus = Math.floor(Number(d.bonus ?? 0));
  if (!(bonus >= 0 && bonus <= TURNIER_BONUS_MAX)) throw new AuthError(`Extra-Preisgeld: 0 bis ${TURNIER_BONUS_MAX} Korken.`);
  const split: TurnierSplit = d.split === '70-30' || d.split === '60-30-10' ? d.split : 'alles';
  if (list().filter(active).length >= 5) throw new AuthError('Höchstens 5 geplante Turniere gleichzeitig.');
  const t: Turnier = {
    id: randomUUID().slice(0, 8), name, game, start: Math.max(start, now), max, fee, bonus, split,
    text: String(d.text ?? '').trim().slice(0, 200), state: 'geplant',
    players: [], watchers: [], paid: {}, rounds: [], result: [], created: now,
  };
  list().unshift(t);
  // Alte, fertige Turniere wegräumen
  const keep = list().filter(active).concat(list().filter((x) => !active(x)).slice(0, 20));
  store.data.list = keep.sort((a, b) => b.created - a.created);
  changed();
  return t;
}

/** Absagen: Startgeld zurück, offene Tische zu. */
export function cancelTurnier(id: unknown) {
  const t = find(id);
  if (!active(t)) throw new AuthError('Das Turnier ist schon vorbei.');
  t.state = 'abgesagt';
  refundAll(t, 'abgesagt');
  settleMarket(`turniersieger:${t.id}`, null);
  for (const m of t.rounds.flat()) if (m.code && m.state !== 'fertig') getMatch(t.game, m.code)?.walkover();
  for (const id of [...t.players, ...t.watchers]) notify.emitTo(id, 'turnier', { id: t.id, text: `Das Turnier „${t.name}" wurde abgesagt.` });
  changed();
}

/** Sofort losen (statt auf die Startzeit zu warten). */
export function startTurnierNow(id: unknown, now = Date.now()) {
  const t = find(id);
  if (t.state !== 'geplant') throw new AuthError('Das Turnier läuft schon oder ist vorbei.');
  t.start = now;
  begin(t, now);
  changed();
}

function refundAll(t: Turnier, why: string) {
  for (const [id, n] of Object.entries(t.paid)) {
    const a = byId(id);
    if (a && n) addKorken(a, n, `Startgeld zurück (${t.name} ${why})`);
  }
  t.paid = {};
}

// ---------------------------------------------------------------- Spieler
/** Spielt das Konto gerade in einem laufenden Turnier? */
export const imTurnier = (id: string) => list().some((t) => t.state === "laeuft" && t.players.includes(id));

export function joinTurnier(a: Account, id: unknown) {
  const t = find(id);
  if (t.state !== 'geplant') throw new AuthError('Anmelden geht nur vor dem Start.');
  if (t.players.includes(a.id)) return;
  if (t.players.length >= t.max) throw new AuthError('Das Turnier ist voll – du kannst dich zum Zuschauen eintragen.');
  if (t.fee) takeKorken(a, t.fee, `Startgeld ${t.name}`);
  t.paid[a.id] = t.fee;
  t.players.push(a.id);
  t.watchers = t.watchers.filter((x) => x !== a.id);
  changed();
}

export function leaveTurnier(a: Account, id: unknown) {
  const t = find(id);
  if (t.watchers.includes(a.id)) { t.watchers = t.watchers.filter((x) => x !== a.id); return changed(); }
  if (!t.players.includes(a.id)) return;
  if (t.state !== 'geplant') throw new AuthError('Das Turnier läuft schon – abmelden geht nicht mehr.');
  t.players = t.players.filter((x) => x !== a.id);
  const n = t.paid[a.id] ?? 0;
  delete t.paid[a.id];
  if (n) addKorken(a, n, `Startgeld zurück (${t.name})`);
  changed();
}

export function watchTurnier(a: Account, id: unknown) {
  const t = find(id);
  if (!active(t)) throw new AuthError('Das Turnier ist schon vorbei.');
  if (t.players.includes(a.id) || t.watchers.includes(a.id)) return;
  if (t.watchers.length >= 500) throw new AuthError('Genug Zuschauer.');
  t.watchers.push(a.id);
  changed();
}

// ---------------------------------------------------------------- Ablauf
function shuffle<T>(xs: T[]) {
  for (let i = xs.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [xs[i], xs[j]] = [xs[j], xs[i]]; }
  return xs;
}

/** Startzeit erreicht: losen oder (zu wenige) absagen. */
function begin(t: Turnier, now: number) {
  if (t.players.length < 2) {
    t.state = 'abgesagt';
    refundAll(t, 'zu wenige Anmeldungen');
    for (const id of [...t.players, ...t.watchers]) notify.emitTo(id, 'turnier', { id: t.id, text: `„${t.name}" fällt aus – zu wenige Anmeldungen. Startgeld ist zurück.` });
    return;
  }
  let size = 2;
  while (size < t.players.length) size *= 2;
  const seeds = shuffle([...t.players]);
  const byes = size - seeds.length;
  t.rounds = [];
  for (let r = 0, n = size / 2; n >= 1; r++, n /= 2) {
    t.rounds.push(Array.from({ length: n }, (_, i): TurnierMatch => ({ r, i, a: null, b: null, winner: null, code: null, state: 'wartet', deadline: null })));
  }
  // Erst die Freilose, dann Paare
  let k = 0;
  for (let i = 0; i < size / 2; i++) {
    const m = t.rounds[0][i];
    if (i < byes) m.a = pl(seeds[k++]);
    else { m.a = pl(seeds[k++]); m.b = pl(seeds[k++]); }
  }
  t.state = 'laeuft';
  // Wettbüro: Wer gewinnt das ganze Turnier? (Teilnehmer wetten nicht)
  openMarket(`turniersieger:${t.id}`, { kind: 'turnier', title: `🏆 ${t.name}: Wer gewinnt das Turnier?`, sub: `${TURNIER_GAME_NAME[t.game]} · ${t.players.length} Spieler · K.-o.`, openMs: WETTE.turnierMs },
    t.players.map((id) => ({ id, label: nameOf(id) })), t.players, now);
  for (const id of [...t.players, ...t.watchers]) notify.emitTo(id, 'turnier', { id: t.id, text: `🏆 „${t.name}" geht los!` });
  for (const m of t.rounds[0]) {
    if (!m.b) decide(t, m, m.a!.id, 'Freilos', now);
    else ready(t, m, now);
  }
}

/** Beide Gegner stehen fest: Tisch aufmachen und Bescheid sagen. */
function ready(t: Turnier, m: TurnierMatch, now: number) {
  if (m.state !== 'wartet' || !m.a || !m.b) return;
  const round = roundName(t, m.r);
  const table = makeMatch(t.game, `${t.name} · ${round}`, [m.a.id, m.b.id],
    (winner) => decide(t, m, winner ?? coin(m), winner ? undefined : 'Abbruch – das Los entscheidet', Date.now()),
    () => { m.state = 'laeuft'; m.deadline = null; changed(); });
  m.code = table.code;
  m.state = 'bereit';
  m.deadline = now + TURNIER_NOSHOW_MS;
  for (const [me, vs] of [[m.a, m.b], [m.b, m.a]] as const) {
    notify.emitTo(me.id, 'turnier', { id: t.id, match: table.code, game: t.game, text: `🏆 ${round}: Dein Spiel gegen ${vs.name} ist bereit!` });
  }
}

const coin = (m: TurnierMatch) => (Math.random() < 0.5 ? m.a!.id : m.b!.id);

export function roundName(t: { rounds: unknown[][] }, r: number) {
  const left = t.rounds.length - r;
  return left === 1 ? 'Finale' : left === 2 ? 'Halbfinale' : left === 3 ? 'Viertelfinale' : `Runde ${r + 1}`;
}

/** Ein Spiel ist entschieden: Sieger eine Runde weiter, oder Turnier vorbei. */
function decide(t: Turnier, m: TurnierMatch, winner: string, note: string | undefined, now: number) {
  if (m.state === 'fertig' || t.state !== 'laeuft') return;
  m.winner = winner;
  m.state = 'fertig';
  m.deadline = null;
  if (note) m.note = note;
  const last = m.r === t.rounds.length - 1;
  if (last) finishTurnier(t);
  else {
    const next = t.rounds[m.r + 1][Math.floor(m.i / 2)];
    if (m.i % 2 === 0) next.a = pl(winner); else next.b = pl(winner);
    ready(t, next, now);
  }
  changed();
}

function finishTurnier(t: Turnier) {
  t.state = 'fertig';
  const final = t.rounds[t.rounds.length - 1][0];
  settleMarket(`turniersieger:${t.id}`, final.winner);
  // Wer nicht erschienen ist, bekommt keinen Preis (sein Anteil geht an den Sieger)
  const loserOf = (m: TurnierMatch) => (m.a && m.b && !m.note?.startsWith('kampflos') ? (m.winner === m.a.id ? m.b.id : m.a.id) : null);
  const places: string[][] = [[final.winner!]];
  const second = loserOf(final);
  if (second) places.push([second]);
  if (t.rounds.length >= 2) {
    const thirds = t.rounds[t.rounds.length - 2].map(loserOf).filter((x): x is string => !!x);
    if (thirds.length) places.push(thirds);
  }
  // Preise: Anteile, die keiner bekommen kann, gehen an den Sieger
  const total = pot(t);
  const shares = TURNIER_SPLITS[t.split];
  const prizes = places.map((_, i) => Math.floor(total * (shares[i] ?? 0)));
  prizes[0] += total - prizes.reduce((s, n) => s + n, 0);
  t.result = [];
  places.forEach((ids, i) => {
    const each = Math.floor(prizes[i] / ids.length);
    for (const id of ids) {
      t.result.push({ place: i + 1, id, name: nameOf(id), prize: each });
      const a = byId(id);
      if (a && each) addKorken(a, each, `🏆 ${t.name}: Platz ${i + 1}`);
    }
  });
  for (const id of [...t.players, ...t.watchers]) notify.emitTo(id, 'turnier', { id: t.id, text: `🏆 ${nameOf(final.winner!)} gewinnt „${t.name}"!` });
}

/** Regelmäßig aufrufen: Startzeit, Nicht-Erscheinen, verschwundene Tische. */
export function sweepTurniere(now = Date.now()) {
  let any = false;
  for (const t of list()) {
    if (t.state === 'geplant' && now >= t.start) { begin(t, now); any = true; continue; }
    if (t.state !== 'laeuft') continue;
    for (const m of t.rounds.flat()) {
      if (m.state === 'bereit' && m.deadline && now >= m.deadline) {
        const table = getMatch(t.game, m.code);
        const here = table ? table.present() : [];
        const w = here.length === 1 ? here[0] : coin(m);
        table?.walkover();
        decide(t, m, w, here.length === 1 ? 'kampflos (Gegner nicht erschienen)' : 'keiner erschienen – das Los entscheidet', now);
        any = true;
      } else if (m.state === 'bereit' && m.code && !getMatch(t.game, m.code)) {
        // Tisch weg (z. B. Server-Neustart), gespielt wurde noch nicht: neu aufmachen
        m.state = 'wartet';
        m.code = null;
        ready(t, m, now);
        any = true;
      } else if (m.state === 'laeuft' && m.code && !getMatch(t.game, m.code)) {
        decide(t, m, coin(m), 'Tisch weg – das Los entscheidet', now);
        any = true;
      }
    }
  }
  if (any) changed();
  return any;
}

// ---------------------------------------------------------------- Ansichten
function myMatchOf(t: Turnier, id: string | null): TurnierView['myMatch'] {
  if (!id || t.state !== 'laeuft') return null;
  const m = t.rounds.flat().find((x) => (x.state === 'bereit' || x.state === 'laeuft') && (x.a?.id === id || x.b?.id === id));
  if (!m || !m.code) return null;
  return { code: m.code, game: t.game, vs: (m.a?.id === id ? m.b : m.a)?.name ?? '?', deadline: m.deadline };
}

export function turnierView(t: Turnier, a: Account | null): TurnierView {
  const id = a?.id ?? null;
  return {
    id: t.id, name: t.name, game: t.game, start: t.start, max: t.max, fee: t.fee, bonus: t.bonus, split: t.split, text: t.text, state: t.state,
    players: t.players.map((p) => { const acc = byId(p); return { id: p, name: acc?.name ?? '?', avatar: avatarUrl(acc) }; }),
    watchers: t.watchers.length,
    pot: pot(t),
    rounds: t.rounds,
    result: t.result.map(({ place, name, prize }) => ({ place, name, prize })),
    me: id && t.players.includes(id) ? 'spieler' : id && t.watchers.includes(id) ? 'zuschauer' : null,
    myMatch: myMatchOf(t, id),
  };
}

/** Alle laufenden/geplanten, dann die letzten fertigen. */
export function turniereView(a: Account | null) {
  const act = list().filter(active).sort((x, y) => (x.state === 'laeuft' ? 0 : 1) - (y.state === 'laeuft' ? 0 : 1) || x.start - y.start);
  const old = list().filter((x) => !active(x)).slice(0, 5);
  return { list: [...act, ...old].map((t) => turnierView(t, a)), games: TURNIER_GAME_NAME };
}

/** Für die Leiste oben: das laufende oder nächste Turnier. */
export function turnierTicker(a: Account | null): TickerView['turnier'] {
  const t = list().filter(active).sort((x, y) => (x.state === 'laeuft' ? 0 : 1) - (y.state === 'laeuft' ? 0 : 1) || x.start - y.start)[0];
  if (!t) return null;
  const id = a?.id ?? null;
  const me = id && t.players.includes(id) ? 'spieler' : id && t.watchers.includes(id) ? 'zuschauer' : null;
  return { id: t.id, name: t.name, game: t.game, start: t.start, state: t.state, count: t.players.length, max: t.max, fee: t.fee, me, myMatch: !!myMatchOf(t, id) };
}

/** Für Tests. */
export function resetTurniere() { store.data.list = []; }
