// Private Nachrichten zwischen zwei Konten. Je Gespräch die letzten 200 Nachrichten,
// gelesen-bis pro Person, Blockieren (dann kommt nichts mehr an) und eine Bremse gegen Spam.
import { DM_MAX_LEN, type DmMsg, type DmThread, type DmView } from '../shared/events';
import { Account, AuthError, avatarUrl, byId, findByName } from './accounts';
import { jsonStore } from './store';

interface Conv { msgs: DmMsg[]; next: number; read: Record<string, number> }
const store = jsonStore<{ convs: Record<string, Conv>; blocked: Record<string, string[]> }>('dms.json', { convs: {}, blocked: {} });
const KEEP = 200;

const keyOf = (x: string, y: string) => (x < y ? `${x}|${y}` : `${y}|${x}`);
const otherIn = (key: string, me: string) => { const [x, y] = key.split('|'); return x === me ? y : x === me || y === me ? x : null; };
const blockedBy = (who: string) => store.data.blocked[who] ?? [];

let saveTimer: NodeJS.Timeout | null = null;
/** Speichern gebündelt (Chat schreibt oft). */
function save() {
  if (saveTimer) return;
  saveTimer = setTimeout(() => { saveTimer = null; store.save(); }, 2000);
  saveTimer.unref?.();
}

// Bremse: höchstens 1 Nachricht pro 0,6 s und 20 pro Minute
const rate = new Map<string, number[]>();
function brake(id: string, now: number) {
  const xs = (rate.get(id) ?? []).filter((t) => now - t < 60_000);
  if (xs.length && now - xs[xs.length - 1] < 600) throw new AuthError('Nicht so schnell 🙂');
  if (xs.length >= 20) throw new AuthError('Kurz durchatmen – höchstens 20 Nachrichten pro Minute.');
  xs.push(now);
  rate.set(id, xs);
}

function target(to: unknown): Account {
  const s = String(to ?? '').trim();
  const b = byId(s) ?? findByName(s);
  if (!b) throw new AuthError('Diesen Namen gibt es hier nicht.');
  return b;
}

export function sendDm(a: Account, to: unknown, raw: unknown, now = Date.now()): { to: Account; msg: DmMsg } {
  const b = target(to);
  if (b.id === a.id) throw new AuthError('Mit dir selbst schreiben? Lieber ein Bier trinken.');
  const text = String(raw ?? '').replace(/\s+\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  if (!text) throw new AuthError('Die Nachricht ist leer.');
  if (text.length > DM_MAX_LEN) throw new AuthError(`Höchstens ${DM_MAX_LEN} Zeichen.`);
  if (blockedBy(a.id).includes(b.id)) throw new AuthError(`Du hast ${b.name} blockiert – erst freigeben.`);
  if (blockedBy(b.id).includes(a.id)) throw new AuthError(`${b.name} möchte gerade keine Nachrichten.`);
  brake(a.id, now);
  const key = keyOf(a.id, b.id);
  const c = (store.data.convs[key] ??= { msgs: [], next: 1, read: {} });
  const msg: DmMsg = { id: c.next++, from: a.id, text, at: now };
  c.msgs.push(msg);
  if (c.msgs.length > KEEP) c.msgs.splice(0, c.msgs.length - KEEP);
  c.read[a.id] = msg.id;
  save();
  return { to: b, msg };
}

const unreadIn = (c: Conv, me: string) => c.msgs.filter((m) => m.from !== me && m.id > (c.read[me] ?? 0)).length;

export function dmView(a: Account): DmView {
  const threads: DmThread[] = [];
  for (const [key, c] of Object.entries(store.data.convs)) {
    const other = otherIn(key, a.id);
    if (!other || !c.msgs.length) continue;
    const b = byId(other);
    if (!b) continue;
    threads.push({ with: b.id, name: b.name, avatar: avatarUrl(b), last: c.msgs[c.msgs.length - 1], unread: unreadIn(c, a.id), blocked: blockedBy(a.id).includes(b.id) });
  }
  threads.sort((x, y) => (y.last?.at ?? 0) - (x.last?.at ?? 0));
  return { threads, unread: threads.reduce((s, t) => s + (t.blocked ? 0 : t.unread), 0) };
}

export const dmUnread = (a: Account) => {
  let n = 0;
  for (const [key, c] of Object.entries(store.data.convs)) {
    const other = otherIn(key, a.id);
    if (other && !blockedBy(a.id).includes(other)) n += unreadIn(c, a.id);
  }
  return n;
};

/** Ein Gespräch öffnen (markiert es als gelesen). */
export function dmThread(a: Account, withId: unknown) {
  const b = target(withId);
  if (b.id === a.id) throw new AuthError('Mit dir selbst schreiben? Lieber ein Bier trinken.');
  const c = store.data.convs[keyOf(a.id, b.id)];
  if (c?.msgs.length) { c.read[a.id] = c.msgs[c.msgs.length - 1].id; save(); }
  return {
    with: b.id, name: b.name, avatar: avatarUrl(b),
    msgs: c?.msgs ?? [],
    blocked: blockedBy(a.id).includes(b.id),
    /** Der andere hat bis hier gelesen (für ✓✓). */
    seen: c?.read[b.id] ?? 0,
  };
}

export function readDm(a: Account, withId: unknown) {
  const b = target(withId);
  const c = store.data.convs[keyOf(a.id, b.id)];
  if (c?.msgs.length) { c.read[a.id] = c.msgs[c.msgs.length - 1].id; save(); }
  return { seenBy: b.id, upTo: c?.read[a.id] ?? 0 };
}

export function blockDm(a: Account, withId: unknown, on: boolean) {
  const b = target(withId);
  if (b.id === a.id) throw new AuthError('Dich selbst blockieren geht nicht.');
  const xs = blockedBy(a.id).filter((x) => x !== b.id);
  if (on) xs.push(b.id);
  store.data.blocked[a.id] = xs;
  store.save();
}

/** Für Tests. */
export function resetDms() { store.data.convs = {}; store.data.blocked = {}; rate.clear(); }
