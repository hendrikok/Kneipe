// Kneipenbörse: Kurse für alle (Datei boerse.json), Depot im Konto (a.boerse).
// Alle 2 Minuten ein neuer Kurs: Zufall, ein Zug zurück zum Startkurs, dazu was gehandelt und gezapft wurde.
// Das Wetter (shared/wetter.ts) zieht leicht an einzelnen Sorten.
// Manchmal gibt es eine Nachricht (Hitzewelle, Oktoberfest …), die eine Sorte kräftig bewegt.
import { AKTIEN, BOERSE, aktie, kaufPreis, verkaufErloes, fmtKurs, type AktieId, type BoerseView } from '../shared/boerse';
import { Account, AuthError, addKorken, saveAccounts, takeKorken } from './accounts';
import { rng } from './casino';
import { jsonStore } from './store';
import { WETTER_BOERSE } from '../shared/wetter';
import { wetterJetzt } from './wetter';

interface BoerseData { kurse: Record<string, number>; verlauf: Record<string, number[]>; news: { at: number; text: string }[]; last: number; druck: Record<string, number> }
const startKurse = () => Object.fromEntries(AKTIEN.map((a) => [a.id, a.start]));
const store = jsonStore<BoerseData>('boerse.json', { kurse: startKurse(), verlauf: {}, news: [], last: 0, druck: {} });

const NEWS: { id: AktieId; f: number; text: string }[] = [
  { id: 'radler', f: 1.25, text: '☀️ Hitzewelle angesagt – alle wollen Radler!' },
  { id: 'radler', f: 0.8, text: '🌧️ Drei Wochen Regen. Radler-Anleger weinen.' },
  { id: 'weizen', f: 1.2, text: '🎪 Oktoberfest steht vor der Tür – Weizen gefragt.' },
  { id: 'weizen', f: 0.85, text: '🍞 Bäcker kaufen den ganzen Weizen weg.' },
  { id: 'pils', f: 1.1, text: '⚽ Länderspiel heute Abend – Pils-Nachfrage steigt.' },
  { id: 'pils', f: 0.92, text: '🚱 Dry January: weniger Pils getrunken.' },
  { id: 'korn', f: 0.8, text: '🤢 Kater-Montag: keiner will Korn sehen.' },
  { id: 'korn', f: 1.2, text: '🎉 Junggesellenabschied im Anmarsch – Korn läuft.' },
  { id: 'sekt', f: 1.35, text: '🥂 Silvester naht – Sekt-Kurs knallt.' },
  { id: 'sekt', f: 0.7, text: '💸 Sekt-Kellerei verliert Korkenzieher-Prozess.' },
  { id: 'kakao', f: 1.8, text: '🚀 Influencer trinkt Kakao im Livestream. Kakao-Kurs explodiert!' },
  { id: 'kakao', f: 0.5, text: '📉 Kakao-Startup: Gründer mit der Kasse auf den Mars geflogen.' },
];

const clamp = (k: number) => Math.round(Math.max(BOERSE.min, Math.min(BOERSE.max, k)) * 100) / 100;
const gauss = () => {
  let u = 0;
  while (!u) u = (rng(1_000_000) + 1) / 1_000_001;
  return Math.sqrt(-2 * Math.log(u)) * Math.cos((2 * Math.PI * rng(1_000_000)) / 1_000_000);
};

/** Ein Kurs-Takt. */
function tick(at: number) {
  const d = store.data;
  const news = rng(100) < 7 ? NEWS[rng(NEWS.length)] : null;
  // Das Wetter draußen zieht an manchen Sorten (Hitze → Radler, Schnee → Korn und Kakao …)
  const wetter = WETTER_BOERSE[wetterJetzt(at).id] ?? {};
  for (const a of AKTIEN) {
    let k = d.kurse[a.id] ?? a.start;
    // Zufall + leichter Zug zurück zum Startkurs (damit nichts ewig steigt oder auf null fällt)
    const pull = Math.log(a.start / k) * 0.02;
    k *= Math.exp(gauss() * a.vol + pull);
    // Handel und Zapfhahn
    k *= 1 + Math.max(-0.25, Math.min(0.25, d.druck[a.id] ?? 0));
    if (news?.id === a.id) k *= news.f;
    k *= 1 + (wetter[a.id] ?? 0);
    d.kurse[a.id] = clamp(k);
    const v = (d.verlauf[a.id] ??= []);
    v.push(d.kurse[a.id]);
    if (v.length > BOERSE.history) v.splice(0, v.length - BOERSE.history);
  }
  d.druck = {};
  if (news) {
    d.news.unshift({ at, text: news.text });
    d.news.length = Math.min(d.news.length, 8);
  }
}

/** Fehlende Takte nachholen (höchstens die ganze Verlaufslänge). */
export function boerseCatchUp(now = Date.now()) {
  const d = store.data;
  // Ganz neu: mit drei Stunden Vorgeschichte starten, damit gleich ein Verlauf zu sehen ist
  if (!d.last) d.last = now - 90 * BOERSE.tickMs;
  let n = Math.floor((now - d.last) / BOERSE.tickMs);
  if (n <= 0) return;
  if (n > BOERSE.history) { d.last += (n - BOERSE.history) * BOERSE.tickMs; n = BOERSE.history; }
  for (let i = 0; i < n; i++) { d.last += BOERSE.tickMs; tick(d.last); }
  store.save();
}

const depotOf = (a: Account) => (a.boerse ??= {});

export function boerseView(a: Account, now = Date.now()): BoerseView {
  boerseCatchUp(now);
  const d = store.data;
  const kurse = {} as BoerseView['kurse'], verlauf = {} as BoerseView['verlauf'];
  for (const x of AKTIEN) { kurse[x.id] = d.kurse[x.id] ?? x.start; verlauf[x.id] = [...(d.verlauf[x.id] ?? [])]; }
  return { kurse, verlauf, depot: structuredClone(depotOf(a)), news: d.news.slice(0, 5), next: d.last + BOERSE.tickMs };
}

/** Sofortiger Kursruck durch Handel (gilt gleich, und ein Teil wirkt noch im nächsten Takt nach). */
function bewegen(id: AktieId, anteil: number) {
  const d = store.data;
  d.kurse[id] = clamp((d.kurse[id] ?? aktie(id)!.start) * (1 + anteil));
  d.druck[id] = (d.druck[id] ?? 0) + anteil / 3;
}

const menge = (raw: unknown) => {
  const n = Number(raw);
  if (!Number.isInteger(n) || n < 1 || n > BOERSE.maxStueck) throw new AuthError(`1 bis ${BOERSE.maxStueck} Stück.`);
  return n;
};

export function kaufen(a: Account, rawId: unknown, rawN: unknown, now = Date.now()): BoerseView {
  boerseCatchUp(now);
  const x = aktie(rawId);
  if (!x) throw new AuthError('Diese Aktie gibt es nicht.');
  const n = menge(rawN);
  const dep = depotOf(a);
  const have = dep[x.id]?.n ?? 0;
  if (have + n > BOERSE.maxStueck) throw new AuthError(`Mehr als ${BOERSE.maxStueck} Stück ${x.name} passen nicht ins Depot.`);
  const kurs = store.data.kurse[x.id] ?? x.start;
  const preis = kaufPreis(kurs, n);
  takeKorken(a, preis, `Börse: ${n}× ${x.name} zu ${fmtKurs(kurs)}`);
  dep[x.id] = { n: have + n, cost: (dep[x.id]?.cost ?? 0) + preis };
  bewegen(x.id, Math.min(0.15, n * BOERSE.impact));
  store.save();
  saveAccounts();
  return boerseView(a, now);
}

export function verkaufen(a: Account, rawId: unknown, rawN: unknown, now = Date.now()): BoerseView {
  boerseCatchUp(now);
  const x = aktie(rawId);
  if (!x) throw new AuthError('Diese Aktie gibt es nicht.');
  const n = menge(rawN);
  const dep = depotOf(a);
  const pos = dep[x.id];
  if (!pos || pos.n < n) throw new AuthError(`So viele ${x.name}-Aktien hast du nicht.`);
  const kurs = store.data.kurse[x.id] ?? x.start;
  const erloes = verkaufErloes(kurs, n);
  // Einstandspreis anteilig abziehen
  const costPart = Math.round((pos.cost * n) / pos.n);
  if (pos.n === n) delete dep[x.id];
  else dep[x.id] = { n: pos.n - n, cost: pos.cost - costPart };
  if (erloes) addKorken(a, erloes, `Börse: ${n}× ${x.name} verkauft zu ${fmtKurs(kurs)}`);
  bewegen(x.id, -Math.min(0.15, n * BOERSE.impact));
  store.save();
  saveAccounts();
  return boerseView(a, now);
}

/** Zapfmeister: ein Bier dieser Sorte hebt den Kurs ein wenig (im nächsten Takt). */
export function boerseZapf(drink: string) {
  const id = drink as AktieId;
  if (!aktie(id)) return;
  store.data.druck[id] = (store.data.druck[id] ?? 0) + BOERSE.zapf;
}

/** Für Tests: Kurse zurück auf Anfang. */
export function resetBoerse(now = Date.now()) { store.reset({ kurse: startKurse(), verlauf: {}, news: [], last: now, druck: {} }); }
export const setKurs = (id: AktieId, k: number) => { store.data.kurse[id] = k; };
