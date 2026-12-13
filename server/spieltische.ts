// Spieltische für Mäxchen, Dart, Billard, Kegeln und Wer bin ich?: allein gegen Bots oder mit Freunden und Leuten vom Stammtisch.
// Würfel, Dartwürfe und Billardstöße werden hier auf dem Server ausgerechnet. Wer dran ist und nichts tut, für den spielt
// nach Ablauf der Zeit der Server (wie ein Bot). Einsatz: jeder zahlt ihn beim Start in den Topf, der Sieger
// bekommt den Topf. Gegen Bots legt die Bank die Einsätze der Bots dazu.
import {
  BotSkill, DART_CAP_DAY, DART_TEMPOS, type DartTempo, DART_R, DART_START, DartMode, DartThrow, MAEX_LIVES, MAEX_VALUES, TABLE_STAKES, TableGame, TableInfo, TablePlayer, TableView,
  UHR_TARGETS, WerAnswer, dartScore, dartTarget, fmtKorken, maexName, maexRank, maexValue,
} from '../shared/korken';
import { Account, AuthError, addKorken, avatarUrl, byId, saveAccounts, today } from './accounts';
import { rng, stake as takeStake } from './casino';
import { bountyOn, gameEncounter } from './klau';
import { dropMarket, openMarket, settleMarket } from './wetten';
import { happyFactor } from './happyhour';
import { WER_MAX_LEN, WER_Q_LEN, correctFigur, guessIn, randomFigur, sameFigur } from '../shared/werbinich';
import { BillardState, applyShot, botShot, canPlace, cueSpot, rack, simulate } from '../shared/billard';
import { KEGEL_RUNDEN, KEGEL_WUERFE, MAX_ANGLE, POWER_GOOD, START_X, botWurf, kegelPunkte, kegelText, simulate as kegelSim } from '../shared/kegeln';
import { spruch, type SpruchArt } from './sprueche';
import { BOT_TONS, type BotTon } from '../shared/types';

/** Bescheid an die Browser eines Kontos (setzt index.ts). */
let emit: (accountId: string, ev: string, payload: unknown) => void = () => {};
export function setTableEmit(fn: typeof emit) { emit = fn; }
/** Zeitgeber (für Tests austauschbar). */
export let schedule = (fn: () => void, ms: number): { cancel(): void } => { const t = setTimeout(fn, ms); return { cancel: () => clearTimeout(t) }; };
export function setSchedule(fn: typeof schedule) { schedule = fn; }

const TURN_MS = { maexchen: 30_000, dart: 45_000, billard: 45_000, werbinich: 90_000, kegeln: 40_000 };
/** Wer bin ich?: Zeit zum Ausdenken, zum Antworten und für die Abstimmung „Zählt das?“. */
const WER_PICK_MS = 120_000, WER_ANSWER_MS = 40_000, WER_VOTE_MS = 25_000;
const OFFLINE_MS = 6_000;
const BOT_MS = () => 900 + rng(900);
const MAX_PLAYERS = { maexchen: 6, dart: 4, billard: 2, werbinich: 8, kegeln: 4 };
export const GAME_NAME: Record<TableGame, string> = { maexchen: 'Mäxchen', dart: 'Dart', billard: 'Billard', werbinich: 'Wer bin ich?', kegeln: 'Kegeln' };
export const GAME_ICON: Record<TableGame, string> = { maexchen: '🎲', dart: '🎯', billard: '🎱', werbinich: '🤔', kegeln: '🎳' };
const BOT_NAMES = ['Hotte', 'Uschi', 'Günni', 'Moni', 'Ede', 'Rita', 'Kalle', 'Hanne'];
const SCATTER = { human: 0.035, leicht: 0.16, mittel: 0.1, schwer: 0.065 } as const;
/** Bonus-Korken bei Dart-Siegen (zusätzlich zum Topf, mit Tageslimit). */
const DART_WIN = { leicht: 10, mittel: 20, schwer: 35, online: 15 } as const;

interface P extends TablePlayer { skill?: BotSkill; paid: boolean; out: boolean }

const tables = new Map<string, Table>();
/** An welchem Tisch ein Konto sitzt. */
const seatOf = new Map<string, string>();
/** Zuschauer: Konto → Tisch-Code. */
const watchOf = new Map<string, string>();

function newCode(): string {
  const letters = 'ABCDEFGHJKLMNPQRSTUVWXYZ';
  for (;;) {
    let c = '';
    for (let i = 0; i < 5; i++) c += letters[rng(letters.length)];
    if (!tables.has(c)) return c;
  }
}
const gauss = () => {
  let u = 0, v = 0;
  while (!u) u = (rng(1_000_000) + 1) / 1_000_001;
  v = rng(1_000_000) / 1_000_000;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
};

export class Table {
  code = newCode();
  phase: TableView['phase'] = 'lobby';
  players: P[] = [];
  pot = 0;
  turn = 0;
  deadline: number | null = null;
  winner: string | null = null;
  log: string[] = [];
  private timer: { cancel(): void } | null = null;
  // Mäxchen
  said: { value: number; by: string } | null = null;
  step: 'roll' | 'announce' | 'decide' = 'roll';
  dice: [number, number] | null = null;
  reveal: TableView['reveal'] = null;
  // Dart
  throws: DartThrow[] = [];
  turnStart = 0;
  lastTurn: TableView['lastTurn'] = null;
  // Billard
  bill: BillardState | null = null;
  bShot: TableView['bShot'] = null;
  bLast: string | null = null;
  bSeq = 0;
  /** Wann gestoßen wurde: nur gleich danach gehen die Einzelbilder mit (spart Daten bei jedem weiteren Update). */
  bShotAt = 0;
  // Kegeln
  kShot: TableView['kShot'] = null;
  kRunde = 1;
  kSeq = 0;
  kShotAt = 0;
  // Wer bin ich?
  wStep: NonNullable<TableView['wStep']> = 'pick';
  wChar = new Map<string, string>();
  wQ: { by: string; text: string; guess: boolean; answers: Record<string, WerAnswer> } | null = null;
  wLast: TableView['wLast'] = null;
  wNotes = new Map<string, { q: string; a: WerAnswer | 'falsch' }[]>();
  wDone: string[] = [];
  /** Für Turniere: wer an diesen Tisch darf, und wer Bescheid bekommt, wenn er fertig ist. */
  tourney: { name: string; allowed: string[]; done: (winner: string | null) => void; started: () => void; fired?: boolean } | null = null;
  /** In der Liste der offenen Tische sichtbar. */
  isPublic = true;
  /** Letzte Änderung – zum Aufräumen alter Tische. */
  touched = Date.now();
  watchers = new Set<string>();
  /** Wie die Bots reden (nett, frech, derb) und was zuletzt einer gesagt hat. */
  ton: BotTon = 'frech';
  /** Dart: Schwierigkeit (Tempo), beim Erstellen festgelegt – während des Spiels nicht änderbar. */
  tempo: DartTempo = 'mittel';
  talk: TableView['talk'] = null;
  get betKey() { return `table:${this.code}`; }

  constructor(public game: TableGame, public host: string, public stake: number, public solo: boolean, public mode: DartMode = '301') {
    tables.set(this.code, this);
  }

  // ---------------------------------------------------------------- Leute
  add(a: Account): void {
    // Turniertisch: nur die beiden Gegner setzen sich, alle anderen schauen zu
    if (this.tourney && !this.tourney.allowed.includes(a.id)) return this.watch(a);
    if (this.phase !== 'lobby') throw new AuthError('Das Spiel läuft schon.');
    if (this.players.length >= MAX_PLAYERS[this.game]) throw new AuthError('Der Tisch ist voll.');
    if (this.players.some((p) => p.id === a.id)) return;
    const other = seatOf.get(a.id);
    if (other && other !== this.code) tables.get(other)?.leave(a.id);
    const w = watchOf.get(a.id);
    if (w) tables.get(w)?.unwatch(a.id);
    this.players.push({ id: a.id, name: a.name, avatar: avatarUrl(a), bot: false, connected: true, paid: false, out: false });
    seatOf.set(a.id, this.code);
    this.say(`${a.name} setzt sich dazu.`);
    if (this.tourney && this.players.length === 2) {
      this.say('Beide sind da – das Turnierspiel beginnt!');
      try { this.start(this.host); } catch (e) { this.say(String((e as Error).message)); }
      return;
    }
    this.push();
  }
  addBot(skill: BotSkill = 'mittel') {
    if (this.game === 'werbinich') throw new AuthError('Wer bin ich? geht nur mit echten Leuten.');
    if (this.phase !== 'lobby') throw new AuthError('Das Spiel läuft schon.');
    if (this.players.length >= MAX_PLAYERS[this.game]) throw new AuthError('Der Tisch ist voll.');
    const used = new Set(this.players.map((p) => p.name));
    const name = BOT_NAMES.find((n) => !used.has(`🤖 ${n}`)) ?? 'Bot';
    this.players.push({ id: `bot-${this.code}-${this.players.length}`, name: `🤖 ${name}`, avatar: null, bot: true, connected: true, skill, paid: false, out: false });
    this.push();
  }
  /** Bot wieder vom Tisch nehmen (nur in der Lobby, nur der Gastgeber). */
  removeBot(by: string, id: string) {
    if (by !== this.host) throw new AuthError('Nur wer den Tisch aufgemacht hat, schickt Bots weg.');
    if (this.phase !== 'lobby') throw new AuthError('Das Spiel läuft schon.');
    const p = this.players.find((x) => x.id === id && x.bot);
    if (!p) throw new AuthError('Diesen Bot gibt es nicht.');
    this.players = this.players.filter((x) => x !== p);
    this.say(`${p.name} geht wieder.`);
    this.push();
  }
  /** Zuschauen (nur laufende oder beendete Online-Tische). */
  watch(a: Account): void {
    if (this.solo) throw new AuthError('Diesen Tisch gibt es nicht (mehr).');
    if (this.players.some((p) => p.id === a.id)) return this.push();
    if (this.phase === 'lobby' && (!this.tourney || this.tourney.allowed.includes(a.id))) return this.add(a);
    const seat = seatOf.get(a.id);
    if (seat) tables.get(seat)?.leave(a.id);
    const w = watchOf.get(a.id);
    if (w && w !== this.code) tables.get(w)?.unwatch(a.id);
    this.watchers.add(a.id);
    watchOf.set(a.id, this.code);
    this.push();
  }
  unwatch(id: string) {
    if (!this.watchers.delete(id)) return;
    if (watchOf.get(id) === this.code) watchOf.delete(id);
    emit(id, 'st:gone', { code: this.code });
    this.push();
  }
  setPublic(by: string, on: boolean) {
    if (by !== this.host) throw new AuthError('Nur wer den Tisch aufgemacht hat, stellt das ein.');
    this.isPublic = on;
    this.push();
  }
  leave(id: string) {
    const p = this.players.find((x) => x.id === id);
    if (!p) return;
    seatOf.delete(id);
    if (this.phase === 'lobby') {
      this.players = this.players.filter((x) => x !== p);
      emit(id, 'st:gone', { code: this.code });
      if (!this.players.some((x) => !x.bot) && !this.tourney) return this.close();
      if (this.host === id) this.host = this.players.find((x) => !x.bot)!.id;
      this.say(`${p.name} ist gegangen.`);
      return this.push();
    }
    // Im Spiel: wer geht, gibt auf (der Einsatz bleibt im Topf)
    p.connected = false;
    emit(id, 'st:gone', { code: this.code });
    if (this.phase === 'play' && !p.out) {
      this.say(`${p.name} gibt auf.`);
      this.knockOut(p);
    }
    if (!this.players.some((x) => !x.bot && seatOf.get(x.id) === this.code) && (!this.tourney || this.phase === 'over')) this.close();
  }
  setConnected(id: string, on: boolean) {
    const p = this.players.find((x) => x.id === id);
    if (!p || p.connected === on) return;
    p.connected = on;
    if (this.phase === 'play' && this.current() === p && !on && (this.game !== 'werbinich' || this.wStep === 'ask')) this.arm(OFFLINE_MS);
    this.push();
  }
  /** Turnier Bescheid geben (genau einmal). */
  private tourneyDone(winner: string | null) {
    const t = this.tourney;
    if (!t || t.fired) return;
    t.fired = true;
    try { t.done(winner); } catch (e) { console.error(e); }
  }
  /** Turnier: Spiel ohne Partie entscheiden (Gegner nicht erschienen). */
  walkover() {
    if (this.tourney) this.tourney.fired = true;
    this.close();
  }
  close() {
    // Bricht ein Turnierspiel ohne Ergebnis ab, entscheidet das Turnier selbst
    if (this.tourney && !this.tourney.fired) this.tourneyDone(this.phase === 'over' ? this.winner : null);
    this.timer?.cancel();
    dropMarket(this.betKey);
    for (const id of this.watchers) if (watchOf.get(id) === this.code) { watchOf.delete(id); emit(id, 'st:gone', { code: this.code }); }
    this.watchers.clear();
    for (const p of this.players) if (!p.bot && seatOf.get(p.id) === this.code) { seatOf.delete(p.id); emit(p.id, 'st:gone', { code: this.code }); }
    tables.delete(this.code);
  }
  /** Ein Bot gibt seinen Senf dazu: als Sprechblase und im Verlauf. target = der Mensch, den es trifft. */
  banter(art: SpruchArt, target: P | null, from: P | null = null, chance = 0.5) {
    const bots = this.players.filter((p) => p.bot && p !== target);
    if (!bots.length) return;
    if (Math.random() > Math.min(0.95, this.ton === 'derb' ? chance * 1.4 : chance)) return;
    const bot = from?.bot ? from : bots[Math.floor(Math.random() * bots.length)];
    const human = target && !target.bot ? target : null;
    const text = spruch(this.ton, art, human?.name ?? null);
    if (!text) return;
    this.talk = { n: (this.talk?.n ?? 0) + 1, by: bot.id, text, at: Date.now() };
    this.say(`💬 ${bot.name}: ${text}`);
  }
  say(s: string) {
    this.log.push(s);
    if (this.log.length > 30) this.log.shift();
  }
  private alive = () => this.players.filter((p) => !p.out);
  current = () => this.players[this.turn] ?? null;

  // ---------------------------------------------------------------- Start und Ende
  start(by: string) {
    if (by !== this.host) throw new AuthError('Nur wer den Tisch aufgemacht hat, startet.');
    if (this.phase !== 'lobby') throw new AuthError('Das Spiel läuft schon.');
    const min = this.game === 'dart' && this.mode === 'uhr' ? 1 : 2;
    if (this.players.length < min) throw new AuthError(`Dafür braucht ihr mindestens ${min} am Tisch.`);
    // Einsätze: Menschen zahlen, für Bots legt die Bank dazu
    if (this.stake) {
      const humans = this.players.filter((p) => !p.bot).map((p) => ({ p, a: byId(p.id) }));
      const broke = humans.find((h) => !h.a || h.a.korken < this.stake);
      if (broke) throw new AuthError(`${broke.p.name} hat nicht genug Korken für den Einsatz (${fmtKorken(this.stake)}).`);
      for (const h of humans) { takeStake(h.a!, this.stake, `Einsatz ${GAME_NAME[this.game]}`); h.p.paid = true; }
      this.pot = this.stake * this.players.length;
    }
    this.phase = 'play';
    if (this.tourney) this.tourney.started();
    for (const p of this.players) {
      p.out = false;
      if (this.game === 'maexchen') p.lives = MAEX_LIVES;
      else if (this.game === 'kegeln') p.kegel = [];
      else if (this.game === 'billard' || this.game === 'werbinich') { /* nichts */ }
      else { p.rest = this.mode === '301' ? DART_START : 0; p.darts = 0; }
    }
    if (!this.solo) {
      // Wettbüro: wer gewinnt?
      openMarket(this.betKey, {
        kind: this.tourney ? 'turnier' : 'spiel',
        title: this.tourney ? `🏆 ${this.tourney.name}` : `${GAME_ICON[this.game]} ${GAME_NAME[this.game]} · Tisch ${this.code}`,
        sub: `${this.tourney ? `${GAME_ICON[this.game]} ${GAME_NAME[this.game]} · ` : ''}${this.players.map((p) => p.name).join(' gegen ')}`,
        watch: { code: this.code, game: this.game },
      }, this.players.map((p) => ({ id: p.id, label: p.name })), this.players.filter((p) => !p.bot).map((p) => p.id));
    }
    this.turn = rng(this.players.length);
    if (this.game === 'dart') this.turn = 0;
    if (this.game === 'werbinich') {
      this.wStep = 'pick'; this.wChar.clear(); this.wQ = null; this.wLast = null; this.wNotes.clear(); this.wDone = [];
      this.say('Los geht\'s! Jeder denkt sich eine Figur für seinen Nachbarn aus – echt oder erfunden, tot oder lebendig.');
      this.timer?.cancel();
      this.deadline = Date.now() + WER_PICK_MS;
      this.timer = schedule(() => this.auto(), WER_PICK_MS);
      return this.push();
    }
    if (this.game === 'billard') {
      this.bill = { balls: rack(rng), groups: null, inHand: true, kitchen: true, broken: false };
      this.bShot = null;
      this.bLast = null;
      this.say(`Los geht's – 8-Ball! ${this.current()!.name} stößt an.`);
      return this.billardTurn(0);
    }
    if (this.game === 'kegeln') {
      this.kRunde = 1;
      this.kShot = null;
      this.say(`Los geht's – in die Vollen! ${KEGEL_RUNDEN} Runden à ${KEGEL_WUERFE} Kugeln. ${this.current()!.name} schiebt zuerst.`);
      return this.kegelTurn(0);
    }
    this.say(this.game === 'maexchen' ? `Los geht's! ${this.current()!.name} würfelt zuerst.` : `Los geht's – ${this.mode === '301' ? '301' : 'Rund um die Uhr'}. ${this.current()!.name} wirft zuerst.`);
    this.beginTurn();
  }

  private knockOut(p: P) {
    if (this.game === 'werbinich') return this.werLeft(p);
    p.out = true;
    if (this.game === 'maexchen') p.lives = 0;
    const left = this.alive();
    if (left.length <= 1 || (this.game === 'dart' && !left.some((x) => !x.bot))) return this.finish(left.length === 1 ? left[0] : null);
    if (this.game === 'kegeln') { if (this.current() === p) return this.kegelNext(0); return this.push(); }
    if (this.current() === p) { this.nextTurn(); this.beginTurn(); }
    this.push();
  }

  private finish(w: P | null) {
    this.phase = 'over';
    this.timer?.cancel();
    this.deadline = null;
    this.winner = w?.id ?? null;
    if (w && !w.bot) {
      const a = byId(w.id);
      if (a) {
        if (this.pot) addKorken(a, this.pot, `${GAME_NAME[this.game]}: Topf gewonnen`);
        if (this.game === 'dart') this.dartBonus(a);
      }
      this.say(`🏆 ${w.name} gewinnt${this.pot ? ` den Topf (${fmtKorken(this.pot)})` : ''}!`);
    } else if (w) this.say(`🏆 ${w.name} gewinnt${this.pot ? ' – der Topf geht an die Bank' : ''}.`);
    else this.say('Spiel vorbei.');
    if (w?.bot) this.banter('win', this.players.find((x) => !x.bot) ?? null, w, 0.9);
    else if (w) this.banter('lose', w, null, 0.8);
    settleMarket(this.betKey, w?.id ?? null);
    if (!this.solo) gameEncounter(this.players.filter((p) => !p.bot).map((p) => p.id));
    this.push();
    this.tourneyDone(w?.id ?? null);
  }

  /** Dart-Bonus mit Tageslimit: Rund um die Uhr nach Pfeilen, 301 nach Gegnern. */
  private dartBonus(a: Account) {
    const p = this.players.find((x) => x.id === a.id)!;
    const bots = this.players.filter((x) => x.bot);
    let n = 0;
    if (this.mode === 'uhr' && this.players.length === 1) n = Math.max(5, Math.min(50, 90 - (p.darts ?? 99)));
    else if (bots.length && bots.length === this.players.length - 1) n = Math.max(...bots.map((b) => DART_WIN[b.skill ?? 'mittel']));
    else n = DART_WIN.online;
    const eco = today(a);
    n = Math.max(0, Math.min(n, DART_CAP_DAY - eco.dart));
    eco.dart += n;
    saveAccounts();
    const f = happyFactor();
    if (n) addKorken(a, n * f, `Dart-Bonus${f > 1 ? ' · Happy Hour ×2' : ''}`);
    else this.say('(Dart-Bonus für heute ausgeschöpft.)');
  }

  // ---------------------------------------------------------------- Züge
  private nextTurn() {
    const n = this.players.length;
    for (let i = 1; i <= n; i++) {
      const j = (this.turn + i) % n;
      if (!this.players[j].out) { this.turn = j; return; }
    }
  }
  private beginTurn() {
    if (this.phase !== 'play') return;
    const p = this.current()!;
    if (this.game === 'dart') { this.throws = []; this.turnStart = p.rest ?? 0; }
    this.arm(p.bot ? BOT_MS() : p.connected ? TURN_MS[this.game] : OFFLINE_MS);
    this.push();
  }
  /** Zeitgeber für den laufenden Zug: Bots ziehen, sonst spielt der Server nach Ablauf für den Spieler. */
  private arm(ms: number) {
    this.timer?.cancel();
    const p = this.current();
    this.deadline = p && !p.bot ? Date.now() + ms : null;
    this.timer = schedule(() => this.auto(), ms);
  }
  private auto() {
    if (this.phase !== 'play') return;
    const p = this.current()!;
    try {
      if (this.game === 'maexchen') this.maexAuto(p);
      else if (this.game === 'billard') this.billardAuto(p);
      else if (this.game === 'werbinich') this.werAuto(p);
      else if (this.game === 'kegeln') this.kegelAuto(p);
      else this.dartAuto(p);
    } catch (e) { console.error(e); }
  }

  /** Aktion eines Spielers. */
  act(id: string, d: Record<string, unknown>) {
    if (this.phase !== 'play') throw new AuthError('Das Spiel läuft gerade nicht.');
    // Wer bin ich?: ausdenken und antworten dürfen alle, nicht nur wer dran ist
    if (this.game === 'werbinich') return this.werAct(id, d);
    const p = this.current();
    if (!p || p.id !== id) throw new AuthError('Du bist nicht dran.');
    if (this.game === 'maexchen') {
      if (d.type === 'roll') return this.roll(p);
      if (d.type === 'announce') return this.announce(p, Number(d.value));
      if (d.type === 'decide') return this.decide(p, d.reveal === true);
    } else if (this.game === 'billard') {
      if (d.type === 'shoot') return this.billardShot(p, Number(d.angle), Number(d.power), d.x, d.y);
    } else if (this.game === 'kegeln') {
      if (d.type === 'bowl') return this.kegelWurf(p, Number(d.x), Number(d.angle), Number(d.power), SCATTER.human);
    } else if (d.type === 'throw') return this.dartThrow(p, Number(d.x), Number(d.y), SCATTER.human);
    throw new AuthError('Unbekannter Zug.');
  }

  // ---------------------------------------------------------------- Mäxchen
  private roll(p: P) {
    if (this.step !== 'roll') throw new AuthError('Jetzt wird nicht gewürfelt.');
    const a = 1 + rng(6), b = 1 + rng(6);
    this.dice = [a, b];
    this.step = 'announce';
    this.reveal = null;
    this.arm(p.bot ? BOT_MS() : p.connected ? TURN_MS.maexchen : OFFLINE_MS);
    this.push();
  }
  private announce(p: P, value: number) {
    if (this.step !== 'announce' || !this.dice) throw new AuthError('Erst würfeln.');
    if (!MAEX_VALUES.includes(value)) throw new AuthError('Diesen Wert gibt es nicht.');
    if (this.said && maexRank(value) <= maexRank(this.said.value)) throw new AuthError(`Du musst mehr als ${maexName(this.said.value)} ansagen.`);
    this.said = { value, by: p.id };
    this.say(`🎲 ${p.name} sagt ${maexName(value)} an.`);
    this.nextTurn();
    this.step = 'decide';
    this.beginTurn();
  }
  private decide(p: P, reveal: boolean) {
    if (this.step !== 'decide' || !this.said || !this.dice) throw new AuthError('Gerade gibt es nichts zu entscheiden.');
    const said = this.said;
    const teller = this.players.find((x) => x.id === said.by)!;
    if (!reveal && said.value === 21) {
      // Mäxchen glauben heißt: einen Deckel abgeben, ohne aufzudecken
      this.say(`👍 ${p.name} glaubt das Mäxchen und gibt einen Deckel ab.`);
      return this.lose(p, 1, null);
    }
    if (!reveal) {
      this.say(`👍 ${p.name} glaubt die Ansage (${maexName(said.value)}) und würfelt selbst.`);
      this.step = 'roll';
      this.dice = null;
      return this.roll(p);
    }
    const actual = maexValue(this.dice[0], this.dice[1]);
    const truth = maexRank(actual) >= maexRank(said.value);
    const loser = truth ? p : teller;
    const lost = truth && said.value === 21 ? 2 : 1;
    const shown = maexName(actual);
    this.say(truth
      ? `🔍 ${p.name} deckt auf: ${actual === said.value ? `wirklich ${shown}` : `sogar ${shown} (angesagt: ${maexName(said.value)})`} – ${teller.name} hat nicht gelogen. ${p.name} verliert ${lost === 2 ? 'zwei Deckel' : 'einen Deckel'}.`
      : `🔍 ${p.name} deckt auf: nur ${shown} statt ${maexName(said.value)} – ${teller.name} hat geblufft und verliert einen Deckel.`);
    this.reveal = { dice: this.dice, said: said.value, by: teller.id, loser: loser.id, lost };
    this.lose(loser, lost, this.reveal);
  }
  private lose(p: P, n: number, reveal: TableView['reveal']) {
    p.lives = Math.max(0, (p.lives ?? 0) - n);
    if (!p.bot) this.banter('deckel', p, null, 0.6);
    this.said = null;
    this.dice = null;
    this.step = 'roll';
    this.reveal = reveal;
    if (!p.lives) { this.say(`❌ ${p.name} hat keine Deckel mehr und ist raus.`); p.out = true; }
    else this.say(`${p.name} hat noch ${p.lives === 1 ? 'einen Deckel' : `${p.lives} Deckel`}.`);
    const left = this.alive();
    if (left.length <= 1) return this.finish(left[0] ?? null);
    // Wer verloren hat, fängt die neue Runde an (wenn noch dabei)
    this.turn = this.players.indexOf(p);
    if (p.out) this.nextTurn();
    this.beginTurn();
  }
  /** Wie wahrscheinlich ein Wurf mindestens so gut ist wie die Ansage. */
  private static chance(value: number) {
    let n = 0;
    for (let a = 1; a <= 6; a++) for (let b = 1; b <= 6; b++) if (maexRank(maexValue(a, b)) >= maexRank(value)) n++;
    return n / 36;
  }
  private maexAuto(p: P) {
    const skill = p.skill ?? 'mittel';
    if (this.step === 'roll') return this.roll(p);
    if (this.step === 'announce') {
      const actual = maexValue(this.dice![0], this.dice![1]);
      const min = this.said ? maexRank(this.said.value) : 0;
      if (maexRank(actual) > min) {
        // Mit gutem Wurf: meist ehrlich, gute Bots legen manchmal etwas drauf
        const i = MAEX_VALUES.indexOf(actual);
        const up = skill === 'schwer' && rng(4) === 0 ? Math.min(MAEX_VALUES.length - 1, i + 1) : i;
        return this.announce(p, MAEX_VALUES[up]);
      }
      // Bluffen: knapp über der letzten Ansage
      const next = MAEX_VALUES.find((v) => maexRank(v) > min)!;
      return this.announce(p, next);
    }
    const c = Table.chance(this.said!.value);
    const limit = skill === 'leicht' ? 0.25 + rng(40) / 100 : skill === 'schwer' ? 0.42 : 0.35;
    return this.decide(p, c < limit);
  }

  // ---------------------------------------------------------------- Billard
  /** Nächster Stoß: Zeit läuft erst, wenn die Kugeln des letzten Stoßes im Browser ausgerollt sind. */
  private billardTurn(animMs: number) {
    const p = this.current()!;
    this.arm((p.bot ? BOT_MS() + 500 : p.connected ? TURN_MS.billard : OFFLINE_MS) + animMs);
    this.push();
  }
  private billardShot(p: P, angle: number, power: number, x: unknown, y: unknown) {
    const st = this.bill;
    if (!st) throw new AuthError('Das Spiel läuft gerade nicht.');
    if (!Number.isFinite(angle) || !Number.isFinite(power) || power < 0 || power > 1) throw new AuthError('Ungültiger Stoß.');
    if (st.inHand && x !== undefined && y !== undefined) {
      const px = Number(x), py = Number(y);
      if (!canPlace(st.balls, px, py, st.kitchen)) throw new AuthError(st.kitchen ? 'Beim Anstoß liegt die Weiße links von der Linie – und nicht auf einer Kugel.' : 'Da kann die Weiße nicht liegen.');
      st.balls[0] = { x: px, y: py };
    }
    if (!st.balls[0] || (st.inHand && !canPlace(st.balls, st.balls[0].x, st.balls[0].y, st.kitchen))) st.balls[0] = cueSpot(st.balls);
    const other = this.players.find((x) => x !== p)!;
    const before = st.balls.map((b) => (b ? { ...b } : null));
    const sim = simulate(st.balls, angle, power);
    const o = applyShot(st, before, sim, p.id, other.id);
    this.bShot = { seq: ++this.bSeq, by: p.id, frames: sim.frames, dt: sim.dt };
    this.bShotAt = Date.now();
    this.bLast = `${p.name} ${o.text}`;
    this.say(`🎱 ${this.bLast}`);
    if (!p.bot && o.foul && o.over === null) this.banter('foul', p, null, 0.6);
    else if (p.bot && o.again && o.over === null) this.banter('gut', other, p, 0.3);
    const animMs = Math.round(sim.frames.length * sim.dt * 1000) + 400;
    if (o.over !== null) return this.finish(o.over ? p : other);
    if (!o.again) this.nextTurn();
    this.billardTurn(animMs);
  }
  private billardAuto(p: P) {
    const st = this.bill!;
    const skill = p.bot ? p.skill ?? 'mittel' : 'leicht';
    const s = botShot(st.balls, st.groups?.[p.id] ?? null, st.inHand, st.kitchen, st.broken, skill);
    this.billardShot(p, s.angle, Math.max(0, Math.min(1, s.power)), s.place?.x, s.place?.y);
  }

  // ---------------------------------------------------------------- Kegeln
  /** Nächste Kugel: Zeit läuft erst, wenn die Kegel des letzten Wurfs im Browser liegen. */
  private kegelTurn(animMs: number) {
    const p = this.current()!;
    this.arm((p.bot ? BOT_MS() + 400 : p.connected ? TURN_MS.kegeln : OFFLINE_MS) + animMs);
    this.push();
  }
  /** Wie viele Kugeln ein Spieler bis zum Ende der laufenden Runde hat. */
  private kegelSoll = () => this.kRunde * KEGEL_WUERFE;
  private kegelWurf(p: P, x: number, angle: number, power: number, sigma: number) {
    if (![x, angle, power].every(Number.isFinite) || power < 0 || power > 1) throw new AuthError('Ungültiger Wurf.');
    x = Math.max(-START_X, Math.min(START_X, x));
    angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, angle));
    // Zu fest geschoben eiert die Kugel
    const over = Math.max(0, power - POWER_GOOD[1]) / (1 - POWER_GOOD[1]);
    const sim = kegelSim(x, angle + gauss() * sigma * 0.1 * (1 + 2.5 * over), power);
    const pts = kegelPunkte(sim.holz, sim.kranz);
    (p.kegel ??= []).push(pts);
    this.kShot = { seq: ++this.kSeq, by: p.id, frames: sim.frames, dt: sim.dt, fall: sim.fall, dir: sim.dir, gutter: sim.gutter, holz: sim.holz, kranz: sim.kranz };
    this.kShotAt = Date.now();
    const sum = p.kegel.reduce((a, b) => a + b, 0);
    this.say(`🎳 ${p.name}: ${kegelText(sim.holz, sim.kranz)}${sim.kranz ? ' (12 Punkte)' : ''} · zusammen ${sum}`);
    if (!p.bot && sim.holz <= 2) this.banter('mies', p, null, 0.5);
    else if (p.bot && sim.holz === 9) this.banter('gut', this.players.find((y) => !y.bot) ?? null, p, 0.6);
    const animMs = Math.round(sim.frames.length * sim.dt * 1000) + 300;
    this.kegelNext(animMs);
  }
  /** Weiter: dieselbe Person (noch Kugeln in der Runde), der Nächste, die nächste Runde – oder das Ende. */
  private kegelNext(animMs: number) {
    const left = this.alive();
    if (!left.length) return this.finish(null);
    const cur = this.current();
    if (cur && !cur.out && (cur.kegel?.length ?? 0) < this.kegelSoll()) return this.kegelTurn(animMs);
    const n = this.players.length;
    for (let i = 1; i <= n; i++) {
      const j = (this.turn + i) % n, q = this.players[j];
      if (!q.out && (q.kegel?.length ?? 0) < this.kegelSoll()) { this.turn = j; return this.kegelTurn(animMs); }
    }
    // Runde vorbei
    if (this.kRunde >= KEGEL_RUNDEN) {
      const sum = (q: P) => (q.kegel ?? []).reduce((a, b) => a + b, 0);
      const best = Math.max(...left.map(sum));
      const top = left.filter((q) => sum(q) === best);
      if (top.length === 1) return this.finish(top[0]);
      // Gleichstand: Stechen mit einer weiteren Runde, die anderen sind fertig
      for (const q of left) if (!top.includes(q)) q.out = true;
      this.say(`⚖️ Gleichstand mit ${best} – Stechen: ${top.map((q) => q.name).join(' gegen ')}!`);
    } else this.say(`Runde ${this.kRunde + 1} von ${KEGEL_RUNDEN}.`);
    this.kRunde++;
    this.turn = this.players.findIndex((q) => !q.out);
    this.kegelTurn(animMs);
  }
  private kegelAuto(p: P) {
    // Abwesende Menschen schieben wie ein schwacher Bot
    const w = botWurf(p.bot ? p.skill ?? 'mittel' : 'leicht');
    this.kegelWurf(p, w.x, w.angle, w.power, 0);
  }

  // ---------------------------------------------------------------- Wer bin ich?
  /** Für wen denkt sich dieser Spieler eine Figur aus? (Der Nächste in der Runde.) */
  private werTarget(id: string) {
    const i = this.players.findIndex((p) => p.id === id);
    const n = this.players.length;
    for (let k = 1; k < n; k++) { const t = this.players[(i + k) % n]; if (t.connected || this.wChar.has(t.id)) return t; }
    return null;
  }
  private werAct(id: string, d: Record<string, unknown>) {
    const me = this.players.find((p) => p.id === id);
    if (!me) throw new AuthError('Du spielst hier nicht mit.');
    if (d.type === 'pick') {
      if (this.wStep !== 'pick') throw new AuthError('Die Figuren stehen schon fest.');
      const t = this.werTarget(id);
      if (!t) throw new AuthError('Für wen denn?');
      const raw = String(d.name ?? '').replace(/\s+/g, ' ').trim();
      if (raw.length < 2 || raw.length > WER_MAX_LEN) throw new AuthError(`Die Figur braucht 2 bis ${WER_MAX_LEN} Zeichen.`);
      const name = d.exact === true ? raw : correctFigur(raw).name;
      this.wChar.set(t.id, name);
      if (this.players.every((p) => this.wChar.has(p.id) || !p.connected)) return this.werBegin();
      return this.push();
    }
    if (d.type === 'answer') {
      if ((this.wStep !== 'answer' && this.wStep !== 'vote') || !this.wQ) throw new AuthError('Gerade gibt es nichts zu beantworten.');
      if (this.wQ.by === id) throw new AuthError('Deine eigene Frage beantworten die anderen.');
      const a = d.answer === 'ja' || d.answer === 'nein' ? d.answer : 'egal';
      this.wQ.answers[id] = a;
      const need = this.players.filter((p) => p.id !== this.wQ!.by && p.connected && !p.bot);
      if (need.every((p) => this.wQ!.answers[p.id])) return this.werResolve();
      return this.push();
    }
    const p = this.current();
    if (!p || p.id !== id) throw new AuthError('Du bist nicht dran.');
    if (this.wStep !== 'ask') throw new AuthError('Warte, bis die anderen geantwortet haben.');
    const mine = this.wChar.get(p.id) ?? '';
    if (d.type === 'giveup') {
      this.wLast = { by: p.id, text: 'gibt auf', result: 'aufgegeben' };
      this.say(`🏳️ ${p.name} gibt auf – es war: ${mine}.`);
      p.out = true;
      return this.werNext(false);
    }
    const text = String(d.text ?? '').replace(/\s+/g, ' ').trim();
    if (!text) throw new AuthError('Erst etwas fragen.');
    if (text.length > WER_Q_LEN) throw new AuthError(`Höchstens ${WER_Q_LEN} Zeichen.`);
    if (d.type === 'ask') {
      // „Bin ich Einstein?“ ist Raten – stimmt es, ist es geschafft; sonst antworten die anderen ganz normal
      const g = guessIn(text);
      if (g && sameFigur(g, mine)) return this.werRight(p, text);
      this.wQ = { by: p.id, text, guess: false, answers: {} };
      this.wStep = 'answer';
      this.say(`❓ ${p.name}: ${text}`);
      this.werArm(WER_ANSWER_MS);
      return this.push();
    }
    if (d.type === 'guess') {
      if (sameFigur(text, mine)) return this.werRight(p, text);
      // Nicht erkannt: die anderen stimmen ab, ob es trotzdem zählt (Spitzname, andere Schreibweise)
      this.wQ = { by: p.id, text, guess: true, answers: {} };
      this.wStep = 'vote';
      this.say(`🤔 ${p.name} rät: ${text}`);
      this.werArm(WER_VOTE_MS);
      return this.push();
    }
    throw new AuthError('Unbekannter Zug.');
  }
  private werArm(ms: number) {
    this.timer?.cancel();
    this.deadline = Date.now() + ms;
    this.timer = schedule(() => this.auto(), ms);
  }
  /** Alle Figuren stehen: wer anfängt, fragt. */
  private werBegin() {
    for (const p of this.players) if (!this.wChar.has(p.id)) this.wChar.set(p.id, randomFigur(rng));
    this.wStep = 'ask';
    this.turn = rng(this.players.length);
    if (this.players[this.turn].out) this.nextTurn();
    this.say(`Alle Figuren stehen! ${this.current()!.name} fängt an zu fragen.`);
    this.beginTurn();
  }
  private werRight(p: P, text: string) {
    const mine = this.wChar.get(p.id) ?? '';
    this.wDone.push(p.id);
    p.out = true;
    this.wLast = { by: p.id, text, result: 'richtig' };
    this.wQ = null;
    this.say(`🎉 ${p.name} hat es erraten: ${mine}!${this.wDone.length === 1 ? ' Erster!' : ''}`);
    this.werNext(false);
  }
  /** Antworten auszählen (Frage) bzw. Abstimmung „Zählt das?“. */
  private werResolve() {
    const q = this.wQ;
    if (!q) return;
    const p = this.players.find((x) => x.id === q.by)!;
    const n = { ja: 0, nein: 0, egal: 0 };
    for (const a of Object.values(q.answers)) n[a]++;
    const res: WerAnswer = n.ja > n.nein ? 'ja' : n.nein > n.ja ? 'nein' : 'egal';
    this.wQ = null;
    if (q.guess) {
      if (res === 'ja') return this.werRight(p, q.text);
      this.wLast = { by: p.id, text: q.text, result: 'falsch' };
      this.werNote(p.id, `Bin ich ${q.text}?`, 'falsch');
      this.say(`❌ ${p.name} ist nicht ${q.text}.`);
      return this.werNext(false);
    }
    this.wLast = { by: p.id, text: q.text, result: res };
    this.werNote(p.id, q.text, res);
    this.say(`${res === 'ja' ? '✅ Ja' : res === 'nein' ? '❌ Nein' : '🤷 Weiß nicht'} (${n.ja}× Ja, ${n.nein}× Nein${n.egal ? `, ${n.egal}× weiß nicht` : ''})${res === 'ja' ? ` – ${p.name} darf weiterfragen.` : ''}`);
    this.werNext(res === 'ja');
  }
  private werNote(id: string, q: string, a: WerAnswer | 'falsch') {
    const xs = this.wNotes.get(id) ?? [];
    xs.push({ q, a });
    if (xs.length > 40) xs.shift();
    this.wNotes.set(id, xs);
  }
  /** Nächster Zug (oder derselbe Spieler nach einem „Ja“) – oder Spielende, wenn nur noch einer rät. */
  private werNext(again: boolean) {
    this.wStep = 'ask';
    this.wQ = null;
    const left = this.alive();
    if (left.length <= 1 || !left.some((x) => x.connected)) return this.werEnd();
    if (!again || this.current()?.out) this.nextTurn();
    this.beginTurn();
  }
  private werEnd() {
    for (const p of this.alive()) this.say(`🙈 ${p.name} war: ${this.wChar.get(p.id) ?? '?'}`);
    const w = this.players.find((x) => x.id === this.wDone[0]) ?? null;
    this.finish(w);
  }
  /** Zeit abgelaufen. */
  private werAuto(p: P) {
    if (this.wStep === 'pick') return this.werBegin();
    if (this.wStep === 'answer' || this.wStep === 'vote') return this.werResolve();
    this.say(`⏱ ${p.name} lässt die Runde aus.`);
    this.werNext(false);
  }
  /** Jemand geht mitten im Spiel. */
  private werLeft(p: P) {
    if (!this.wDone.includes(p.id)) p.out = true;
    if (this.wStep === 'pick') {
      if (this.players.filter((x) => x.connected).length < 2) return this.werEnd();
      if (this.players.every((x) => this.wChar.has(x.id) || !x.connected)) return this.werBegin();
      return this.push();
    }
    if (this.wQ && (this.wQ.by === p.id)) { this.wQ = null; this.wStep = 'ask'; }
    if ((this.wStep === 'answer' || this.wStep === 'vote') && this.wQ) {
      const need = this.players.filter((x) => x.id !== this.wQ!.by && x.connected && !x.bot);
      if (need.every((x) => this.wQ!.answers[x.id])) return this.werResolve();
      return this.push();
    }
    const left = this.alive();
    if (left.length <= 1 || !left.some((x) => x.connected)) return this.werEnd();
    if (this.current() === p) { this.nextTurn(); this.beginTurn(); return; }
    this.push();
  }
  private werView(forId: string): Partial<TableView> {
    const playing = this.players.some((p) => p.id === forId);
    const over = this.phase === 'over';
    const wChars: Record<string, string | null> = {};
    for (const p of this.players) {
      const known = !playing || over || p.id !== forId || this.wDone.includes(p.id) || p.out;
      wChars[p.id] = known ? this.wChar.get(p.id) ?? null : null;
    }
    const target = this.wStep === 'pick' && playing ? this.werTarget(forId) : null;
    return {
      wStep: this.wStep, wChars,
      wPickFor: target?.id ?? null,
      wPicked: this.players.filter((p) => this.wChar.has(p.id)).map((p) => p.id),
      wQ: this.wQ, wLast: this.wLast, wNotes: this.wNotes.get(forId) ?? [], wDone: this.wDone,
    };
  }

  private dartThrow(p: P, ax: number, ay: number, sigma: number) {
    if (!Number.isFinite(ax) || !Number.isFinite(ay)) throw new AuthError('Ungültiger Wurf.');
    const lim = DART_R.board;
    ax = Math.max(-lim, Math.min(lim, ax));
    ay = Math.max(-lim, Math.min(lim, ay));
    const x = ax + gauss() * sigma, y = ay + gauss() * sigma;
    const hit = dartScore(x, y);
    const t: DartThrow = { x, y, hit, by: p.id };
    this.throws.push(t);
    p.darts = (p.darts ?? 0) + 1;
    let endTurn = this.throws.length >= 3, bust = false, won = false;
    if (this.mode === '301') {
      const rest = (p.rest ?? DART_START) - hit.score;
      if (rest < 0) { bust = true; endTurn = true; p.rest = this.turnStart; this.say(`${p.name}: überworfen!`); }
      else { p.rest = rest; if (rest === 0) { won = true; endTurn = true; } }
    } else {
      const target = UHR_TARGETS[p.rest ?? 0];
      if (hit.seg === target) { p.rest = (p.rest ?? 0) + 1; if (p.rest >= UHR_TARGETS.length) { won = true; endTurn = true; } }
      if (this.players.length === 1 && (p.darts ?? 0) >= 99 && !won) { this.say('99 Pfeile – Feierabend.'); this.lastTurn = { by: p.id, throws: this.throws, bust: false }; return this.finish(null); }
    }
    if (won) {
      this.lastTurn = { by: p.id, throws: this.throws, bust: false };
      this.say(this.mode === '301' ? `🎯 ${p.name} macht die 301 aus!` : `🎯 ${p.name} ist einmal rund – in ${p.darts} Pfeilen!`);
      return this.finish(p);
    }
    if (endTurn) {
      const sum = this.throws.reduce((s, x) => s + x.hit.score, 0);
      if (!bust && this.mode === '301') this.say(`${p.name}: ${this.throws.map((x) => x.hit.label).join(', ')} = ${sum}${sum === 180 ? ' – ONE HUNDRED AND EIGHTY!' : ''}`);
      if (!p.bot && bust) this.banter('bust', p, null, 0.7);
      else if (!p.bot && this.mode === '301' && sum < 30) this.banter('mies', p, null, 0.6);
      else if (p.bot && sum >= 60) this.banter('gut', this.players.find((x) => !x.bot) ?? null, p, 0.6);
      this.lastTurn = { by: p.id, throws: this.throws, bust };
      this.nextTurn();
      return this.beginTurn();
    }
    this.arm(p.bot ? BOT_MS() : p.connected ? TURN_MS.dart : OFFLINE_MS);
    this.push();
  }
  /** Wohin ein Bot (oder der Server für einen abwesenden Spieler) zielt. */
  private botAim(p: P): { x: number; y: number } {
    if (this.mode === 'uhr') { const t = UHR_TARGETS[p.rest ?? 0]; return dartTarget(t, 1); }
    const rest = p.rest ?? DART_START;
    if (rest > 60) return dartTarget(20, 3);
    if (rest === 50) return { x: 0, y: 0 };
    if (rest <= 20) return dartTarget(rest, 1);
    if (rest <= 40 && rest % 2 === 0) return dartTarget(rest / 2, 2);
    if (rest % 3 === 0 && rest / 3 <= 20) return dartTarget(rest / 3, 3);
    return dartTarget(rest - 20 <= 20 ? rest - 20 : 20, 1);
  }
  private dartAuto(p: P) {
    const aim = this.botAim(p);
    // Abwesende Menschen werfen schlecht (wie ein leichter Bot)
    this.dartThrow(p, aim.x, aim.y, p.bot ? SCATTER[p.skill ?? 'mittel'] : SCATTER.leicht);
  }

  // ---------------------------------------------------------------- Ansicht
  view(forId: string): TableView {
    const me = this.current();
    return {
      code: this.code, game: this.game, mode: this.game === 'dart' ? this.mode : undefined, host: this.host, stake: this.stake, pot: this.pot,
      watchers: this.watchers.size, watching: this.watchers.has(forId),
      tourney: this.tourney?.name ?? null,
      phase: this.phase, solo: this.solo, isPublic: this.isPublic, max: MAX_PLAYERS[this.game], turn: this.phase === 'play' ? me?.id ?? null : null, deadline: this.deadline, winner: this.winner,
      log: this.log.slice(-12), talk: this.talk, ...(this.game === 'dart' || this.game === 'kegeln' ? { dTempo: this.tempo } : {}),
      players: this.players.map(({ id, name, avatar, bot, connected, lives, rest, darts, kegel }) => ({ id, name, avatar, bot, connected, lives, rest, darts, kegel, wanted: bot ? 0 : bountyOn(id) })),
      ...(this.game === 'maexchen'
        ? { said: this.said, step: this.step, myDice: me?.id === forId && this.step === 'announce' ? this.dice : null, reveal: this.reveal }
        : this.game === 'werbinich'
            ? this.werView(forId)
          : this.game === 'kegeln'
            ? { kShot: this.kShot && Date.now() - this.kShotAt > 2000 ? { ...this.kShot, frames: [] } : this.kShot, kRunde: this.kRunde }
          : this.game === 'billard'
            ? { bBalls: this.bill?.balls ?? undefined, bGroups: this.bill?.groups ?? null, bInHand: this.bill?.inHand ?? false, bKitchen: this.bill?.kitchen ?? false, bBroken: this.bill?.broken ?? false, bShot: this.bShot && Date.now() - this.bShotAt > 2000 ? { ...this.bShot, frames: [] } : this.bShot, bLast: this.bLast }
            : { throws: this.throws, lastTurn: this.lastTurn }),
    };
  }
  push() {
    this.touched = Date.now();
    for (const p of this.players) if (!p.bot && seatOf.get(p.id) === this.code) emit(p.id, 'st', this.view(p.id));
    for (const id of this.watchers) emit(id, 'st', this.view(id));
  }
}

// ---------------------------------------------------------------- Von außen
export const tableOf = (accountId: string): Table | null => tables.get(seatOf.get(accountId) ?? '') ?? null;
export const watchedBy = (accountId: string): Table | null => tables.get(watchOf.get(accountId) ?? '') ?? null;
export const tableByCode = (code: string): Table | null => tables.get(String(code ?? '').trim().toUpperCase()) ?? null;

/** Öffentliche Tische eines Spiels: offene (Lobby, noch Platz) zum Mitspielen, laufende zum Zuschauen. */
export function openTables(game: TableGame): TableInfo[] {
  const out: TableInfo[] = [];
  for (const t of tables.values()) {
    if (t.game !== game || t.solo || !t.isPublic || t.phase === 'over' || (t.phase === 'lobby' && t.players.length >= MAX_PLAYERS[t.game])) continue;
    const host = t.players.find((p) => p.id === t.host);
    out.push({ running: t.phase === 'play' || undefined, code: t.code, game: t.game, mode: t.game === 'dart' ? t.mode : undefined, host: host?.name ?? '?', hostAvatar: host?.avatar ?? null, players: t.players.length, bots: t.players.filter((p) => p.bot).length, max: MAX_PLAYERS[t.game], stake: t.stake });
  }
  // Offene zuerst
  return out.sort((a, b) => Number(!!a.running) - Number(!!b.running)).slice(0, 30);
}

/** Tisch für ein Turnierspiel: privat, ohne Einsatz; startet von selbst, sobald beide sitzen. */
export function createTourneyTable(game: TableGame, name: string, allowed: [string, string], done: (winner: string | null) => void, started: () => void): Table {
  const t = new Table(game, allowed[0], 0, false, '301');
  t.isPublic = false;
  t.tourney = { name, allowed: [...allowed], done, started };
  t.say(`🏆 ${name}: Turnierspiel. Sobald beide da sind, geht es los.`);
  return t;
}

export function createTable(a: Account, d: Record<string, unknown>): Table {
  const game: TableGame = d.game === 'dart' ? 'dart' : d.game === 'billard' ? 'billard' : d.game === 'werbinich' ? 'werbinich' : d.game === 'kegeln' ? 'kegeln' : 'maexchen';
  if (game === 'werbinich' && d.solo === true) throw new AuthError('Wer bin ich? geht nur mit echten Leuten.');
  // Wer bin ich? ist ein Spaßspiel ohne Einsatz (wer würde sonst ehrlich antworten?)
  const stake = game === 'werbinich' ? 0 : Number(d.stake ?? 0);
  if (!TABLE_STAKES.includes(stake)) throw new AuthError('Ungültiger Einsatz.');
  const solo = d.solo === true;
  const isPublic = d.public !== false;
  const mode: DartMode = d.mode === 'uhr' ? 'uhr' : '301';
  const skill: BotSkill = d.skill === 'leicht' || d.skill === 'schwer' ? d.skill : 'mittel';
  const ton = BOT_TONS.includes(d.ton as BotTon) ? (d.ton as BotTon) : 'frech';
  const tempo: DartTempo = DART_TEMPOS.includes(d.tempo as DartTempo) ? (d.tempo as DartTempo) : 'mittel';
  tableOf(a.id)?.leave(a.id);
  const t = new Table(game, a.id, game === 'dart' && mode === 'uhr' && solo ? 0 : stake, solo, mode);
  t.isPublic = !solo && isPublic;
  t.ton = ton;
  t.tempo = tempo;
  t.add(a);
  if (solo) {
    const bots = game === 'maexchen' ? Math.max(1, Math.min(5, Number(d.bots) || 2)) : game === 'kegeln' ? Math.max(1, Math.min(3, Number(d.bots) || 1)) : game === 'dart' && mode === 'uhr' ? 0 : 1;
    for (let i = 0; i < bots; i++) t.addBot(skill);
    try { t.start(a.id); } catch (e) { t.close(); throw e; }
  }
  return t;
}

/** Alle Tische eines Kontos über Verbindungswechsel informieren. */
export function connectedChange(accountId: string, on: boolean) {
  tableOf(accountId)?.setConnected(accountId, on);
}
/** Für Tests: alle Tische weg. */
/** Speicher sparen: beendete Tische nach 10 Minuten, verwaiste (keiner mehr verbunden) nach 15 Minuten wegräumen. */
export function sweepTables(now = Date.now()) {
  for (const t of [...tables.values()]) {
    const idle = now - t.touched;
    const nobody = !t.players.some((p) => !p.bot && p.connected);
    if ((t.phase === 'over' && idle > 10 * 60_000) || (nobody && idle > 15 * 60_000) || idle > 3 * 3600_000) t.close();
  }
}
export function resetTables() { for (const t of [...tables.values()]) t.close(); }
