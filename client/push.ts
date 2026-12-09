// Mitteilungen aufs Handy (private Nachrichten, Stammtisch-Chat) über Web-Push.
// Geht nur über https:// (oder localhost) und auf dem iPhone erst, wenn die Kneipe zum Home-Bildschirm hinzugefügt ist.
import { api } from './auth';

export interface PushPrefs { dm: boolean; tisch: boolean; invite: boolean }
export type PushState = { kind: 'on' | 'off' | 'denied' | 'insecure' | 'ios' | 'unsupported'; prefs: PushPrefs };
const DEF: PushPrefs = { dm: true, tisch: true, invite: true };
const ON_KEY = 'kneipe-push';

const ios = () => /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const standalone = () => matchMedia('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;
const supported = () => 'serviceWorker' in navigator && 'PushManager' in window && 'Notification' in window;

async function registration() {
  return (await navigator.serviceWorker.getRegistration('/')) ?? navigator.serviceWorker.register('/sw.js', { scope: '/' });
}
async function currentSub() {
  if (!supported() || !isSecureContext) return null;
  const reg = await navigator.serviceWorker.getRegistration('/');
  return (await reg?.pushManager.getSubscription()) ?? null;
}

/** Wie steht es auf diesem Gerät? */
export async function pushState(): Promise<PushState> {
  if (!isSecureContext) return { kind: 'insecure', prefs: DEF };
  if (!supported()) return { kind: ios() && !standalone() ? 'ios' : 'unsupported', prefs: DEF };
  if (Notification.permission === 'denied') return { kind: 'denied', prefs: DEF };
  const sub = await currentSub();
  const r = await api<{ on: boolean; prefs: PushPrefs }>('/api/push/state', { endpoint: sub?.endpoint ?? '' });
  return { kind: sub && r.on ? 'on' : 'off', prefs: r.prefs };
}

/** Einschalten: Erlaubnis fragen, beim Push-Dienst anmelden, dem Server die Adresse geben. */
export async function enablePush(): Promise<PushState> {
  const perm = await Notification.requestPermission();
  if (perm !== 'granted') return { kind: perm === 'denied' ? 'denied' : 'off', prefs: DEF };
  const reg = await registration();
  await navigator.serviceWorker.ready;
  const { key } = await api<{ key: string }>('/api/push/key');
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64ToBytes(key) });
  const r = await api<{ on: boolean; prefs: PushPrefs }>('/api/push/subscribe', { endpoint: sub.endpoint });
  localStorage.setItem(ON_KEY, '1');
  return { kind: 'on', prefs: r.prefs };
}

/** Ausschalten (nur dieses Gerät). */
export async function disablePush(): Promise<void> {
  localStorage.removeItem(ON_KEY);
  const sub = await currentSub().catch(() => null);
  if (!sub) return;
  try { await api('/api/push/unsubscribe', { endpoint: sub.endpoint }); } catch { /* abgemeldet o. Ä. */ }
  await sub.unsubscribe().catch(() => {});
}

export async function setPushPrefs(p: Partial<PushPrefs>): Promise<PushPrefs> {
  const sub = await currentSub();
  return (await api<{ prefs: PushPrefs }>('/api/push/prefs', { ...p, endpoint: sub?.endpoint ?? '' })).prefs;
}

/** Nach dem Anmelden / Passwortwechsel: war es auf diesem Gerät an, wieder beim Server eintragen. */
export async function resyncPush() {
  if (!localStorage.getItem(ON_KEY) || !supported() || !isSecureContext || Notification.permission !== 'granted') return;
  try { const sub = await currentSub(); if (sub) await api('/api/push/subscribe', { endpoint: sub.endpoint }); } catch { /* später */ }
}

function b64ToBytes(s: string) {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '='.repeat((4 - (s.length % 4)) % 4));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}
