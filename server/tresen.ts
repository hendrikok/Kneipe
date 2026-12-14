// Tresen: Zapfmeister. Gäste bestellen, man zapft im Browser – und bekommt Trinkgeld in Korken.
// Mit Korken kauft man neue Stammgäste (mehr Trinkgeld) und Upgrades (Zapfanlage, Gläser, Aushilfe).
// Der Server gibt die Bestellungen einer Schicht vor und bremst zu schnelles Servieren.
import { randomUUID } from 'node:crypto';
import {
  AUSHILFE_MAX_H, AUSHILFE_PER_HOUR, GUESTS, Order, SERVE_MIN_MS, SHIFT_ORDERS, TresenView, UPGRADES, fmtKorken, tipFor,
} from '../shared/korken';
import { Account, AuthError, addKorken, saveAccounts, takeKorken } from './accounts';
import { happyFactor } from './happyhour';
import { rng } from './casino';
import { tapExtra } from './brauerei';
import { boerseZapf } from './boerse';

interface Shift { id: string; orders: Order[]; served: number[]; tips: number; started: number; lastServe: number }
const shifts = new Map<string, Shift>();
const SHIFT_MAX_MS = 6 * 60_000;

/** Was die Aushilfe seit dem letzten Abholen gezapft hat (höchstens AUSHILFE_MAX_H Stunden). */
export function pendingAushilfe(a: Account, now = Date.now()) {
  const rate = AUSHILFE_PER_HOUR[a.tresen.up.aushilfe ?? 0] ?? 0;
  const h = Math.min(AUSHILFE_MAX_H, Math.max(0, (now - a.tresen.collected) / 3_600_000));
  return Math.floor(h * rate);
}

export function tresenView(a: Account): TresenView {
  const s = shifts.get(a.id);
  const live = s && Date.now() - s.started < SHIFT_MAX_MS && s.served.length < s.orders.length ? s : null;
  return { guests: a.tresen.guests, up: a.tresen.up, pending: pendingAushilfe(a), shift: live ? { id: live.id, orders: live.orders, served: live.served, tips: live.tips } : null };
}

export function collect(a: Account) {
  const n = pendingAushilfe(a);
  a.tresen.collected = Date.now();
  if (n) addKorken(a, n, 'Die Aushilfe hat gezapft');
  saveAccounts(true);
  return n;
}

export function buyGuest(a: Account, id: unknown) {
  const g = GUESTS.find((x) => x.id === id);
  if (!g) throw new AuthError('Diesen Gast gibt es nicht.');
  if (g.keller) throw new AuthError(`${g.name} ist im Keller verschollen – den musst du finden. 🔦`);
  if (a.tresen.guests.includes(g.id)) throw new AuthError(`${g.name} ist schon Stammgast.`);
  takeKorken(a, g.price, `Neuer Stammgast: ${g.name}`);
  a.tresen.guests.push(g.id);
  saveAccounts(true);
}

export function buyUpgrade(a: Account, id: unknown) {
  const u = UPGRADES.find((x) => x.id === id);
  if (!u) throw new AuthError('Dieses Upgrade gibt es nicht.');
  const lvl = a.tresen.up[u.id] ?? 0;
  if (lvl >= u.levels.length) throw new AuthError(`${u.name} ist schon ganz ausgebaut.`);
  const price = u.levels[lvl].price;
  if (a.korken < price) throw new AuthError(`Dafür fehlen dir ${fmtKorken(price - a.korken)}.`);
  // Erst abholen, was die Aushilfe zum alten Lohn gezapft hat
  if (u.id === 'aushilfe') collect(a);
  takeKorken(a, price, `${u.name} Stufe ${lvl + 1}`);
  a.tresen.up[u.id] = lvl + 1;
  saveAccounts(true);
}

export function startShift(a: Account) {
  const guests = GUESTS.filter((g) => a.tresen.guests.includes(g.id));
  const orders: Order[] = Array.from({ length: SHIFT_ORDERS }, (_, i) => {
    const g = guests[rng(guests.length)];
    return { id: i + 1, guest: g.id, drink: g.drinks[rng(g.drinks.length)] };
  });
  const s: Shift = { id: randomUUID().slice(0, 8), orders, served: [], tips: 0, started: Date.now(), lastServe: Date.now() - SERVE_MIN_MS };
  shifts.set(a.id, s);
  return tresenView(a);
}

/** Bier servieren: Qualität 0 … 1 (vom Browser gemessen). */
export function serve(a: Account, shiftId: unknown, orderId: unknown, quality: unknown) {
  const s = shifts.get(a.id);
  if (!s || s.id !== shiftId || Date.now() - s.started > SHIFT_MAX_MS) throw new AuthError('Die Schicht ist vorbei – fang eine neue an.');
  const o = s.orders.find((x) => x.id === Number(orderId));
  if (!o || s.served.includes(o.id)) throw new AuthError('Diese Bestellung gibt es nicht (mehr).');
  if (Date.now() - s.lastServe < SERVE_MIN_MS) throw new AuthError('So schnell zapft keiner. 😉');
  const q = Number(quality);
  if (!Number.isFinite(q)) throw new AuthError('Ungültiges Bier.');
  s.lastServe = Date.now();
  s.served.push(o.id);
  // Kneipenbörse: was gezapft wird, ist gefragt
  boerseZapf(o.drink);
  const g = GUESTS.find((x) => x.id === o.guest)!;
  const base = tipFor(g, q, a.tresen.up.glaeser ?? 0) * happyFactor();
  // Hausbier am Zapfhahn: mehr Trinkgeld
  const tip = base + tapExtra(a, base);
  s.tips += tip;
  if (tip) addKorken(a, tip, '');
  const done = s.served.length >= s.orders.length;
  if (done) shifts.delete(a.id);
  return { tip, korken: a.korken, done, tips: s.tips };
}
