import { randomUUID } from 'node:crypto';
import { cornerOf, corkPoints, defaultCorkPos, inCornerZone, onRedField, roundScore, validCornerPos, zoneHit } from '../shared/geometry';
import { FLIP_FULL, chaosPhysics, rollFlip, simulate } from '../shared/physics';
import {
  CHAOS_IDS, CHAOS_INFO, Chaos, H, RoomInfo, SLOWMO_RATE, SeatStats, THEME_LABEL, W, emptySeatStats,
  Announcement, BOT_LEVELS, BotLevel, MAX_SPEED, CHAT_MAX_LEN, CHOKE_SIP, ChatMsg, Cork, DEFAULT_SETTINGS, DRINK_TIMEOUT_MS, BOTTLE_ML, PROOF_MAX, ProofMsg, REAL_DRINK_TIMEOUT_MS, VOTE_MS, VoteView, FAIL_LOG, GameState, Hand, MATE,
  MAX_BONUS_PER_ROUND, MAX_SIP, MINIGAMES, MINIGAME_TITLE, MiniGameId, OMER_MS, OmerWindow, Phase, RoomSettings, RoundResult,
  REACTIONS, SEATS, SIP_FAILS, Seat, ShotAnimation, SipFail, TEAMS, TEAM_LABEL, Team, Turn, cleanSettings, orderFrom, promilleWobble, sipShare, otherTeam, seatTeam,
} from '../shared/types';
import { botOmer, botSip, botSipFor, chooseShot, thinkTime } from './ai';
import { Look, BREWS } from '../shared/looks';
import { AuthError, avatarUrl, byId, dekoOf, lookOf, recordGame } from './accounts';
import { rewardLeberschuss } from './shop';
import { creditGame, tischLabelOf } from './stammtische';
import { bountyOn, gameEncounter } from './klau';
import { dropMarket, openMarket, settleMarket } from './wetten';
import { spruch, type SpruchArt } from './sprueche';

export interface ServerPlayer {
  token: string;
  id: string;
  name: string;
  seat: Seat | null;
  connected: boolean;
  /** Aktuelle Verbindung (alte Verbindungen dürfen den Spieler nicht mehr offline setzen). */
  socketId: string;
  offlineSince: number;
  /** Stärke, falls es ein Bot ist. */
  bot: BotLevel | null;
  /** Konto des Spielers (Bots und Tests haben keins). */
  accountId?: string | null;
  look?: Look;
  /** Offline: ein Ersatz-Bot spielt für ihn, bis er zurück ist. */
  standIn?: boolean;
  /** 1 gegen 1: Diese Ecke gehört zum Spieler mit dieser id. */
  twinOf?: string | null;
}

type Emit = (event: string, payload: unknown) => void;

const zero = (): Record<Team, number> => ({ rot: 0, blau: 0 });
const fullBeer = (): Record<Seat, number> => ({ rot1: 1, rot2: 1, blau1: 1, blau2: 1 });
const noSips = (): Record<Seat, number> => ({ rot1: 0, rot2: 0, blau1: 0, blau2: 0 });
const teamSeats = (t: Team) => SEATS.filter((s) => seatTeam(s) === t);
const L = (t: Team) => TEAM_LABEL[t];
const sips = (n: number) => `${n} ${n === 1 ? 'Schluck' : 'Schlücke'}`;
const pointsText = (n: number) => `${n} ${n === 1 ? 'Punkt' : 'Punkte'}`;
const BOT_NAMES = ['Bernd', 'Biene', 'Bruno', 'Berta', 'Bodo', 'Bella'];

export class GameError extends Error {}

/** Nach so vielen ms ohne Verbindung verfällt der Zug eines Spielers. */
export const OFFLINE_SKIP_MS = 30_000;
/** So lange hat ein Team Zeit festzulegen, wer seine Schlücke trinkt. Danach gilt der Vorschlag. */
export const PLAN_MS = 30_000;
/** Nach so vielen ms ohne Verbindung spielt ein Ersatz-Bot weiter. */
export const STANDIN_MS = 20_000;

/** Tempo: Pausen, damit man in Ruhe zuschauen kann. Die Tests setzen sie auf 0. */
export const TIMING = {
  /** Nach dem letzten Schuss: so lange bleibt das Feld stehen, bevor die Runde ausgewertet wird. */
  roundEndPause: 2_500,
  /** Nach dem Trinken bis zur nächsten Runde. */
  nextRoundPause: 5_000,
  /** Bots: Hand verstecken / raten / Starter wählen. */
  botSmallTalk: 2_400,
};

export interface RoomOptions {
  /** Solo-Spiel gegen Bots (zählt nicht für die Rangliste). */
  solo?: boolean;
  /** Bots ohne Denkpausen (für Tests). */
  fastBots?: boolean;
}

export class Room {
  players: ServerPlayer[] = [];
  hostId = '';
  solo: boolean;
  settings: RoomSettings = { ...DEFAULT_SETTINGS };
  phase: Phase = 'lobby';
  round = 0;
  order: Seat[] = [];
  hand: GameState['hand'] = null;
  private hiddenHand: Hand | null = null;
  starterChooserTeam: Team | null = null;
  corks: Cork[] = [];
  turn: Turn | null = null;
  private turnIndex = 0;
  private bonusCount = 0;
  penalty = zero();
  roundLeberknaller = zero();
  omerUsed: Record<Team, boolean> = { rot: false, blau: false };
  omer: OmerWindow | null = null;
  owed = zero();
  beer = fullBeer();
  lastRound: RoundResult | null = null;
  drinkGame: MiniGameId | null = null;
  drinkGames: MiniGameId[] = [];
  drinkDeadline: number | null = null;
  /** Wer wie viele der offenen Schlücke trinkt. Solange ein Team noch wählt: der Vorschlag. */
  drinkPlan = noSips();
  /** Teams, die gerade festlegen, wer trinkt. */
  planOpen: Team[] = [];
  planDeadline: number | null = null;
  winner: Team | null = null;
  log: string[] = [];
  private announcements: Announcement[] = [];
  private annId = 0;
  /** Wer in Runde 1 anfängt; danach beginnt jede Runde der Nächste aus der Reihenfolge von Runde 1 (schräg gegenüber, Kollege, …). */
  firstStarter: Seat | null = null;
  chat: ChatMsg[] = [];
  rematchVotes: string[] = [];
  private lastReact = new Map<string, number>();
  private chatId = 0;
  private lastChat = new Map<string, number>();
  lastActivity = Date.now();
  lastHumanSeen = Date.now();
  private timers: NodeJS.Timeout[] = [];
  private botTimer: NodeJS.Timeout | null = null;
  /** Frühester Zeitpunkt für den nächsten Schluck eines Bots im Team. */
  private nextBotSip: Record<Team, number> = zero();
  private animUntil = 0;
  private disposed = false;
  private fastBots: boolean;
  /** Punkte pro Spieler in diesem Spiel (für Statistik). */
  private gameStats: Partial<Record<Seat, SeatStats>> = {};
  /** Zufall für Flip-Korken (für Tests austauschbar). */
  rand: () => number = Math.random;
  /** Sonderregel der laufenden Runde (Chaos-Runden). */
  chaos: Chaos | null = null;
  /**
   * Turnierspiel (1 gegen 1): Nur die beiden Gegner bekommen Plätze (allowed[0] Rot, allowed[1] Blau), das Spiel
   * startet von selbst, sobald beide da sind. done() bekommt das Konto des Siegers (null = abgebrochen).
   */
  tourney: { name: string; allowed: [string, string]; done: (winner: string | null) => void; started: () => void; fired?: boolean } | null = null;
  /** Leberknaller, die gerade zählen: Korken auf dem roten Feld eines Teams (für das Wegschnippen). */
  private liveLk: { corkId: string; team: Team; pen: number; by: Seat; own: boolean }[] = [];

  /** Info für die Liste der offenen Lobbys. */
  info(): RoomInfo {
    const host = this.players.find((p) => p.id === this.hostId);
    return { code: this.code, host: host?.name ?? '?', hostAvatar: avatarUrl(byId(host?.accountId ?? '')), players: this.players.filter((p) => !p.twinOf && (p.connected || p.bot)).length,
      seats: this.players.filter((p) => p.seat).length, mode: this.settings.mode, chaos: this.settings.chaos };
  }

  constructor(public code: string, private emit: Emit, opts: RoomOptions = {}) {
    this.solo = !!opts.solo;
    this.fastBots = !!opts.fastBots;
  }

  // ---------- Spieler ----------
  join(name: string, token: string | undefined, socketId = '', accountId: string | null = null): ServerPlayer {
    this.lastActivity = Date.now();
    const acc = accountId ? byId(accountId) : null;
    const withProfile = (p: ServerPlayer) => {
      if (acc) { p.accountId = acc.id; p.look = lookOf(acc); }
      this.syncTwins(p);
      return p;
    };
    // Wieder da: gleiches Konto (auch von einem anderen Gerät) oder gleicher Raum-Schlüssel
    const existing = this.players.find((p) => !p.bot && !p.twinOf && ((acc && p.accountId === acc.id) || (token && p.token === token)));
    if (existing) {
      existing.connected = true;
      existing.socketId = socketId;
      if (name) existing.name = name;
      if (existing.standIn) {
        this.addLog(`${existing.name} ist zurück und spielt wieder selbst.`);
        this.announce(`👋 ${existing.name} ist zurück`, 'neutral', 'Der Ersatz-Bot macht Pause');
      }
      existing.standIn = false;
      this.syncTwins(existing);
      const back = withProfile(existing);
      this.tourneySeat(back);
      return back;
    }
    const p: ServerPlayer = { token: token || randomUUID(), id: randomUUID().slice(0, 8), name, seat: null, connected: true, socketId, offlineSince: 0, bot: null };
    this.players.push(p);
    if (!this.hostId || !this.players.some((x) => x.id === this.hostId)) this.hostId = p.id;
    this.addLog(`${name} ist beigetreten.`);
    const np = withProfile(p);
    this.tourneySeat(np);
    return np;
  }

  /** Turnier: Gegner auf ihren festen Platz setzen; sind beide da, geht es gleich los. */
  private tourneySeat(p: ServerPlayer) {
    const t = this.tourney;
    if (!t || this.phase !== 'lobby' || !p.accountId) return;
    const i = t.allowed.indexOf(p.accountId);
    if (i < 0) return; // Zuschauer
    if (!p.seat) this.takeSeat(p, i === 0 ? 'rot1' : 'blau1', true);
    const seated = t.allowed.every((id) => this.players.some((x) => x.accountId === id && x.seat && !x.twinOf));
    if (!seated) { this.addLog(`🏆 ${t.name}: Warte auf den Gegner …`); return; }
    this.announce('🏆 TURNIERSPIEL', 'gold', 'Gleich geht es los', true);
    this.later(2500, () => {
      if (this.phase !== 'lobby' || this.disposed) return;
      try { this.begin(); t.started(); } catch (e) { console.error('Turnierstart', e); }
    });
  }

  /** Turnier: Ergebnis melden (nur einmal). */
  private tourneyDone(winner: string | null) {
    const t = this.tourney;
    if (!t || t.fired) return;
    t.fired = true;
    t.done(winner);
  }
  /** Turnier: Raum ohne Ergebnis schließen (Nicht-Erscheinen, Absage). */
  walkover() { if (this.tourney) this.tourney.fired = true; }

  addBot(seat: Seat, level: BotLevel): ServerPlayer {
    if (this.bySeat(seat)) throw new GameError('Der Platz ist schon besetzt.');
    const used = new Set(this.players.map((p) => p.name));
    const base = BOT_NAMES.find((n) => !used.has(`${n} 🤖`)) ?? `Bot ${this.players.length}`;
    const pick = () => BREWS[Math.floor(Math.random() * BREWS.length)];
    const p: ServerPlayer = { token: randomUUID(), id: randomUUID().slice(0, 8), name: `${base} 🤖`, seat, connected: true, socketId: '', offlineSince: 0, bot: level,
      look: { cork: pick(), bottle: pick(), title: null } };
    this.players.push(p);
    if (this.settings.mode === '1v1') this.addTwin(p);
    return p;
  }

  /** Lobby: der Host setzt einen Bot auf einen freien Platz (ohne Angabe: den ersten freien; im 1 gegen 1 ein freies Team). */
  addLobbyBot(p: ServerPlayer, seat: Seat | null, level: BotLevel) {
    if (this.tourney) throw new GameError('Im Turnier spielen keine Bots.');
    if (p.id !== this.hostId) throw new GameError('Nur der Host holt Bots dazu.');
    if (this.phase !== 'lobby') throw new GameError('Bots kommen nur in der Lobby dazu.');
    const free = (s: Seat) => !this.bySeat(s) && (this.settings.mode !== '1v1' || !this.bySeat(MATE[s]));
    const s = seat && free(seat) ? seat : SEATS.find(free);
    if (!s) throw new GameError(this.settings.mode === '1v1' ? 'Beide Teams sind schon besetzt.' : 'Alle vier Ecken sind schon besetzt.');
    const b = this.addBot(s, BOT_LEVELS.includes(level) ? level : 'mittel');
    this.addLog(`🤖 ${b.name} setzt sich dazu.`);
    this.broadcast();
  }
  /** Lobby: der Host schickt einen Bot wieder weg. */
  removeLobbyBot(p: ServerPlayer, id: string) {
    if (p.id !== this.hostId) throw new GameError('Nur der Host schickt Bots weg.');
    if (this.phase !== 'lobby') throw new GameError('Das geht nur in der Lobby.');
    const b = this.players.find((x) => x.id === id && x.bot && !x.twinOf);
    if (!b) throw new GameError('Diesen Bot gibt es nicht.');
    this.removeTwins(b);
    this.players = this.players.filter((x) => x !== b);
    this.addLog(`🤖 ${b.name} geht wieder.`);
    this.broadcast();
  }

  // ---------- 1 gegen 1: Jeder spielt beide Ecken seines Teams ----------
  private twinsOf(p: ServerPlayer) {
    return this.players.filter((x) => x.twinOf === p.id);
  }
  /** Zweite Ecke für einen Spieler (gleicher Name, gleiches Aussehen). */
  private addTwin(p: ServerPlayer) {
    if (!p.seat) return;
    const seat = MATE[p.seat];
    if (this.bySeat(seat)) throw new GameError('Die zweite Ecke deines Teams ist besetzt.');
    this.players.push({ token: randomUUID(), id: randomUUID().slice(0, 8), name: p.name, seat, connected: p.connected, socketId: '', offlineSince: p.offlineSince,
      bot: p.bot, look: p.look, twinOf: p.id });
  }
  private removeTwins(p: ServerPlayer) {
    this.players = this.players.filter((x) => x.twinOf !== p.id);
  }
  /** Spieler, dem die Ecke gehört (im 1 gegen 1 der Steuernde). */
  private ownerOf(p: ServerPlayer) {
    return p.twinOf ? this.players.find((x) => x.id === p.twinOf) ?? p : p;
  }
  /** Zweite Ecke übernimmt Name, Verbindung und Ersatz-Bot vom Spieler. */
  private syncTwins(p: ServerPlayer) {
    for (const t of this.twinsOf(p)) {
      t.name = p.name;
      t.connected = p.connected;
      t.offlineSince = p.offlineSince;
      t.standIn = p.standIn;
      t.look = p.look;
    }
  }
  /** Darf dieser Spieler für diese Ecke handeln (eigene Ecke oder seine zweite im 1 gegen 1)? */
  private controls(p: ServerPlayer, seat: Seat) {
    const q = this.bySeat(seat);
    return !!q && (q === p || q.twinOf === p.id);
  }
  /** Bot-Stärke, falls gerade ein Bot für den Spieler handelt (echter Bot oder Ersatz-Bot). */
  /**
   * Wie viele Schlücke die Menschen hier normalerweise für ein Bier brauchen (Angabe im Menü):
   * allein der eigene Wert, online der Schnitt aller mit Angabe. null = keiner hat etwas angegeben → Bots wie bisher.
   */
  sipRef(): number | null {
    const vals: number[] = [];
    for (const p of this.players) {
      if (p.bot || p.twinOf || !p.seat || !p.accountId) continue;
      const n = byId(p.accountId)?.sipsPerBeer;
      if (n) vals.push(n);
    }
    if (!vals.length) return null;
    const avg = vals.reduce((x, y) => x + y, 0) / vals.length;
    // Angabe gilt für 0,33 l – bei Echt-Bier mit anderer Flasche umrechnen
    return this.settings.real ? (avg * this.settings.bottle) / BOTTLE_ML : avg;
  }

  private botLevel(p: ServerPlayer | undefined): BotLevel | null {
    if (!p) return null;
    return p.bot ?? (p.standIn ? this.settings.botLevel : null);
  }

  disconnect(p: ServerPlayer, socketId = '') {
    if (p.socketId !== socketId) return; // eine ältere Verbindung – Spieler ist längst neu verbunden
    p.connected = false;
    p.offlineSince = Date.now();
    this.syncTwins(p);
    if (this.phase === 'lobby' && p.seat === null) this.players = this.players.filter((x) => x !== p);
    // Host-Rolle erst nach kurzer Wartezeit weitergeben (Handy-Verbindungen brechen oft kurz ab)
    if (this.hostId === p.id) {
      setTimeout(() => {
        if (this.hostId !== p.id || p.connected) return;
        const next = this.players.find((x) => x.connected && !x.bot && !x.twinOf);
        if (next) { this.hostId = next.id; this.broadcast(); }
      }, 20_000);
    }
    this.broadcast();
  }

  /** Zählt für Rangliste und Stammtisch: online und ohne Bots am Tisch. */
  get ranked() { return !this.solo && !this.players.some((x) => x.seat && x.bot); }

  /** Verbundene Menschen (Bots zählen nicht). */
  get connectedCount() {
    return this.players.filter((p) => p.connected && !p.bot && !p.twinOf).length;
  }

  takeSeat(p: ServerPlayer, seat: Seat | null, internal = false) {
    if (this.phase !== 'lobby') throw new GameError('Das Spiel läuft schon.');
    if (this.tourney && !internal) throw new GameError('Im Turnier sind die Plätze fest.');
    if (p.twinOf) throw new GameError('Ungültiger Spieler.');
    const solo1v1 = this.settings.mode === '1v1';
    const mine = (x: ServerPlayer) => x === p || x.twinOf === p.id;
    const blocked = (s: Seat) => this.players.some((x) => x.seat === s && !mine(x));
    if (seat && blocked(seat)) throw new GameError('Der Platz ist schon besetzt.');
    if (seat && solo1v1 && blocked(MATE[seat])) throw new GameError('Im 1 gegen 1 brauchst du beide Ecken eines Teams – eine ist schon besetzt.');
    this.removeTwins(p);
    p.seat = seat;
    if (seat && solo1v1) this.addTwin(p);
    this.broadcast();
  }

  setSettings(p: ServerPlayer, input: Partial<RoomSettings>) {
    if (this.tourney) throw new GameError('Im Turnier sind die Regeln fest.');
    if (p.id !== this.hostId) throw new GameError('Nur der Host kann das einstellen.');
    if (this.phase !== 'lobby' && this.phase !== 'gameOver') throw new GameError('Einstellungen gehen nur vor dem Spiel.');
    const next = cleanSettings(input, this.settings);
    if (next.mode !== this.settings.mode) {
      if (this.phase !== 'lobby') throw new GameError('Den Modus kann man nur in der Lobby wechseln.');
      // Neuer Modus: Alle stehen auf und setzen sich neu hin
      this.players = this.players.filter((x) => !x.twinOf && !x.bot);
      for (const x of this.players) x.seat = null;
      this.addLog(next.mode === '1v1' ? '1 gegen 1: Jeder spielt beide Ecken seines Teams. Setzt euch neu hin.' : '2 gegen 2: Setzt euch neu hin.');
    }
    this.settings = next;
    this.broadcast();
  }

  /** Tisch-Look wechseln: darf jeder am Tisch, jederzeit. */
  setTheme(p: ServerPlayer, theme: unknown) {
    if (!p.seat) throw new GameError('Nur wer am Tisch sitzt, darf den Look wechseln.');
    const next = cleanSettings({ theme: theme as RoomSettings['theme'] }, this.settings);
    if (next.theme === this.settings.theme) return;
    this.settings = next;
    this.addLog(`${p.name} macht den Tisch zum ${THEME_LABEL[next.theme]}.`);
    this.broadcast();
  }

  private bySeat(seat: Seat): ServerPlayer | undefined {
    return this.players.find((p) => p.seat === seat);
  }
  private nameOf(seat: Seat) {
    return this.bySeat(seat)?.name ?? seat;
  }
  private teamPlayers(team: Team) {
    return this.players.filter((p) => p.seat && seatTeam(p.seat) === team);
  }
  /** Spielt in diesem Team gerade ein Mensch selbst (kein Bot, kein Ersatz-Bot)? */
  private teamHasHuman(team: Team) {
    return this.teamPlayers(team).some((p) => !this.botLevel(p));
  }
  /**
   * Vorschlag, wie ein Team seine Schlücke aufteilt: nach Füllstand der beiden Biere. Bei Gleichstand bekommt
   * der Mensch neben einem Bot (sonst der erste Sitz) eher einen mehr (1 → 1:0, 2 → 1:1, 3 → 2:1, 4 → 2:2).
   */
  private suggestPlan(team: Team): Partial<Record<Seat, number>> {
    const [s0, s1] = teamSeats(team);
    const [a, b] = this.bySeat(s0)?.bot && !this.bySeat(s1)?.bot ? [s1, s0] : [s0, s1];
    const total = this.owed[team];
    const ba = this.beer[a], bb = this.beer[b];
    const nb = !bb ? 0 : !ba ? total : Math.min(total, Math.floor((total * bb) / (ba + bb) + 0.4));
    return { [a]: total - nb, [b]: nb };
  }
  private setPlan(team: Team, plan: Partial<Record<Seat, number>>) {
    for (const s of teamSeats(team)) this.drinkPlan[s] = plan[s] ?? 0;
  }
  /** Muss das Team wählen? Nur wenn beide noch Bier haben und ein Mensch am Tisch ist. */
  private needsChoice(team: Team) {
    if (this.settings.mode === '1v1') return false; // ein Spieler, zwei Biere: es wird nach Füllstand geteilt
    if (this.owed[team] <= 0 || teamSeats(team).some((s) => this.beer[s] <= 0)) return false;
    return this.teamPlayers(team).some((p) => !p.bot && p.connected);
  }
  /** Ab jetzt steht fest, wer trinkt – es darf getrunken werden. */
  private lockPlan(team: Team) {
    this.planOpen = this.planOpen.filter((t) => t !== team);
    if (!this.planOpen.length) this.planDeadline = null;
    this.nextBotSip[team] = Date.now() + Math.max(0, this.animUntil - Date.now()) + 2600 + Math.random() * 900;
  }
  /** „Anna trinkt alle 3“ oder „Anna 2 · Bernd 1“. */
  planText(team: Team) {
    const who = teamSeats(team).filter((s) => this.drinkPlan[s] > 0);
    if (who.length === 1) {
      const n = this.drinkPlan[who[0]];
      return `${this.nameOf(who[0])} trinkt ${n === 1 ? 'den Schluck' : `alle ${n}`}`;
    }
    return who.map((s) => `${this.nameOf(s)} ${this.drinkPlan[s]}`).join(' · ');
  }

  /** Ein Team legt fest, wer seine Schlücke trinkt: eigene Verteilung oder Würfeln (jeder Schluck einzeln). */
  assignSips(p: ServerPlayer, plan: unknown, dice = false) {
    if (this.phase !== 'drinking' || !p.seat) throw new GameError('Gerade wird nicht getrunken.');
    const team = seatTeam(p.seat);
    if (!this.planOpen.includes(team)) throw new GameError('Bei euch steht schon fest, wer trinkt.');
    const seats = teamSeats(team);
    const total = this.owed[team];
    const next: Partial<Record<Seat, number>> = {};
    if (dice) {
      const can = seats.filter((s) => this.beer[s] > 0);
      for (const s of seats) next[s] = 0;
      for (let i = 0; i < total; i++) { const s = can[Math.floor(Math.random() * can.length)]; next[s] = (next[s] ?? 0) + 1; }
    } else {
      const raw = (plan && typeof plan === 'object' ? plan : {}) as Record<string, unknown>;
      let sum = 0;
      for (const s of seats) {
        const n = Number(raw[s] ?? 0);
        if (!Number.isInteger(n) || n < 0) throw new GameError('Ungültige Verteilung.');
        if (n > 0 && this.beer[s] <= 0) throw new GameError(`${this.nameOf(s)} hat kein Bier mehr.`);
        next[s] = n;
        sum += n;
      }
      if (sum !== total) throw new GameError(`Es müssen genau ${sips(total)} verteilt werden.`);
    }
    this.setPlan(team, next);
    this.lockPlan(team);
    const who = this.planText(team);
    this.addLog(`${dice ? '🎲 ' : ''}${p.name} legt fest: ${who}.`);
    this.announce(dice ? '🎲 Gewürfelt!' : '🍺 Steht fest!', team, `Team ${L(team)}: ${who}`);
    if (this.botTimer) { clearTimeout(this.botTimer); this.botTimer = null; }
    this.broadcast();
  }

  /** Bedenkzeit vorbei: Wer nicht gewählt hat, trinkt nach dem Vorschlag. */
  private planTimeout() {
    if (this.phase !== 'drinking') return;
    for (const team of [...this.planOpen]) {
      this.lockPlan(team);
      this.addLog(`Team ${L(team)} hat nicht gewählt – ${this.planText(team)}.`);
      this.announce('⏱️ Aufgeteilt', team, `Team ${L(team)}: ${this.planText(team)}`);
    }
    if (this.botTimer) { clearTimeout(this.botTimer); this.botTimer = null; }
  }

  // ---------- Spielstart ----------
  start(p: ServerPlayer) {
    if (this.tourney) throw new GameError('Das Turnierspiel startet von selbst, sobald beide da sind.');
    if (p.id !== this.hostId) throw new GameError('Nur der Host kann starten.');
    this.begin();
  }

  /** Revanche: gleiche Plätze, gleiche Einstellungen. Startet, sobald alle Menschen am Tisch wollen. */
  rematch(p: ServerPlayer) {
    if (this.tourney) throw new GameError('Im Turnier gibt es keine Revanche.');
    if (this.phase !== 'gameOver') throw new GameError('Das Spiel läuft noch.');
    if (!p.seat) throw new GameError('Zuschauer können keine Revanche fordern.');
    if (!this.rematchVotes.includes(p.id)) {
      this.rematchVotes.push(p.id);
      this.addLog(`🔁 ${p.name} will eine Revanche!`);
    }
    const humans = this.players.filter((x) => x.seat && !x.bot && !x.twinOf && x.connected);
    if (humans.every((h) => this.rematchVotes.includes(h.id))) {
      this.begin();
      this.announce('🔁 REVANCHE!', 'gold', 'Gleiche Plätze, neues Glück', true);
    } else this.broadcast();
  }

  private begin() {
    if (this.phase !== 'lobby' && this.phase !== 'gameOver') throw new GameError('Das Spiel läuft schon.');
    if (!SEATS.every((s) => this.bySeat(s))) throw new GameError('Alle vier Ecken müssen besetzt sein.');
    this.clearTimers();
    this.rematchVotes = [];
    this.round = 0;
    this.firstStarter = null;
    this.penalty = zero();
    this.roundLeberknaller = zero();
    this.omerUsed = { rot: false, blau: false };
    this.omer = null;
    this.owed = zero();
    this.drinkPlan = noSips();
    this.planOpen = [];
    this.planDeadline = null;
    this.beer = fullBeer();
    this.winner = null;
    this.lastRound = null;
    this.drinkGame = null;
    this.corks = [];
    this.turn = null;
    this.log = [];
    this.announcements = []; // die ids laufen weiter, damit die Clients nichts doppelt zeigen
    this.chaos = null;
    this.gameStats = {};
    for (const pl of this.players) if (pl.seat) this.gameStats[pl.seat] = emptySeatStats();

    const hiderSeat = SEATS[Math.floor(Math.random() * 4)];
    this.hand = { hiderSeat, guessingTeam: otherTeam(seatTeam(hiderSeat)), hidden: false, guess: null, actual: null, correct: null };
    this.hiddenHand = null;
    // Wettbüro: in den ersten Minuten darf auf ein Team gewettet werden
    if (!this.solo) {
      const names = (team: Team) => this.players.filter((p) => p.seat && !p.twinOf && seatTeam(p.seat) === team).map((p) => p.name).join(' & ');
      openMarket(this.betKey, {
        kind: this.tourney ? 'turnier' : 'spiel',
        title: this.tourney ? `🏆 ${this.tourney.name}` : `🍺 Leberschuss · Raum ${this.code}`,
        sub: `${this.tourney ? '🍺 Leberschuss · ' : this.settings.mode === '1v1' ? '1 gegen 1 · ' : '2 gegen 2 · '}${names('rot')} gegen ${names('blau')}`,
        watch: { code: this.code, game: 'leberschuss' },
      }, [{ id: 'rot', label: `Rot: ${names('rot')}` }, { id: 'blau', label: `Blau: ${names('blau')}` }],
        this.players.filter((p) => p.seat && p.accountId).map((p) => p.accountId!));
    }
    this.phase = 'handHide';
    this.addLog(`${this.nameOf(hiderSeat)} versteckt einen Kronkorken in einer Hand.`);
    this.broadcast();
  }

  hide(p: ServerPlayer, hand: Hand) {
    if (this.phase !== 'handHide' || !this.hand || !this.controls(p, this.hand.hiderSeat)) throw new GameError('Du bist nicht dran.');
    this.hiddenHand = hand;
    this.hand.hidden = true;
    this.phase = 'handGuess';
    this.addLog(`Team ${this.hand.guessingTeam} rät: links oder rechts?`);
    this.broadcast();
  }

  guess(p: ServerPlayer, hand: Hand) {
    if (this.phase !== 'handGuess' || !this.hand || !p.seat || seatTeam(p.seat) !== this.hand.guessingTeam) throw new GameError('Du darfst nicht raten.');
    const correct = hand === this.hiddenHand;
    this.hand.guess = hand;
    this.hand.actual = this.hiddenHand;
    this.hand.correct = correct;
    this.starterChooserTeam = correct ? this.hand.guessingTeam : otherTeam(this.hand.guessingTeam);
    this.addLog(`${p.name} rät ${hand} – ${correct ? 'richtig' : 'falsch'}! Team ${this.starterChooserTeam} bestimmt, wer anfängt.`);
    this.phase = 'chooseStarter';
    this.broadcast();
  }

  chooseStarter(p: ServerPlayer, seat: Seat) {
    if (this.phase !== 'chooseStarter' || !p.seat || seatTeam(p.seat) !== this.starterChooserTeam) throw new GameError('Dein Team darf nicht wählen.');
    if (!SEATS.includes(seat)) throw new GameError('Ungültiger Platz.');
    this.firstStarter = seat;
    this.addLog(`${this.nameOf(seat)} fängt an. Danach beginnt jede Runde der Nächste in derselben Reihenfolge wie beim Schnippen.`);
    this.startRound();
  }

  // ---------- Runden ----------
  private startRound() {
    this.clearTimers();
    this.round++;
    this.phase = 'shooting';
    this.lastRound = null;
    this.drinkDeadline = null;
    this.omer = null;
    this.roundLeberknaller = zero();
    this.liveLk = [];
    this.corks = SEATS.map((seat) => {
      const p = defaultCorkPos(seat);
      return { id: seat, x: p.x, y: p.y, owner: seat, team: seatTeam(seat), shooter: seat, shot: false, touched: false, onTable: true };
    });
    this.turnIndex = 0;
    this.bonusCount = 0;
    // Anfang wandert wie die Reihenfolge innerhalb einer Runde: Starter, schräg gegenüber, Kollege, wieder schräg gegenüber
    const first = this.firstStarter ?? this.order[0] ?? 'rot1';
    this.order = orderFrom(orderFrom(first)[(this.round - 1) % 4]);
    this.addLog(`— Runde ${this.round} — Reihenfolge: ${this.order.map((s) => this.nameOf(s)).join(' → ')}`);
    this.announce(`Runde ${this.round}`, 'gold', `${this.nameOf(this.order[0])} beginnt`, true);
    this.chaos = this.settings.chaos ? drawChaos(this.chaos?.id) : null;
    if (this.chaos) {
      const info = CHAOS_INFO[this.chaos.id];
      this.addLog(`🎲 Chaos-Runde: ${info.name} – ${info.text}`);
      this.announce(`🎲 CHAOS: ${info.icon} ${info.name}`, 'gold', info.text, true);
    }
    this.advance();
  }

  private advance() {
    while (this.turnIndex < this.order.length) {
      const seat = this.order[this.turnIndex];
      const cork = this.corks.find((k) => k.id === seat)!;
      if (cork.onTable && !cork.shot && inCornerZone(seat, cork)) {
        this.turn = { seat, corkId: cork.id, canMove: !cork.touched, bonus: false };
        this.broadcast();
        return;
      }
      if (!cork.shot) this.addLog(`${this.nameOf(seat)} darf nicht mehr schnippen – Korken wurde weggeschossen!`);
      this.turnIndex++;
    }
    // Ecken-Bonus: Korken auf der Ecke des anderen Teams
    if (this.bonusCount < MAX_BONUS_PER_ROUND) {
      for (const seat of this.order) {
        const cork = this.corks.find((k) => k.onTable && k.shot && k.team !== seatTeam(seat) && inCornerZone(seat, k));
        if (cork) {
          this.turn = { seat, corkId: cork.id, canMove: !cork.touched, bonus: true };
          this.addLog(`Ecken-Bonus! ${this.nameOf(seat)} darf den Korken von ${this.nameOf(cork.shooter)} nochmal schnippen.`);
          this.broadcast();
          return;
        }
      }
    }
    // Kurz stehen lassen, damit alle das Feld anschauen können
    this.turn = null;
    const pause = TIMING.roundEndPause > 0 && !this.fastBots ? Math.max(0, this.animUntil - Date.now()) + TIMING.roundEndPause : 0;
    if (pause <= 0) this.endRound();
    else {
      this.broadcast();
      this.later(pause, () => this.endRound());
    }
  }

  shoot(p: ServerPlayer, x: number, y: number, vx: number, vy: number) {
    const t = this.turn;
    if (this.phase !== 'shooting' || !t || !this.controls(p, t.seat)) throw new GameError('Du bist nicht dran.');
    if (![x, y, vx, vy].every(Number.isFinite)) throw new GameError('Ungültiger Schuss.');
    const cork = this.corks.find((k) => k.id === t.corkId)!;
    if (t.canMove && (x !== cork.x || y !== cork.y)) {
      if (!validCornerPos(t.seat, { x, y }, this.corks, cork.id)) throw new GameError('Der Korken muss auf deiner Ecke liegen.');
      cork.x = x;
      cork.y = y;
    }
    // Für wen zählt jeder Korken gerade? (Feld = vor dem Tor eines Teams, zählt für die Gegner)
    const credit = (k: Cork) => { const h = zoneHit(k); return h ? { team: otherTeam(h.field), pts: h.points } : null; };
    const before = new Map(this.corks.map((k) => [k.id, credit(k)]));
    // Wartende Korken der anderen (für die Ansage „weggeschossen“ / „angestoßen“)
    const waiting = this.corks
      .filter((k) => k.id !== cork.id && k.onTable && !k.shot && inCornerZone(k.owner, k))
      .map((k) => ({ id: k.id, touched: k.touched }));
    // Flip-Korken: manchmal (bei 100 % immer) klappt er beim Schnippen um und schlingert los
    const fl = this.settings.flip ? rollFlip(vx, vy, this.rand) : null;
    if (fl) { vx = fl.vx; vy = fl.vy; }
    const sim = simulate(this.corks, cork.id, vx, vy, { ...chaosPhysics(this.chaos), flip: fl?.flip });
    const team = seatTeam(t.seat);
    cork.shot = true;
    cork.team = team;
    cork.shooter = t.seat;
    cork.touched = false;

    for (const k of this.corks) {
      const f = sim.final[k.id];
      if (!f) continue;
      const moved = f.x !== k.x || f.y !== k.y;
      k.x = f.x;
      k.y = f.y;
      k.onTable = f.onTable;
      if (moved && k.id !== cork.id) k.touched = false;
      const c = cornerOf(k);
      if (c && sim.cornerTouches.some((ct) => ct.id === k.id && ct.corner === c)) k.touched = true;
    }
    const st = this.gameStats[t.seat];
    const pen = this.penaltyNow();
    for (const id of sim.offTable) {
      const k = this.corks.find((c) => c.id === id)!;
      this.addLog(`Korken von ${this.nameOf(k.shooter)} ist vom Tisch geflogen.`);
    }
    const pts = corkPoints(cork);
    const intoGoal = sim.goals.some((g) => g.id === cork.id);
    const ownField = cork.onTable && !pts && zoneHit(cork) ? zoneHit(cork)!.points : 0;
    if (fl) {
      this.addLog(`🙃 ${p.name}s Korken klappt beim Schnippen um und gerät außer Kontrolle!`);
      this.announce('🙃 Geflippt!', 'neutral', `${p.name}s Korken ist umgeklappt – außer Kontrolle`);
    }
    this.addLog(`${p.name}${t.bonus ? ' (Bonus)' : ''}: ${intoGoal ? 'Leberknaller' : cork.onTable ? (pts ? pointsText(pts) : ownField ? `im eigenen Feld (${pointsText(ownField)} für die Gegner)` : 'kein Feld') : 'vom Tisch'}.`);

    // Ansagen: zuerst das Ergebnis des Schusses, dann was er sonst angerichtet hat
    const opp = otherTeam(team);
    // Abgewehrt = Punkte des Gegners, die weg sind. Geschenkt = Punkte, die der Gegner neu bekommt
    // (z. B. weil der eigene Korken im eigenen Feld liegen bleibt).
    let defended = 0, gift = 0;
    for (const k of this.corks) {
      const b = before.get(k.id), a = credit(k);
      const bo = b?.team === opp ? b.pts : 0, ao = a?.team === opp ? a.pts : 0;
      if (bo > ao) defended += bo - ao;
      else if (ao > bo) gift += ao - bo;
    }
    if (!intoGoal) {
      if (!cork.onTable) this.announce('Vom Tisch!', 'neutral', `${p.name}s Korken ist weg`);
      else if (pts) this.announce(`+${pointsText(pts)}`, team, `${p.name} trifft die ${pts}${t.bonus ? ' (Bonus)' : ''}`, pts === 3);
      else if (defended <= 0 && gift <= 0) this.announce('Kein Feld', 'neutral', p.name);
      if (pts === 3) { this.botBanter('three', (b) => b === p); this.botReact('🔥', (b) => b === p, 0.5); this.botReact('😱', (b) => seatTeam(b.seat!) !== team, 0.35); }
    }
    // Leberknaller: zählen sofort und mehrfach – jeder bringt die vollen Strafschlücke
    // Ein Leberknaller verfällt, wenn das Team dieses Tores den Korken vom roten Feld schnippt.
    // Schnippt ihn das andere Team weg, zählt er weiter.
    for (const lk of [...this.liveLk]) {
      const k = this.corks.find((c) => c.id === lk.corkId);
      if (k && k.onTable && onRedField(lk.team, k)) continue;
      this.liveLk = this.liveLk.filter((x) => x !== lk);
      if (team !== lk.team) continue;
      this.penalty[lk.team] = Math.max(0, this.penalty[lk.team] - lk.pen);
      this.roundLeberknaller[lk.team] = Math.max(0, this.roundLeberknaller[lk.team] - 1);
      const was = this.gameStats[lk.by];
      if (was) { if (lk.own) was.ownGoals = Math.max(0, was.ownGoals - 1); else was.leberknaller = Math.max(0, was.leberknaller - 1); }
      this.addLog(`🧹 ${p.name} schnippt den Leberknaller weg – Team ${L(lk.team)} ist ${lk.pen ? `${lk.pen} Strafschlücke los (jetzt ${this.penalty[lk.team]})` : 'ihn los'}.`);
      this.announce('🧹 Leberknaller weg!', lk.team, `${p.name} rettet Team ${L(lk.team)}${lk.pen ? `: −${lk.pen} Strafschlücke` : ''}`, true);
    }
    for (const g of sim.goals) {
      this.liveLk.push({ corkId: g.id, team: g.team, pen, by: t.seat, own: g.team === team });
      this.penalty[g.team] += pen;
      const n = ++this.roundLeberknaller[g.team];
      const own = g.team === team;
      this.addLog(`💥 ${n > 1 ? `${n}. ` : ''}LEBERKNALLER bei Team ${L(g.team)}${own ? ' (Eigentor)' : ''}!${pen ? ` +${pen} Strafschlücke, jetzt ${this.penalty[g.team]}.` : ''}`);
      this.announce(n > 1 ? `💥 ${n}. LEBERKNALLER!` : '💥 LEBERKNALLER!', 'bad',
        `${own ? 'Eigentor! ' : ''}Team ${L(g.team)}: ${pen ? `+${pen} Strafschlücke (jetzt ${this.penalty[g.team]})` : 'Strafschlücke sind ausgeschaltet'}`, true);
      if (st) { if (own) st.ownGoals++; else st.leberknaller++; }
      this.botBanter('hit', (b) => seatTeam(b.seat!) === g.team);
      this.botReact(own ? '🤡' : '😂', (b) => seatTeam(b.seat!) !== g.team, 0.5);
    }
    if (st) st.defended += defended;
    if (defended > 0) { this.announce('🛡️ Abgewehrt!', team, `Team ${L(opp)} verliert ${pointsText(defended)}`, true); this.botBanter('defended', (b) => seatTeam(b.seat!) === team); }
    if (gift > 0) {
      this.announce('🎁 Eigenes Feld!', 'bad', `Team ${L(opp)} bekommt ${pointsText(gift)} geschenkt`, true);
      this.addLog(`🎁 Im Feld von Team ${L(team)} liegt jetzt mehr: +${pointsText(gift)} für Team ${L(opp)}.`);
      this.botReact('😂', (b) => seatTeam(b.seat!) === opp, 0.4);
    }
    for (const w of waiting) {
      const k = this.corks.find((c) => c.id === w.id)!;
      if (!k.onTable || !inCornerZone(k.owner, k)) this.announce('Weggeschossen!', 'bad', `${this.nameOf(k.owner)} darf diese Runde nicht mehr schnippen`, true);
      else if (k.touched && !w.touched) this.announce('Angestoßen!', 'neutral', `${this.nameOf(k.owner)} darf den Korken nicht mehr verschieben`);
    }
    const landed = cork.onTable ? cornerOf(cork) : null;
    if (landed && seatTeam(landed) !== team) this.announce('⭐ Ecken-Bonus!', seatTeam(landed), `${this.nameOf(landed)} schnippt den Korken am Rundenende nochmal`, true);

    // Zeitlupe: den großen Moment danach nochmal langsam zeigen
    const last = sim.frames.length - 1;
    const sm = this.settings.slowmo;
    let replay: ShotAnimation['replay'];
    const goalAt = sim.events.find((e) => e.type === 'goal')?.f;
    if (sm !== 'aus' && sim.goals.length) replay = { from: Math.max(0, (goalAt ?? last) - 50), to: Math.min(last, (goalAt ?? last) + 25), label: '💥 Leberknaller' };
    else if (sm === 'highlights' && cork.onTable && pts === 3) replay = { from: Math.max(0, last - 75), to: last, label: '🎯 Die Drei' };
    else if (sm === 'highlights' && defended >= 2) {
      const hit = sim.events.find((e) => e.type === 'cork')?.f ?? last;
      replay = { from: Math.max(0, hit - 30), to: Math.min(last, hit + 45), label: '🛡️ Abwehr' };
    }
    const anim: ShotAnimation = { ids: sim.ids, frames: sim.frames, shooter: t.seat, events: sim.events, replay };
    if (fl) anim.flip = { id: cork.id, frames: Math.ceil(fl.flip.tumble * 60) };
    const replayMs = replay ? ((replay.to - replay.from) / 60 / SLOWMO_RATE) * 1000 + 900 : 0;
    this.animUntil = Date.now() + (sim.frames.length / 60) * 1000 + 500 + replayMs;
    this.emit('shot', anim);
    if (t.bonus) this.bonusCount++;
    else this.turnIndex++;
    this.turn = null;
    this.advance();
  }

  private endRound() {
    this.turn = null;
    const points = roundScore(this.corks);
    for (const k of this.corks) {
      const pts = corkPoints(k);
      const st = this.gameStats[k.shooter];
      if (pts && st) st.points += pts;
    }
    if (this.chaos?.id === 'doppelt') {
      for (const team of TEAMS) points[team] *= 2;
      this.addLog('2️⃣ Chaos: Diese Runde zählt doppelt.');
    }
    const deducted = zero();
    for (const team of TEAMS) {
      // Strafschlücke zählen sofort – auch die aus dieser Runde. Verrechnete Punkte werden nicht getrunken.
      const d = Math.min(points[team], this.penalty[team]);
      deducted[team] = d;
      this.penalty[team] -= d;
      this.owed[team] = points[team] - d;
      this.addLog(`Team ${L(team)}: ${pointsText(points[team])}${d ? `, ${d} mit Strafschlücken verrechnet` : ''} → ${sips(this.owed[team])}.`);
    }
    this.lastRound = { round: this.round, points, deducted, leberknaller: { ...this.roundLeberknaller }, omered: {} };
    this.announce(`Runde ${this.round} vorbei`, 'gold', `Rot ${points.rot} · Blau ${points.blau}`, true);
    for (const team of TEAMS) {
      if (!deducted[team]) continue;
      this.announce('Strafe verrechnet', 'bad', `Team ${L(team)}: ${pointsText(deducted[team])} weg${this.owed[team] ? '' : ' – kein Trinken!'}`);
    }
    // Omern: Jedes Team darf einmal im Spiel verhindern, dass der Gegner trinkt.
    const ask = TEAMS.filter((t) => !this.omerUsed[t] && this.owed[otherTeam(t)] > 0);
    if (ask.length) {
      const wait = Math.max(0, this.animUntil - Date.now());
      this.phase = 'omer';
      this.omer = { deadline: Date.now() + wait + OMER_MS, ask };
      this.later(wait + OMER_MS, () => this.closeOmer());
      this.broadcast();
      return;
    }
    this.startDrinking();
  }

  /** Ein Team entscheidet, ob es omert: Dann darf der Gegner in dieser Runde nicht trinken. Geht nur einmal pro Spiel. */
  omerDecide(p: ServerPlayer, use: boolean) {
    if (this.phase !== 'omer' || !this.omer || !p.seat) throw new GameError('Gerade kann niemand omern.');
    const team = seatTeam(p.seat);
    if (!this.omer.ask.includes(team)) throw new GameError(this.omerUsed[team] ? 'Ihr habt euer Omern schon benutzt.' : 'Ihr habt schon entschieden.');
    this.omer.ask = this.omer.ask.filter((t) => t !== team);
    if (use) {
      const victim = otherTeam(team);
      const lost = this.owed[victim];
      this.omerUsed[team] = true;
      this.owed[victim] = 0;
      if (this.lastRound) this.lastRound.omered[victim] = lost;
      this.addLog(`🛑 ${p.name} omert für Team ${L(team)}! Team ${L(victim)} darf ${sips(lost)} nicht trinken.`);
      this.announce(`🛑 ${L(team).toUpperCase()} OMERT!`, team, `Team ${L(victim)} darf diese Runde nicht trinken`, true);
      if (Math.random() < 0.5) this.botBanter('omer', (b) => seatTeam(b.seat!) === team, 0.6);
      else this.botBanter('omered', (b) => seatTeam(b.seat!) === victim, 0.6);
    } else this.addLog(`Team ${L(team)} omert nicht.`);
    if (this.omer.ask.length) this.broadcast();
    else this.startDrinking();
  }

  /** Bedenkzeit abgelaufen: Wer sich nicht entschieden hat, omert nicht. */
  private closeOmer() {
    if (this.phase !== 'omer' || !this.omer) return;
    for (const t of this.omer.ask) this.addLog(`Team ${L(t)} omert nicht.`);
    this.startDrinking();
  }

  private startDrinking() {
    this.clearTimers();
    this.omer = null;
    this.drinkGame = pickMiniGame(this.drinkGame);
    this.drinkGames = drinkOrder(this.drinkGame);
    this.phase = 'drinking';
    this.planOpen = [];
    this.planDeadline = null;
    for (const team of TEAMS) {
      this.setPlan(team, this.owed[team] > 0 ? this.suggestPlan(team) : {});
      if (this.needsChoice(team)) this.planOpen.push(team);
      else this.lockPlan(team);
    }
    const wait = Math.max(0, this.animUntil - Date.now());
    if (this.planOpen.length) {
      this.planDeadline = Date.now() + wait + PLAN_MS;
      this.later(this.planDeadline - Date.now(), () => this.planTimeout());
    }
    this.drinkDeadline = Date.now() + wait + (this.planOpen.length ? PLAN_MS : 0) + (this.settings.real ? REAL_DRINK_TIMEOUT_MS : DRINK_TIMEOUT_MS);
    this.later(this.drinkDeadline - Date.now(), () => this.drinkTimeout());
    if (TEAMS.some((t) => this.owed[t] > 0)) {
      const who = TEAMS.filter((t) => this.owed[t] > 0).map((t) => `${L(t)} ${sips(this.owed[t])}`).join(' · ');
      this.announce('Prost! 🍺', 'gold', `${who} · ${this.planOpen.length ? 'erst festlegen, wer trinkt' : 'jeder Schluck ein anderes Minispiel'}`, true);
    } else this.announce('Keiner trinkt', 'neutral', 'Gleich geht die nächste Runde los');
    this.checkDrinkDone();
    this.broadcast();
  }

  sip(p: ServerPlayer, amount: number, choked: boolean, fail?: unknown) {
    if (this.phase !== 'drinking' || !p.seat) throw new GameError('Gerade wird nicht getrunken.');
    if (this.settings.real && !p.bot) throw new GameError('Echt-Bier: Trink in echt und trag die Restmenge ein.');
    // 1 gegen 1: getrunken wird aus dem Bier, das gerade dran ist
    const seats = [p.seat, ...this.twinsOf(p).map((x) => x.seat!)];
    const seat = seats.find((s) => this.drinkPlan[s] > 0 && this.beer[s] > 0) ?? p.seat;
    const team = seatTeam(seat);
    if (this.owed[team] <= 0) throw new GameError('Dein Team hat keine Schlücke mehr offen.');
    if (this.beer[seat] <= 0) throw new GameError('Dein Bier ist leer.');
    if (this.planOpen.includes(team)) throw new GameError('Legt erst fest, wer trinkt.');
    if (this.drinkPlan[seat] <= 0) throw new GameError(`Deine Schlücke sind getrunken – den Rest trinkt ${this.nameOf(MATE[seat])}.`);
    if (!Number.isFinite(amount)) throw new GameError('Ungültiger Schluck.');
    const how = SIP_FAILS.includes(fail as SipFail) ? (fail as SipFail) : 'verschluckt';
    this.applySip(seat, choked ? CHOKE_SIP : Math.max(0.005, Math.min(sipShare(this.settings), amount)), choked, how);
    // Bots neu planen: Der Mensch hat gerade getrunken
    if (this.botTimer) { clearTimeout(this.botTimer); this.botTimer = null; }
    this.broadcast();
  }

  /**
   * Echt-Bier: Der Spieler hat seine Schlücke in echt genommen – so groß er will, es gibt keine Grenze –
   * und trägt ein, wie viel er getrunken hat (der Client schickt die Restmenge der Flasche in ml).
   * Ist die Flasche dabei leer geworden, sagt er, nach wie vielen Schlücken; den Rest trinkt der Partner.
   * Optional geht ein Beweisfoto an alle am Tisch – es wird nur weitergereicht, nie gespeichert.
   */
  realDrink(p: ServerPlayer, leftMl: unknown, photo?: unknown, sipsUsed?: unknown, measuredMl?: unknown) {
    if (!this.settings.real) throw new GameError('In diesem Spiel wird virtuell getrunken.');
    if (this.phase !== 'drinking' || !p.seat) throw new GameError('Gerade wird nicht getrunken.');
    const ML: number = this.settings.bottle || BOTTLE_ML;
    const seats = [p.seat, ...this.twinsOf(p).map((x) => x.seat!)];
    const seat = seats.find((s) => this.drinkPlan[s] > 0 && this.beer[s] > 0);
    if (!seat) throw new GameError('Du hast gerade keine Schlücke offen.');
    const team = seatTeam(seat);
    if (this.planOpen.includes(team)) throw new GameError('Legt erst fest, wer trinkt.');
    const left = Number(leftMl);
    if (!Number.isFinite(left) || left < 0 || left > ML) throw new GameError(`Bitte eintragen, wie viel du getrunken hast (die Flasche hat ${ML} ml).`);
    const before = this.beer[seat] * ML;
    // Mehr als vorher kann nicht drin sein
    const after = Math.min(before, Math.round(left));
    const drank = before - after;
    if (drank < 1) throw new GameError('Trag ein, wie viel du getrunken hast.');
    const n = this.drinkPlan[seat];
    let image: string | null = null;
    if (photo != null && photo !== '') {
      image = String(photo);
      if (!/^data:image\/(jpeg|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || image.length > PROOF_MAX) throw new GameError('Das Foto ist zu groß oder kein Bild.');
    }
    this.beer[seat] = after / ML;
    if (this.beer[seat] < 0.004) this.beer[seat] = 0;
    // Alle Schlücke sind damit getrunken. Ist die Flasche leer, zählen nur die angegebenen – den Rest trinkt der Partner.
    const used = Math.round(Number(sipsUsed));
    const done = this.beer[seat] > 0 || !Number.isFinite(used) ? n : Math.max(1, Math.min(n, used));
    this.owed[team] = Math.max(0, this.owed[team] - done);
    this.drinkPlan[seat] -= done;
    if (this.drinkPlan[seat] > 0) { this.drinkPlan[MATE[seat]] += this.drinkPlan[seat]; this.drinkPlan[seat] = 0; }
    const st = this.gameStats[seat];
    if (st) {
      st.sips += done;
      st.drunk += drank / ML;
      st.bestSip = Math.max(st.bestSip, drank / ML / Math.max(1, done));
    }
    this.addLog(`🍺 ${this.nameOf(seat)} trinkt in echt ${Math.round(drank)} ml (${done} ${done === 1 ? 'Schluck' : 'Schlücke'}) – noch ${Math.round(after)} ml in der Flasche.`);
    if (image) {
      const m = Number(measuredMl);
      const measured = measuredMl != null && Number.isFinite(m) ? Math.max(0, Math.min(ML, Math.round(m))) : null;
      const vote = this.startVote(this.ownerOf(p), seat, Math.round(drank), measured);
      const msg: ProofMsg = { seat, name: this.nameOf(seat), image, drank: Math.round(drank), left: Math.round(after), measured, vote };
      this.emit('proof', msg);
    }
    if (this.beer[seat] <= 0 && this.beer[MATE[seat]] > 0) {
      this.announce(`${this.nameOf(seat)} hat ausgetrunken! 🍺`, team, `Jetzt muss ${this.nameOf(MATE[seat])} den Rest trinken`, true);
    }
    if (this.beer[MATE[seat]] <= 0 && this.beer[seat] <= 0) {
      this.finish(team);
    } else this.checkDrinkDone();
    if (this.botTimer) { clearTimeout(this.botTimer); this.botTimer = null; }
    this.broadcast();
  }

  // ------------------------------------------------------------ Abstimmung über Beweisfotos
  private votes: (Omit<VoteView, 'voted'> & { team: Team; ballots: Map<string, boolean>; timer: NodeJS.Timeout })[] = [];
  private voteNo = 0;

  /** Alle anderen Menschen am Tisch stimmen ab, ob die Angabe stimmt. Ohne andere Menschen keine Abstimmung. */
  private startVote(drinker: ServerPlayer, seat: Seat, drank: number, measured: number | null): string | null {
    const voters = this.players.filter((x) => x.seat && !x.bot && !x.twinOf && x.connected && x !== drinker).map((x) => x.id);
    if (!voters.length) return null;
    const id = `v${++this.voteNo}`;
    const timer = setTimeout(() => { this.resolveVote(id); this.broadcast(); }, VOTE_MS);
    this.votes.push({ id, seat, team: seatTeam(seat), name: this.nameOf(seat), drank, measured, deadline: Date.now() + VOTE_MS, voters, ballots: new Map(), timer });
    this.addLog(`📸 ${this.nameOf(seat)} schickt ein Beweisfoto – der Tisch stimmt ab.`);
    return id;
  }

  /** Stimme abgeben: stimmt die Angabe? Jeder einmal. */
  vote(p: ServerPlayer, id: unknown, ok: unknown) {
    const v = this.votes.find((x) => x.id === id);
    if (!v) throw new GameError('Diese Abstimmung ist schon vorbei.');
    const me = this.ownerOf(p);
    if (!v.voters.includes(me.id)) throw new GameError('Du stimmst hier nicht ab.');
    if (v.ballots.has(me.id)) throw new GameError('Du hast schon abgestimmt.');
    v.ballots.set(me.id, ok === true);
    if (v.ballots.size >= v.voters.length) this.resolveVote(v.id);
    this.broadcast();
  }

  /** Auswerten: Wer nicht abgestimmt hat, zählt als „stimmt“. Mehrheit „stimmt nicht“ → 1 Strafschluck. */
  private resolveVote(id: string) {
    const v = this.votes.find((x) => x.id === id);
    if (!v) return;
    clearTimeout(v.timer);
    this.votes = this.votes.filter((x) => x !== v);
    if (this.phase === 'gameOver' || this.phase === 'lobby') return;
    const no = [...v.ballots.values()].filter((x) => !x).length;
    const yes = v.voters.length - no;
    if (no > yes) {
      this.penalty[v.team] += 1;
      this.addLog(`👎 Der Tisch glaubt ${v.name} die ${v.drank} ml nicht (${no}:${yes}) – 1 Strafschluck für Team ${L(v.team)}, wird nächste Runde verrechnet.`);
      this.announce(`👎 ${v.name}: ${v.drank} ml? Glaubt keiner!`, 'bad', `1 Strafschluck für Team ${L(v.team)}`);
    } else {
      this.addLog(`👍 Der Tisch glaubt ${v.name} die ${v.drank} ml (${yes}:${no}).`);
      this.announce(`👍 ${v.name}: ${v.drank} ml bestätigt`, 'neutral');
    }
  }

  /** Spielende, Lobby, Abbau: laufende Abstimmungen verwerfen (die Fotos gibt es dann auch nicht mehr). */
  private dropVotes() {
    this.votes.forEach((v) => clearTimeout(v.timer));
    this.votes = [];
  }

  private applySip(seat: Seat, amount: number, choked: boolean, how: SipFail = 'verschluckt') {
    const team = seatTeam(seat);
    const drunk = Math.min(amount, this.beer[seat]);
    this.beer[seat] = Math.max(0, this.beer[seat] - drunk);
    if (this.beer[seat] < 0.004) this.beer[seat] = 0;
    this.owed[team]--;
    if (this.drinkPlan[seat] > 0) this.drinkPlan[seat]--;
    else if (this.drinkPlan[MATE[seat]] > 0) this.drinkPlan[MATE[seat]]--;
    // Bier leer: Die restlichen Schlücke gehen an den Teamkollegen
    if (this.beer[seat] <= 0 && this.drinkPlan[seat] > 0) {
      this.drinkPlan[MATE[seat]] += this.drinkPlan[seat];
      this.drinkPlan[seat] = 0;
    }
    const st = this.gameStats[seat];
    if (st) {
      st.sips++;
      st.drunk += drunk;
      st.bestSip = Math.max(st.bestSip, drunk);
      if (choked) st.chokes++;
    }
    const pct = Math.round(drunk * 100);
    this.addLog(choked ? `${this.nameOf(seat)} ${FAIL_LOG[how]} (${pct} %)` : `${this.nameOf(seat)} nimmt einen ${pct >= 16 ? 'riesigen ' : ''}Schluck (${pct} %).`);
    if (drunk > 0 && this.beer[seat] <= 0 && this.beer[MATE[seat]] > 0) {
      this.announce(`${this.nameOf(seat)} hat ausgetrunken! 🍺`, team, `Jetzt muss ${this.nameOf(MATE[seat])} den Rest trinken`, true);
    }
    if (this.beer[MATE[seat]] <= 0 && this.beer[seat] <= 0) {
      this.finish(team);
      return;
    }
    this.checkDrinkDone();
  }

  private checkDrinkDone() {
    if (this.phase !== 'drinking') return;
    if (TEAMS.every((t) => this.owed[t] <= 0)) {
      this.drinkDeadline = null;
      this.clearTimers();
      const wait = Math.max(0, this.animUntil - Date.now()) + TIMING.nextRoundPause;
      this.later(this.fastBots ? 0 : wait, () => this.startRound());
    }
  }

  private drinkTimeout() {
    if (this.phase !== 'drinking') return;
    for (const team of [...this.planOpen]) this.lockPlan(team);
    for (const team of TEAMS) {
      while (this.owed[team] > 0 && this.phase === 'drinking') {
        const can = teamSeats(team).filter((s) => this.beer[s] > 0);
        const seat = can.find((s) => this.drinkPlan[s] > 0) ?? can[0];
        if (!seat) break;
        this.addLog(`Zeit abgelaufen – ${this.nameOf(seat)} nippt nur.`);
        this.applySip(seat, CHOKE_SIP, false);
      }
    }
    this.broadcast();
  }

  private finish(team: Team) {
    this.clearTimers();
    this.dropVotes();
    this.phase = 'gameOver';
    this.winner = team;
    this.turn = null;
    this.drinkDeadline = null;
    this.omer = null;
    this.addLog(`🏆 Team ${L(team)} hat ausgetrunken und gewinnt!`);
    settleMarket(this.betKey, team);
    this.announce(`🏆 ${L(team).toUpperCase()} GEWINNT!`, team, 'Beide Biere leer – Prost!', true);
    this.botBanter('win', (b) => seatTeam(b.seat!) === team, 0.7);
    this.botBanter('lose', (b) => seatTeam(b.seat!) !== team, 0.5);
    // Alle Spiele zählen fürs Profil (Titel, Designs); nur Online-Spiele für die Rangliste.
    // Sitzt ein Bot mit am Tisch, zählt es wie ein Solo-Spiel (sonst könnte man sich gegen Bots hochspielen).
    const ranked = this.ranked;
    for (const pl of this.players) {
      if (!pl.seat || pl.bot || !pl.accountId) continue;
      const stats = this.statsOf(pl), won = seatTeam(pl.seat) === team;
      recordGame(pl.accountId, won, stats, ranked);
      // Online-Spiele bringen auch dem Stammtisch Punkte
      if (ranked) creditGame(pl.accountId, won, stats.points);
      // Kronkorken für die Kneipe
      rewardLeberschuss(pl.accountId, ranked, won, stats.points);
    }
    // Turnier: Sieger weitermelden
    if (this.tourney) this.tourneyDone(this.players.find((x) => x.seat && !x.twinOf && seatTeam(x.seat) === team)?.accountId ?? null);
    // Kopfgeld: wer mit einem Gesuchten gespielt hat, darf ihn danach zur Schlägerei auffordern
    if (!this.solo) gameEncounter(this.players.filter((p) => p.seat && !p.bot && p.accountId).map((p) => p.accountId!));
  }

  /** Bilanz eines Spielers (im 1 gegen 1 beide Ecken zusammen). */
  private statsOf(p: ServerPlayer): SeatStats {
    const out = emptySeatStats();
    for (const x of [p, ...this.twinsOf(p)]) {
      const s = x.seat ? this.gameStats[x.seat] : undefined;
      if (!s) continue;
      for (const k of Object.keys(out) as (keyof SeatStats)[]) out[k] = k === 'bestSip' ? Math.max(out[k], s[k]) : out[k] + s[k];
    }
    return out;
  }

  /** Strafschlücke pro Leberknaller in dieser Runde (Chaos: dreifach). */
  private penaltyNow() {
    return this.settings.penalty * (this.chaos?.id === 'dreifach' ? 3 : 1);
  }

  backToLobby(p: ServerPlayer) {
    if (this.tourney) throw new GameError('Das Turnierspiel ist vorbei.');
    if (p.id !== this.hostId) throw new GameError('Nur der Host kann das.');
    this.clearTimers();
    this.dropVotes();
    this.rematchVotes = [];
    this.phase = 'lobby';
    this.corks = [];
    this.turn = null;
    this.hand = null;
    this.beer = fullBeer();
    this.penalty = zero();
    this.roundLeberknaller = zero();
    this.omerUsed = { rot: false, blau: false };
    this.omer = null;
    this.owed = zero();
    this.drinkPlan = noSips();
    this.planOpen = [];
    this.planDeadline = null;
    this.winner = null;
    this.chaos = null;
    for (const pl of this.players) pl.standIn = false;
    dropMarket(this.betKey);
    this.broadcast();
  }

  get betKey() { return `room:${this.code}`; }
  // ---------- Bots ----------
  private scheduleBots() {
    if (this.botTimer || this.disposed) return;
    const plan = this.botPlan();
    if (!plan) return;
    this.botTimer = setTimeout(() => {
      this.botTimer = null;
      if (this.disposed) return;
      try {
        plan.run();
      } catch (e) {
        if (!(e instanceof GameError)) console.error('Bot-Fehler', e);
      }
      this.scheduleBots();
    }, this.fastBots ? 0 : plan.delay);
  }

  private botPlan(): { delay: number; run: () => void } | null {
    const now = Date.now();
    const afterAnim = (ms: number) => Math.max(0, this.animUntil - now) + ms;
    const botAt = (seat: Seat) => {
      const p = this.bySeat(seat);
      return p && this.botLevel(p) ? p : null;
    };
    const randomHand = (): Hand => (Math.random() < 0.5 ? 'links' : 'rechts');

    switch (this.phase) {
      case 'handHide': {
        const p = this.hand && !this.hand.hidden ? botAt(this.hand.hiderSeat) : null;
        if (!p) return null;
        return { delay: TIMING.botSmallTalk, run: () => { if (this.phase === 'handHide') this.hide(p, randomHand()); } };
      }
      case 'handGuess': {
        const team = this.hand?.guessingTeam;
        if (!team || this.teamHasHuman(team)) return null;
        const p = this.teamPlayers(team)[0];
        if (!p) return null;
        return { delay: TIMING.botSmallTalk + 400, run: () => { if (this.phase === 'handGuess') this.guess(p, randomHand()); } };
      }
      case 'chooseStarter': {
        const team = this.starterChooserTeam;
        if (!team || this.teamHasHuman(team)) return null;
        const p = this.teamPlayers(team)[0];
        if (!p) return null;
        return { delay: TIMING.botSmallTalk + 400, run: () => { if (this.phase === 'chooseStarter') this.chooseStarter(p, SEATS[Math.floor(Math.random() * 4)]); } };
      }
      case 'shooting': {
        const t = this.turn;
        const p = t ? botAt(t.seat) : null;
        if (!t || !p) return null;
        return {
          delay: afterAnim(thinkTime(this.botLevel(p)!)),
          run: () => {
            if (this.turn !== t || this.phase !== 'shooting') return;
            const level = this.botLevel(p);
            if (!level) return; // Mensch ist zurück
            const s = chooseShot(this.corks, t.corkId, t.seat, level, this.penaltyNow(), Math.random, chaosPhysics(this.chaos));
            if (this.settings.promille) {
              // Bots sind auch nicht nüchtern: Richtung wackelt je nach getrunkenem Bier
              const a = (Math.random() * 2 - 1) * promilleWobble(1 - this.beer[t.seat]);
              const c = Math.cos(a), si = Math.sin(a);
              [s.vx, s.vy] = [s.vx * c - s.vy * si, s.vx * si + s.vy * c];
            }
            // Bots wissen: Voll durchziehen lässt den Korken flippen – also knapp darunter bleiben
            const sp = Math.hypot(s.vx, s.vy), cap = MAX_SPEED * (FLIP_FULL - 0.01);
            if (this.settings.flip && sp > cap) { s.vx *= cap / sp; s.vy *= cap / sp; }
            this.shoot(p, s.x, s.y, s.vx, s.vy);
          },
        };
      }
      case 'omer': {
        // Bot-Teams entscheiden selbst; ist ein Mensch im Team (und verbunden), entscheidet er.
        const team = this.omer?.ask.find((t) => !this.teamPlayers(t).some((h) => !this.botLevel(h) && h.connected));
        const p = team ? this.teamPlayers(team).find((b) => this.botLevel(b)) : undefined;
        if (!team || !p) return null;
        return {
          delay: afterAnim(2600 + Math.random() * 2400),
          run: () => {
            if (this.phase !== 'omer' || !this.omer?.ask.includes(team)) return;
            const victim = otherTeam(team);
            const beerLeft = SEATS.filter((s) => seatTeam(s) === victim).reduce((a, s) => a + this.beer[s], 0);
            const level = this.botLevel(p);
            if (!level) return;
            this.omerDecide(p, botOmer(level, this.owed[victim], beerLeft, Math.random, sipShare(this.settings)));
          },
        };
      }
      case 'drinking': {
        // Bots trinken die Schlücke, die ihnen zugeteilt sind, in festem Takt. Ist der menschliche
        // Teamkollege weg, übernimmt der Bot auch dessen Schlücke.
        let best: { delay: number; team: Team; p: ServerPlayer; take: Seat } | null = null;
        for (const team of TEAMS) {
          if (this.owed[team] <= 0 || this.planOpen.includes(team)) continue;
          for (const p of this.teamPlayers(team)) {
            const seat = p.seat!;
            if (!this.botLevel(p) || this.beer[seat] <= 0) continue;
            const mate = this.bySeat(MATE[seat]);
            let take: Seat | null = null;
            let delay = 0;
            if (this.drinkPlan[seat] > 0) { take = seat; delay = Math.max(0, this.nextBotSip[team] - now); }
            else if (this.drinkPlan[MATE[seat]] > 0 && (!mate || (!mate.bot && !mate.connected))) { take = MATE[seat]; delay = afterAnim(2400 + Math.random() * 1400); }
            if (take && (!best || delay < best.delay)) best = { delay, team, p, take };
          }
        }
        if (!best) return null;
        const { team, p, take } = best;
        return {
          delay: best.delay,
          run: () => {
            const seat = p.seat!;
            const level = this.botLevel(p);
            if (!level || this.phase !== 'drinking' || this.owed[team] <= 0 || this.beer[seat] <= 0 || this.drinkPlan[take] <= 0) return;
            if (take !== seat) { this.drinkPlan[take]--; this.drinkPlan[seat]++; }
            this.nextBotSip[team] = Date.now() + 3600 + Math.random() * 1200;
            const ref = this.sipRef();
            const s = ref ? botSipFor(level, this.beer[seat], ref, Math.random, sipShare(this.settings)) : botSip(level, this.beer[seat], Math.random, sipShare(this.settings));
            this.applySip(seat, s.amount, s.choked);
            this.broadcast();
          },
        };
      }
    }
    return null;
  }

  // ---------- Emoji-Reaktionen ----------
  react(p: ServerPlayer, emoji: string) {
    if (!(REACTIONS as readonly string[]).includes(emoji)) throw new GameError('Unbekanntes Emoji.');
    const now = Date.now();
    if (now - (this.lastReact.get(p.id) ?? 0) < 300) return; // still ignorieren
    this.lastReact.set(p.id, now);
    this.emit('react', { seat: p.seat, name: p.name, emoji });
  }
  /** Bots werfen auch mal ein Emoji. */
  private botReact(emoji: string, who: (p: ServerPlayer) => boolean, chance: number) {
    if (this.fastBots || this.disposed || Math.random() > chance) return;
    const bots = this.players.filter((p) => p.bot && p.seat && who(p));
    if (!bots.length) return;
    const bot = bots[Math.floor(Math.random() * bots.length)];
    const t = setTimeout(() => { if (!this.disposed) this.emit('react', { seat: bot.seat, name: bot.name, emoji }); },
      Math.max(0, this.animUntil - Date.now()) + 300 + Math.random() * 900);
    t.unref?.();
  }

  // ---------- Chat ----------
  sendChat(p: ServerPlayer, raw: string) {
    const text = raw.replace(/[\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim().slice(0, CHAT_MAX_LEN);
    if (!text) throw new GameError('Leere Nachricht.');
    const now = Date.now();
    if (now - (this.lastChat.get(p.id) ?? 0) < 700) throw new GameError('Nicht so schnell – erst mal trinken. 🍺');
    this.lastChat.set(p.id, now);
    this.lastActivity = now;
    this.pushChat(p, text);
    // Bots lassen das nicht unkommentiert
    if (!p.bot) this.botBanter('konter', (b) => b !== p, 0.35, p);
  }
  private pushChat(p: ServerPlayer, text: string) {
    const msg: ChatMsg = { id: ++this.chatId, name: p.name, seat: p.seat, bot: !!p.bot, text, at: Date.now() };
    this.chat.push(msg);
    if (this.chat.length > 60) this.chat.splice(0, this.chat.length - 60);
    // eigenes Event: kommt sofort an, auch während Animationen laufen
    this.emit('chat', msg);
  }
  /** Ab und zu gibt ein Bot seinen Senf dazu. */
  private botBanter(kind: SpruchArt, who: (p: ServerPlayer) => boolean, chance = 0.45, target?: ServerPlayer) {
    if (this.fastBots || this.disposed) return;
    // Derbe Bots reißen öfter das Maul auf
    const ton = this.settings.botTon ?? 'frech';
    if (Math.random() > Math.min(0.9, ton === 'derb' ? chance * 1.4 : chance)) return;
    const bots = this.players.filter((p) => p.bot && p.seat && who(p));
    if (!bots.length) return;
    const bot = bots[Math.floor(Math.random() * bots.length)];
    // Wen der Spruch trifft: ein Mensch aus dem anderen Team (sonst irgendein Mensch)
    const humans = this.players.filter((p) => p.seat && !p.bot && !p.twinOf);
    const foes = humans.filter((p) => seatTeam(p.seat!) !== seatTeam(bot.seat!));
    const pool = target ? [target] : foes.length ? foes : humans;
    const victim = pool.length ? pool[Math.floor(Math.random() * pool.length)] : null;
    const line = spruch(ton, kind, victim?.name ?? null);
    if (!line) return;
    const t = setTimeout(() => { if (!this.disposed && this.players.includes(bot)) this.pushChat(bot, line); },
      Math.max(0, this.animUntil - Date.now()) + 1000 + Math.random() * 1500);
    t.unref?.();
  }

  // ---------- Hilfen ----------
  private later(ms: number, fn: () => void) {
    this.timers.push(setTimeout(() => { fn(); this.broadcast(); }, ms));
  }
  private clearTimers() {
    this.timers.forEach(clearTimeout);
    this.timers = [];
  }
  private announce(text: string, tone: Announcement['tone'], sub?: string, big = false) {
    this.announcements.push({ id: ++this.annId, text, sub, tone, big });
    if (this.announcements.length > 12) this.announcements.splice(0, this.announcements.length - 12);
  }
  private addLog(s: string) {
    this.log.push(s);
    if (this.log.length > 60) this.log.splice(0, this.log.length - 60);
  }

  /** Zustand für alle. Mit `withChat` auch der Chat-Verlauf (nur für neu Beigetretene). */
  publicState(withChat = false): GameState {
    return {
      code: this.code,
      solo: this.solo,
      settings: this.settings,
      phase: this.phase,
      players: this.players.map((p) => ({ id: p.id, name: p.name, seat: p.seat, connected: p.connected, isHost: p.id === this.hostId, bot: !!p.bot,
        cork: p.look?.cork ?? 'pils', bottle: p.look?.bottle ?? 'pils', title: p.bot ? null : p.look?.title ?? null,
        standIn: !!p.standIn, twinOf: p.twinOf ?? null, avatar: avatarUrl(byId(this.ownerOf(p).accountId ?? '')),
        tisch: p.bot ? null : tischLabelOf(this.ownerOf(p).accountId), deko: !p.bot && dekoOf(byId(this.ownerOf(p).accountId ?? '')),
        wanted: p.bot || p.twinOf ? 0 : bountyOn(this.ownerOf(p).accountId ?? '') })),
      round: this.round,
      order: this.order,
      hand: this.hand,
      starterChooserTeam: this.starterChooserTeam,
      corks: this.corks,
      turn: this.turn,
      score: roundScore(this.corks),
      penalty: this.penalty,
      roundLeberknaller: this.roundLeberknaller,
      omerUsed: this.omerUsed,
      omer: this.omer,
      owed: this.owed,
      drinkPlan: this.drinkPlan,
      planOpen: this.planOpen,
      planDeadline: this.planDeadline,
      beer: this.beer,
      lastRound: this.lastRound,
      drinkGame: this.drinkGame,
      drinkGames: this.phase === 'drinking' ? this.drinkGames : [],
      drinkDeadline: this.drinkDeadline,
      winner: this.winner,
      log: this.log.slice(-30),
      announcements: this.announcements,
      chat: withChat ? this.chat.slice(-40) : undefined,
      votes: this.votes.map((v) => ({ id: v.id, seat: v.seat, name: v.name, drank: v.drank, measured: v.measured, deadline: v.deadline, voters: v.voters, voted: [...v.ballots.keys()] })),
      rematch: this.phase === 'gameOver' ? this.rematchVotes : [],
      chaos: this.chaos,
      stats: this.gameStats,
      tourney: this.tourney?.name ?? null,
    };
  }

  broadcast() {
    this.lastActivity = Date.now();
    if (this.connectedCount > 0) this.lastHumanSeen = Date.now();
    const key = `${this.phase}-${this.round}-${this.turnIndex}-${this.bonusCount}-${this.turn?.seat}-${this.hand?.hidden}`;
    if (key !== this.waitKey) {
      this.waitKey = key;
      this.waitingSince = Date.now();
    }
    this.emit('state', this.publicState());
    this.scheduleBots();
  }

  private waitKey = '';
  private waitingSince = Date.now();

  /**
   * Wächter gegen Hänger: Wer dran ist, aber länger als OFFLINE_SKIP_MS nicht verbunden ist,
   * verliert seinen Zug (bzw. es wird zufällig für ihn entschieden).
   */
  tick(now = Date.now()) {
    if (this.connectedCount > 0) this.lastHumanSeen = now;
    if (this.updateStandIns(now)) return;
    if (now - this.waitingSince < OFFLINE_SKIP_MS) return;
    // „online“ zählt auch, wer erst seit kurzem weg ist – oder für wen ein Ersatz-Bot spielt
    const online = (seat: Seat) => {
      const p = this.bySeat(seat);
      return !!p && (p.connected || !!p.standIn || now - p.offlineSince < OFFLINE_SKIP_MS);
    };
    const teamOnline = (team: Team) => SEATS.some((s) => seatTeam(s) === team && online(s));
    const pick = <T>(xs: T[]) => xs[Math.floor(Math.random() * xs.length)];
    try {
      if (this.phase === 'shooting' && this.turn && !online(this.turn.seat)) {
        this.addLog(`${this.nameOf(this.turn.seat)} ist nicht verbunden – der Schuss verfällt.`);
        if (this.turn.bonus) this.bonusCount++;
        else this.turnIndex++;
        this.turn = null;
        this.advance();
      } else if (this.phase === 'handHide' && this.hand && !online(this.hand.hiderSeat)) {
        this.hide(this.bySeat(this.hand.hiderSeat)!, pick<Hand>(['links', 'rechts']));
      } else if (this.phase === 'handGuess' && this.hand && !teamOnline(this.hand.guessingTeam)) {
        const p = this.players.find((x) => x.seat && seatTeam(x.seat) === this.hand!.guessingTeam)!;
        this.guess(p, pick<Hand>(['links', 'rechts']));
      } else if (this.phase === 'chooseStarter' && this.starterChooserTeam && !teamOnline(this.starterChooserTeam)) {
        const p = this.players.find((x) => x.seat && seatTeam(x.seat) === this.starterChooserTeam)!;
        this.chooseStarter(p, pick(SEATS));
      }
    } catch (e) {
      console.error('tick', e);
    }
  }

  /** Wer länger als STANDIN_MS offline ist, bekommt einen Ersatz-Bot. Gibt true zurück, wenn sich etwas geändert hat. */
  private updateStandIns(now: number) {
    if (this.phase === 'lobby' || this.phase === 'gameOver') return false;
    let changed = false;
    for (const p of this.players) {
      if (p.bot || p.twinOf || p.standIn || p.connected || now - p.offlineSince < STANDIN_MS || !p.seat) continue;
      p.standIn = true;
      this.syncTwins(p);
      changed = true;
      this.addLog(`🤖 ${p.name} ist offline – ein Bot spielt für ${p.name}, bis ${p.name} zurück ist.`);
      this.announce(`🤖 Bot übernimmt für ${p.name}`, 'neutral', 'Bis die Verbindung wieder da ist');
    }
    if (changed) this.broadcast();
    return changed;
  }

  dispose() {
    // Turnierraum verschwindet ohne Ergebnis (z. B. alle weg): das Los entscheidet
    this.tourneyDone(this.phase === 'gameOver' && this.winner ? this.players.find((x) => x.seat && !x.twinOf && seatTeam(x.seat) === this.winner)?.accountId ?? null : null);
    this.disposed = true;
    dropMarket(this.betKey);
    this.clearTimers();
    this.dropVotes();
    if (this.botTimer) clearTimeout(this.botTimer);
    this.botTimer = null;
  }
}

/** Zufälliges Trink-Minispiel, nicht zweimal hintereinander dasselbe. */
/** Erst alle fünf Minispiele in zufälliger Reihenfolge, dann wieder neu gemischt (nie zweimal dasselbe hintereinander). */
export function drinkOrder(first: MiniGameId, length = 15): MiniGameId[] {
  const shuffle = (a: MiniGameId[]) => {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  };
  const out: MiniGameId[] = [first, ...shuffle(MINIGAMES.filter((m) => m !== first))];
  while (out.length < length) {
    const next = shuffle([...MINIGAMES]);
    if (next[0] === out[out.length - 1]) next.push(next.shift()!);
    out.push(...next);
  }
  return out.slice(0, length);
}

/** Zufällige Chaos-Karte (nicht zweimal hintereinander dieselbe). */
export function drawChaos(prev?: Chaos['id'] | null, rng: () => number = Math.random): Chaos {
  const ids = CHAOS_IDS.filter((c) => c !== prev);
  const id = ids[Math.floor(rng() * ids.length)];
  if (id === 'bierlache') return { id, puddle: { x: Math.round(W * (0.3 + rng() * 0.4)), y: Math.round(H * (0.25 + rng() * 0.5)), r: 62 } };
  // Wind nur quer über den Tisch: hilft keinem Team mehr als dem anderen
  if (id === 'wind') return { id, wind: { x: 0, y: rng() < 0.5 ? -110 : 110 } };
  return { id };
}

export function pickMiniGame(prev: MiniGameId | null): MiniGameId {
  const options = MINIGAMES.filter((m) => m !== prev);
  return options[Math.floor(Math.random() * options.length)];
}
