// Support: Hilfe-Anfragen und Vorschläge an den Betreiber.
// Schreiben darf jedes angemeldete Konto – lesen nur das Betreiber-Konto (Standard „Hendrik“, änderbar
// über KNEIPE_ADMIN). Sobald ein Konto mit diesem Namen auftaucht, wird seine ID fest gemerkt:
// Wer später den Namen bekommt (z. B. nach einer Umbenennung), wird dadurch nicht zum Betreiber.
// Gespeichert in support.json neben den Konten (atomar, mit .bak).
import fs from 'node:fs';
import path from 'node:path';
import { SUPPORT_KINDS, SUPPORT_MAX, SUPPORT_MIN, SupportKind, SupportMsg } from '../shared/types';
import { Account, AuthError, avatarUrl, byId } from './accounts';
import { DATA_DIR, MEMORY_ONLY, env } from './datadir';

const FILE = path.join(DATA_DIR, 'support.json');
export const ADMIN_NAME = (env('ADMIN') || 'Hendrik').trim();
/** So viele Nachrichten bleiben höchstens liegen (die ältesten gelesenen gehen zuerst). */
const KEEP = 2000;
/** Pro Konto höchstens so viele Nachrichten in 10 Minuten. */
const PER_WINDOW = 5;
const WINDOW_MS = 10 * 60_000;

interface Stored {
  adminId: string | null;
  next: number;
  msgs: { id: number; from: string; fromName: string; kind: SupportKind; text: string; at: number; read: boolean;
    /** Antwort des Wirts; replySeen = der Absender hat sie schon gesehen. */
    reply?: { text: string; at: number } | null; replySeen?: boolean }[];
}
let db: Stored = { adminId: null, next: 1, msgs: [] };
if (!MEMORY_ONLY) {
  for (const f of [FILE, FILE + '.bak']) {
    try { db = { ...db, ...JSON.parse(fs.readFileSync(f, 'utf8')) }; break; } catch { /* nächste Datei */ }
  }
}

function save() {
  if (MEMORY_ONLY) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  if (fs.existsSync(FILE)) fs.copyFileSync(FILE, FILE + '.bak');
  fs.renameSync(tmp, FILE);
}

const norm = (s: string) => s.trim().toLocaleLowerCase('de');
/** Ist das das Betreiber-Konto? Merkt sich beim ersten Treffer die Konto-ID. */
export function isAdmin(a: Account | null | undefined): boolean {
  if (!a) return false;
  if (db.adminId && byId(db.adminId)) return a.id === db.adminId;
  if (norm(a.name) === norm(ADMIN_NAME)) {
    db.adminId = a.id;
    save();
    return true;
  }
  return false;
}
export const adminId = () => (db.adminId && byId(db.adminId) ? db.adminId : null);

const recent = new Map<string, number[]>();
/** Hilfe oder Vorschlag schicken. */
export function sendSupport(a: Account, kind: unknown, rawText: unknown): void {
  if (!SUPPORT_KINDS.includes(kind as SupportKind)) throw new AuthError('Wähl „Hilfe“ oder „Vorschlag“.');
  const text = String(rawText ?? '').replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  if (text.length < SUPPORT_MIN) throw new AuthError('Schreib bitte ein paar Worte mehr.');
  if (text.length > SUPPORT_MAX) throw new AuthError(`Höchstens ${SUPPORT_MAX} Zeichen.`);
  const now = Date.now();
  const mine = (recent.get(a.id) ?? []).filter((t) => now - t < WINDOW_MS);
  if (mine.length >= PER_WINDOW) throw new AuthError('Du hast gerade viele Nachrichten geschickt – warte ein paar Minuten.');
  mine.push(now);
  recent.set(a.id, mine);
  db.msgs.push({ id: db.next++, from: a.id, fromName: a.name, kind: kind as SupportKind, text, at: now, read: false });
  if (db.msgs.length > KEEP) {
    const drop = db.msgs.findIndex((m) => m.read);
    db.msgs.splice(drop >= 0 ? drop : 0, 1);
  }
  save();
}

function need(a: Account) {
  if (!isAdmin(a)) throw new AuthError('Das Postfach sieht nur der Betreiber.');
}
/** Postfach: neueste zuerst. Name und Bild des Absenders so, wie sie jetzt sind. */
export function inbox(a: Account): { msgs: SupportMsg[]; unread: number } {
  need(a);
  const msgs = db.msgs.slice().reverse().map((m): SupportMsg => {
    const from = byId(m.from);
    return { id: m.id, kind: m.kind, text: m.text, at: m.at, read: m.read, from: { id: m.from, name: from?.name ?? `${m.fromName} (gelöscht)`, avatar: avatarUrl(from) }, reply: m.reply ?? null };
  });
  return { msgs, unread: unreadCount() };
}
export const unreadCount = () => db.msgs.reduce((n, m) => n + (m.read ? 0 : 1), 0);
export function unread(a: Account): { unread: number } {
  need(a);
  return { unread: unreadCount() };
}
/** Als gelesen markieren: eine Nachricht (id) oder alle (id = 'alle'). */
export function markRead(a: Account, id: unknown, read = true) {
  need(a);
  let hit = false;
  for (const m of db.msgs) if (id === 'alle' || m.id === Number(id)) { m.read = read; hit = true; }
  if (!hit) throw new AuthError('Nachricht nicht gefunden.');
  save();
}
export function deleteSupport(a: Account, id: unknown) {
  need(a);
  const i = db.msgs.findIndex((m) => m.id === Number(id));
  if (i < 0) throw new AuthError('Nachricht nicht gefunden.');
  db.msgs.splice(i, 1);
  save();
}

/** Wirt antwortet auf eine Nachricht (nochmal antworten ersetzt die Antwort). Gibt den Absender zurück. */
export function replySupport(a: Account, id: unknown, rawText: unknown): { to: string; kind: SupportKind } {
  need(a);
  const m = db.msgs.find((x) => x.id === Number(id));
  if (!m) throw new AuthError('Nachricht nicht gefunden.');
  const text = String(rawText ?? '').replace(/\r\n?/g, '\n').replace(/\n{4,}/g, '\n\n\n').trim();
  if (text.length < 1) throw new AuthError('Schreib eine Antwort.');
  if (text.length > SUPPORT_MAX) throw new AuthError(`Höchstens ${SUPPORT_MAX} Zeichen.`);
  m.reply = { text, at: Date.now() };
  m.replySeen = false;
  m.read = true;
  save();
  return { to: m.from, kind: m.kind };
}
/** Eigene Nachrichten mit Antworten (neueste zuerst). Neue Antworten gelten danach als gesehen. */
export function mySupport(a: Account): { msgs: SupportMsg[] } {
  const mine = db.msgs.filter((m) => m.from === a.id).slice().reverse().slice(0, 30);
  const msgs = mine.map((m): SupportMsg => ({ id: m.id, kind: m.kind, text: m.text, at: m.at, read: m.read, from: { id: a.id, name: a.name, avatar: null }, reply: m.reply ?? null, fresh: !!m.reply && !m.replySeen }));
  let changed = false;
  for (const m of mine) if (m.reply && !m.replySeen) { m.replySeen = true; changed = true; }
  if (changed) save();
  return { msgs };
}
/** So viele Antworten hat das Konto noch nicht gesehen. */
export const supportNew = (id: string) => db.msgs.reduce((n, m) => n + (m.from === id && m.reply && !m.replySeen ? 1 : 0), 0);
