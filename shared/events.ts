// Happy Hour, Kneipen-Turniere und private Nachrichten: gemeinsame Typen und Regeln (Browser und Server).
import type { TableGame } from './korken';

// ---------------------------------------------------------------- Happy Hour
/** Feste Happy Hour: Freitag und Samstag 20–22 Uhr (deutsche Zeit). Dazu kann der Betreiber eine ausrufen. */
export const HAPPY = { days: [5, 6], from: 20, to: 22, factor: 2, adminMinutes: [30, 60, 120] };
export const HAPPY_TEXT = 'Fr & Sa 20–22 Uhr';
export interface HappyView {
  /** Läuft gerade bis … (sonst null). */
  until: number | null;
  /** Vom Betreiber ausgerufen (statt der festen Zeit). */
  special: boolean;
  /** Beginn der nächsten festen Happy Hour. */
  next: number;
}

// ---------------------------------------------------------------- Kneipen-Turnier
/** Turnierspiele: die Spieltische und Leberschuss (im 1 gegen 1, eigener privater Raum). */
export type TurnierGame = Extract<TableGame, 'billard' | 'dart' | 'maexchen'> | 'leberschuss';
export const TURNIER_GAMES: TurnierGame[] = ['leberschuss', 'billard', 'dart', 'maexchen'];
export const TURNIER_GAME_NAME: Record<TurnierGame, string> = { leberschuss: '🍺 Leberschuss (1 gegen 1)', billard: '🎱 Billard', dart: '🎯 Dart (301)', maexchen: '🎲 Mäxchen' };
export const TURNIER_SIZES = [4, 8, 16, 32];
export const TURNIER_FEE_MAX = 1000;
export const TURNIER_BONUS_MAX = 20_000;
/** Preisaufteilung: alles für den Sieger, 70/30 oder 60/30/10 (Platz 3 teilen sich die Halbfinal-Verlierer). */
export type TurnierSplit = 'alles' | '70-30' | '60-30-10';
export const TURNIER_SPLITS: Record<TurnierSplit, number[]> = { alles: [1], '70-30': [0.7, 0.3], '60-30-10': [0.6, 0.3, 0.1] };
export const TURNIER_SPLIT_TEXT: Record<TurnierSplit, string> = { alles: 'Sieger bekommt alles', '70-30': '70 % Sieger · 30 % Finale', '60-30-10': '60 % · 30 % · 10 % (Halbfinale)' };
/** So lange hat man Zeit, zu seinem Turnierspiel zu kommen – sonst gewinnt der andere kampflos. */
export const TURNIER_NOSHOW_MS = 5 * 60_000;

export type TurnierState = 'geplant' | 'laeuft' | 'fertig' | 'abgesagt';
export interface TurnierMatch {
  /** Runde (0 = erste) und Platz in der Runde. */
  r: number; i: number;
  a: { id: string; name: string } | null;
  b: { id: string; name: string } | null;
  /** Freilos: a oder b steht schon fest, der andere fehlt. */
  winner: string | null;
  /** Spieltisch, solange gespielt wird. */
  code: string | null;
  state: 'wartet' | 'bereit' | 'laeuft' | 'fertig';
  /** Bis wann beide da sein müssen. */
  deadline: number | null;
  note?: string;
}
export interface TurnierView {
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
  players: { id: string; name: string; avatar: string | null }[];
  watchers: number;
  pot: number;
  rounds: TurnierMatch[][];
  /** Platzierungen mit Preis, wenn fertig. */
  result: { place: number; name: string; prize: number }[];
  /** Bin ich Spieler, Zuschauer oder gar nicht dabei? */
  me: 'spieler' | 'zuschauer' | null;
  /** Mein offenes Spiel (zum Beitreten). */
  myMatch: { code: string; game: TurnierGame; vs: string; deadline: number | null } | null;
}
/** Kurzfassung für die Leiste ganz oben. */
export interface TickerView {
  happy: HappyView;
  turnier: { id: string; name: string; game: TurnierGame; start: number; state: TurnierState; count: number; max: number; fee: number; me: 'spieler' | 'zuschauer' | null; myMatch: boolean } | null;
  /** Nächster oder laufender Poker-Abend (blinkt oben). */
  /** Der Betreiber hat die Drogen im Hinterzimmer abgeschaltet. */
  drogenAus?: boolean;
  /** Vom Betreiber eingestelltes Wetter (fehlt = automatisch). */
  wetter?: import('./wetter').WetterWahl | null;
  poker?: { id: string; name: string; start: number; state: 'geplant' | 'laeuft' | 'fertig' | 'abgesagt'; count: number; max: number; buyIn: number; me: boolean; myTurn: boolean } | null;
}

// ---------------------------------------------------------------- Private Nachrichten
export const DM_MAX_LEN = 500;
export interface DmMsg { id: number; from: string; text: string; at: number }
export interface DmThread {
  /** Konto-ID des anderen. */
  with: string;
  name: string;
  avatar: string | null;
  last: DmMsg | null;
  unread: number;
  blocked: boolean;
}
export interface DmView { threads: DmThread[]; unread: number }
