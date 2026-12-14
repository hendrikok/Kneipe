import type { Brew } from './looks';
import type { SimEvent } from './physics';
// Gemeinsame Typen und Konstanten für Client und Server.

export type Team = 'rot' | 'blau';
export type Seat = 'rot1' | 'rot2' | 'blau1' | 'blau2';
export type Hand = 'links' | 'rechts';

export const SEATS: Seat[] = ['rot1', 'rot2', 'blau1', 'blau2'];
export const TEAMS: Team[] = ['rot', 'blau'];

export const seatTeam = (s: Seat): Team => (s.startsWith('rot') ? 'rot' : 'blau');
export const otherTeam = (t: Team): Team => (t === 'rot' ? 'blau' : 'rot');
export const TEAM_LABEL: Record<Team, string> = { rot: 'Rot', blau: 'Blau' };

/** Diagonal gegenüber (anderes Team). */
export const DIAGONAL: Record<Seat, Seat> = { rot1: 'blau2', blau2: 'rot1', rot2: 'blau1', blau1: 'rot2' };
/** Teamkollege. */
export const MATE: Record<Seat, Seat> = { rot1: 'rot2', rot2: 'rot1', blau1: 'blau2', blau2: 'blau1' };
/** Nächster Platz im Uhrzeigersinn: oben links → oben rechts → unten rechts → unten links. */
export const CLOCKWISE: Record<Seat, Seat> = { rot1: 'blau1', blau1: 'blau2', blau2: 'rot2', rot2: 'rot1' };

/** Reihenfolge einer Runde: Starter, diagonal Gegenüber, Teamkollege des Starters, der Übrige. */
export const orderFrom = (s: Seat): Seat[] => [s, DIAGONAL[s], MATE[s], MATE[DIAGONAL[s]]];

/** Chat-Nachricht im Raum. */
export interface ChatMsg {
  id: number;
  name: string;
  seat: Seat | null;
  bot?: boolean;
  text: string;
  at: number;
}
export const CHAT_MAX_LEN = 200;

export const SEAT_LABEL: Record<Seat, string> = {
  rot1: 'Rot 1 (oben links)',
  rot2: 'Rot 2 (unten links)',
  blau1: 'Blau 1 (oben rechts)',
  blau2: 'Blau 2 (unten rechts)',
};

// ---- Spielfeld (Welt-Einheiten, ca. 1 Einheit = 1 mm) ----
export const W = 1000;
export const H = 500;
export const CORK_R = 13; // Kronkorken-Radius
export const BOTTLE_R = 26; // Flaschen-Radius
export const GAP = 32; // Lücke zwischen den Flaschen (etwas größer als ein Kronkorken)
export const GOAL_X: Record<Team, number> = { rot: 72, blau: 928 };
export const CORNER_R = 60; // Abrundung an den Ecken: klein wie auf dem echten Brett, der Korken liegt direkt auf der Ecke

// ---- Physik ----
export const DECEL = 520; // Gleitreibung (Einheiten/s²)
export const MAX_SPEED = 1250;

// ---- Regeln ----
/** Größter möglicher Schluck in Prozent eines Biers – einstellbar zwischen 20 und 35. */
export const SIP_PCT_MIN = 20;
export const SIP_PCT_MAX = 35;
export const SIP_PCT_DEFAULT = 25;
export const MAX_SIP = SIP_PCT_DEFAULT / 100; // Standard (z. B. für die Übungen)
export const sipShare = (s: { sipMax: number }) => s.sipMax / 100;
export const CHOKE_SIP = 0.02; // Verschluckt: nur ein Mini-Schluck
export const DRINK_TIMEOUT_MS = 75_000;

// ---- Echt-Bier ----
/** Inhalt einer Flasche in ml (Standard 0,33 l). */
export const BOTTLE_ML = 330;
/** Echt-Bier: Flaschengrößen, mit denen die Gruppe spielen kann (ml). */
export const BOTTLE_SIZES = [200, 330, 500] as const;
export type BottleMl = (typeof BOTTLE_SIZES)[number];
/** „0,2“, „0,33“ oder „0,5“ (Liter). */
export const bottleLabel = (ml: number) => (ml === 200 ? '0,2' : ml === 500 ? '0,5' : '0,33');
/** In echt trinken und eintragen dauert länger: Zeit bis nur noch „genippt“ gilt. */
export const REAL_DRINK_TIMEOUT_MS = 5 * 60_000;
/** Beweisfoto: höchstens so groß (Data-URL-Länge). */
export const PROOF_MAX = 90_000;
/** Ein Beweisfoto für alle am Tisch (mit Abstimmung, wenn andere Menschen am Tisch sind). */
export interface ProofMsg { seat: Seat; name: string; image: string; drank: number; left: number; measured: number | null; vote: string | null }
/** So lange darf der Tisch über ein Beweisfoto abstimmen. */
export const VOTE_MS = 30_000;
/** Laufende Abstimmung „Stimmt die Angabe?“ – wer wie gestimmt hat, bleibt geheim. */
export interface VoteView {
  id: string;
  seat: Seat;
  name: string;
  /** Angegeben getrunken (ml). */
  drank: number;
  /** Was der Trinker selbst am Foto gemessen hat (ml), falls er gemessen hat. */
  measured: number | null;
  deadline: number;
  /** Wer abstimmen darf / schon abgestimmt hat (Spieler-ids). */
  voters: string[];
  voted: string[];
}
/** Ein Beweisfoto lebt nur im Browser der anderen und verschwindet spätestens mit dem Spielende. */
export const MAX_BONUS_PER_ROUND = 8;
/** Bedenkzeit fürs Omern nach jeder Runde. */
export const OMER_MS = 12_000;

// ---- Einstellungen ----
export type DrinkDifficulty = 'leicht' | 'mittel' | 'schwer';
export type BotLevel = 'leicht' | 'mittel' | 'schwer' | 'profi';
export const DRINK_DIFFICULTIES: DrinkDifficulty[] = ['leicht', 'mittel', 'schwer'];
export const BOT_LEVELS: BotLevel[] = ['leicht', 'mittel', 'schwer', 'profi'];
/** Wie Bots im Chat reden: nett, frech oder derb (beleidigend). */
export type BotTon = 'nett' | 'frech' | 'derb';
export const BOT_TONS: BotTon[] = ['nett', 'frech', 'derb'];
export const BOT_TON_LABEL: Record<BotTon, string> = { nett: '😇 Nett', frech: '😏 Frech', derb: '🤬 Derb' };
export const LEVEL_LABEL: Record<BotLevel, string> = { leicht: 'Leicht', mittel: 'Mittel', schwer: 'Schwer', profi: 'Profi' };

/** Zeitlupe: aus, nur bei Leberknallern oder bei allen großen Momenten (Leberknaller, Dreier, Abwehr). */
export type Slowmo = 'aus' | 'leberknaller' | 'highlights';
export const SLOWMOS: Slowmo[] = ['aus', 'leberknaller', 'highlights'];
/** Tempo der Zeitlupe (1 = normal). */
export const SLOWMO_RATE = 0.35;
/** Tisch-Look für alle am Tisch. */
/** neon gibt es nur im Korken-Shop. */
export type TableTheme = 'kneipe' | 'biergarten' | 'wiesn' | 'neon';
export const THEMES: TableTheme[] = ['kneipe', 'biergarten', 'wiesn', 'neon'];
export const THEME_LABEL: Record<TableTheme, string> = { kneipe: '🍺 Kneipe', biergarten: '🌳 Biergarten', wiesn: '🥨 Wiesn', neon: '🌃 Neon' };
/** 2 gegen 2 oder 1 gegen 1 (dann spielt jeder beide Ecken seines Teams). */
export type GameMode = '2v2' | '1v1';
export const MODES: GameMode[] = ['2v2', '1v1'];

export interface RoomSettings {
  /** Wie schwer die Trink-Minispiele sind. */
  drinkDifficulty: DrinkDifficulty;
  /** Strafschlücke pro Leberknaller. */
  penalty: number;
  /** Stärke der Bots (Solo und Ersatz-Bots). */
  botLevel: BotLevel;
  /** Wie Bots im Chat reden (derb = beleidigend). */
  botTon: BotTon;
  /** Promille-Modus: je leerer dein Bier, desto mehr wackelt das Zielen. */
  promille: boolean;
  /** Größter Schluck in Prozent eines Biers (20–35). */
  sipMax: number;
  /** Zeitlupen-Wiederholung nach großen Momenten. */
  slowmo: Slowmo;
  /** Tisch-Look (darf jeder am Tisch wechseln). */
  theme: TableTheme;
  /** Chaos-Runden: jede Runde eine zufällige Sonderregel. */
  chaos: boolean;
  mode: GameMode;
  /** Öffentlich: steht in der Liste der offenen Lobbys. Privat: nur mit Code oder Einladung. */
  public: boolean;
  /**
   * Echt-Bier: Geschnippt wird im Spiel, getrunken in echt aus einer Flasche (siehe bottle) – ohne Minispiel.
   * Ein echter Schluck ist so groß, wie man ihn nimmt (die Schluckgröße gilt dann nur für Bots).
   * Wer trinkt, trägt danach ein, wie viel er getrunken hat. Bots trinken weiter virtuell.
   */
  real: boolean;
  /** Echt-Bier: Flaschengröße der Gruppe in ml (0,2 / 0,33 / 0,5 l). */
  bottle: BottleMl;
  /** Flip-Korken: Mit 1/25 Chance (bei 100 % Stärke immer) klappt der Korken beim Schnippen um und schlingert außer Kontrolle. */
  flip: boolean;
}
export const DEFAULT_SETTINGS: RoomSettings = {
  drinkDifficulty: 'mittel', penalty: 5, botLevel: 'mittel', botTon: 'frech', promille: false, sipMax: 25, slowmo: 'leberknaller', theme: 'kneipe', chaos: false, mode: '2v2', public: true, real: false, bottle: 330, flip: true,
};
export const PENALTY_MIN = 0;
export const PENALTY_MAX = 15;

/** Bereinigt Einstellungen vom Client. */
export function cleanSettings(input: Partial<RoomSettings> | undefined, base: RoomSettings = DEFAULT_SETTINGS): RoomSettings {
  const s = { ...DEFAULT_SETTINGS, ...base };
  if (input?.drinkDifficulty && DRINK_DIFFICULTIES.includes(input.drinkDifficulty)) s.drinkDifficulty = input.drinkDifficulty;
  if (input?.botLevel && BOT_LEVELS.includes(input.botLevel)) s.botLevel = input.botLevel;
  if (input?.botTon && BOT_TONS.includes(input.botTon)) s.botTon = input.botTon;
  if (!BOT_TONS.includes(s.botTon)) s.botTon = 'frech';
  if (typeof input?.promille === 'boolean') s.promille = input.promille;
  if (input?.slowmo && SLOWMOS.includes(input.slowmo)) s.slowmo = input.slowmo;
  if (input?.theme && THEMES.includes(input.theme)) s.theme = input.theme;
  if (typeof input?.chaos === 'boolean') s.chaos = input.chaos;
  if (typeof input?.flip === 'boolean') s.flip = input.flip;
  if (typeof input?.public === 'boolean') s.public = input.public;
  if (typeof input?.real === 'boolean') s.real = input.real;
  if (input?.bottle !== undefined && (BOTTLE_SIZES as readonly number[]).includes(Number(input.bottle))) s.bottle = Number(input.bottle) as BottleMl;
  if (!(BOTTLE_SIZES as readonly number[]).includes(s.bottle)) s.bottle = 330;
  if (input?.mode && MODES.includes(input.mode)) s.mode = input.mode;
  if (input?.sipMax !== undefined && Number.isFinite(Number(input.sipMax))) {
    s.sipMax = Math.max(SIP_PCT_MIN, Math.min(SIP_PCT_MAX, Math.round(Number(input.sipMax))));
  }
  if (input?.penalty !== undefined && Number.isFinite(Number(input.penalty))) {
    s.penalty = Math.max(PENALTY_MIN, Math.min(PENALTY_MAX, Math.round(Number(input.penalty))));
  }
  return s;
}

// ---- Trink-Minispiele ----
export type MiniGameId = 'exmeter' | 'zielwasser' | 'ruhigehand' | 'gluckgluck' | 'luftanhalten' | 'zapfhahn' | 'anstossen' | 'reflex' | 'bierdeckel' | 'rutsche';
export const MINIGAMES: MiniGameId[] = ['exmeter', 'zielwasser', 'ruhigehand', 'gluckgluck', 'luftanhalten', 'zapfhahn', 'anstossen', 'reflex', 'bierdeckel', 'rutsche'];
export const MINIGAME_TITLE: Record<MiniGameId, string> = {
  exmeter: 'Ex-Meter',
  zielwasser: 'Zielwasser',
  ruhigehand: 'Ruhige Hand',
  gluckgluck: 'Gluck-Gluck',
  luftanhalten: 'Luft anhalten',
  zapfhahn: 'Zapfhahn',
  anstossen: 'Anstoßen',
  reflex: 'Prost-Reflex',
  bierdeckel: 'Bierdeckel-Turm',
  rutsche: 'Tresen-Rutsche',
};

/** Wie ein Trinkversuch schiefgehen kann (für Anzeige und Log). */
export type SipFail = 'verschluckt' | 'daneben' | 'verschuettet' | 'takt' | 'luft' | 'zufrueh' | 'umgekippt';
export const SIP_FAILS: SipFail[] = ['verschluckt', 'daneben', 'verschuettet', 'takt', 'luft', 'zufrueh', 'umgekippt'];
export const FAIL_LOG: Record<SipFail, string> = {
  verschluckt: 'hat sich verschluckt! 🤧',
  daneben: 'hat danebengezielt – nur genippt.',
  verschuettet: 'hat verschüttet! 💦',
  takt: 'ist aus dem Takt gekommen – nur genippt.',
  luft: 'hat keine Luft mehr! 😮‍💨',
  zufrueh: 'war zu früh dran – nur genippt.',
  umgekippt: 'hat den Turm umgeworfen! 🫨',
};

export interface Cork {
  id: string;
  x: number;
  y: number;
  /** Ursprünglicher Besitzer (Ecke, von der er zuerst geschnippt wird). */
  owner: Seat;
  /** Team, für das der Korken zählt (wer ihn zuletzt geschnippt hat). */
  team: Team;
  /** Wer ihn zuletzt geschnippt hat. */
  shooter: Seat;
  shot: boolean;
  /** Auf der Ecke von einem anderen Korken berührt: darf nicht mehr verschoben werden. */
  touched: boolean;
  onTable: boolean;
}

export type Phase = 'lobby' | 'handHide' | 'handGuess' | 'chooseStarter' | 'shooting' | 'omer' | 'drinking' | 'gameOver';

export interface PublicPlayer {
  id: string;
  name: string;
  seat: Seat | null;
  connected: boolean;
  isHost: boolean;
  bot: boolean;
  /** Korken- und Flaschendesign, Titel (null bei Bots). */
  cork: Brew;
  bottle: Brew;
  title: string | null;
  /** Stammtisch (null bei Bots oder ohne Stammtisch). */
  tisch: TischTag | null;
  /** Profil-Rahmen + Hut aus dem Korken-Shop. */
  deko: boolean;
  /** Kopfgeld auf diesen Spieler (Korken, 0 = nicht gesucht). */
  wanted?: number;
  /** Offline – ein Ersatz-Bot spielt, bis er zurück ist. */
  standIn: boolean;
  /** 1 gegen 1: zweite Ecke eines Spielers (id des Spielers, der sie steuert). */
  twinOf: string | null;
  /** Profilbild (Adresse) oder null. */
  avatar: string | null;
}

/** Was ein Spieler in diesem Spiel geschafft hat (für die Ranglisten am Spielende). */
export interface SeatStats {
  points: number;
  leberknaller: number;
  ownGoals: number;
  sips: number;
  drunk: number;
  bestSip: number;
  chokes: number;
  /** Abgewehrte Punkte des Gegners. */
  defended: number;
}
export const emptySeatStats = (): SeatStats => ({ points: 0, leberknaller: 0, ownGoals: 0, sips: 0, drunk: 0, bestSip: 0, chokes: 0, defended: 0 });

// ---- Chaos-Runden ----
export type ChaosId = 'glatt' | 'bierlache' | 'wind' | 'doppelt' | 'dreifach';
export const CHAOS_IDS: ChaosId[] = ['glatt', 'bierlache', 'wind', 'doppelt', 'dreifach'];
export interface Chaos {
  id: ChaosId;
  /** Bierlache: klebriger Kreis, in dem die Korken stark bremsen. */
  puddle?: { x: number; y: number; r: number };
  /** Rückenwind: ständige Beschleunigung (Einheiten/s²) auf rollende Korken. */
  wind?: { x: number; y: number };
}
export const CHAOS_INFO: Record<ChaosId, { icon: string; name: string; text: string }> = {
  glatt: { icon: '🧊', name: 'Glatter Tisch', text: 'Frisch gewischt: Die Korken rutschen fast doppelt so weit.' },
  bierlache: { icon: '🍺', name: 'Bierlache', text: 'Klebrige Pfütze auf dem Tisch – wer reinrollt, bleibt fast stehen.' },
  wind: { icon: '🌬️', name: 'Rückenwind', text: 'Ein Ventilator schiebt rollende Korken in Pfeilrichtung.' },
  doppelt: { icon: '2️⃣', name: 'Doppelte Punkte', text: 'Diese Runde zählt jeder Punkt doppelt.' },
  dreifach: { icon: '💥', name: 'Leberknaller ×3', text: 'Diese Runde kostet jeder Leberknaller dreifach Strafe.' },
};

export interface Turn {
  seat: Seat;
  corkId: string;
  canMove: boolean;
  bonus: boolean;
}

export interface RoundResult {
  round: number;
  points: Record<Team, number>;
  /** Mit Strafschlücken verrechnet (wird nicht getrunken). */
  deducted: Record<Team, number>;
  /** Leberknaller dieser Runde im Tor des Teams. */
  leberknaller: Record<Team, number>;
  /** Geomerte Teams: so viele Schlücke durften sie nicht trinken. */
  omered: Partial<Record<Team, number>>;
}

/** Bedenkzeit nach der Runde: Wer darf noch omern? */
export interface OmerWindow {
  deadline: number;
  /** Teams, die sich noch entscheiden können. */
  ask: Team[];
}

/** Große Ansage auf dem Spielfeld (Treffer, Leberknaller, Omern …). */
export interface Announcement {
  id: number;
  text: string;
  sub?: string;
  tone: Team | 'gold' | 'bad' | 'neutral';
  /** Wichtiger Moment: größer und länger sichtbar. */
  big?: boolean;
}

export interface GameState {
  code: string;
  solo: boolean;
  settings: RoomSettings;
  phase: Phase;
  players: PublicPlayer[];
  round: number;
  order: Seat[];
  hand: { hiderSeat: Seat; guessingTeam: Team; hidden: boolean; guess: Hand | null; actual: Hand | null; correct: boolean | null } | null;
  starterChooserTeam: Team | null;
  corks: Cork[];
  turn: Turn | null;
  score: Record<Team, number>;
  /** Offene Strafschlücke: werden mit den Punkten verrechnet, auch in derselben Runde. */
  penalty: Record<Team, number>;
  /** Leberknaller der laufenden Runde im Tor des Teams. */
  roundLeberknaller: Record<Team, number>;
  /** Hat das Team sein Omern in diesem Spiel schon benutzt? */
  omerUsed: Record<Team, boolean>;
  omer: OmerWindow | null;
  owed: Record<Team, number>;
  /** Wer wie viele der offenen Schlücke trinkt. Solange ein Team noch wählt: der Vorschlag. */
  drinkPlan: Record<Seat, number>;
  /** Teams, die gerade per Knopfdruck festlegen, wer trinkt – vorher darf dort keiner trinken. */
  planOpen: Team[];
  planDeadline: number | null;
  beer: Record<Seat, number>;
  lastRound: RoundResult | null;
  drinkGame: MiniGameId | null;
  /** Reihenfolge der Minispiele in dieser Trinkrunde: jeder Schluck ein anderes (beginnt mit drinkGame). */
  drinkGames: MiniGameId[];
  drinkDeadline: number | null;
  winner: Team | null;
  log: string[];
  /** Die letzten Ansagen, mit fortlaufender id. */
  announcements: Announcement[];
  /** Die letzten Chat-Nachrichten (neue kommen zusätzlich als eigenes Ereignis). */
  /** Chat-Verlauf: nur beim Betreten des Raums dabei, danach kommen neue Nachrichten einzeln. */
  chat?: ChatMsg[];
  /** Echt-Bier: laufende Abstimmungen über Beweisfotos. */
  votes: VoteView[];
  /** Wer nach Spielende eine Revanche will (Spieler-ids). */
  rematch: string[];
  /** Sonderregel der laufenden Runde (Chaos-Runden). */
  chaos: Chaos | null;
  /** Bilanz pro Platz in diesem Spiel. */
  stats: Partial<Record<Seat, SeatStats>>;
  /** Turnierspiel: Name (Runde) – Plätze fest, startet von selbst. */
  tourney?: string | null;
}

export interface ShotAnimation {
  ids: string[];
  /** Pro Frame: [x0, y0, x1, y1, ...]; null/NaN = Korken weg. */
  frames: (number | null)[][];
  shooter: Seat;
  /** Geräusche: Zusammenstöße, Flaschen, Leberknaller, vom Tisch. */
  events?: SimEvent[];
  /** Zeitlupe: diese Frames danach nochmal langsam zeigen. */
  replay?: { from: number; to: number; label: string };
  /** Flip-Korken: dieser Korken klappt in den ersten Frames um und überschlägt sich. */
  flip?: { id: string; frames: number };
}

// ---- Emoji-Reaktionen ----
export const REACTIONS = ['🍺', '🔥', '👏', '😂', '😱', '🫣', '🤡', '💀'] as const;
export interface ReactMsg { seat: Seat | null; name: string; emoji: string }

/** Promille-Modus: Wackeln beim Zielen (Bogenmaß) je nach getrunkenem Anteil 0–1. */
export const promilleWobble = (drunk: number) => Math.max(0, Math.min(1, drunk)) * 0.2;
/** Anzeige in ‰ (rein zum Spaß). */
export const promilleValue = (drunk: number) => Math.max(0, Math.min(1, drunk)) * 1.8;

export interface PlayerStats {
  name: string;
  games: number;
  wins: number;
  points: number;
  leberknaller: number;
  ownGoals: number;
  sips: number;
  drunk: number;
  bestSip: number;
  chokes: number;
  // Abgewehrte Punkte des Gegners.
  defended: number;
  // Spiele im September/Oktober (Wiesn-Zeit) und im Dezember (Glühwein-Zeit).
  wiesn: number;
  winter: number;
}

// ---- Konten ----
export const NAME_MIN = 3;
export const NAME_MAX = 16;
export const PASS_MIN = 6;
export const PASS_MAX = 100;
/** Prüft einen Namen; gibt eine Fehlermeldung zurück oder null. */
export function checkName(n: string): string | null {
  if (n.length < NAME_MIN) return `Der Name braucht mindestens ${NAME_MIN} Zeichen.`;
  if (n.length > NAME_MAX) return `Der Name darf höchstens ${NAME_MAX} Zeichen haben.`;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} ._-]*$/u.test(n)) return 'Erlaubt sind Buchstaben, Ziffern, Leerzeichen und . _ -';
  return null;
}

/** Was der Browser von seinem Konto sieht. */
export interface AccountView {
  id: string;
  name: string;
  avatar: string | null;
  all: PlayerStats;
  online: PlayerStats;
  cork: import('./looks').Brew;
  bottle: import('./looks').Brew;
  title: string | null;
  /** Betreiber-Konto: sieht das Support-Postfach. */
  admin?: boolean;
  /** Eigener Stammtisch oder null. */
  tisch?: MyTisch | null;
  /** Offene Beitrittsanfrage an einen Stammtisch. */
  tischPending?: TischBadge | null;
  /** Kronkorken (Währung der Kneipe) und gekaufte Sachen aus dem Shop. */
  korken: number;
  items: string[];
  deko: boolean;
  slotSkin: import('./korken').SlotSkin;
  /** Tagesbonus kann abgeholt werden. */
  bonusReady: boolean;
  /** Selbst angegeben: so viele Schlücke braucht man normalerweise für ein Bier (0,33 l). null = keine Angabe. */
  sipsPerBeer: number | null;
  /** Eigene Rakete gekauft, und wo die Kneipe gerade steht (nur Aussehen). */
  rakete?: boolean;
  uboot?: boolean;
  ort?: import('./weltraum').Ort;
  zeitmaschine?: boolean;
  zeit1985?: boolean;
  /** Eigene Kneipe eröffnet. */
  bar?: boolean;
  /** Hinterzimmer: was gerade wirkt und bis wann (Zeitstempel). */
  rausch?: Partial<Record<import("./korken").DrogeId, number>>;
  /** Diebstähle gegen mich (oder meinen Stammtisch), bei denen noch eine Schlägerei geht. */
  klauOpen?: number;
  /** Ungelesene private Nachrichten. */
  dmUnread?: number;
  /** Neue Einladungen im Einladungen-Ordner. */
  invUnread?: number;
  /** Neue Antworten des Wirts auf eigene Hilfe-Anfragen und Vorschläge. */
  supportNew?: number;
}
/** Erlaubte Angabe „Schlücke pro Bier“. */
export const SIPS_PER_BEER_MIN = 1;
export const SIPS_PER_BEER_MAX = 40;
/** tisch = Stammtisch am Namen oder null, deko = Profil-Rahmen + Hut. */
export interface FriendInfo { id: string; name: string; avatar: string | null; online: boolean; title: string; tisch: TischTag | null; deko?: boolean;
  /** Wo er gerade ist (nur online): z. B. „🎯 spielt Dart“ oder „📋 im Menü“. */
  wo?: string;
  /** Zuletzt da (ms), nur wenn offline. */
  seen?: number }
export interface FriendsView { friends: FriendInfo[]; incoming: FriendInfo[]; outgoing: FriendInfo[] }
/** Eine offene Lobby in der Liste „Online spielen“. */
export interface RoomInfo { code: string; host: string; hostAvatar: string | null; players: number; seats: number; mode: GameMode; chaos: boolean }
/** Einladung eines Freundes – oder über den Stammtisch-Chat (via = „🍻 Name“ des Stammtischs). */
export interface InviteMsg { from: string; avatar: string | null; code: string; via?: string; /** Spieltisch (Mäxchen, Dart) statt Leberschuss-Raum. */ game?: import('./korken').TableGame;
  /** Eintrag im Einladungen-Ordner. */ id?: string; at?: number }
/** Einladung im Einladungen-Ordner. */
export interface InviteView extends InviteMsg { id: string; at: number }

// ---- Echt-Bier: Prognose, wie viele Schlücke ein Spieler noch bis zur leeren Flasche braucht ----
/** Annahme für einen typischen Schluck, solange am Tisch noch keiner getrunken hat. */
export const SIP_GUESS_ML = 30;
export interface SipForecast {
  /** Restbier in ml. */
  leftMl: number;
  /** Angenommene ml pro Schluck. */
  perSip: number;
  /** Voraussichtliche Schlücke bis leer (0 = schon leer). */
  sips: number;
  /** Woher die Schluckgröße kommt: eigene Schlücke, Tisch-Schnitt oder Annahme. */
  basis: 'eigen' | 'tisch' | 'annahme';
  /** Wie viele Schlücke in die Schluckgröße eingeflossen sind. */
  samples: number;
}
export function sipForecast(seat: Seat, beer: Record<Seat, number>, stats: Partial<Record<Seat, SeatStats>>, bottle: number = BOTTLE_ML): SipForecast {
  const BOTTLE_ML = bottle;
  const leftMl = Math.max(0, Math.round((beer[seat] ?? 0) * BOTTLE_ML));
  const own = stats[seat];
  let perSip = SIP_GUESS_ML, basis: SipForecast['basis'] = 'annahme', samples = 0;
  if (own && own.sips > 0 && own.drunk > 0) {
    perSip = (own.drunk * BOTTLE_ML) / own.sips; basis = 'eigen'; samples = own.sips;
  } else {
    let ml = 0, n = 0;
    for (const s of SEATS) { const st = stats[s]; if (st && st.sips > 0 && st.drunk > 0) { ml += st.drunk * BOTTLE_ML; n += st.sips; } }
    if (n > 0) { perSip = ml / n; basis = 'tisch'; samples = n; }
  }
  perSip = Math.max(1, Math.round(perSip));
  const sips = leftMl <= 0 ? 0 : Math.max(1, Math.round(leftMl / perSip));
  return { leftMl, perSip, sips, basis, samples };
}

// ---- Support: Hilfe und Vorschläge an den Betreiber ----
export type SupportKind = 'hilfe' | 'vorschlag';
export const SUPPORT_KINDS: SupportKind[] = ['hilfe', 'vorschlag'];
export const SUPPORT_MIN = 3;
export const SUPPORT_MAX = 1000;
/** Eine Nachricht im Postfach des Betreibers. */
export interface SupportMsg {
  id: number;
  kind: SupportKind;
  text: string;
  /** Zeitpunkt (ms). */
  at: number;
  read: boolean;
  from: { id: string; name: string; avatar: string | null };
  /** Antwort des Wirts (falls schon geantwortet). */
  reply?: { text: string; at: number } | null;
  /** Für den Absender: Antwort noch nicht gesehen. */
  fresh?: boolean;
}

// ---- Stammtische: feste Gruppen in der Kneipe ----
export const TISCH_NAME_MIN = 3;
export const TISCH_NAME_MAX = 24;
export const TISCH_MAX_MEMBERS = 30;
export const TISCH_CHAT_MAX = 300;
/** Extra-Punkte für den Stammtisch, wenn ein Mitglied ein Online-Spiel gewinnt. */
export const TISCH_WIN_BONUS = 5;
export const TISCH_ICONS = ['🍻', '🍺', '🍷', '🥃', '🍸', '🎯', '🎲', '🃏', '🎳', '⚽', '🎸', '🦊', '🐻', '🐗', '🦉', '🔥', '👑', '🍀', '⚓', '🌭'];
/** Kurzform eines Stammtischs (am Namen, in Listen). color = Wimpel-Farbe. */
export interface TischBadge { id: string; name: string; icon: string; color?: string | null }
/** Stammtisch-Schild am Namen. */
export interface TischTag { icon: string; name: string; color?: string | null }
/** Rollen am Stammtisch: genau ein Wirt, die übrigen Ämter vergibt er. */
export type TischRole = 'wirt' | 'ersatz' | 'kasse' | 'tuer' | 'gast';
/** Rechte: Anfragen beantworten, Leute rausnehmen, aus der Kasse ausgeben, Fehden, Name & Zeichen, Rollen vergeben, auflösen. */
export type TischPerm = 'anfragen' | 'kick' | 'kasse' | 'fehde' | 'edit' | 'rollen' | 'aufloesen';
export const TISCH_ROLES: Record<TischRole, { icon: string; name: string; max: number; text: string; perms: TischPerm[] }> = {
  wirt: { icon: '👑', name: 'Wirt', max: 1, text: 'Darf alles: Ämter vergeben, das Wirt-Amt übergeben, den Stammtisch auflösen.', perms: ['anfragen', 'kick', 'kasse', 'fehde', 'edit', 'rollen', 'aufloesen'] },
  ersatz: { icon: '🎩', name: 'Ersatzwirt', max: 2, text: 'Vertritt den Wirt: Leute aufnehmen und rausnehmen, Kasse, Fehden, Name & Zeichen. Wird Wirt, wenn der Wirt geht.', perms: ['anfragen', 'kick', 'kasse', 'fehde', 'edit'] },
  kasse: { icon: '💰', name: 'Kassenwart', max: 2, text: 'Gibt aus der Kasse aus: Runden, Freibier, Plätze, Quiz-Startgeld, Wimpel.', perms: ['kasse'] },
  tuer: { icon: '🚪', name: 'Türsteher', max: 3, text: 'Nimmt Beitrittsanfragen an oder lehnt sie ab.', perms: ['anfragen'] },
  gast: { icon: '🍺', name: 'Stammgast', max: 0, text: 'Chatten, einzahlen, abstimmen, mitspielen.', perms: [] },
};
/** Reihenfolge in Listen (Wirt zuerst). */
export const TISCH_ROLE_ORDER: TischRole[] = ['wirt', 'ersatz', 'kasse', 'tuer', 'gast'];
export const tischCan = (role: TischRole | null | undefined, p: TischPerm) => !!role && TISCH_ROLES[role].perms.includes(p);
/** Darf jemand mit Rolle by den Mitspieler mit Rolle target rausnehmen? Ersatzwirte nur Leute ohne Wirt-Amt. */
export const tischCanKick = (by: TischRole, target: TischRole) => by === 'wirt' ? target !== 'wirt' : by === 'ersatz' ? target !== 'wirt' && target !== 'ersatz' : false;
/** Der eigene Stammtisch im Konto. last = Nummer der neuesten Chat-Nachricht, requests = offene Anfragen (für alle, die sie beantworten dürfen). */
export interface MyTisch extends TischBadge { owner: boolean; role: TischRole; last: number; requests: number }
export interface TischMember extends FriendInfo { owner: boolean; role: TischRole }
export interface TischChatMsg {
  id: number;
  /** Konto-ID oder null bei Hinweisen. */
  from: string | null;
  name: string;
  avatar: string | null;
  text: string;
  at: number;
  /** text = Nachricht, invite = Spieleinladung (mit Raum-Code), info = Hinweis, antrag = Abstimmung über die Kasse. */
  kind: 'text' | 'invite' | 'info' | 'antrag';
  code?: string;
  /** Einladung zu einem Spieltisch (Mäxchen, Dart) statt Leberschuss. */
  game?: import('./korken').TableGame;
  deko?: boolean;
}
/** Ein Stammtisch in der Liste zum Beitreten. */
export interface TischInfo extends TischBadge { members: number; points: number; ownerName: string; requested: boolean; full: boolean }
export interface TischDetail extends TischBadge {
  owner: string;
  /** Meine Rolle an diesem Stammtisch. */
  myRole: TischRole;
  created: number;
  points: number;
  games: number;
  wins: number;
  /** Platz in der Stammtisch-Rangliste (1 = vorne). */
  rank: number;
  members: TischMember[];
  /** Beitrittsanfragen – nur wer sie beantworten darf, sieht sie. */
  requests: TischMember[];
  chat: TischChatMsg[];
  /** Stammtisch-Kasse, Kassenbuch (neueste zuerst), laufende Abstimmung. */
  kasse: number;
  buch: import('./korken').KasseEntry[];
  antrag: import('./korken').Antrag | null;
  seats: number;
  freibierUntil: number;
  /** Für das Kneipenquiz dieser Woche angemeldet. */
  quiz: boolean;
  /** Laufende oder angebotene Fehde; Gegner, die der Wirt herausfordern kann. */
  fehde: import('./korken').FehdeView | null;
  fehdeZiele: TischBadge[];
}
export interface TischPage { mine: TischDetail | null; pending: TischBadge | null; list: TischInfo[] }
/** Zeile der Stammtisch-Rangliste. */
export interface TischRow extends TischBadge { members: number; points: number; games: number; wins: number }
export const tischLabel = (t: TischTag) => `${t.icon} ${t.name}`;

/** Prüft einen Stammtisch-Namen; gibt eine Fehlermeldung zurück oder null. */
export function checkTischName(n: string): string | null {
  if (n.length < TISCH_NAME_MIN) return `Der Name braucht mindestens ${TISCH_NAME_MIN} Zeichen.`;
  if (n.length > TISCH_NAME_MAX) return `Der Name darf höchstens ${TISCH_NAME_MAX} Zeichen haben.`;
  if (!/^[\p{L}\p{N}][\p{L}\p{N} .'&!?_-]*$/u.test(n)) return "Erlaubt sind Buchstaben, Ziffern, Leerzeichen und . ' & ! ? _ -";
  return null;
}
