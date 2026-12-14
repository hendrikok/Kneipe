// Konten mit Name und Passwort. Gespeichert außerhalb des Projekts (Standard: ~/.kneipe, siehe datadir.ts),
// damit sie bei Code-Änderungen, neuen Versionen oder einem neuen Projektordner erhalten bleiben.
// Jede Änderung wird atomar geschrieben (erst Hilfsdatei, dann umbenennen); dazu gibt es eine
// Sicherung der letzten Fassung und tägliche Kopien.
import { createHash, randomBytes, randomUUID, scrypt as scryptCb, timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import { BOTTLE_UNLOCK, Brew, BREWS, CORK_UNLOCK, Look, SHOP_BOTTLES, SHOP_CORKS, TITLES, activeTitle, emptyStats, reached, seasonOf, titleText } from '../shared/looks';
import { AccountView, FriendInfo, FriendsView, NAME_MAX, NAME_MIN, PASS_MAX, PASS_MIN, PlayerStats, SIPS_PER_BEER_MAX, SIPS_PER_BEER_MIN, SeatStats, TischTag, checkName } from '../shared/types';
import type { AktieId } from '../shared/boerse';
import type { Ort } from '../shared/weltraum';
import type { Belag } from '../shared/rennen';
import type { BarData } from '../shared/meinekneipe';
import { DAILY_BONUS, SLOT_SKINS, START_KORKEN, SlotSkin, dayKey, type BrauView, type DrogeId, KATER_MS } from '../shared/korken';

const scrypt = promisify(scryptCb) as (pw: string, salt: Buffer, len: number) => Promise<Buffer>;

import { DATA_DIR, MEMORY_ONLY } from './datadir';

export { DATA_DIR };
const FILE = path.join(DATA_DIR, 'accounts.json');
const AVATARS = path.join(DATA_DIR, 'avatars');
const BACKUPS = path.join(DATA_DIR, 'backups');

export interface Account {
  id: string;
  name: string;
  pass: { salt: string; hash: string };
  created: number;
  lastSeen: number;
  /** Alle Spiele, auch Solo: für Titel und Designs. */
  all: PlayerStats;
  /** Nur Online-Spiele: für die Rangliste. */
  online: PlayerStats;
  cork: Brew;
  bottle: Brew;
  title: string | null;
  /** Version des Profilbilds (Zeitstempel) oder null. */
  avatar: number | null;
  friends: string[];
  /** Freundschaftsanfragen an mich / von mir. */
  incoming: string[];
  outgoing: string[];
  /** Angemeldete Geräte: nur Hashes der Anmelde-Schlüssel. */
  sessions: { hash: string; created: number; lastUsed: number }[];
  /** Kronkorken und gekaufte Shop-Artikel. */
  korken: number;
  items: string[];
  /** Profil-Rahmen + Hut tragen (wenn gekauft). */
  deko: boolean;
  slotSkin: SlotSkin;
  /** Tagesbonus, Tageslimits (Einsatz an Automaten, Korken aus Dart). */
  eco: { bonusDay: string; day: string; staked: number; dart: number };
  /** Tresen: Stammgäste, Upgrades, letzte Abholung der Aushilfe. */
  tresen: { guests: string[]; up: Record<string, number>; collected: number };
  /** Hausbrauerei: Sudkessel, laufende Sude, Hausbier am Zapfhahn. */
  brau?: BrauView;
  /** Leberschuss: so viele Schlücke braucht man normalerweise für ein Bier (null = keine Angabe). */
  sipsPerBeer?: number | null;
  /** Hinterzimmer: bis wann welche Droge wirkt (Zeitstempel). */
  rausch?: Partial<Record<DrogeId, number>>;
  /** Kneipenbörse: Stück und Einstandspreis je Aktie. */
  boerse?: Partial<Record<AktieId, { n: number; cost: number }>>;
  /** Keller: Tag, angeleuchtete Ecken, gefundene Stammgäste (und welche es am Tagesanfang schon waren). */
  keller?: { day: string; open: number[]; found: string[]; foundAtStart: string[] };
  /** Eigene Rakete: wo die Kneipe gerade steht. */
  rakete?: { ort: Ort; fluege: number };
  /** Parkplatz-Rennen: Bestzeit (Ticks), die Fahrt dazu (für den Geist), wo gefahren. */
  rennen?: { best: number; runs: [number, number][]; ort: Ort; at: number; belag?: Belag; zeit?: boolean };
  /** Wo die Kneipe gerade steht (fehlt = wie früher: rakete.ort oder Erde). */
  ort?: Ort;
  /** Eigenes U-Boot (Meeresgrund). */
  uboot?: { tauchgaenge: number };
  /** Zeitmaschine im Keller gekauft; zeit1985 = gerade im Jahr 1985. */
  zeitmaschine?: boolean;
  zeit1985?: boolean;
  /** Kneipenkatze: heute gestreichelt und insgesamt. */
  katze?: { day: string; n: number; total: number };
  /** Eigene Kneipe (Zweigstelle). */
  bar?: BarData;
}

let accounts: Record<string, Account> = {};
if (!MEMORY_ONLY) {
  try {
    accounts = JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch (e) {
    // Datei kaputt? Dann die letzte Sicherung nehmen – nie stillschweigend mit leeren Konten weitermachen.
    if (fs.existsSync(FILE)) {
      try {
        accounts = JSON.parse(fs.readFileSync(FILE + '.bak', 'utf8'));
        console.error('accounts.json war beschädigt – Sicherung geladen.', e);
      } catch {
        console.error('accounts.json und Sicherung nicht lesbar. Server stoppt, damit nichts überschrieben wird.');
        process.exit(1);
      }
    }
  }
}
for (const a of Object.values(accounts)) {
  a.all = { ...emptyStats(), ...a.all };
  a.online = { ...emptyStats(), ...a.online };
  a.friends ??= []; a.incoming ??= []; a.outgoing ??= []; a.sessions ??= [];
  a.korken ??= START_KORKEN; a.items ??= []; a.deko ??= false; a.slotSkin ??= 'klassik';
  a.eco ??= { bonusDay: '', day: '', staked: 0, dart: 0 };
  a.tresen ??= { guests: ['erwin'], up: {}, collected: Date.now() };
}

/**
 * Vergleichs-Schlüssel für Namen: Groß/Klein, Leerzeichen, Satzzeichen und Akzente zählen nicht –
 * „Hendrik“, „hendrik.“ und „Hëndrik“ sind derselbe Name. So gibt es jeden Namen nur einmal.
 */
const keyOf = (name: string) => {
  const k = name.normalize('NFKD').replace(/\p{M}/gu, '').toLocaleLowerCase('de').replace(/ß/g, 'ss').replace(/[^\p{L}\p{N}]/gu, '');
  return k || name.trim().toLocaleLowerCase('de');
};
/** Konto zu einem Namen (gleiche Regeln wie bei der Anmeldung). */
export const findByName = (name: string): Account | null => byName().get(keyOf(String(name ?? ''))) ?? null;
/** Alle Kontonamen (für den Betreiber). */
export const allNames = () => Object.values(accounts).map((a) => a.name).sort((x, y) => x.localeCompare(y, 'de'));
/** Nachschlage-Tabellen für Name und Anmelde-Schlüssel – statt bei jeder Anfrage alle Konten zu durchsuchen. */
let idx: { names: Map<string, Account>; tokens: Map<string, Account> } | null = null;
function index() {
  if (!idx) {
    const list = Object.values(accounts);
    idx = {
      names: new Map(list.map((a) => [keyOf(a.name), a])),
      tokens: new Map(list.flatMap((a) => a.sessions.map((s) => [s.hash, a] as const))),
    };
  }
  return idx;
}
const byName = () => index().names;

// ---------------------------------------------------------------- Speichern
let timer: NodeJS.Timeout | null = null;
let dueAt = 0;
let lastBackupDay = '';
function writeNow() {
  if (MEMORY_ONLY) return;
  if (timer) { clearTimeout(timer); timer = null; }
  dueAt = 0;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const json = JSON.stringify(accounts);
  const tmp = FILE + '.tmp';
  const fd = fs.openSync(tmp, 'w');
  fs.writeSync(fd, json);
  fs.fsyncSync(fd);
  fs.closeSync(fd);
  if (fs.existsSync(FILE)) fs.copyFileSync(FILE, FILE + '.bak');
  fs.renameSync(tmp, FILE);
  // Einmal am Tag eine gepackte Kopie (etwa ein Zehntel der Größe), die letzten 30 Tage bleiben.
  // Zurückholen: gunzip accounts-JJJJ-MM-TT.json.gz
  const day = new Date().toISOString().slice(0, 10);
  if (day !== lastBackupDay) {
    lastBackupDay = day;
    fs.mkdirSync(BACKUPS, { recursive: true });
    fs.writeFileSync(path.join(BACKUPS, `accounts-${day}.json.gz`), zlib.gzipSync(json, { level: 9 }));
    fs.rmSync(path.join(BACKUPS, `accounts-${day}.json`), { force: true });
    const days = [...new Set(fs.readdirSync(BACKUPS).filter((f) => /^accounts-\d{4}-\d\d-\d\d\.json(\.gz)?$/.test(f)).map((f) => f.slice(9, 19)))].sort();
    for (const d of days.slice(0, -30)) for (const ext of ['.json', '.json.gz']) fs.rmSync(path.join(BACKUPS, `accounts-${d}${ext}`), { force: true });
  }
}
/**
 * Speichern: wichtige Änderungen sofort, kleine nach 0,3 s gesammelt, reine „zuletzt gesehen“-Zeiten
 * erst nach 30 s – so wird die Datei nicht bei jedem Seitenaufruf neu geschrieben.
 */
function save(now = false, lazy = false) {
  if (!lazy) { idx = null; boardCache = null; }
  if (MEMORY_ONLY) return;
  if (now) return writeNow();
  const due = Date.now() + (lazy ? 30_000 : 300);
  if (timer && dueAt <= due) return;
  if (timer) clearTimeout(timer);
  dueAt = due;
  timer = setTimeout(writeNow, due - Date.now());
}
// Beim Beenden (auch beim Neustart nach Code-Änderungen) nichts verlieren
for (const sig of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
  process.once(sig, () => { try { if (timer) writeNow(); } finally { process.exit(0); } });
}
process.once('beforeExit', () => { if (timer) writeNow(); });
// Auch bei einem Absturz erst noch speichern, dann wie gewohnt mit Fehler beenden
process.once('uncaughtException', (e) => {
  console.error(e);
  try { if (timer) writeNow(); } finally { process.exit(1); }
});

export class AuthError extends Error {}

// ---------------------------------------------------------------- Passwörter und Anmeldung
async function hashPassword(pw: string, salt = randomBytes(16)) {
  const hash = await scrypt(pw, salt, 64);
  return { salt: salt.toString('base64'), hash: hash.toString('base64') };
}
async function checkPassword(a: Account, pw: string) {
  const hash = await scrypt(pw, Buffer.from(a.pass.salt, 'base64'), 64);
  const want = Buffer.from(a.pass.hash, 'base64');
  return hash.length === want.length && timingSafeEqual(hash, want);
}
function checkPass(pw: unknown): string {
  const p = typeof pw === 'string' ? pw : '';
  if (p.length < PASS_MIN) throw new AuthError(`Das Passwort braucht mindestens ${PASS_MIN} Zeichen.`);
  if (p.length > PASS_MAX) throw new AuthError(`Das Passwort darf höchstens ${PASS_MAX} Zeichen haben.`);
  return p;
}
function validName(raw: unknown): string {
  const n = String(raw ?? '').trim().replace(/\s+/g, ' ');
  const err = checkName(n);
  if (err) throw new AuthError(err);
  return n;
}
const tokenHash = (t: string) => createHash('sha256').update(t).digest('hex');
function newSession(a: Account): string {
  const token = randomBytes(32).toString('base64url');
  a.sessions.push({ hash: tokenHash(token), created: Date.now(), lastUsed: Date.now() });
  // Höchstens 20 Geräte; die am längsten unbenutzten fallen raus
  if (a.sessions.length > 20) a.sessions = a.sessions.sort((x, y) => y.lastUsed - x.lastUsed).slice(0, 20);
  return token;
}

/** Zu viele falsche Passwörter: kurze Sperre pro Name. */
const failed = new Map<string, { n: number; until: number }>();
function throttle(key: string) {
  const f = failed.get(key);
  if (f && f.until > Date.now()) throw new AuthError(`Zu viele Versuche – warte ${Math.ceil((f.until - Date.now()) / 1000)} s.`);
}
function noteFail(key: string) {
  const f = failed.get(key) ?? { n: 0, until: 0 };
  f.n++;
  if (f.n >= 5) f.until = Date.now() + Math.min(10 * 60_000, 15_000 * 2 ** (f.n - 5));
  failed.set(key, f);
}

export async function register(rawName: unknown, rawPass: unknown): Promise<{ token: string; account: Account }> {
  const name = validName(rawName);
  const pw = checkPass(rawPass);
  if (byName().has(keyOf(name))) throw new AuthError('Den Namen gibt es schon – such dir einen anderen aus.');
  const pass = await hashPassword(pw);
  if (byName().has(keyOf(name))) throw new AuthError('Den Namen gibt es schon – such dir einen anderen aus.');
  const a: Account = {
    id: randomUUID().replace(/-/g, '').slice(0, 16), name, pass, created: Date.now(), lastSeen: Date.now(),
    all: emptyStats(name), online: emptyStats(name), cork: 'pils', bottle: 'pils', title: null, avatar: null,
    friends: [], incoming: [], outgoing: [], sessions: [],
    korken: START_KORKEN, items: [], deko: false, slotSkin: 'klassik', eco: { bonusDay: '', day: '', staked: 0, dart: 0 },
    tresen: { guests: ['erwin'], up: {}, collected: Date.now() },
  };
  const token = newSession(a);
  accounts[a.id] = a;
  save(true);
  return { token, account: a };
}

export async function login(rawName: unknown, rawPass: unknown): Promise<{ token: string; account: Account }> {
  const key = keyOf(String(rawName ?? ''));
  throttle(key);
  const a = byName().get(key);
  const ok = a ? await checkPassword(a, String(rawPass ?? '')) : (await hashPassword('x'), false); // gleiche Dauer
  if (!a || !ok) { noteFail(key); throw new AuthError('Name oder Passwort stimmt nicht.'); }
  failed.delete(key);
  const token = newSession(a);
  a.lastSeen = Date.now();
  save(true);
  return { token, account: a };
}

/** Konto zum Anmelde-Schlüssel (oder null). */
export function byToken(token: unknown): Account | null {
  if (typeof token !== 'string' || token.length < 20 || token.length > 100) return null;
  const h = tokenHash(token);
  const a = index().tokens.get(h);
  const s = a?.sessions.find((x) => x.hash === h);
  if (!a || !s) return null;
  if (Date.now() - s.lastUsed > 60_000) { s.lastUsed = Date.now(); a.lastSeen = Date.now(); save(false, true); }
  return a;
}
export const byId = (id: string): Account | null => accounts[id] ?? null;
/** Konto war gerade noch da (letzte Verbindung zu) – für „zuletzt online“. */
export function touchSeen(a: Account) { a.lastSeen = Date.now(); save(false, true); }

export function logout(a: Account, token: string) {
  const h = tokenHash(token);
  a.sessions = a.sessions.filter((s) => s.hash !== h);
  save(true);
}

export function rename(a: Account, raw: unknown) {
  const name = validName(raw);
  const other = byName().get(keyOf(name));
  if (other && other !== a) throw new AuthError('Den Namen gibt es schon – such dir einen anderen aus.');
  a.name = name;
  a.all.name = name;
  a.online.name = name;
  save(true);
}

/** Passwort ändern – nur mit dem aktuellen Passwort. Andere Geräte werden abgemeldet. */
export async function changePassword(a: Account, token: string, current: unknown, next: unknown) {
  throttle('pw:' + a.id);
  if (!(await checkPassword(a, String(current ?? '')))) { noteFail('pw:' + a.id); throw new AuthError('Das aktuelle Passwort stimmt nicht.'); }
  const pw = checkPass(next);
  a.pass = await hashPassword(pw);
  const h = tokenHash(token);
  a.sessions = a.sessions.filter((s) => s.hash === h);
  save(true);
}

// ---------------------------------------------------------------- Profilbild
const MAX_AVATAR = 200 * 1024;
/** Bild als data-URL (JPEG/PNG/WebP, höchstens 200 KB). Der Browser verkleinert es vorher. */
export function setAvatar(a: Account, dataUrl: unknown) {
  const m = /^data:image\/(jpeg|png|webp);base64,([A-Za-z0-9+/=]+)$/.exec(String(dataUrl ?? ''));
  if (!m) throw new AuthError('Bitte ein Bild (JPG, PNG oder WebP) wählen.');
  const buf = Buffer.from(m[2], 'base64');
  if (buf.length > MAX_AVATAR) throw new AuthError('Das Bild ist zu groß.');
  const kind = buf[0] === 0xff && buf[1] === 0xd8 ? 'jpeg' : buf.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png'
    : buf.subarray(0, 4).toString() === 'RIFF' && buf.subarray(8, 12).toString() === 'WEBP' ? 'webp' : null;
  if (!kind) throw new AuthError('Das ist kein gültiges Bild.');
  if (!MEMORY_ONLY) {
    fs.mkdirSync(AVATARS, { recursive: true });
    for (const ext of ['jpeg', 'png', 'webp']) fs.rmSync(path.join(AVATARS, `${a.id}.${ext}`), { force: true });
    fs.writeFileSync(path.join(AVATARS, `${a.id}.${kind}`), buf);
  }
  avatarExt.delete(a.id);
  a.avatar = Date.now();
  save(true);
}
/** Fortschritt auf Anfang (Korken, Gekauftes, Statistik, Titel, Tresen, Tageszähler).
 *  Name, Passwort, Anmeldung und Freunde bleiben – beim Betreiber damit auch die Admin-Rechte. */
export function resetProgress(a: Account) {
  Object.assign(a, {
    all: emptyStats(a.name), online: emptyStats(a.name), cork: 'pils', bottle: 'pils', title: null,
    korken: START_KORKEN, items: [], deko: false, slotSkin: 'klassik', eco: { bonusDay: '', day: '', staked: 0, dart: 0 },
    tresen: { guests: ['erwin'], up: {}, collected: Date.now() }, brau: undefined, boerse: undefined, keller: undefined, rakete: undefined,
    ort: undefined, uboot: undefined, zeitmaschine: undefined, zeit1985: undefined, katze: undefined, bar: undefined,
  });
  save(true);
}
export function removeAvatar(a: Account) {
  if (!MEMORY_ONLY) for (const ext of ['jpeg', 'png', 'webp']) fs.rmSync(path.join(AVATARS, `${a.id}.${ext}`), { force: true });
  avatarExt.delete(a.id);
  a.avatar = null;
  save(true);
}
/** Datei des Profilbilds (für die Auslieferung). */
/** Welche Datei zu welchem Profilbild gehört – gemerkt, damit nicht bei jedem Abruf drei Dateien gesucht werden. */
const avatarExt = new Map<string, string>();
export function avatarFile(id: string): { file: string; type: string } | null {
  if (!/^[a-f0-9]{16}$/.test(id) || !accounts[id]?.avatar) return null;
  const known = avatarExt.get(id);
  for (const ext of known ? [known] : ['jpeg', 'png', 'webp']) {
    const file = path.join(AVATARS, `${id}.${ext}`);
    if (fs.existsSync(file)) { avatarExt.set(id, ext); return { file, type: `image/${ext}` }; }
  }
  avatarExt.delete(id);
  return null;
}
export const avatarUrl = (a: Account | null | undefined) => (a?.avatar ? `/api/avatar/${a.id}?v=${a.avatar}` : null);

// ---------------------------------------------------------------- Freunde
export function friendRequest(a: Account, rawName: unknown) {
  const other = byName().get(keyOf(String(rawName ?? '')));
  if (!other) throw new AuthError('Diesen Namen gibt es nicht.');
  if (other === a) throw new AuthError('Mit dir selbst bist du schon befreundet. 🍺');
  if (a.friends.includes(other.id)) throw new AuthError(`${other.name} ist schon dein Freund.`);
  if (a.incoming.includes(other.id)) return acceptFriend(a, other.id); // beide wollen: gleich befreundet
  if (!a.outgoing.includes(other.id)) a.outgoing.push(other.id);
  if (!other.incoming.includes(a.id)) other.incoming.push(a.id);
  save(true);
  return other;
}
export function acceptFriend(a: Account, id: unknown) {
  const other = accounts[String(id)];
  if (!other || !a.incoming.includes(other.id)) throw new AuthError('Keine Anfrage von diesem Spieler.');
  a.incoming = a.incoming.filter((x) => x !== other.id);
  other.outgoing = other.outgoing.filter((x) => x !== a.id);
  if (!a.friends.includes(other.id)) a.friends.push(other.id);
  if (!other.friends.includes(a.id)) other.friends.push(a.id);
  save(true);
  return other;
}
/** Anfrage ablehnen, zurückziehen oder Freundschaft beenden. */
export function removeFriend(a: Account, id: unknown) {
  const other = accounts[String(id)];
  if (!other) throw new AuthError('Unbekannter Spieler.');
  const drop = (xs: string[], x: string) => xs.filter((y) => y !== x);
  a.friends = drop(a.friends, other.id); other.friends = drop(other.friends, a.id);
  a.incoming = drop(a.incoming, other.id); other.outgoing = drop(other.outgoing, a.id);
  a.outgoing = drop(a.outgoing, other.id); other.incoming = drop(other.incoming, a.id);
  save(true);
}
export const areFriends = (a: Account, b: Account) => a.friends.includes(b.id);

/** Stammtisch am Namen („🍻 Name“) – kommt aus stammtische.ts (so hängen die Dateien nicht im Kreis voneinander ab). */
let tischLabelOf: (id: string) => TischTag | null = () => null;
export function setTischLabel(fn: (id: string) => TischTag | null) { tischLabelOf = fn; }
/** Profil-Rahmen + Hut sichtbar? */
export const dekoOf = (a: Account | null | undefined) => !!a && a.deko && a.items.includes('deko-hut');
/** Rangliste neu berechnen lassen (z. B. wenn jemand einem Stammtisch beitritt). */
export function refreshBoard() { boardCache = null; }

export function friendsView(a: Account, isOnline: (id: string) => boolean, woOf: (id: string) => string | undefined = () => undefined): FriendsView {
  const info = (id: string): FriendInfo | null => {
    const o = accounts[id];
    const on = isOnline(o?.id ?? '');
    return o ? { id: o.id, name: o.name, avatar: avatarUrl(o), online: on, ...(on ? { wo: woOf(o.id) } : { seen: o.lastSeen }), title: titleText(activeTitle(o.all, o.title)), tisch: tischLabelOf(o.id), deko: dekoOf(o) } : null;
  };
  const list = (ids: string[]) => ids.map(info).filter((x): x is FriendInfo => !!x);
  return {
    friends: list(a.friends).sort((x, y) => Number(y.online) - Number(x.online) || x.name.localeCompare(y.name, 'de')),
    incoming: list(a.incoming),
    outgoing: list(a.outgoing),
  };
}

// ---------------------------------------------------------------- Aussehen und Statistik
/** Wo die Kneipe dieses Kontos gerade steht. */
export const ortVon = (a: Account): Ort => a.ort ?? a.rakete?.ort ?? 'erde';
export function view(a: Account): AccountView {
  return {
    id: a.id, name: a.name, avatar: avatarUrl(a), all: a.all, online: a.online, cork: a.cork, bottle: a.bottle, title: a.title,
    korken: a.korken, items: a.items, deko: dekoOf(a), slotSkin: a.slotSkin, bonusReady: a.eco.bonusDay !== dayKey(),
    sipsPerBeer: a.sipsPerBeer ?? null, rausch: rauschView(a),
    rakete: !!a.rakete, uboot: !!a.uboot, ort: ortVon(a), zeitmaschine: !!a.zeitmaschine, zeit1985: !!a.zeit1985, bar: !!a.bar,
  };
}

/** Nur, was gerade noch wirkt oder noch nachwirkt (Kater). */
function rauschView(a: Account): Partial<Record<DrogeId, number>> {
  const now = Date.now(), out: Partial<Record<DrogeId, number>> = {};
  for (const [k, t] of Object.entries(a.rausch ?? {})) if (t && t + KATER_MS > now) out[k as DrogeId] = t;
  return out;
}

/** Angabe „Schlücke pro Bier“ setzen oder löschen (null / leer). */
export function setSipsPerBeer(a: Account, raw: unknown) {
  if (raw === null || raw === undefined || raw === '') { a.sipsPerBeer = null; save(); return; }
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n < SIPS_PER_BEER_MIN || n > SIPS_PER_BEER_MAX) throw new AuthError(`Bitte eine Zahl von ${SIPS_PER_BEER_MIN} bis ${SIPS_PER_BEER_MAX}.`);
  a.sipsPerBeer = n;
  save();
}

export function lookOf(a: Account): Look {
  return {
    cork: hasCork(a, a.cork) ? a.cork : 'pils',
    bottle: hasBottle(a, a.bottle) ? a.bottle : 'pils',
    title: titleText(activeTitle(a.all, a.title)),
  };
}

/** Freigeschaltet: erreicht oder im Korken-Shop gekauft. */
export const hasCork = (a: Account, b: Brew) => (BREWS.includes(b) && reached(CORK_UNLOCK[b], a.all)) || (!!SHOP_CORKS[b] && a.items.includes(SHOP_CORKS[b]!));
export const hasBottle = (a: Account, b: Brew) => (BREWS.includes(b) && reached(BOTTLE_UNLOCK[b], a.all)) || (!!SHOP_BOTTLES[b] && a.items.includes(SHOP_BOTTLES[b]!));

/** Auswahl ändern – nur, was freigeschaltet ist. */
export function setLook(a: Account, want: { cork?: unknown; bottle?: unknown; title?: unknown }) {
  if (typeof want.cork === 'string' && hasCork(a, want.cork as Brew)) a.cork = want.cork as Brew;
  if (typeof want.bottle === 'string' && hasBottle(a, want.bottle as Brew)) a.bottle = want.bottle as Brew;
  const t = TITLES.find((x) => x.id === want.title);
  if (t && reached(t, a.all)) a.title = t.id;
  save();
}

/** Spiel eintragen: zählt immer für Titel/Designs, online zusätzlich für die Rangliste. */
export function recordGame(id: string, won: boolean, gs: SeatStats | undefined, online: boolean, when = new Date()) {
  const a = accounts[id];
  if (!a) return;
  const season = seasonOf(when);
  const add = (s: PlayerStats) => {
    s.games++;
    if (won) s.wins++;
    if (season) s[season] = (s[season] ?? 0) + 1;
    if (!gs) return;
    s.points += gs.points;
    s.leberknaller += gs.leberknaller;
    s.ownGoals += gs.ownGoals;
    s.sips += gs.sips;
    s.drunk += gs.drunk;
    s.bestSip = Math.max(s.bestSip, gs.bestSip);
    s.chokes += gs.chokes;
    s.defended = (s.defended ?? 0) + gs.defended;
  };
  add(a.all);
  if (online) add(a.online);
  save();
}

type Board = (PlayerStats & { winRate: number; title: string; avatar: string | null; tisch: TischTag | null; deko: boolean })[];
/** Rangliste: einmal berechnet und als fertiges JSON gemerkt, bis sich ein Konto ändert. */
let boardCache: string | null = null;
export function leaderboardJson(): string {
  return (boardCache ??= JSON.stringify(leaderboard()));
}
export function leaderboard(): Board {
  return Object.values(accounts)
    .filter((a) => a.online.games > 0)
    .map((a) => ({ ...a.online, name: a.name, winRate: a.online.wins / a.online.games, title: titleText(activeTitle(a.all, a.title)), avatar: avatarUrl(a), tisch: tischLabelOf(a.id), deko: dekoOf(a) }))
    .sort((x, y) => y.wins - x.wins || y.winRate - x.winRate || y.points - x.points)
    .slice(0, 100);
}

export const LIMITS = { NAME_MIN, NAME_MAX, PASS_MIN, PASS_MAX };

// ---------------------------------------------------------------- Kronkorken (Geldbeutel)
/** Meldet Änderungen am Geldbeutel an die offenen Browser des Kontos (setzt index.ts). */
let notifyKorken: (a: Account, delta: number, why: string) => void = () => {};
export function setKorkenNotify(fn: (a: Account, delta: number, why: string) => void) { notifyKorken = fn; }
/** Korken gutschreiben (why = Text für den Hinweis im Browser, leer = still). */
export function addKorken(a: Account, n: number, why = '') {
  const v = Math.max(0, Math.floor(n));
  if (!v) return 0;
  a.korken += v;
  save();
  notifyKorken(a, v, why);
  return v;
}
/** Korken abbuchen – reicht es nicht, gibt es eine Fehlermeldung und nichts passiert. */
export function takeKorken(a: Account, n: number, why = '') {
  const v = Math.floor(n);
  if (!(v > 0)) throw new AuthError('Ungültiger Betrag.');
  if (a.korken < v) throw new AuthError(`Dafür fehlen dir ${v - a.korken} Korken.`);
  a.korken -= v;
  save();
  notifyKorken(a, -v, why);
}
/** Tageszähler (Einsatz, Dart) am neuen Tag zurücksetzen. */
export function today(a: Account) {
  const d = dayKey();
  if (a.eco.day !== d) a.eco = { ...a.eco, day: d, staked: 0, dart: 0 };
  return a.eco;
}
/** factor: in der Happy Hour ×2. */
export function claimBonus(a: Account, factor = 1) {
  if (a.eco.bonusDay === dayKey()) throw new AuthError('Den Tagesbonus hast du heute schon abgeholt – morgen gibt es neuen.');
  a.eco.bonusDay = dayKey();
  addKorken(a, DAILY_BONUS * factor, factor > 1 ? 'Tagesbonus · Happy Hour ×2' : 'Tagesbonus');
  save(true);
}
/** Gespeichert wird gesammelt; now = sofort. */
export const saveAccounts = (now = false) => save(now);
export const allAccounts = () => Object.values(accounts);
export { SLOT_SKINS };
