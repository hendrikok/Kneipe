// Mitteilungen aufs Handy (Web-Push) für private Nachrichten und den Stammtisch-Chat – ohne Zusatzpaket.
// Der Server schickt nur ein leeres „Anklopfen“ (mit VAPID-Unterschrift) an den Push-Dienst des Browsers;
// der Service Worker holt sich die eigentlichen Mitteilungen danach unter /api/push/inbox selbst ab.
// So muss nichts verschlüsselt werden, und der Push-Dienst sieht keinen Nachrichtentext.
// Geschickt wird nur, wenn das Konto gerade nirgends sichtbar offen ist – sonst reicht der Hinweis in der Seite.
import crypto from 'node:crypto';
import { AuthError, type Account } from './accounts';
import { jsonStore } from './store';

export interface PushPrefs { dm: boolean; tisch: boolean; invite: boolean }
interface Sub { endpoint: string; at: number }
type Jwk = { kty?: string; crv?: string; d?: string; x?: string; y?: string };
interface Note { title: string; body: string; tag: string; url: string; at: number }
const store = jsonStore<{ jwk: Jwk | null; subs: Record<string, Sub[]>; prefs: Record<string, PushPrefs> }>('push.json', { jwk: null, subs: {}, prefs: {} });

/** Nur echte Push-Dienste der Browser anschreiben (sonst könnte man den Server beliebige Adressen aufrufen lassen). */
const PUSH_HOSTS = ['fcm.googleapis.com', 'android.googleapis.com', 'updates.push.services.mozilla.com', 'push.services.mozilla.com', 'notify.windows.com', 'push.apple.com'];
export function validEndpoint(e: unknown): e is string {
  if (typeof e !== 'string' || e.length > 800) return false;
  try {
    const u = new URL(e);
    return u.protocol === 'https:' && !u.port && PUSH_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch { return false; }
}

const b64u = (b: Buffer) => b.toString('base64url');
function key(): Jwk {
  if (!store.data.jwk) {
    store.data.jwk = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ format: 'jwk' });
    store.save();
  }
  return store.data.jwk;
}
/** Öffentlicher Schlüssel (65 Byte, unkomprimierter Punkt) für pushManager.subscribe. */
export function publicKey() {
  const k = key();
  return b64u(Buffer.concat([Buffer.from([4]), Buffer.from(k.x!, 'base64url'), Buffer.from(k.y!, 'base64url')]));
}
/** VAPID-Ausweis (JWT, ES256) für einen Push-Dienst. */
export function vapidJwt(endpoint: string, now = Date.now()) {
  const head = b64u(Buffer.from(JSON.stringify({ typ: 'JWT', alg: 'ES256' })));
  const body = b64u(Buffer.from(JSON.stringify({ aud: new URL(endpoint).origin, exp: Math.floor(now / 1000) + 12 * 3600, sub: 'mailto:kneipe@example.org' })));
  const pk = crypto.createPrivateKey({ key: key(), format: 'jwk' });
  const sig = crypto.sign('sha256', Buffer.from(`${head}.${body}`), { key: pk, dsaEncoding: 'ieee-p1363' });
  return `${head}.${body}.${b64u(sig)}`;
}

// ---------------------------------------------------------------- Abos und Einstellungen
export const prefsOf = (id: string): PushPrefs => ({ ...{ dm: true, tisch: true, invite: true }, ...store.data.prefs[id] });
export function setPrefs(a: Account, p: Partial<PushPrefs>) {
  store.data.prefs[a.id] = { ...prefsOf(a.id), ...(typeof p.dm === 'boolean' ? { dm: p.dm } : {}), ...(typeof p.tisch === 'boolean' ? { tisch: p.tisch } : {}), ...(typeof p.invite === 'boolean' ? { invite: p.invite } : {}) };
  store.save();
  return prefsOf(a.id);
}
export function subscribe(a: Account, endpoint: unknown) {
  if (!validEndpoint(endpoint)) throw new AuthError('Dieser Browser bietet keine passenden Mitteilungen an.');
  // Ein Gerät gehört immer nur einem Konto (z. B. nach Abmelden und neu Anmelden)
  for (const [id, list] of Object.entries(store.data.subs)) store.data.subs[id] = list.filter((s) => s.endpoint !== endpoint);
  const list = (store.data.subs[a.id] ??= []);
  list.push({ endpoint, at: Date.now() });
  while (list.length > 6) list.shift(); // höchstens 6 Geräte
  store.save();
  return prefsOf(a.id);
}
export function unsubscribe(a: Account, endpoint: unknown) {
  const list = store.data.subs[a.id];
  if (!list) return;
  store.data.subs[a.id] = list.filter((s) => s.endpoint !== endpoint);
  if (!store.data.subs[a.id]!.length) delete store.data.subs[a.id];
  store.save();
}
/** Alle Geräte eines Kontos abmelden (z. B. beim Abmelden überall). */
export function forgetPush(id: string) { if (store.data.subs[id]) { delete store.data.subs[id]; store.save(); } }
export const hasPush = (id: string, endpoint?: string) => !!store.data.subs[id]?.some((s) => !endpoint || s.endpoint === endpoint);

// ---------------------------------------------------------------- Mitteilungen
const inbox = new Map<string, Note[]>();
const pending = new Map<string, NodeJS.Timeout>();
let sender: (endpoint: string, headers: Record<string, string>) => Promise<number> = async (endpoint, headers) => (await fetch(endpoint, { method: 'POST', headers, body: '' })).status;
/** Für Tests: statt ins Netz hierhin „senden“. */
export function setPushSender(f: typeof sender) { sender = f; }

/** Mitteilung für ein Konto vormerken und (gebündelt) anklopfen. kind = welche Einstellung gilt. */
export function notify(id: string, kind: keyof PushPrefs, note: Omit<Note, 'at'>) {
  const subs = store.data.subs[id];
  if (!subs?.length || !prefsOf(id)[kind]) return;
  // gleiche Unterhaltung: nur die neueste behalten (die Mitteilung wird ersetzt)
  const list = (inbox.get(id) ?? []).filter((n) => n.tag !== note.tag && Date.now() - n.at < 3_600_000);
  list.push({ ...note, at: Date.now() });
  inbox.set(id, list.slice(-10));
  if (pending.has(id)) return;
  // kurz sammeln: mehrere Nachrichten hintereinander = ein Anklopfen
  pending.set(id, setTimeout(() => { pending.delete(id); void knock(id); }, 800));
}
async function knock(id: string) {
  for (const s of [...(store.data.subs[id] ?? [])]) {
    try {
      const status = await sender(s.endpoint, { TTL: '3600', Urgency: 'high', Authorization: `vapid t=${vapidJwt(s.endpoint)}, k=${publicKey()}`, 'Content-Length': '0' });
      // Abo abgelaufen oder zurückgezogen → vergessen
      if (status === 404 || status === 410) unsubscribe({ id } as Account, s.endpoint);
    } catch { /* Netz weg – beim nächsten Mal wieder */ }
  }
}
/** Der Service Worker holt die Mitteilungen ab (er kennt nur seine Push-Adresse, keinen Anmelde-Schlüssel). */
export function takeInbox(endpoint: unknown): Note[] {
  if (typeof endpoint !== 'string') return [];
  const owner = Object.entries(store.data.subs).find(([, list]) => list.some((s) => s.endpoint === endpoint))?.[0];
  if (!owner) return [];
  const list = inbox.get(owner) ?? [];
  inbox.delete(owner);
  return list;
}
