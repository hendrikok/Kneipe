// Einladungen-Ordner: jede Einladung (von einem Freund oder an den ganzen Stammtisch) landet hier –
// auch wenn man gerade offline ist. Sie gilt, solange der Raum / Spieltisch offen ist (höchstens ein paar Stunden).
// Nur im Speicher: Räume und Spieltische überleben einen Neustart des Servers ohnehin nicht.
import crypto from 'node:crypto';
import type { TableGame } from '../shared/korken';
import type { InviteView } from '../shared/types';
import { avatarUrl, byId } from './accounts';

interface StoredInvite { id: string; fromId: string; code: string; game?: TableGame; via?: string; at: number }

const TTL = 3 * 60 * 60_000;
const MAX = 30;
const boxes = new Map<string, StoredInvite[]>();
/** Bis wann man den Ordner zuletzt angesehen hat (für die Zahl am Knopf). */
const seenAt = new Map<string, number>();

/** Einladung ablegen. Dieselbe Einladung (gleicher Absender, gleicher Tisch) ersetzt die alte. */
export function addInvite(to: string, fromId: string, code: string, game?: TableGame, via?: string): InviteView | null {
  if (to === fromId) return null;
  const box = (boxes.get(to) ?? []).filter((x) => !(x.fromId === fromId && x.code === code));
  const inv: StoredInvite = { id: crypto.randomBytes(6).toString('hex'), fromId, code, at: Date.now(), ...(game ? { game } : {}), ...(via ? { via } : {}) };
  box.unshift(inv);
  boxes.set(to, box.slice(0, MAX));
  return view(inv);
}

function view(x: StoredInvite): InviteView {
  const from = byId(x.fromId);
  return { id: x.id, from: from?.name ?? 'Jemand', avatar: avatarUrl(from), code: x.code, at: x.at, ...(x.game ? { game: x.game } : {}), ...(x.via ? { via: x.via } : {}) };
}

/** Gültige Einladungen (neueste zuerst); abgelaufene und solche zu geschlossenen Tischen fliegen raus. */
export function invitesOf(id: string, alive: (code: string, game?: TableGame) => boolean, now = Date.now()): InviteView[] {
  const box = (boxes.get(id) ?? []).filter((x) => now - x.at < TTL && byId(x.fromId) && alive(x.code, x.game));
  if (box.length) boxes.set(id, box); else boxes.delete(id);
  return box.map(view);
}

/** Wie viele neue Einladungen seit dem letzten Blick in den Ordner. */
export function invitesUnread(id: string, alive: (code: string, game?: TableGame) => boolean): number {
  const since = seenAt.get(id) ?? 0;
  return invitesOf(id, alive).filter((x) => x.at > since).length;
}

export function markInvitesSeen(id: string, now = Date.now()) { seenAt.set(id, now); }

/** Einladung wegwerfen (oder alle zu einem Tisch, z. B. nach dem Beitreten). */
export function dismissInvite(id: string, inviteId?: unknown, code?: unknown) {
  const box = boxes.get(id);
  if (!box) return;
  const keep = box.filter((x) => (inviteId ? x.id !== inviteId : true) && (code ? x.code !== String(code).toUpperCase() : true));
  if (keep.length) boxes.set(id, keep); else boxes.delete(id);
}

export function clearInvites(id: string) { boxes.delete(id); }

/** Konto gelöscht: seine Einladungen und die an ihn verschwinden. */
export function forgetInvites(id: string) {
  boxes.delete(id);
  seenAt.delete(id);
  for (const [to, box] of boxes) {
    const keep = box.filter((x) => x.fromId !== id);
    if (keep.length) boxes.set(to, keep); else boxes.delete(to);
  }
}
