// Happy Hour: Freitag und Samstag 20–22 Uhr (deutsche Zeit) gibt es doppelte Korken – und wann immer der Betreiber
// eine ausruft. Doppelt zählen: Leberschuss-Korken, Dart-Bonus, Trinkgeld am Tresen und der Tagesbonus.
// Mit der Freibier-Stunde des Stammtischs zusammen bleibt es bei ×2.
import { HAPPY, type HappyView } from '../shared/events';
import { AuthError } from './accounts';
import { jsonStore } from './store';

const store = jsonStore('happyhour.json', { until: 0 });

const fmt = new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Berlin', weekday: 'short', hour: 'numeric', hourCycle: 'h23' });
const DAY: Record<string, number> = { Sun: 0, Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6 };
/** Liegt der Zeitpunkt in der festen Happy Hour? */
export function planned(ms: number) {
  const p = Object.fromEntries(fmt.formatToParts(new Date(ms)).map((x) => [x.type, x.value]));
  const day = DAY[p.weekday ?? ''] ?? -1, hour = Number(p.hour);
  return HAPPY.days.includes(day) && hour >= HAPPY.from && hour < HAPPY.to;
}
const STEP = 15 * 60_000;
const align = (ms: number) => Math.floor(ms / STEP) * STEP;
/** Ende der laufenden festen Happy Hour bzw. Beginn der nächsten (in 15-Minuten-Schritten gesucht). */
function edge(now: number, on: boolean) {
  let t = align(now) + STEP;
  for (let i = 0; i < 8 * 24 * 4; i++, t += STEP) if (planned(t) !== on) return t;
  return t;
}

export function happyView(now = Date.now()): HappyView {
  const plan = planned(now);
  const special = store.data.until > now;
  const planEnd = plan ? edge(now, true) : 0;
  const until = special || plan ? Math.max(special ? store.data.until : 0, planEnd) : null;
  return { until, special: special && store.data.until >= planEnd, next: plan ? edge(planEnd, false) : edge(now, false) };
}
/** Tests: Happy Hour fest an- oder ausschalten (null = echte Uhr). */
let override: boolean | null = null;
export function setHappyOverride(v: boolean | null) { override = v; }
/** Läuft gerade eine Happy Hour? */
export const happyNow = (now = Date.now()) => override ?? (planned(now) || store.data.until > now);
/** Faktor für Korken-Belohnungen (×2 in der Happy Hour). */
export const happyFactor = (now = Date.now()) => (happyNow(now) ? HAPPY.factor : 1);

/** Betreiber ruft eine Happy Hour aus (verlängert eine laufende) – minutes = 0 beendet die ausgerufene. */
export function callHappy(minutes: unknown, now = Date.now()): HappyView {
  const m = Number(minutes);
  if (m === 0) { store.data.until = 0; store.save(); return happyView(now); }
  if (!HAPPY.adminMinutes.includes(m)) throw new AuthError('Ungültige Dauer.');
  store.data.until = Math.max(now, store.data.until) + m * 60_000;
  store.save();
  return happyView(now);
}
/** Für Tests. */
export function resetHappy() { store.data.until = 0; }
