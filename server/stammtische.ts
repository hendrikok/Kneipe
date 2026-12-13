// Stammtische: feste Gruppen in der Kneipe.
// Jeder kann einen gründen und ist dann der Wirt. Wer dazu will, schickt eine Beitrittsanfrage, und der Wirt
// bestätigt sie (oder lehnt ab). Jedes Konto sitzt an höchstens einem Stammtisch.
// Die Mitglieder haben einen gemeinsamen Chat – auch für Spieleinladungen – und sammeln mit ihren
// Online-Spielen Punkte für die Stammtisch-Rangliste. Gespeichert in stammtische.json neben den Konten.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { activeTitle, titleText } from '../shared/looks';
import {
  MyTisch, TISCH_CHAT_MAX, TISCH_ICONS, TISCH_MAX_MEMBERS, TISCH_WIN_BONUS, TischBadge, TischChatMsg, TischDetail, TischInfo, TischMember,
  TISCH_ROLES, TischPage, TischPerm, TischRole, TischRow, TischTag, checkTischName, tischCan, tischCanKick,
} from '../shared/types';
import {
  Antrag, FEHDE_HOURS, FEHDE_OFFER_MS, FEHDE_POINTS, FEHDE_STAKES, FehdeView, FREIBIER_MS, FREIBIER_PRICE, KasseAction, KasseEntry, QUIZ_FEE, RUNDE_EACH, SEATS_MAX, SEATS_PRICE, SEATS_STEP, TableGame, VOTE_FROM,
  WIMPEL_COLORS, WIMPEL_ICONS, fmtKorken, shopItem, weekKey,
} from '../shared/korken';
import { Account, AuthError, addKorken, avatarUrl, byId, dekoOf, refreshBoard, setTischLabel, takeKorken } from './accounts';
import { DATA_DIR, MEMORY_ONLY } from './datadir';
import { openMarket, settleMarket } from './wetten';

const FILE = path.join(DATA_DIR, 'stammtische.json');
/** So viele Chat-Nachrichten bleiben pro Stammtisch liegen. */
const KEEP_CHAT = 200;
/** So viele schickt der Server beim Öffnen mit. */
const SEND_CHAT = 100;

interface StoredMsg { id: number; from: string | null; name: string; text: string; at: number; kind: TischChatMsg['kind']; code?: string; game?: TableGame }
interface Tisch {
  id: string;
  name: string;
  icon: string;
  /** Gründer bzw. Wirt: bestätigt Anfragen. */
  owner: string;
  /** Konto-IDs, der Wirt zuerst, danach in Beitritts-Reihenfolge. */
  members: string[];
  /** Ämter, die der Wirt vergeben hat (Ersatzwirt, Kassenwart, Türsteher); wer fehlt, ist Stammgast. */
  roles: Record<string, Exclude<TischRole, 'wirt' | 'gast'>>;
  /** Offene Beitrittsanfragen (Konto-IDs). */
  requests: string[];
  created: number;
  points: number;
  games: number;
  wins: number;
  next: number;
  chat: StoredMsg[];
  /** Stammtisch-Kasse (Korken), Kassenbuch (neueste zuerst), laufende Abstimmung. */
  kasse: number;
  buch: KasseEntry[];
  antrag: Antrag | null;
  nextAntrag: number;
  /** Plätze (mehr über die Kasse), Freibier bis, Wimpel-Farbe, für das Quiz angemeldete Woche. */
  seats: number;
  freibierUntil: number;
  color: string | null;
  quizWeek: string;
}
/** Fehde zwischen zwei Stammtischen: a sagt an, b nimmt an. pa/pb = Punkte aus Online-Spielen während der Fehde. */
interface Fehde { id: string; a: string; b: string; stake: number; hours: number; state: 'offen' | 'laeuft'; created: number; end: number; pa: number; pb: number }
let db: { tische: Record<string, Tisch>; fehden: Fehde[] } = { tische: {}, fehden: [] };
if (!MEMORY_ONLY) {
  for (const f of [FILE, FILE + '.bak']) {
    try { db = { tische: {}, fehden: [], ...JSON.parse(fs.readFileSync(f, 'utf8')) }; break; } catch { /* nächste Datei */ }
  }
}
for (const t of Object.values(db.tische)) {
  t.kasse ??= 0; t.buch ??= []; t.antrag ??= null; t.nextAntrag ??= 0;
  t.seats ??= TISCH_MAX_MEMBERS; t.freibierUntil ??= 0; t.color ??= null; t.quizWeek ??= ''; t.roles ??= {};
}

// ---------------------------------------------------------------- Speichern
let timer: NodeJS.Timeout | null = null;
function writeNow() {
  if (timer) { clearTimeout(timer); timer = null; }
  if (MEMORY_ONLY) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  if (fs.existsSync(FILE)) fs.copyFileSync(FILE, FILE + '.bak');
  fs.renameSync(tmp, FILE);
}
/** Mitglieder und Anfragen sofort speichern, Chat und Punkte gesammelt nach einer Sekunde. */
function save(now = false) {
  idx = null;
  if (MEMORY_ONLY) return;
  if (now) return writeNow();
  timer ??= setTimeout(writeNow, 1000);
}
// Beim Beenden noch Ungespeichertes schreiben (läuft auch bei process.exit aus accounts.ts)
process.on('exit', () => { if (timer) writeNow(); });

// ---------------------------------------------------------------- Nachschlagen
/** Wer an welchem Stammtisch sitzt bzw. wo er angefragt hat. */
let idx: { member: Map<string, Tisch>; request: Map<string, Tisch>; names: Map<string, Tisch> } | null = null;
function index() {
  if (!idx) {
    idx = { member: new Map(), request: new Map(), names: new Map() };
    for (const t of Object.values(db.tische)) {
      for (const m of t.members) idx.member.set(m, t);
      for (const r of t.requests) idx.request.set(r, t);
      idx.names.set(keyOf(t.name), t);
    }
  }
  return idx;
}
const keyOf = (n: string) => n.trim().toLocaleLowerCase('de');
const badge = (t: Tisch): TischBadge => ({ id: t.id, name: t.name, icon: t.icon, color: t.color });

/** Stammtisch eines Kontos (oder null). */
export const tischOf = (accountId: string | null | undefined): Tisch | null => (accountId ? index().member.get(accountId) ?? null : null);
/** Rolle eines Mitglieds. */
export const roleOf = (t: Tisch, id: string): TischRole => (t.owner === id ? 'wirt' : t.roles[id] ?? 'gast');
/** Eigener Stammtisch + Prüfung, ob die eigene Rolle das darf. */
function need(a: Account, p: TischPerm, msg: string): Tisch {
  const t = tischOf(a.id);
  if (!t) throw new AuthError('Du sitzt an keinem Stammtisch.');
  if (!tischCan(roleOf(t, a.id), p)) throw new AuthError(msg);
  return t;
}
/** Stammtisch-Schild für die Anzeige am Namen. */
export const tischLabelOf = (accountId: string | null | undefined): TischTag | null => {
  const t = tischOf(accountId);
  return t ? { icon: t.icon, name: t.name, color: t.color } : null;
};
setTischLabel(tischLabelOf);

/** Stammtisch, bei dem das Konto gerade angefragt hat (oder null). */
export const pendingOf = (accountId: string): Tisch | null => index().request.get(accountId) ?? null;

/** Eigener Stammtisch fürs Konto im Browser. */
export function myTisch(a: Account): { tisch: MyTisch | null; tischPending: TischBadge | null } {
  const t = tischOf(a.id);
  const p = index().request.get(a.id);
  return {
    tisch: t ? { ...badge(t), owner: t.owner === a.id, role: roleOf(t, a.id), last: t.chat.at(-1)?.id ?? 0, requests: tischCan(roleOf(t, a.id), 'anfragen') ? t.requests.length : 0 } : null,
    tischPending: !t && p ? badge(p) : null,
  };
}

/** Konten, die bei einer Änderung Bescheid bekommen: alle Mitglieder und alle mit offener Anfrage. */
export const audience = (t: Tisch | null): string[] => (t ? [...t.members, ...t.requests] : []);

function cleanName(raw: unknown): string {
  const n = String(raw ?? '').trim().replace(/\s+/g, ' ');
  const err = checkTischName(n);
  if (err) throw new AuthError(err);
  return n;
}
const cleanIcon = (raw: unknown, wimpel = false) => (TISCH_ICONS.includes(String(raw)) || (wimpel && WIMPEL_ICONS.includes(String(raw))) ? String(raw) : TISCH_ICONS[0]);
const nameOf = (id: string) => byId(id)?.name ?? 'Unbekannt';

function post(t: Tisch, m: Omit<StoredMsg, 'id' | 'at'>): StoredMsg {
  const msg: StoredMsg = { id: ++t.next, at: Date.now(), ...m };
  t.chat.push(msg);
  if (t.chat.length > KEEP_CHAT) t.chat = t.chat.slice(-KEEP_CHAT);
  return msg;
}
const info = (t: Tisch, text: string) => post(t, { from: null, name: '', text, kind: 'info' });

// ---------------------------------------------------------------- Gründen, anfragen, bestätigen
export function createTisch(a: Account, rawName: unknown, rawIcon: unknown): Tisch {
  if (tischOf(a.id)) throw new AuthError('Du sitzt schon an einem Stammtisch. Verlass ihn erst.');
  const name = cleanName(rawName);
  if (index().names.has(keyOf(name))) throw new AuthError('Diesen Stammtisch gibt es schon – such dir einen anderen Namen aus.');
  dropRequest(a.id);
  const t: Tisch = {
    id: randomUUID().replace(/-/g, '').slice(0, 12), name, icon: cleanIcon(rawIcon), owner: a.id, members: [a.id], roles: {}, requests: [],
    created: Date.now(), points: 0, games: 0, wins: 0, next: 0, chat: [],
    kasse: 0, buch: [], antrag: null, nextAntrag: 0, seats: TISCH_MAX_MEMBERS, freibierUntil: 0, color: null, quizWeek: '',
  };
  info(t, `🎉 ${a.name} hat den Stammtisch gegründet.`);
  db.tische[t.id] = t;
  save(true);
  refreshBoard();
  return t;
}

/** Offene Anfrage zurückziehen (gibt den Stammtisch zurück, bei dem sie lag). */
function dropRequest(id: string): Tisch | null {
  const t = index().request.get(id);
  if (!t) return null;
  t.requests = t.requests.filter((x) => x !== id);
  idx = null;
  return t;
}

/** Beitrittsanfrage schicken. Eine ältere Anfrage an einen anderen Stammtisch wird dabei ersetzt. */
export function requestJoin(a: Account, tischId: unknown): { tisch: Tisch; dropped: Tisch | null } {
  if (tischOf(a.id)) throw new AuthError('Du sitzt schon an einem Stammtisch.');
  const t = db.tische[String(tischId)];
  if (!t) throw new AuthError('Diesen Stammtisch gibt es nicht (mehr).');
  if (t.requests.includes(a.id)) throw new AuthError('Deine Anfrage liegt schon beim Wirt.');
  if (t.members.length >= t.seats) throw new AuthError(`Der Stammtisch ist voll (${t.seats} Leute).`);
  const old = dropRequest(a.id);
  t.requests.push(a.id);
  save(true);
  return { tisch: t, dropped: old && old !== t ? old : null };
}

export function cancelRequest(a: Account): Tisch {
  const t = dropRequest(a.id);
  if (!t) throw new AuthError('Du hast keine offene Anfrage.');
  save(true);
  return t;
}

/** Wirt nimmt eine Anfrage an oder lehnt sie ab. */
export function answerRequest(a: Account, rawId: unknown, accept: boolean): { tisch: Tisch; other: string } {
  const t = need(a, 'anfragen', 'Anfragen beantworten Wirt, Ersatzwirte und Türsteher.');
  const id = String(rawId ?? '');
  if (!t.requests.includes(id)) throw new AuthError('Diese Anfrage gibt es nicht (mehr).');
  t.requests = t.requests.filter((x) => x !== id);
  if (accept) {
    if (tischOf(id)) { save(true); throw new AuthError(`${nameOf(id)} sitzt inzwischen an einem anderen Stammtisch.`); }
    if (t.members.length >= t.seats) { save(true); throw new AuthError(`Der Stammtisch ist voll (${t.seats} Leute).`); }
    t.members.push(id);
    info(t, `🍻 ${nameOf(id)} sitzt jetzt mit am Tisch.`);
    refreshBoard();
  }
  save(true);
  return { tisch: t, other: id };
}

/** Stammtisch verlassen. Geht der Wirt, übernimmt das am längsten dabei sitzende Mitglied; ist keiner mehr da, ist er aufgelöst. */
export function leaveTisch(a: Account): Tisch {
  const t = tischOf(a.id);
  if (!t) throw new AuthError('Du sitzt an keinem Stammtisch.');
  t.members = t.members.filter((x) => x !== a.id);
  delete t.roles[a.id];
  if (!t.members.length) {
    delete db.tische[t.id];
  } else {
    info(t, `👋 ${a.name} hat den Stammtisch verlassen.`);
    if (t.owner === a.id) {
      // Nachfolger: der erste Ersatzwirt, sonst wer am längsten dabei ist
      const next = t.members.find((x) => t.roles[x] === 'ersatz') ?? t.members[0];
      setOwner(t, next);
      info(t, `👑 ${nameOf(next)} ist jetzt der Wirt.`);
    }
  }
  save(true);
  refreshBoard();
  return t;
}

function setOwner(t: Tisch, id: string) {
  t.owner = id;
  delete t.roles[id];
  t.members = [id, ...t.members.filter((x) => x !== id)];
}

/** Wirt oder Ersatzwirt setzt jemanden vor die Tür (Ersatzwirte keine anderen Ersatzwirte und nicht den Wirt). */
export function kickMember(a: Account, rawId: unknown): { tisch: Tisch; other: string } {
  const t = need(a, 'kick', 'Rausnehmen dürfen nur der Wirt und die Ersatzwirte.');
  const id = String(rawId ?? '');
  if (id === a.id) throw new AuthError('Du kannst dich nicht selbst rauswerfen – verlass den Stammtisch stattdessen.');
  if (!t.members.includes(id)) throw new AuthError('Der sitzt nicht an deinem Stammtisch.');
  if (!tischCanKick(roleOf(t, a.id), roleOf(t, id))) throw new AuthError(`${TISCH_ROLES[roleOf(t, id)].name} kann nur der Wirt rausnehmen.`);
  t.members = t.members.filter((x) => x !== id);
  delete t.roles[id];
  info(t, `🚪 ${nameOf(id)} sitzt nicht mehr am Tisch.`);
  save(true);
  refreshBoard();
  return { tisch: t, other: id };
}

/** Wirt löst den Stammtisch auf (Chat und Punkte sind dann weg). */
export function dissolveTisch(a: Account): Tisch {
  const t = need(a, 'aufloesen', 'Nur der Wirt kann den Stammtisch auflösen.');
  delete db.tische[t.id];
  save(true);
  refreshBoard();
  return t;
}

/** Wirt vergibt ein Amt (oder nimmt es weg). role = 'wirt' übergibt das Wirt-Amt – der bisherige Wirt wird Ersatzwirt. */
export function setRole(a: Account, rawId: unknown, rawRole: unknown): { tisch: Tisch; other: string } {
  const t = need(a, 'rollen', 'Ämter vergibt nur der Wirt.');
  const id = String(rawId ?? '');
  const role = String(rawRole ?? '') as TischRole;
  if (!(role in TISCH_ROLES)) throw new AuthError('Dieses Amt gibt es nicht.');
  if (!t.members.includes(id)) throw new AuthError('Der sitzt nicht an deinem Stammtisch.');
  if (id === a.id) throw new AuthError('Dein eigenes Amt kannst du nicht ändern – übergib das Wirt-Amt an jemand anderen.');
  const name = nameOf(id);
  if (role === 'wirt') {
    setOwner(t, id);
    t.roles[a.id] = 'ersatz';
    info(t, `👑 ${a.name} übergibt das Wirt-Amt an ${name} und ist jetzt 🎩 Ersatzwirt.`);
  } else if (role === 'gast') {
    if (!t.roles[id]) return { tisch: t, other: id };
    const was = TISCH_ROLES[t.roles[id]!];
    delete t.roles[id];
    info(t, `${name} ist nicht mehr ${was.icon} ${was.name}.`);
  } else {
    if (t.roles[id] === role) return { tisch: t, other: id };
    const R = TISCH_ROLES[role];
    const taken = Object.entries(t.roles).filter(([x, r]) => r === role && x !== id && t.members.includes(x)).length;
    if (taken >= R.max) throw new AuthError(`Es gibt schon ${R.max}× ${R.icon} ${R.name} – nimm erst jemandem das Amt ab.`);
    t.roles[id] = role;
    info(t, `${R.icon} ${name} ist jetzt ${R.name}.`);
  }
  save(true);
  return { tisch: t, other: id };
}

/** Wirt ändert Name oder Zeichen. */
export function editTisch(a: Account, rawName: unknown, rawIcon: unknown): Tisch {
  const t = need(a, 'edit', 'Umbenennen dürfen nur der Wirt und die Ersatzwirte.');
  const name = cleanName(rawName);
  const other = index().names.get(keyOf(name));
  if (other && other !== t) throw new AuthError('Diesen Stammtisch gibt es schon – such dir einen anderen Namen aus.');
  const icon = cleanIcon(rawIcon, !!t.color);
  if (name !== t.name || icon !== t.icon) info(t, `✏️ Der Stammtisch heißt jetzt ${icon} ${name}.`);
  t.name = name;
  t.icon = icon;
  save(true);
  refreshBoard();
  return t;
}

// ---------------------------------------------------------------- Chat
const recent = new Map<string, number[]>();
function limit(key: string, max: number, windowMs: number, msg: string) {
  const now = Date.now();
  const list = (recent.get(key) ?? []).filter((t) => now - t < windowMs);
  if (list.length >= max) throw new AuthError(msg);
  list.push(now);
  recent.set(key, list);
}
setInterval(() => { const now = Date.now(); for (const [k, l] of recent) if (l.every((t) => now - t > 60_000)) recent.delete(k); }, 60_000).unref();

export function sendTischChat(a: Account, raw: unknown): { tisch: Tisch; msg: TischChatMsg } {
  const t = tischOf(a.id);
  if (!t) throw new AuthError('Du sitzt an keinem Stammtisch.');
  const text = String(raw ?? '').replace(/\s+/g, ' ').trim().slice(0, TISCH_CHAT_MAX);
  if (!text) throw new AuthError('Schreib erst etwas.');
  limit('chat:' + a.id, 8, 20_000, 'Nicht so schnell – kurz durchatmen. 🍺');
  const m = post(t, { from: a.id, name: a.name, text, kind: 'text' });
  save();
  return { tisch: t, msg: msgView(m) };
}

/** Spieleinladung in den Stammtisch-Chat stellen. */
/**
 * Ganzen Stammtisch einladen: prüft nur (Mitglied? nicht zu oft?) und gibt den Stammtisch zurück.
 * Die Einladungen selbst landen im Einladungen-Ordner jedes Mitglieds – nicht mehr im Chat.
 */
export function inviteTisch(a: Account): Tisch {
  const t = tischOf(a.id);
  if (!t) throw new AuthError('Du sitzt an keinem Stammtisch.');
  limit('invite:' + a.id, 1, 30_000, 'Die Einladung ist gerade erst raus – warte kurz.');
  return t;
}
/** Anzeigename eines Spiels in Einladungen. */
export const inviteGameName = (game?: TableGame) =>
  game === 'maexchen' ? 'Mäxchen' : game === 'dart' ? 'Dart' : game === 'billard' ? 'Billard' : game === 'werbinich' ? 'Wer bin ich?' : game === 'kegeln' ? 'Kegeln' : 'Leberschuss';

function msgView(m: StoredMsg): TischChatMsg {
  const who = m.from ? byId(m.from) : null;
  return { ...m, name: who?.name ?? m.name, avatar: avatarUrl(who), deko: dekoOf(who) };
}

// ---------------------------------------------------------------- Punkte
/** Online-Spiel eines Mitglieds: seine Punkte gehen an den Stammtisch, ein Sieg bringt extra. */
export function creditGame(accountId: string, won: boolean, points: number) {
  const t = tischOf(accountId);
  if (!t) return;
  t.games++;
  if (won) t.wins++;
  const pts = Math.max(0, Math.round(points)) + (won ? TISCH_WIN_BONUS : 0);
  t.points += pts;
  // Laufende Fehde: die Punkte zählen auch dort
  const f = fehdeOf(t.id);
  if (f?.state === 'laeuft') { if (f.a === t.id) f.pa += pts; else f.pb += pts; }
  save();
  refreshBoard();
}

// ---------------------------------------------------------------- Fehde
export const fehdeOf = (tischId: string): Fehde | null => db.fehden.find((f) => f.a === tischId || f.b === tischId) ?? null;
function fehdeView(t: Tisch, f: Fehde): FehdeView {
  const ours = f.a === t.id;
  const o = db.tische[ours ? f.b : f.a];
  return {
    id: f.id, state: f.state, other: { id: o?.id ?? '', name: o?.name ?? '?', icon: o?.icon ?? '🍻', color: o?.color ?? null }, ours,
    stake: f.stake, hours: f.hours, created: f.created, end: f.end, mine: ours ? f.pa : f.pb, theirs: ours ? f.pb : f.pa,
  };
}
const wirt = (a: Account): Tisch => {
  const t = tischOf(a.id);
  if (!t) throw new AuthError('Du sitzt an keinem Stammtisch.');
  if (!tischCan(roleOf(t, a.id), 'fehde')) throw new AuthError('Das entscheiden der Wirt und die Ersatzwirte.');
  return t;
};
/** Wirt sagt einem anderen Stammtisch die Fehde an: Einsatz geht sofort aus der eigenen Kasse. */
export function challengeFehde(a: Account, rawTarget: unknown, rawStake: unknown, rawHours: unknown, now = Date.now()): { tisch: Tisch; other: Tisch } {
  const t = wirt(a);
  const o = tischById(String(rawTarget ?? ''));
  if (!o || o === t) throw new AuthError('Diesen Stammtisch gibt es nicht.');
  const stake = Number(rawStake), hours = Number(rawHours);
  if (!FEHDE_STAKES.includes(stake)) throw new AuthError('Ungültiger Einsatz.');
  if (!FEHDE_HOURS.includes(hours)) throw new AuthError('Ungültige Dauer.');
  if (fehdeOf(t.id)) throw new AuthError('Ihr habt schon eine Fehde am Laufen.');
  if (fehdeOf(o.id)) throw new AuthError(`${o.name} steckt schon in einer Fehde.`);
  if (t.kasse < stake) throw new AuthError(`In der Kasse fehlen ${fmtKorken(stake - t.kasse)}.`);
  t.kasse -= stake;
  book(t, a.name, `Fehde-Einsatz gegen ${o.name}`, -stake);
  db.fehden.push({ id: randomUUID(), a: t.id, b: o.id, stake, hours, state: 'offen', created: now, end: 0, pa: 0, pb: 0 });
  info(t, `⚔️ ${a.name} sagt ${o.icon} ${o.name} die Fehde an: ${hours} Stunden, je ${fmtKorken(stake)} Einsatz. Jetzt muss deren Wirt annehmen.`);
  info(o, `⚔️ ${t.icon} ${t.name} sagt euch die Fehde an! ${hours} Stunden lang zählen die Punkte aus Online-Spielen – wer mehr hat, bekommt beide Einsätze (je ${fmtKorken(stake)}). Euer Wirt nimmt an oder lehnt ab (24 Stunden).`);
  save(true);
  return { tisch: t, other: o };
}
/** Wirt des herausgeforderten Stammtischs nimmt an (Einsatz aus der Kasse) oder lehnt ab. */
export function answerFehde(a: Account, rawId: unknown, ja: boolean, now = Date.now()): { tisch: Tisch; other: Tisch | null } {
  const t = wirt(a);
  const f = db.fehden.find((x) => x.id === String(rawId ?? '') && x.b === t.id && x.state === 'offen');
  if (!f) throw new AuthError('Diese Fehde gibt es nicht (mehr).');
  const o = db.tische[f.a] ?? null;
  if (!ja) {
    db.fehden = db.fehden.filter((x) => x !== f);
    if (o) { o.kasse += f.stake; book(o, 'Kneipe', `Fehde abgelehnt – Einsatz zurück`, f.stake); info(o, `🏳️ ${t.icon} ${t.name} lehnt die Fehde ab. Euer Einsatz ist zurück in der Kasse.`); }
    info(t, `🏳️ ${a.name} lehnt die Fehde ab.`);
    save(true);
    return { tisch: t, other: o };
  }
  if (t.kasse < f.stake) throw new AuthError(`In eurer Kasse fehlen ${fmtKorken(f.stake - t.kasse)} für den Einsatz.`);
  t.kasse -= f.stake;
  book(t, a.name, `Fehde-Einsatz gegen ${o?.name ?? '?'}`, -f.stake);
  f.state = 'laeuft';
  f.end = now + f.hours * 3600_000;
  // Wettbüro: Wer gewinnt die Fehde? (Mitglieder der beiden Stammtische wetten nicht; ein Drittel der Zeit lang offen)
  if (o) openMarket(`fehde:${f.id}`, { kind: 'fehde', title: `⚔️ Fehde: ${o.icon} ${o.name} gegen ${t.icon} ${t.name}`, sub: `${f.hours} Stunden · Punkte aus Online-Spielen · Topf ${fmtKorken(f.stake * 2)}`, openMs: (f.hours * 3600_000) / 3 },
    [{ id: o.id, label: `${o.icon} ${o.name}` }, { id: t.id, label: `${t.icon} ${t.name}` }], [...o.members, ...t.members], now);
  const msg = `⚔️ Die Fehde läuft! ${f.hours} Stunden lang zählen alle Punkte aus Online-Spielen. Im Topf: ${fmtKorken(f.stake * 2)}.`;
  info(t, msg);
  if (o) info(o, `${msg} (${t.icon} ${t.name} hat angenommen)`);
  save(true);
  return { tisch: t, other: o };
}
/** Eigene Herausforderung zurückziehen, solange sie nicht angenommen ist. */
export function cancelFehde(a: Account): { tisch: Tisch; other: Tisch | null } {
  const t = wirt(a);
  const f = db.fehden.find((x) => x.a === t.id && x.state === 'offen');
  if (!f) throw new AuthError('Es gibt keine offene Herausforderung.');
  db.fehden = db.fehden.filter((x) => x !== f);
  t.kasse += f.stake;
  book(t, a.name, 'Fehde zurückgezogen – Einsatz zurück', f.stake);
  info(t, `🏳️ ${a.name} zieht die Fehde zurück.`);
  const o = db.tische[f.b] ?? null;
  if (o) info(o, `🏳️ ${t.icon} ${t.name} hat die Fehde zurückgezogen.`);
  save(true);
  return { tisch: t, other: o };
}
/** Abgelaufene Angebote zurückzahlen, beendete Fehden abrechnen. Gibt die betroffenen Stammtische zurück. */
export function sweepFehden(now = Date.now()): Tisch[] {
  const touched: Tisch[] = [];
  for (const f of [...db.fehden]) {
    const ta = db.tische[f.a], tb = db.tische[f.b];
    // Ein Stammtisch aufgelöst: Einsätze zurück an den, den es noch gibt
    const gone = !ta || !tb;
    if (f.state === 'offen' && (gone || now - f.created > FEHDE_OFFER_MS)) {
      db.fehden = db.fehden.filter((x) => x !== f);
      if (ta) { ta.kasse += f.stake; book(ta, 'Kneipe', 'Fehde nicht angenommen – Einsatz zurück', f.stake); info(ta, `⌛ ${tb ? `${tb.icon} ${tb.name}` : 'Der andere Stammtisch'} hat die Fehde nicht angenommen. Einsatz zurück.`); touched.push(ta); }
      if (tb) touched.push(tb);
      continue;
    }
    if (f.state !== 'laeuft' || (!gone && now < f.end)) continue;
    db.fehden = db.fehden.filter((x) => x !== f);
    const pot = f.stake * 2;
    const win = gone ? (ta ?? tb) : f.pa > f.pb ? ta! : f.pb > f.pa ? tb! : null;
    // Wettbüro abrechnen (ein Stammtisch weg oder unentschieden: Einsätze zurück)
    settleMarket(`fehde:${f.id}`, gone || !win ? null : win.id, now);
    if (win) {
      const lose = win === ta ? tb : ta;
      win.kasse += pot; win.points += gone ? 0 : FEHDE_POINTS;
      book(win, 'Kneipe', `Fehde gewonnen${lose ? ` gegen ${lose.name}` : ''}`, pot);
      info(win, gone ? `⚔️ Der andere Stammtisch ist weg – ihr bekommt den Topf (${fmtKorken(pot)}).` : `🏆 Fehde gewonnen! ${win === ta ? f.pa : f.pb} : ${win === ta ? f.pb : f.pa} Punkte gegen ${lose!.icon} ${lose!.name}. +${fmtKorken(pot)} in die Kasse und ${FEHDE_POINTS} Ranglisten-Punkte.`);
      if (lose) info(lose, `💀 Fehde verloren: ${win === ta ? f.pb : f.pa} : ${win === ta ? f.pa : f.pb} gegen ${win.icon} ${win.name}. Der Einsatz ist weg.`);
    } else if (ta && tb) {
      for (const x of [ta, tb]) { x.kasse += f.stake; book(x, 'Kneipe', 'Fehde unentschieden – Einsatz zurück', f.stake); info(x, `🤝 Fehde unentschieden (${f.pa} : ${f.pb}). Jeder bekommt seinen Einsatz zurück.`); }
    }
    if (ta) touched.push(ta);
    if (tb) touched.push(tb);
    refreshBoard();
  }
  if (touched.length) save(true);
  return touched;
}

const ranked = () => Object.values(db.tische).sort((x, y) => y.points - x.points || y.wins - x.wins || x.created - y.created);
export function tischBoard(): TischRow[] {
  return ranked().slice(0, 100).map((t) => ({ ...badge(t), members: t.members.length, points: t.points, games: t.games, wins: t.wins }));
}

// ---------------------------------------------------------------- Stammtisch-Kasse
/** Wer gerade online ist (setzt index.ts). */
let isOnline: (id: string) => boolean = () => false;
export function setTischOnline(fn: (id: string) => boolean) { isOnline = fn; }
const onlineMembers = (t: Tisch) => t.members.filter((id) => isOnline(id));
function book(t: Tisch, name: string, text: string, amount: number) {
  t.buch.unshift({ at: Date.now(), name, text, amount });
  if (t.buch.length > 100) t.buch.length = 100;
}
/** Freibier-Stunde läuft: Leberschuss-Korken der Mitglieder doppelt. */
export const freibierFor = (accountId: string) => (tischOf(accountId)?.freibierUntil ?? 0) > Date.now();
/** Für das Kneipenquiz der laufenden Woche angemeldete Stammtische. */
export const quizTische = (week = weekKey()) => Object.values(db.tische).filter((t) => t.quizWeek === week);
export const tischById = (id: string): Tisch | null => db.tische[id] ?? null;
/** Quiz-Anmeldung melden (setzt quiz.ts; vermeidet einen Import-Kreis). */
let onQuizRegister: (tischId: string, week: string) => void = () => {};
export function setQuizRegister(fn: (tischId: string, week: string) => void) { onQuizRegister = fn; }
/** Gewinn (z. B. aus dem Quiz) in die Kasse, Ranglisten-Punkte gutschreiben. */
export function payTisch(t: Tisch, korken: number, points: number, text: string) {
  t.kasse += korken;
  t.points += points;
  if (korken) book(t, 'Kneipe', text, korken);
  info(t, `🏆 ${text}: +${fmtKorken(korken)}${points ? ` und ${points} Punkte` : ''}.`);
  save(true);
  refreshBoard();
}

/** Klauen: Korken aus der Kasse nehmen (höchstens, was drin ist). Gibt den echten Betrag zurück. */
export function klauKasse(t: Tisch, n: number, thief: string): number {
  const v = Math.max(0, Math.min(t.kasse, Math.floor(n)));
  if (!v) return 0;
  t.kasse -= v;
  book(t, thief, 'geklaut', -v);
  info(t, `🦝 ${thief} hat ${fmtKorken(v)} aus eurer Kasse geklaut! Wer will, holt es sich in der Kneipe per Schlägerei zurück (24 Stunden).`);
  save(true);
  return v;
}
/** Schlägerei gewonnen: Korken zurück in die Kasse. */
export function refundKasse(t: Tisch, n: number, by: string, thief: string) {
  const v = Math.max(0, Math.floor(n));
  t.kasse += v;
  if (v) book(t, by, `von ${thief} zurückgeprügelt`, v);
  info(t, v ? `🥊 ${by} hat sich mit ${thief} geprügelt und ${fmtKorken(v)} zurückgeholt!` : `🥊 ${by} hat ${thief} verprügelt – aber bei dem war nichts mehr zu holen.`);
  save(true);
}
/** Hinweis im Stammtisch-Chat. */
export function tischInfo(t: Tisch, text: string) { info(t, text); save(true); }

/** Betreiber: Korken in die Kasse eines Stammtischs legen. */
export function adminKasse(tischId: unknown, raw: unknown): Tisch {
  const t = tischById(String(tischId ?? ''));
  if (!t) throw new AuthError('Diesen Stammtisch gibt es nicht.');
  const n = Math.floor(Number(raw));
  if (!(n >= 1 && n <= 100_000)) throw new AuthError('Bitte 1 bis 100.000 Korken.');
  t.kasse += n;
  book(t, 'Kneipe', 'Geschenk vom Wirt der Kneipe', n);
  info(t, `🎁 Der Wirt der Kneipe legt ${fmtKorken(n)} in eure Kasse.`);
  save(true);
  return t;
}
/** Betreiber: alle Stammtische mit Kasse. */
export const adminTische = () => Object.values(db.tische).map((t) => ({ id: t.id, name: t.name, icon: t.icon, kasse: t.kasse, members: t.members.length })).sort((x, y) => x.name.localeCompare(y.name, 'de'));

export function einzahlen(a: Account, raw: unknown): Tisch {
  const t = tischOf(a.id);
  if (!t) throw new AuthError('Du sitzt an keinem Stammtisch.');
  const n = Math.floor(Number(raw));
  if (!(n >= 1 && n <= 100_000)) throw new AuthError('Wie viele Korken willst du einzahlen?');
  takeKorken(a, n, 'In die Stammtisch-Kasse');
  t.kasse += n;
  book(t, a.name, 'eingezahlt', n);
  info(t, `💰 ${a.name} zahlt ${fmtKorken(n)} in die Kasse.`);
  save(true);
  return t;
}

function cleanAction(raw: unknown): KasseAction {
  const r = (raw ?? {}) as Record<string, unknown>;
  switch (r.kind) {
    case 'runde': { const each = Number(r.each); if (!RUNDE_EACH.includes(each)) throw new AuthError('Wie groß soll die Runde sein?'); return { kind: 'runde', each }; }
    case 'freibier': return { kind: 'freibier' };
    case 'platz': return { kind: 'platz' };
    case 'quiz': return { kind: 'quiz' };
    case 'wimpel': { const color = String(r.color); if (!WIMPEL_COLORS.includes(color)) throw new AuthError('Such dir eine Wimpel-Farbe aus.'); return { kind: 'wimpel', color }; }
  }
  throw new AuthError('Unbekannte Ausgabe.');
}
function describe(x: KasseAction, t: Tisch): string {
  switch (x.kind) {
    case 'runde': return `eine Runde (je ${fmtKorken(x.each)} für alle, die online sind)`;
    case 'freibier': return 'eine Freibier-Stunde (doppelte Korken in Leberschuss)';
    case 'platz': return `${SEATS_STEP} Plätze mehr (dann ${t.seats + SEATS_STEP})`;
    case 'quiz': return 'das Startgeld fürs Kneipenquiz dieser Woche';
    case 'wimpel': return 'den Stammtisch-Wimpel';
  }
}
function costOf(t: Tisch, x: KasseAction): number {
  switch (x.kind) {
    case 'runde': { const n = onlineMembers(t).length; if (!n) throw new AuthError('Gerade ist niemand vom Stammtisch online.'); return x.each * n; }
    case 'freibier': return FREIBIER_PRICE;
    case 'platz': if (t.seats >= SEATS_MAX) throw new AuthError(`Mehr als ${SEATS_MAX} Plätze gehen nicht.`); return SEATS_PRICE;
    case 'quiz': if (t.quizWeek === weekKey()) throw new AuthError('Ihr seid fürs Quiz dieser Woche schon angemeldet.'); return QUIZ_FEE;
    case 'wimpel': return t.color ? 0 : shopItem('wimpel')!.price;
  }
}
/** Ausgabe wirklich ausführen (nach Zustimmung oder direkt). */
function execute(t: Tisch, x: KasseAction, byName: string) {
  const cost = costOf(t, x);
  if (cost > t.kasse) throw new AuthError(`In der Kasse fehlen ${fmtKorken(cost - t.kasse)}.`);
  t.kasse -= cost;
  if (cost) book(t, byName, describe(x, t), -cost);
  switch (x.kind) {
    case 'runde': {
      const who = onlineMembers(t);
      for (const id of who) { const o = byId(id); if (o) addKorken(o, x.each, `Runde von ${byName} 🍻`); }
      info(t, `🍻 ${byName} schmeißt eine Runde: je ${fmtKorken(x.each)} für ${who.length} ${who.length === 1 ? 'Person' : 'Leute'}!`);
      break;
    }
    case 'freibier':
      t.freibierUntil = Math.max(Date.now(), t.freibierUntil) + FREIBIER_MS;
      info(t, `🍺 Freibier! Bis ${new Date(t.freibierUntil).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Berlin' })} Uhr gibt es in Leberschuss doppelte Korken.`);
      break;
    case 'platz':
      t.seats += SEATS_STEP;
      info(t, `🪑 Der Stammtisch hat jetzt ${t.seats} Plätze.`);
      break;
    case 'quiz':
      t.quizWeek = weekKey();
      onQuizRegister(t.id, t.quizWeek);
      info(t, '🧠 Angemeldet fürs Kneipenquiz dieser Woche – jeder spielt einmal, die besten 3 zählen.');
      break;
    case 'wimpel':
      t.color = x.color;
      info(t, '🚩 Der Stammtisch hat jetzt einen Wimpel – eigene Farbe und exklusive Zeichen.');
      break;
  }
  refreshBoard();
}
/** Abgelaufene Abstimmung wegräumen. */
function expire(t: Tisch) {
  if (t.antrag && t.antrag.until < Date.now()) {
    info(t, `⌛ Die Abstimmung über ${t.antrag.text} ist abgelaufen.`);
    t.antrag = null;
    save();
  }
}

/** Wirt gibt aus der Kasse aus. Ab VOTE_FROM Korken (und mit mehr als einer Person) stimmt der Stammtisch erst ab. */
export function ausgeben(a: Account, raw: unknown): { tisch: Tisch; vote: boolean } {
  const t = need(a, 'kasse', 'Aus der Kasse geben nur der Wirt, die Ersatzwirte und der Kassenwart aus.');
  expire(t);
  const x = cleanAction(raw);
  if (x.kind === 'wimpel' && t.color) { t.color = x.color; info(t, '🚩 Neue Wimpel-Farbe.'); save(true); refreshBoard(); return { tisch: t, vote: false }; }
  const cost = costOf(t, x);
  if (cost > t.kasse) throw new AuthError(`In der Kasse fehlen ${fmtKorken(cost - t.kasse)}.`);
  if (cost >= VOTE_FROM && t.members.length > 1) {
    if (t.antrag) throw new AuthError('Es läuft schon eine Abstimmung.');
    const text = describe(x, t);
    t.antrag = { id: ++t.nextAntrag, action: x, cost, by: a.id, byName: a.name, yes: [a.id], no: [], until: Date.now() + 24 * 60 * 60_000, text };
    post(t, { from: a.id, name: a.name, text: `möchte ${fmtKorken(cost)} aus der Kasse ausgeben: ${text}. Stimmt ab!`, kind: 'antrag' });
    save(true);
    return { tisch: t, vote: true };
  }
  execute(t, x, a.name);
  save(true);
  return { tisch: t, vote: false };
}

/** Abstimmen: Mehr als die Hälfte Ja → wird ausgegeben; die Hälfte oder mehr Nein → abgelehnt. */
export function abstimmen(a: Account, rawId: unknown, ja: boolean): Tisch {
  const t = tischOf(a.id);
  if (!t) throw new AuthError('Du sitzt an keinem Stammtisch.');
  expire(t);
  const v = t.antrag;
  if (!v || v.id !== Number(rawId)) throw new AuthError('Diese Abstimmung gibt es nicht (mehr).');
  v.yes = v.yes.filter((x) => x !== a.id);
  v.no = v.no.filter((x) => x !== a.id);
  (ja ? v.yes : v.no).push(a.id);
  const n = t.members.length;
  const yes = v.yes.filter((x) => t.members.includes(x)).length, no = v.no.filter((x) => t.members.includes(x)).length;
  if (yes * 2 > n) {
    t.antrag = null;
    try { execute(t, v.action, v.byName); info(t, `✅ Angenommen: ${v.text}.`); }
    catch (e) { info(t, `❌ Ging nicht: ${(e as Error).message}`); }
  } else if (no * 2 >= n) {
    t.antrag = null;
    info(t, `❌ Abgelehnt: ${v.text}.`);
  }
  save(true);
  return t;
}

// ---------------------------------------------------------------- Ansicht
export function tischPage(a: Account, isOnline: (id: string) => boolean): TischPage {
  const t = tischOf(a.id);
  const member = (id: string, x: Tisch): TischMember | null => {
    const o = byId(id);
    const on = !!o && isOnline(o.id);
    return o ? { id: o.id, name: o.name, avatar: avatarUrl(o), online: on, ...(on ? {} : { seen: o.lastSeen }), title: titleText(activeTitle(o.all, o.title)), tisch: tischLabelOf(o.id), deko: dekoOf(o), owner: o.id === x.owner, role: x.members.includes(o.id) ? roleOf(x, o.id) : 'gast' } : null;
  };
  const people = (ids: string[], x: Tisch) => ids.map((id) => member(id, x)).filter((m): m is TischMember => !!m);
  const rank = (r: TischRole) => ['wirt', 'ersatz', 'kasse', 'tuer', 'gast'].indexOf(r);
  let mine: TischDetail | null = null;
  if (t) {
    expire(t);
    mine = {
      ...badge(t), owner: t.owner, myRole: roleOf(t, a.id), created: t.created, points: t.points, games: t.games, wins: t.wins,
      rank: ranked().indexOf(t) + 1,
      members: people(t.members, t).sort((x, y) => rank(x.role) - rank(y.role) || Number(y.online) - Number(x.online) || x.name.localeCompare(y.name, 'de')),
      requests: tischCan(roleOf(t, a.id), 'anfragen') ? people(t.requests, t) : [],
      chat: t.chat.slice(-SEND_CHAT).map(msgView),
      kasse: t.kasse, buch: t.buch.slice(0, 30), antrag: t.antrag, seats: t.seats, freibierUntil: t.freibierUntil, quiz: t.quizWeek === weekKey(),
      fehde: fehdeOf(t.id) ? fehdeView(t, fehdeOf(t.id)!) : null,
      fehdeZiele: tischCan(roleOf(t, a.id), 'fehde') && !fehdeOf(t.id) ? ranked().filter((x) => x !== t && !fehdeOf(x.id)).slice(0, 40).map(badge) : [],
    };
  }
  const pending = index().request.get(a.id) ?? null;
  const list: TischInfo[] = t ? [] : ranked().map((x) => ({
    ...badge(x), members: x.members.length, points: x.points, ownerName: nameOf(x.owner), requested: x === pending, full: x.members.length >= x.seats,
  }));
  return { mine, pending: !t && pending ? badge(pending) : null, list };
}
