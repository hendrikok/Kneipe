// Weltraum-Kneipe (Rakete, Mond, Mars) und Parkplatz-Rennen.
// Rakete: einmal kaufen, dann beliebig oft fliegen – das ändert nur das Aussehen.
// Rennen: gegen den Wirt (mit Einsatz) oder gegen den Geist eines Freundes (um die Ehre). Die Fahrt kommt als
// Eingabeliste; der Server rechnet sie nach, nur seine Zeit zählt.
import { randomUUID } from 'node:crypto';
import { ORTE, RAKETE_PREIS, type Ort } from '../shared/weltraum';
import { MAX_TICKS, RENN_STAKES, TPS, WIRT_SKILLS, replay, wirtFahrt, type Runs, type WirtSkill } from '../shared/rennen';
import { Account, AuthError, addKorken, allAccounts, areFriends, avatarUrl, byId, saveAccounts, takeKorken } from './accounts';

// ---------------------------------------------------------------- Rakete
export function kaufeRakete(a: Account) {
  if (a.rakete) throw new AuthError('Du hast schon eine Rakete.');
  takeKorken(a, RAKETE_PREIS, '🚀 Eigene Rakete');
  a.rakete = { ort: 'erde', fluege: 0 };
  saveAccounts(true);
}
export function fliegen(a: Account, raw: unknown) {
  if (!a.rakete) throw new AuthError('Erst brauchst du eine Rakete.');
  const ort = ORTE.find((o) => o.id === raw)?.id as Ort | undefined;
  if (!ort) throw new AuthError('Da fliegt die Rakete nicht hin.');
  if (a.rakete.ort === ort) throw new AuthError('Da bist du doch schon.');
  a.rakete.ort = ort;
  a.rakete.fluege++;
  saveAccounts(true);
}

// ---------------------------------------------------------------- Rennen
const WIRT_ZEIT = new Map<WirtSkill, number>();
export const wirtZeit = (s: WirtSkill) => {
  let t = WIRT_ZEIT.get(s);
  if (t === undefined) { t = replay(wirtFahrt(s)); WIRT_ZEIT.set(s, t); }
  return t;
};
interface Lauf { id: string; gegner: string; ziel: number; stake: number; started: number }
const laeufe = new Map<string, Lauf>();

export interface RennenView {
  best: number | null;
  liste: { id: string; name: string; avatar: string | null; ticks: number; ort: Ort; freund: boolean; ich: boolean }[];
  wirt: Record<WirtSkill, number>;
}
export function rennenView(a: Account): RennenView {
  const alle = allAccounts().filter((x) => x.rennen?.best).sort((x, y) => x.rennen!.best - y.rennen!.best);
  const top = alle.slice(0, 10);
  const mehr = alle.filter((x) => !top.includes(x) && (x.id === a.id || areFriends(a, x)));
  return {
    best: a.rennen?.best ?? null,
    liste: [...top, ...mehr].map((x) => ({ id: x.id, name: x.name, avatar: avatarUrl(x), ticks: x.rennen!.best, ort: x.rennen!.ort, freund: areFriends(a, x), ich: x.id === a.id })),
    wirt: Object.fromEntries(WIRT_SKILLS.map((s) => [s, wirtZeit(s)])) as Record<WirtSkill, number>,
  };
}

/** Bestfahrt eines anderen (für den Geist): nur eigene, von Freunden oder aus den Top 10. */
export function geist(a: Account, id: unknown): { name: string; runs: Runs; ticks: number; ort: Ort } {
  const o = byId(String(id ?? ''));
  if (!o?.rennen?.best) throw new AuthError('Diese Bestzeit gibt es nicht.');
  const top = allAccounts().filter((x) => x.rennen?.best).sort((x, y) => x.rennen!.best - y.rennen!.best).slice(0, 10);
  if (o.id !== a.id && !areFriends(a, o) && !top.includes(o)) throw new AuthError('Gegen diesen Geist kannst du nicht fahren.');
  return { name: o.name, runs: o.rennen.runs, ticks: o.rennen.best, ort: o.rennen.ort };
}

export function rennStart(a: Account, d: Record<string, unknown>, now = Date.now()) {
  const skill = WIRT_SKILLS.find((s) => s === d.gegner);
  let gegner: string, ziel: number, stake = 0;
  if (skill) {
    gegner = `wirt:${skill}`;
    ziel = wirtZeit(skill);
    stake = Number(d.stake ?? 0);
    if (!RENN_STAKES.includes(stake)) throw new AuthError('Ungültiger Einsatz.');
    if (stake) takeKorken(a, stake, `Rennen gegen den Wirt (${skill})`);
  } else {
    const g = geist(a, d.gegner);
    gegner = String(d.gegner);
    ziel = g.ticks;
  }
  // Pro Konto nur ein laufendes Rennen
  for (const [k, l] of laeufe) if (k.startsWith(`${a.id}|`)) laeufe.delete(k);
  const l: Lauf = { id: randomUUID().slice(0, 8), gegner, ziel, stake, started: now };
  laeufe.set(`${a.id}|${l.id}`, l);
  return { id: l.id, ziel };
}

export function rennZiel(a: Account, d: Record<string, unknown>, now = Date.now()) {
  const key = `${a.id}|${String(d.id ?? '')}`;
  const l = laeufe.get(key);
  if (!l) throw new AuthError('Dieses Rennen gibt es nicht (mehr).');
  laeufe.delete(key);
  const runs = Array.isArray(d.runs) ? (d.runs as unknown[]).slice(0, 20_000).map((r) => (Array.isArray(r) ? [Number(r[0]), Number(r[1])] : [NaN, NaN])) as Runs : [];
  const ticks = replay(runs);
  // Schneller als die echte Zeit geht nicht (3 s Countdown und etwas Spielraum)
  if (ticks && now - l.started < (ticks * 1000) / TPS - 1500) throw new AuthError('So schnell fährt keiner. 😉');
  const won = !!ticks && ticks < l.ziel;
  let gewinn = 0;
  if (l.stake && won) gewinn = addKorken(a, l.stake * 2, 'Rennen gegen den Wirt gewonnen');
  let neu = false;
  if (ticks && ticks <= MAX_TICKS && (!a.rennen?.best || ticks < a.rennen.best)) {
    a.rennen = { best: ticks, runs, ort: a.rakete?.ort ?? 'erde', at: now };
    neu = true;
  }
  saveAccounts();
  return { ticks, ziel: l.ziel, won, gewinn, neu, best: a.rennen?.best ?? null };
}
