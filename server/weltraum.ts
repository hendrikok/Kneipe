// Andere Orte (Rakete: Mond, Mars · U-Boot: Meeresgrund · Zeitmaschine: 1985) und Parkplatz-Rennen.
// Rakete, U-Boot und Zeitmaschine: einmal kaufen, dann beliebig oft reisen – das ändert nur das Aussehen.
// Auf der Erde wirkt das Wetter aufs Rennen (nasse oder glatte Straße).
// Rennen: gegen den Wirt (mit Einsatz) oder gegen den Geist eines Freundes (um die Ehre). Die Fahrt kommt als
// Eingabeliste; der Server rechnet sie nach, nur seine Zeit zählt.
import { randomUUID } from 'node:crypto';
import { ORTE, RAKETE_PREIS, UBOOT_PREIS, ZEITMASCHINE_PREIS, type Ort } from '../shared/weltraum';
import { BELAG_TEXT, MAX_TICKS, RENN_STAKES, TPS, WIRT_SKILLS, replay, wirtFahrt, type Belag, type Runs, type WirtSkill } from '../shared/rennen';
import { belagVon } from '../shared/wetter';
import { wetterJetzt } from './wetter';
import { Account, AuthError, addKorken, allAccounts, areFriends, avatarUrl, byId, ortVon, saveAccounts, takeKorken } from './accounts';

// ---------------------------------------------------------------- Rakete
export function kaufeRakete(a: Account) {
  if (a.rakete) throw new AuthError('Du hast schon eine Rakete.');
  takeKorken(a, RAKETE_PREIS, '🚀 Eigene Rakete');
  a.rakete = { ort: 'erde', fluege: 0 };
  saveAccounts(true);
}
export function fliegen(a: Account, raw: unknown) {
  if (!a.rakete) throw new AuthError('Erst brauchst du eine Rakete.');
  const ort = ORTE.find((o) => o.id === raw && o.mit === 'rakete')?.id as Ort | undefined;
  if (!ort) throw new AuthError('Da fliegt die Rakete nicht hin.');
  if (ortVon(a) === ort) throw new AuthError('Da bist du doch schon.');
  a.ort = ort;
  a.rakete.ort = ort;
  a.rakete.fluege++;
  saveAccounts(true);
}

// ---------------------------------------------------------------- U-Boot
export function kaufeUboot(a: Account) {
  if (a.uboot) throw new AuthError('Du hast schon ein U-Boot.');
  takeKorken(a, UBOOT_PREIS, '🌊 Eigenes U-Boot');
  a.uboot = { tauchgaenge: 0 };
  saveAccounts(true);
}
/** ab = true: auf den Meeresgrund, sonst auftauchen (zurück auf die Erde). */
export function tauchen(a: Account, ab: unknown) {
  if (!a.uboot) throw new AuthError('Erst brauchst du ein U-Boot.');
  const ziel: Ort = ab ? 'meer' : 'erde';
  if (ortVon(a) === ziel) throw new AuthError(ab ? 'Du bist doch schon unten.' : 'Du bist doch schon oben.');
  if (!ab && ortVon(a) !== 'meer') throw new AuthError('Auftauchen geht nur vom Meeresgrund.');
  a.ort = ziel;
  if (a.rakete) a.rakete.ort = ziel;
  if (ab) a.uboot.tauchgaenge++;
  saveAccounts(true);
}

// ---------------------------------------------------------------- Zeitmaschine (Keller)
export function kaufeZeitmaschine(a: Account) {
  if (a.zeitmaschine) throw new AuthError('Die Zeitmaschine gehört dir schon.');
  takeKorken(a, ZEITMASCHINE_PREIS, '🕰️ Zeitmaschine im Keller');
  a.zeitmaschine = true;
  saveAccounts(true);
}
export function zeitreise(a: Account, nach1985: unknown) {
  if (!a.zeitmaschine) throw new AuthError('Der Schrank ist abgeschlossen.');
  const z = !!nach1985;
  if (!!a.zeit1985 === z) throw new AuthError(z ? 'Du bist doch schon im Jahr 1985.' : 'Du bist doch schon in der Gegenwart.');
  a.zeit1985 = z;
  saveAccounts(true);
}

// ---------------------------------------------------------------- Rennen
const WIRT_ZEIT = new Map<string, number>();
export const wirtZeit = (s: WirtSkill, b: Belag = 'trocken') => {
  let t = WIRT_ZEIT.get(`${s}|${b}`);
  if (t === undefined) { t = replay(wirtFahrt(s, b), undefined, b); WIRT_ZEIT.set(`${s}|${b}`, t); }
  return t;
};
/** Straße für dieses Konto jetzt: Wetter gibt es nur auf der Erde. */
export const belagFuer = (a: Account, now = Date.now()): Belag => (ortVon(a) === 'erde' ? belagVon(wetterJetzt(now).id) : 'trocken');
interface Lauf { id: string; gegner: string; ziel: number; stake: number; started: number; belag: Belag }
const laeufe = new Map<string, Lauf>();

export interface RennenView {
  best: number | null;
  liste: { id: string; name: string; avatar: string | null; ticks: number; ort: Ort; belag: Belag; freund: boolean; ich: boolean }[];
  wirt: Record<WirtSkill, number>;
  belag: Belag;
  belagText: string;
}
export function rennenView(a: Account, now = Date.now()): RennenView {
  const belag = belagFuer(a, now);
  const alle = allAccounts().filter((x) => x.rennen?.best).sort((x, y) => x.rennen!.best - y.rennen!.best);
  const top = alle.slice(0, 10);
  const mehr = alle.filter((x) => !top.includes(x) && (x.id === a.id || areFriends(a, x)));
  return {
    best: a.rennen?.best ?? null,
    liste: [...top, ...mehr].map((x) => ({ id: x.id, name: x.name, avatar: avatarUrl(x), ticks: x.rennen!.best, ort: x.rennen!.ort, belag: x.rennen!.belag ?? 'trocken', freund: areFriends(a, x), ich: x.id === a.id })),
    wirt: Object.fromEntries(WIRT_SKILLS.map((s) => [s, wirtZeit(s, belag)])) as Record<WirtSkill, number>,
    belag, belagText: BELAG_TEXT[belag],
  };
}

/** Bestfahrt eines anderen (für den Geist): nur eigene, von Freunden oder aus den Top 10. */
export function geist(a: Account, id: unknown): { name: string; runs: Runs; ticks: number; ort: Ort; belag: Belag } {
  const o = byId(String(id ?? ''));
  if (!o?.rennen?.best) throw new AuthError('Diese Bestzeit gibt es nicht.');
  const top = allAccounts().filter((x) => x.rennen?.best).sort((x, y) => x.rennen!.best - y.rennen!.best).slice(0, 10);
  if (o.id !== a.id && !areFriends(a, o) && !top.includes(o)) throw new AuthError('Gegen diesen Geist kannst du nicht fahren.');
  return { name: o.name, runs: o.rennen.runs, ticks: o.rennen.best, ort: o.rennen.ort, belag: o.rennen.belag ?? 'trocken' };
}

export function rennStart(a: Account, d: Record<string, unknown>, now = Date.now()) {
  const skill = WIRT_SKILLS.find((s) => s === d.gegner);
  const belag = belagFuer(a, now);
  let gegner: string, ziel: number, stake = 0;
  if (skill) {
    gegner = `wirt:${skill}`;
    ziel = wirtZeit(skill, belag);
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
  const l: Lauf = { id: randomUUID().slice(0, 8), gegner, ziel, stake, started: now, belag };
  laeufe.set(`${a.id}|${l.id}`, l);
  return { id: l.id, ziel, belag };
}

export function rennZiel(a: Account, d: Record<string, unknown>, now = Date.now()) {
  const key = `${a.id}|${String(d.id ?? '')}`;
  const l = laeufe.get(key);
  if (!l) throw new AuthError('Dieses Rennen gibt es nicht (mehr).');
  laeufe.delete(key);
  const runs = Array.isArray(d.runs) ? (d.runs as unknown[]).slice(0, 20_000).map((r) => (Array.isArray(r) ? [Number(r[0]), Number(r[1])] : [NaN, NaN])) as Runs : [];
  const ticks = replay(runs, undefined, l.belag);
  // Schneller als die echte Zeit geht nicht (3 s Countdown und etwas Spielraum)
  if (ticks && now - l.started < (ticks * 1000) / TPS - 1500) throw new AuthError('So schnell fährt keiner. 😉');
  const won = !!ticks && ticks < l.ziel;
  let gewinn = 0;
  if (l.stake && won) gewinn = addKorken(a, l.stake * 2, 'Rennen gegen den Wirt gewonnen');
  let neu = false;
  if (ticks && ticks <= MAX_TICKS && (!a.rennen?.best || ticks < a.rennen.best)) {
    a.rennen = { best: ticks, runs, ort: ortVon(a), at: now, belag: l.belag, zeit: !!a.zeit1985 };
    neu = true;
  }
  saveAccounts();
  return { ticks, ziel: l.ziel, won, gewinn, neu, best: a.rennen?.best ?? null };
}
