// Kneipenkatze „Korki“: taucht ab und zu irgendwo auf einer Seite auf und läuft durchs Bild.
// Wer sie rechtzeitig antippt, bekommt ein paar Korken – höchstens 3-mal am Tag, beim dritten Mal gibt es extra.
// Der Server legt fest, wann sie kommt (Zeichen + Zeitfenster), damit niemand sie per Knopfdruck herbeiruft.
import { randomUUID } from 'node:crypto';
import { dayKey } from '../shared/korken';
import { Account, AuthError, addKorken, saveAccounts } from './accounts';
import { rng } from './casino';

export const KATZE_PRO_TAG = 3;
export const KATZE_BONUS = 30;
/** Wie lange die Katze zu sehen ist. */
const SICHTBAR = 25_000;
const pending = new Map<string, { token: string; ab: number; bis: number }>();

const heute = (a: Account) => {
  const d = dayKey();
  if (a.katze?.day !== d) a.katze = { day: d, n: 0, total: a.katze?.total ?? 0 };
  return a.katze;
};

/** Wann kommt die Katze als Nächstes? null = heute nicht mehr. */
export function katzeNaechste(a: Account, now = Date.now()): { token: string; in: number; dauer: number; n: number } | null {
  const k = heute(a);
  if (k.n >= KATZE_PRO_TAG) return null;
  let p = pending.get(a.id);
  if (!p || now > p.bis) {
    // selten: frühestens nach 8, spätestens nach 25 Minuten
    const ab = now + 8 * 60_000 + rng(17 * 60_000);
    p = { token: randomUUID().slice(0, 12), ab, bis: ab + SICHTBAR };
    pending.set(a.id, p);
  }
  return { token: p.token, in: Math.max(0, p.ab - now), dauer: p.bis - Math.max(now, p.ab), n: k.n };
}

export function streicheln(a: Account, token: unknown, now = Date.now()) {
  const p = pending.get(a.id);
  if (!p || p.token !== token) throw new AuthError('Die Katze ist schon weg. 🐈');
  if (now < p.ab - 2000) throw new AuthError('Die Katze ist noch gar nicht da.');
  if (now > p.bis + 5000) { pending.delete(a.id); throw new AuthError('Zu spät – die Katze ist weitergezogen. 🐈'); }
  pending.delete(a.id);
  const k = heute(a);
  if (k.n >= KATZE_PRO_TAG) throw new AuthError('Die Katze schläft jetzt. Morgen wieder!');
  k.n++;
  k.total++;
  let n = 5 + rng(16);
  if (k.n === KATZE_PRO_TAG) n += KATZE_BONUS;
  const korken = addKorken(a, n, '🐈 Kneipenkatze gestreichelt');
  saveAccounts();
  return { korken, n: k.n, total: k.total, bonus: k.n === KATZE_PRO_TAG };
}

/** Für Tests: Katze sofort herbeirufen. */
export function katzeJetzt(a: Account, now = Date.now()) {
  const p = { token: randomUUID().slice(0, 12), ab: now, bis: now + SICHTBAR };
  pending.set(a.id, p);
  return p.token;
}
