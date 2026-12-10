// Verbindung zum Spielserver und Raum-Sitzung.
import { io } from 'socket.io-client';
import { ChatMsg, GameState, InviteMsg, ProofMsg, ReactMsg, RoomInfo, Seat, ShotAnimation, TischChatMsg } from '../shared/types';
import type { KopfgeldChance, TableGame, TableInfo, TableView } from '../shared/korken';
/** Klau-Nachricht: chance = Kopfgeld-Gelegenheit nach einem Spiel, gone = jemand anderes war schneller. */
export interface KlauPush { text: string; chance?: KopfgeldChance; gone?: string }
import { authToken, onAuth } from './auth';
import { toast } from './ui';

// Der Anmelde-Schlüssel geht bei jedem (Wieder-)Verbinden mit
export const socket = io({ transports: ['websocket', 'polling'], auth: (cb) => cb({ token: authToken() }) });
/** Nach An- oder Abmelden der laufenden Verbindung Bescheid sagen (nur wenn sich der Schlüssel wirklich ändert). */
let sentToken = authToken();
onAuth(() => {
  if (authToken() === sentToken) return;
  sentToken = authToken();
  socket.emit('auth', { token: sentToken });
});

const SESSION_KEY = 'kneipe-session';
export interface Session { code: string; token: string; solo: boolean }
/** Kneipen-Turnier: Nachricht vom Server (match = Tisch-Code, wenn dein Spiel bereit ist). */
export interface TurnierPush { id: string; text?: string; match?: string; game?: import('../shared/korken').TableGame }
export interface Ack { ok: boolean; error?: string; [k: string]: any }
export interface AimMsg { seat: Seat; x?: number; y?: number; vx?: number; vy?: number; done?: boolean }

export const net = {
  state: null as GameState | null,
  myId: '',
  session: JSON.parse(sessionStorage.getItem(SESSION_KEY) || 'null') as Session | null,
};

interface Listener {
  state?: (s: GameState) => void;
  shot?: (a: ShotAnimation) => void;
  aim?: (d: AimMsg) => void;
  chat?: (m: ChatMsg) => void;
  react?: (m: ReactMsg) => void;
  /** Ein Freund lädt in seinen Raum ein. */
  invited?: (m: InviteMsg) => void;
  /** Freundesliste (oder Online-Status) hat sich geändert. */
  friends?: () => void;
  /** Echt-Bier: Beweisfoto eines Spielers am Tisch. */
  proof?: (m: ProofMsg) => void;
  /** Neue Liste der offenen Lobbys (nur nach watchRooms(true)). */
  rooms?: (list: RoomInfo[]) => void;
  /** Raum verloren (z. B. Server neu gestartet). */
  lost?: (reason: string) => void;
  /** Nur Betreiber: neue Support-Nachricht (oder gelesen/gelöscht). */
  support?: (m: { unread: number }) => void;
  /** Der Wirt hat auf eine eigene Hilfe-Anfrage / einen Vorschlag geantwortet. */
  supportReply?: () => void;
  /** Eigener Stammtisch: neue Chat-Nachricht (chat) oder sonst eine Änderung (Mitglieder, Anfragen …). */
  tisch?: (m: { chat?: TischChatMsg }) => void;
  /** Spieltisch (Mäxchen, Dart): neuer Stand bzw. Tisch weg. */
  st?: (v: TableView) => void;
  stGone?: (m: { code: string }) => void;
  /** Offene Spieltische (nur nach watchTables(spiel)). */
  tables?: (m: { game: TableGame; list: TableInfo[] }) => void;
  /** Korken-Stand hat sich geändert (Gewinn, Runde vom Stammtisch …). */
  korken?: (m: { korken: number; delta: number; why: string }) => void;
  /** Klauen: man wurde beklaut, jemand wurde beim Klauen erwischt, Schlägerei … */
  klau?: (m: KlauPush) => void;
  /** Leiste ganz oben (Happy Hour, Turnier) neu holen. */
  ticker?: () => void;
  /** Kneipen-Turnier: Stand hat sich geändert (match = mein Spiel ist bereit). */
  turnier?: (m: TurnierPush) => void;
  /** Kurzer Hinweis vom Server (z. B. Lotto-Gewinn). */
  notice?: (m: { text: string }) => void;
  /** Poker-Abend hat sich geändert (neu laden). */
  poker?: (m: { id: string }) => void;
  /** Private Nachricht. */
  dm?: (m: { with: string; msg: import('../shared/events').DmMsg; name: string; avatar: string | null }) => void;
  /** Der andere hat meine Nachrichten gelesen. */
  dmSeen?: (m: { by: string; upTo: number }) => void;
  /** Ein Freund oder jemand vom Stammtisch ist gerade online gekommen bzw. gegangen. */
  presence?: (m: Presence) => void;
}
const listeners = new Set<Listener>();
export function listen(l: Listener): () => void {
  listeners.add(l);
  return () => listeners.delete(l);
}

socket.on('state', (s: GameState) => {
  net.state = s;
  listeners.forEach((l) => l.state?.(s));
});
socket.on('shot', (a: ShotAnimation) => listeners.forEach((l) => l.shot?.(a)));
socket.on('aim', (d: AimMsg) => listeners.forEach((l) => l.aim?.(d)));
socket.on('chat', (m: ChatMsg) => listeners.forEach((l) => l.chat?.(m)));
socket.on('react', (m: ReactMsg) => listeners.forEach((l) => l.react?.(m)));
socket.on('invited', (m: InviteMsg) => listeners.forEach((l) => l.invited?.(m)));
socket.on('friends', () => listeners.forEach((l) => l.friends?.()));
socket.on('proof', (m: ProofMsg) => listeners.forEach((l) => l.proof?.(m)));
socket.on('rooms', (list: RoomInfo[]) => listeners.forEach((l) => l.rooms?.(list)));
socket.on('support', (m: { unread: number }) => listeners.forEach((l) => l.support?.(m)));
socket.on('tisch', (m: { chat?: TischChatMsg }) => listeners.forEach((l) => l.tisch?.(m ?? {})));
socket.on('st', (v: TableView) => listeners.forEach((l) => l.st?.(v)));
socket.on('st:gone', (m: { code: string }) => listeners.forEach((l) => l.stGone?.(m)));
socket.on('tables', (m: { game: TableGame; list: TableInfo[] }) => listeners.forEach((l) => l.tables?.(m)));
socket.on('korken', (m: { korken: number; delta: number; why: string }) => listeners.forEach((l) => l.korken?.(m)));
socket.on('klau', (m: KlauPush) => listeners.forEach((l) => l.klau?.(m)));
socket.on('ticker', () => listeners.forEach((l) => l.ticker?.()));
socket.on('turnier', (m: TurnierPush) => listeners.forEach((l) => l.turnier?.(m)));
socket.on('notice', (m: { text: string }) => listeners.forEach((l) => l.notice?.(m)));
socket.on('poker', (m: { id: string }) => listeners.forEach((l) => l.poker?.(m)));
socket.on('dm', (m: Parameters<NonNullable<Listener['dm']>>[0]) => listeners.forEach((l) => l.dm?.(m)));
socket.on('dmSeen', (m: { by: string; upTo: number }) => listeners.forEach((l) => l.dmSeen?.(m)));
socket.on('supportReply', () => listeners.forEach((l) => l.supportReply?.()));
socket.on('presence', (m: Presence) => listeners.forEach((l) => l.presence?.(m)));
// Sichtbar oder im Hintergrund? Im Hintergrund schickt der Server Mitteilungen aufs Handy.
document.addEventListener('visibilitychange', () => { if (socket.connected) socket.emit('vis', !document.hidden); });
export interface Presence { id: string; on: boolean; seen?: number; wo?: string }
/** Welche Seite gerade offen ist – Freunde sehen so, wo man ist. */
let where = '';
export function reportWhere(route: string) {
  where = route;
  if (socket.connected) socket.emit('where', route);
}
let watchingTables: TableGame | null = null;
/** Offene Spieltische eines Spiels schicken lassen (null = abbestellen). */
export function watchTables(g: TableGame | null) {
  watchingTables = g;
  socket.emit('watchTables', g);
}
let watchingRooms = false;
/** Lobby-Liste vom Server schicken lassen (nur Änderungen) oder abbestellen. */
export function watchRooms(on: boolean) {
  watchingRooms = on;
  socket.emit('watchRooms', on);
}
socket.on('connect', () => {
  socket.emit('vis', !document.hidden);
  if (where) socket.emit('where', where);
  if (net.session) rejoin();
  // nach einem Verbindungsabbruch das Abo erneuern
  if (watchingRooms) socket.emit('watchRooms', true);
  if (watchingTables) socket.emit('watchTables', watchingTables);
});

export function request(event: string, data: object = {}): Promise<Ack> {
  return new Promise((resolve) => socket.emit(event, data, (res: Ack) => resolve(res ?? { ok: false, error: 'Keine Antwort' })));
}

/** Wie request, zeigt Fehler aber direkt als Hinweis an. */
export async function call(event: string, data: object = {}): Promise<Ack> {
  const res = await request(event, data);
  if (!res.ok) toast(res.error || 'Fehler', 'error');
  return res;
}

export function enteredRoom(res: Ack, solo = false) {
  net.session = { code: res.code, token: res.token, solo };
  sessionStorage.setItem(SESSION_KEY, JSON.stringify(net.session));
  net.myId = res.playerId;
  history.replaceState(null, '', solo ? location.pathname : `?raum=${res.code}`);
}

async function rejoin() {
  const s = net.session!;
  const res = await request('joinRoom', { code: s.code, token: s.token });
  if (res.ok) {
    enteredRoom(res, s.solo);
  } else {
    clearSession();
    listeners.forEach((l) => l.lost?.(res.error || 'Raum nicht mehr da'));
  }
}

export function clearSession() {
  net.session = null;
  net.state = null;
  sessionStorage.removeItem(SESSION_KEY);
}

export function leaveRoom() {
  socket.disconnect();
  clearSession();
  history.replaceState(null, '', location.pathname);
  socket.connect();
}

export function me() {
  return net.state?.players.find((p) => p.id === net.myId) ?? null;
}
export function mySeat(): Seat | null {
  return me()?.seat ?? null;
}
/** Alle Ecken, die ich steuere (im 1 gegen 1 beide Ecken meines Teams). */
export function mySeats(): Seat[] {
  const s = net.state;
  if (!s) return [];
  return s.players.filter((p) => p.seat && (p.id === net.myId || p.twinOf === net.myId)).map((p) => p.seat!);
}
