// Konto im Browser: Anmelde-Schlüssel (bleibt gespeichert, bis man sich abmeldet) und das eigene Konto.
import type { AccountView, FriendsView } from '../shared/types';

const KEY = 'kneipe-auth';
let token = localStorage.getItem(KEY) || '';
let account: AccountView | null = null;
const listeners = new Set<() => void>();

export const authToken = () => token;
export const currentAccount = () => account;
export const loggedIn = () => !!token && !!account;
/** Wird bei An-/Abmelden und Kontoänderungen aufgerufen. */
export function onAuth(fn: () => void) {
  listeners.add(fn);
  return () => listeners.delete(fn);
}
const changed = () => listeners.forEach((f) => f());

/** Anfrage an den Server mit Anmelde-Schlüssel im Header. Fehler werfen eine Meldung. */
export async function api<T = unknown>(url: string, body?: object, method = body ? 'POST' : 'GET'): Promise<T> {
  const res = await fetch(url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json().catch(() => ({}));
  if (res.status === 401 && token) { setToken(''); account = null; changed(); }
  if (!res.ok) throw new Error(data.error || 'Server nicht erreichbar.');
  return data as T;
}

function setToken(t: string) {
  token = t;
  if (t) localStorage.setItem(KEY, t);
  else localStorage.removeItem(KEY);
}

/** Beim Start: Konto zum gespeicherten Schlüssel laden. */
export async function restore(): Promise<AccountView | null> {
  if (!token) return null;
  try {
    account = await api<AccountView>('/api/me');
  } catch {
    account = null; // offline oder abgemeldet – der Schlüssel bleibt, falls es nur das Netz war
  }
  changed();
  return account;
}

async function enter(url: string, name: string, password: string) {
  const r = await api<{ token: string; account: AccountView }>(url, { name, password });
  setToken(r.token);
  account = r.account;
  changed();
  return account;
}
export const login = (name: string, password: string) => enter('/api/login', name, password);
export const register = (name: string, password: string) => enter('/api/register', name, password);

export async function logout() {
  try { await api('/api/logout', {}); } catch { /* egal */ }
  setToken('');
  account = null;
  changed();
}

const update = async (p: Promise<AccountView>) => { account = await p; changed(); return account; };
export const rename = (name: string) => update(api<AccountView>('/api/me/name', { name }));
export const changePassword = (current: string, next: string) => update(api<AccountView>('/api/me/password', { current, next }));
export const saveLook = (look: { cork?: string; bottle?: string; title?: string }) => update(api<AccountView>('/api/me/look', look));
export const saveSipsPerBeer = (sips: number | null) => update(api<AccountView>('/api/me/sips', { sips }));
export const removeAvatar = () => update(api<AccountView>('/api/me/avatar', undefined, 'DELETE'));
export const reloadAccount = () => update(api<AccountView>('/api/me'));
/** Kleine Änderung am eigenen Konto ohne Anfrage (z. B. neueste Stammtisch-Nachricht). */
export function patchAccount(p: Partial<AccountView>) {
  if (!account) return;
  account = { ...account, ...p };
  changed();
}

/** Bild verkleinern (quadratisch, 256 px, JPEG) und hochladen. */
export async function uploadAvatar(file: File) {
  if (!file.type.startsWith('image/')) throw new Error('Bitte ein Bild wählen.');
  const url = URL.createObjectURL(file);
  try {
    const img = new Image();
    img.src = url;
    await img.decode();
    // 192 px reichen für das größte Bild (84 px) auch auf scharfen Handy-Displays
    const size = 192, s = Math.min(img.naturalWidth, img.naturalHeight);
    const c = document.createElement('canvas');
    c.width = c.height = size;
    const g = c.getContext('2d')!;
    g.fillStyle = '#1a120a';
    g.fillRect(0, 0, size, size);
    g.drawImage(img, (img.naturalWidth - s) / 2, (img.naturalHeight - s) / 2, s, s, 0, 0, size, size);
    // WebP ist bei gleicher Qualität deutlich kleiner; Browser ohne WebP-Export liefern PNG zurück → dann JPEG
    const encode = (q: number) => { const w = c.toDataURL('image/webp', q); return w.startsWith('data:image/webp') ? w : c.toDataURL('image/jpeg', q); };
    let q = 0.82, data = encode(q);
    while (data.length > 60_000 && q > 0.4) { q -= 0.1; data = encode(q); }
    return await update(api<AccountView>('/api/me/avatar', { image: data }));
  } catch (e) {
    throw e instanceof Error && e.message !== 'The source image cannot be decoded.' ? e : new Error('Das Bild konnte nicht gelesen werden.');
  } finally {
    URL.revokeObjectURL(url);
  }
}

// ---- Freunde ----
export const loadFriends = () => api<FriendsView>('/api/friends');
export const requestFriend = (name: string) => api<FriendsView>('/api/friends/request', { name });
export const acceptFriend = (id: string) => api<FriendsView>('/api/friends/accept', { id });
export const removeFriend = (id: string) => api<FriendsView>('/api/friends/remove', { id });
