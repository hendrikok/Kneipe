// Klauen: Man kann Freunde oder fremde Stammtisch-Kassen beklauen.
// Ein Coup besteht aus 5 schweren Minispielen (in zufälliger Reihenfolge), die der Server erzeugt und prüft.
// Beim Start wird eine Kaution einbehalten: Klappt alles, gibt es sie zurück plus Beute – sonst ist sie weg.
// Der Beklaute (bzw. ein Mitglied des Stammtischs) bekommt Bescheid und kann innerhalb von 24 Stunden
// eine Schlägerei mit dem Dieb anzetteln – freiwillig. Treffer erhöhen die Chance, aber sie kann auch schiefgehen.
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import {
  BRAWL_BASE, BRAWL_PER_HIT, BRAWL_ROUNDS, BRAWL_ROUND_MS, BRAWL_WINDOW_MS, BrawlChallenge, BrawlResult, KLAU, KLAU_COOLDOWN_MS, KLAU_GAMES,
  KOPFGELD, KlauChallenge, KlauEvent, KlauGame, KlauKind, KlauResult, KlauTarget, KlauTask, KlauView, KopfgeldChance, Wanted, brawlPos, fmtKorken, tresorAngle,
} from '../shared/korken';
import { Account, AuthError, addKorken, avatarUrl, byId, saveAccounts, takeKorken } from './accounts';
import { DATA_DIR, MEMORY_ONLY } from './datadir';
import { adminTische, klauKasse, refundKasse, tischById, tischInfo, tischOf } from './stammtische';

const FILE = path.join(DATA_DIR, 'klau.json');
/** Netz-Puffer für Abgabefristen. */
const GRACE = 1500;
/** So lange bleiben Diebstähle in der Liste. */
const KEEP_MS = 7 * 24 * 3600_000;

interface Stage { game: KlauGame; task: KlauTask; solution: unknown; sentAt: number; deadline: number }
/** order = Reihenfolge der Minispiele; die Stufen entstehen erst, wenn man dort ankommt (frische Fristen). */
interface Heist { id: string; thief: string; kind: KlauKind; target: string; deposit: number; stage: number; order: KlauGame[]; stages: Stage[] }
interface Fight { id: string; by: string; sentAt: number; deadline: number; sweepMs: number; windows: [number, number][] }
interface Theft {
  id: string; at: number; kind: KlauKind;
  thief: string; thiefName: string;
  /** Konto-ID (spieler) bzw. Stammtisch-ID (tisch). */
  victim: string; victimName: string; icon?: string;
  amount: number; brawl: null | 'won' | 'lost';
  fight?: Fight | null;
  /** Das Kopfgeld wurde schon kassiert – kein neues mehr. */
  hunted?: boolean;
}
/** Kopfgeld wegen eines Diebstahls: by = wer wie viel eingezahlt hat (bekommt es zurück, wenn es verfällt). */
interface Bounty { id: string; theftId: string; thief: string; pot: number; by: { id: string; amount: number }[]; at: number; until: number }
/** Gelegenheit nach einem gemeinsamen Spiel: hunter darf sich einmal mit wanted prügeln. */
/** group = ein Spiel: wer zuerst zugreift, bekommt die Schlägerei – die anderen gehen leer aus. */
interface Chance { id: string; group: string; hunter: string; wanted: string; until: number; fight?: Fight | null }
interface Db { thefts: Theft[]; heists: Record<string, Heist>; cooldown: Record<string, number>; protect: Record<string, number>; bounties: Bounty[]; chances: Chance[] }

let db: Db = { thefts: [], heists: {}, cooldown: {}, protect: {}, bounties: [], chances: [] };
if (!MEMORY_ONLY) {
  for (const f of [FILE, FILE + '.bak']) {
    try { db = { ...db, ...JSON.parse(fs.readFileSync(f, 'utf8')) }; break; } catch { /* nächste Datei */ }
  }
}
function save() {
  if (MEMORY_ONLY) return;
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(db));
  if (fs.existsSync(FILE)) fs.copyFileSync(FILE, FILE + '.bak');
  fs.renameSync(tmp, FILE);
}

/** Benachrichtigung an Konten (setzt index.ts). */
let emit: (ids: string[], msg: KlauMsg) => void = () => {};
export function setKlauEmit(fn: (ids: string[], msg: KlauMsg) => void) { emit = fn; }
export interface KlauMsg { text: string; tisch?: boolean; chance?: KopfgeldChance; gone?: string }

// ---------------------------------------------------------------- Zufall
const rnd = (n: number) => Math.floor(Math.random() * n);
const between = (lo: number, hi: number) => lo + rnd(hi - lo + 1);
function shuffle<T>(xs: T[]): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = rnd(i + 1); [a[i], a[j]] = [a[j]!, a[i]!]; }
  return a;
}

// ---------------------------------------------------------------- Minispiele
function makeStage(game: KlauGame, kind: KlauKind, now: number): Stage {
  const hard = kind === 'tisch';
  switch (game) {
    case 'code': {
      const n = hard ? 6 : 5, showMs = hard ? 2600 : 2800;
      const digits = Array.from({ length: n }, () => String(rnd(10))).join('');
      return { game, task: { game, digits, showMs }, solution: digits, sentAt: now, deadline: now + showMs + 20_000 };
    }
    case 'simon': {
      const n = hard ? 7 : 6, stepMs = hard ? 560 : 620;
      const seq = Array.from({ length: n }, () => rnd(4));
      return { game, task: { game, seq, stepMs }, solution: seq, sentAt: now, deadline: now + 800 + n * stepMs + 20_000 };
    }
    case 'rechnen': {
      const n = hard ? 3 : 2;
      const tasks: string[] = [], sol: number[] = [];
      for (let i = 0; i < n; i++) {
        const a = hard ? between(6, 15) : between(3, 12), b = hard ? between(3, 8) : between(2, 6), c = hard ? between(10, 60) : between(2, 30);
        const plus = Math.random() < 0.5 || c > a * b; // nie negativ (Handy-Zifferntastatur hat kein Minus)
        tasks.push(`${a} × ${b} ${plus ? '+' : '−'} ${c}`);
        sol.push(a * b + (plus ? c : -c));
      }
      return { game, task: { game, tasks }, solution: sol, sentAt: now, deadline: now + (hard ? 30_000 : 25_000) };
    }
    case 'huetchen': {
      const cups = hard ? 4 : 3, n = hard ? 9 : 7, stepMs = hard ? 380 : 430;
      const start = rnd(cups);
      const swaps: [number, number][] = [];
      let at = start;
      for (let i = 0; i < n; i++) {
        const x = rnd(cups);
        let y = rnd(cups - 1); if (y >= x) y++;
        swaps.push([x, y]);
        if (at === x) at = y; else if (at === y) at = x;
      }
      return { game, task: { game, cups, start, swaps, stepMs }, solution: at, sentAt: now, deadline: now + 1500 + n * stepMs + 10_000 };
    }
    case 'tresor': {
      const width = hard ? 24 : 32, speed = hard ? 230 : 190;
      const windows: [number, number][] = [];
      const first = between(60, 330 - width);
      windows.push([first, width]);
      if (hard) windows.push([(first + between(100, 260)) % 360, width]);
      return { game, task: { game, speed, windows }, solution: null, sentAt: now, deadline: now + 20_000 };
    }
  }
}
const inWindow = (angle: number, [s, w]: [number, number]) => ((angle - s + 360) % 360) <= w;

function check(st: Stage, answer: unknown, now: number): boolean {
  if (now > st.deadline + GRACE) return false;
  switch (st.game) {
    case 'code': return String(answer ?? '').replace(/\D/g, '') === st.solution;
    case 'huetchen': return Number(answer) === st.solution;
    case 'simon':
    case 'rechnen': {
      const want = st.solution as number[];
      return Array.isArray(answer) && answer.length === want.length && answer.every((x, i) => Number(x) === want[i]);
    }
    case 'tresor': {
      const t = st.task as Extract<KlauTask, { game: 'tresor' }>;
      if (!Array.isArray(answer) || answer.length !== t.windows.length) return false;
      const times = answer.map(Number);
      const elapsed = now - st.sentAt + 300;
      let last = -1;
      for (let i = 0; i < times.length; i++) {
        const ms = times[i]!;
        if (!(ms > last && ms <= elapsed)) return false;
        if (!inWindow(tresorAngle(ms, t.speed), t.windows[i]!)) return false;
        last = ms;
      }
      return true;
    }
  }
}

// ---------------------------------------------------------------- Ansichten
const thiefName = (t: Theft) => byId(t.thief)?.name ?? t.thiefName;
function victimLabel(t: Theft) {
  if (t.kind === 'tisch') { const x = tischById(t.victim); return { name: x?.name ?? t.victimName, icon: x?.icon ?? t.icon ?? '🍻' }; }
  return { name: byId(t.victim)?.name ?? t.victimName, icon: '' };
}
/** Ist a auf der Seite des Opfers? */
const isVictimSide = (a: Account, t: Theft) => t.thief !== a.id && (t.kind === 'spieler' ? t.victim === a.id : tischOf(a.id)?.id === t.victim);
const canBrawl = (a: Account, t: Theft, now: number) =>
  t.brawl === null && t.amount > 0 && now - t.at < BRAWL_WINDOW_MS && isVictimSide(a, t) && (!t.fight || t.fight.by === a.id);

const bountyOfTheft = (t: Theft, now: number) => db.bounties.find((b) => b.theftId === t.id && b.until > now) ?? null;
const canBounty = (a: Account, t: Theft, now: number) => isVictimSide(a, t) && !t.hunted && t.brawl !== 'won' && t.amount > 0 && now - t.at < KEEP_MS;

function eventOf(a: Account, t: Theft, now: number): KlauEvent {
  const v = victimLabel(t);
  return {
    id: t.id, at: t.at, kind: t.kind, thief: thiefName(t), victim: v.name, tisch: t.kind === 'tisch' ? { name: v.name, icon: v.icon } : null,
    amount: t.amount, brawl: t.brawl, until: t.at + BRAWL_WINDOW_MS, mine: t.thief === a.id, canBrawl: canBrawl(a, t, now),
    bounty: bountyOfTheft(t, now)?.pot ?? 0, canBounty: canBounty(a, t, now),
  };
}
function challengeOf(h: Heist, now: number): KlauChallenge {
  const st = h.stages[h.stage]!;
  const target = h.kind === 'tisch' ? tischById(h.target)?.name ?? '?' : byId(h.target)?.name ?? '?';
  return { id: h.id, stage: h.stage, of: h.order.length, kind: h.kind, target, deadline: st.deadline, now, task: st.task };
}

const protectedUntil = (id: string) => db.protect[id] ?? 0;
function targetWhy(kind: KlauKind, id: string, balance: number, now: number): string | undefined {
  const c = KLAU[kind];
  if (protectedUntil(id) > now) return kind === 'tisch' ? 'Wurde gerade erst beklaut – die passen jetzt auf.' : 'Wurde gerade erst beklaut – passt jetzt auf.';
  if (balance < c.minTarget) return 'Da ist zu wenig zu holen.';
  return undefined;
}

export function klauView(a: Account, now = Date.now()): KlauView {
  sweep(now);
  const own = tischOf(a.id)?.id;
  const friends: KlauTarget[] = a.friends.map((id) => byId(id)).filter((f): f is Account => !!f)
    .map((f) => { const why = targetWhy('spieler', f.id, f.korken, now); return { id: f.id, name: f.name, avatar: avatarUrl(f), ok: !why, why }; })
    .sort((x, y) => Number(y.ok) - Number(x.ok) || x.name.localeCompare(y.name, 'de'));
  const tische: KlauTarget[] = adminTische().filter((t) => t.id !== own)
    .map((t) => { const why = targetWhy('tisch', t.id, t.kasse, now); return { id: t.id, name: t.name, icon: t.icon, ok: !why, why }; })
    .sort((x, y) => Number(y.ok) - Number(x.ok) || x.name.localeCompare(y.name, 'de')).slice(0, 40);
  const mine = db.thefts.filter((t) => t.thief === a.id || isVictimSide(a, t));
  const h = db.heists[a.id];
  return {
    now, korken: a.korken, cooldownUntil: db.cooldown[a.id] ?? 0, friends, tische,
    open: mine.filter((t) => canBrawl(a, t, now)).map((t) => eventOf(a, t, now)),
    recent: mine.slice(0, 15).map((t) => eventOf(a, t, now)),
    heist: h ? challengeOf(h, now) : null,
    chances: db.chances.filter((c) => c.hunter === a.id && c.until > now && bountyOn(c.wanted, now) > 0).map((c) => chanceView(c, now)),
    myBounty: bountyOn(a.id, now) ? { pot: bountyOn(a.id, now), until: Math.max(...db.bounties.filter((b) => b.thief === a.id && b.until > now).map((b) => b.until)) } : null,
  };
}
const chanceView = (c: Chance, now: number): KopfgeldChance => {
  const w = byId(c.wanted);
  return { id: c.id, wanted: w?.name ?? '?', avatar: avatarUrl(w), pot: bountyOn(c.wanted, now), until: c.until };
};
/** Offene Diebstähle gegen mich, bei denen ich mich noch prügeln kann (für die Startseite). */
export const klauOpen = (a: Account, now = Date.now()) => db.thefts.reduce((n, t) => n + (canBrawl(a, t, now) ? 1 : 0), 0);

// ---------------------------------------------------------------- Coup
export function startHeist(a: Account, rawKind: unknown, rawTarget: unknown, now = Date.now()): KlauChallenge {
  sweep(now);
  if (db.heists[a.id]) throw new AuthError('Du bist schon mitten in einem Coup.');
  if ((db.cooldown[a.id] ?? 0) > now) throw new AuthError('Lass dich erst mal nicht blicken – du kannst bald wieder losziehen.');
  const kind: KlauKind = rawKind === 'tisch' ? 'tisch' : 'spieler';
  const target = String(rawTarget ?? '');
  const c = KLAU[kind];
  let balance: number;
  if (kind === 'spieler') {
    const v = byId(target);
    if (!v || !a.friends.includes(v.id)) throw new AuthError('Beklauen kannst du nur deine Freunde.');
    balance = v.korken;
  } else {
    const t = tischById(target);
    if (!t) throw new AuthError('Diesen Stammtisch gibt es nicht.');
    if (tischOf(a.id)?.id === t.id) throw new AuthError('Den eigenen Stammtisch beklaut man nicht.');
    balance = t.kasse;
  }
  const why = targetWhy(kind, target, balance, now);
  if (why) throw new AuthError(why);
  if (a.korken < c.loss) throw new AuthError(`Als Kaution brauchst du ${fmtKorken(c.loss)} – die sind weg, wenn du erwischt wirst.`);
  takeKorken(a, c.loss, '🦝 Kaution fürs Klauen');
  db.cooldown[a.id] = now + KLAU_COOLDOWN_MS;
  const games = shuffle(KLAU_GAMES);
  const h: Heist = { id: randomUUID(), thief: a.id, kind, target, deposit: c.loss, stage: 0, order: games, stages: [makeStage(games[0]!, kind, now)] };
  db.heists[a.id] = h;
  save();
  return challengeOf(h, now);
}

function victimIds(kind: KlauKind, id: string): string[] {
  if (kind === 'spieler') return [id];
  return tischById(id)?.members ?? [];
}

function caught(a: Account, h: Heist) {
  delete db.heists[a.id];
  db.cooldown[a.id] = Date.now() + KLAU_COOLDOWN_MS;
  save();
  const text = `👀 ${a.name} wollte ${h.kind === 'tisch' ? 'eure Kasse' : 'dich'} beklauen – und wurde erwischt.`;
  if (h.kind === 'tisch') { const t = tischById(h.target); if (t) tischInfo(t, text); }
  emit(victimIds(h.kind, h.target), { text, tisch: h.kind === 'tisch' });
}
function fail(a: Account, h: Heist, why: string): KlauResult {
  caught(a, h);
  return { ok: false, next: null, lost: h.deposit, why, view: klauView(a) };
}

export function answerHeist(a: Account, rawId: unknown, answer: unknown, now = Date.now()): KlauResult {
  const h = db.heists[a.id];
  if (!h || h.id !== String(rawId ?? '')) throw new AuthError('Dieser Coup läuft nicht mehr.');
  const st = h.stages[h.stage]!;
  if (now > st.deadline + GRACE || answer === null || answer === undefined) return fail(a, h, 'Zu langsam – jemand hat dich gesehen.');
  if (!check(st, answer, now)) return fail(a, h, 'Daneben – die Alarmanlage geht los!');
  if (h.stage + 1 < h.order.length) {
    h.stage++;
    h.stages.push(makeStage(h.order[h.stage]!, h.kind, now));
    save();
    return { ok: true, next: challengeOf(h, now), view: klauView(a, now) };
  }
  return finish(a, h, now);
}

function finish(a: Account, h: Heist, now: number): KlauResult {
  delete db.heists[a.id];
  const c = KLAU[h.kind];
  const back = (why: string): KlauResult => {
    addKorken(a, h.deposit, 'Kaution zurück');
    save();
    return { ok: false, next: null, lost: 0, why, view: klauView(a, now) };
  };
  if (protectedUntil(h.target) > now) return back('Zu spät – da war gerade schon jemand anderes. Deine Kaution bekommst du zurück.');
  let amount = 0;
  const loot = (bal: number) => Math.min(bal, Math.max(c.min, Math.min(c.max, Math.floor(bal * c.pct))));
  let victimName = '', icon: string | undefined;
  if (h.kind === 'spieler') {
    const v = byId(h.target);
    if (!v) return back('Der ist weg. Deine Kaution bekommst du zurück.');
    amount = loot(v.korken);
    if (amount > 0) takeKorken(v, amount, `🦝 ${a.name} hat dir ${fmtKorken(amount)} geklaut!`);
    victimName = v.name;
  } else {
    const t = tischById(h.target);
    if (!t) return back('Den Stammtisch gibt es nicht mehr. Deine Kaution bekommst du zurück.');
    amount = klauKasse(t, loot(t.kasse), a.name);
    victimName = t.name; icon = t.icon;
  }
  if (!amount) return back('Da war nichts mehr zu holen. Deine Kaution bekommst du zurück.');
  addKorken(a, h.deposit + amount, `🦝 Beute: +${fmtKorken(amount)}`);
  db.protect[h.target] = now + c.protectMs;
  db.cooldown[a.id] = now + KLAU_COOLDOWN_MS;
  db.thefts.unshift({ id: randomUUID(), at: now, kind: h.kind, thief: a.id, thiefName: a.name, victim: h.target, victimName, icon, amount, brawl: null, fight: null });
  if (db.thefts.length > 500) db.thefts.length = 500;
  save();
  saveAccounts(true);
  emit(victimIds(h.kind, h.target), {
    text: h.kind === 'tisch' ? `🚨 ${a.name} hat ${fmtKorken(amount)} aus der Kasse von ${icon} ${victimName} geklaut! Schlägerei? Geht 24 Stunden lang in der Kneipe.`
      : `🚨 ${a.name} hat dir ${fmtKorken(amount)} geklaut! Wenn du willst: Schlägerei in der Kneipe (24 Stunden).`,
    tisch: h.kind === 'tisch',
  });
  return { ok: true, next: null, amount, view: klauView(a, now) };
}

// ---------------------------------------------------------------- Schlägerei
export function startBrawl(a: Account, rawId: unknown, now = Date.now()): BrawlChallenge {
  sweep(now);
  const t = db.thefts.find((x) => x.id === String(rawId ?? ''));
  if (!t || !isVictimSide(a, t)) throw new AuthError('Diesen Diebstahl gibt es nicht.');
  if (t.brawl) throw new AuthError('Die Schlägerei ist schon gelaufen.');
  if (now - t.at >= BRAWL_WINDOW_MS) throw new AuthError('Zu spät – der Dieb ist über alle Berge.');
  if (t.fight && t.fight.by !== a.id) throw new AuthError('Da prügelt sich gerade schon jemand vom Stammtisch.');
  if (t.fight) return brawlOf(t, a, now);
  t.fight = newFight(a.id, now);
  save();
  return brawlOf(t, a, now);
}
function newFight(by: string, now: number): Fight {
  const windows: [number, number][] = Array.from({ length: BRAWL_ROUNDS }, () => { const w = between(14, 20); return [between(5, 95 - w), w]; });
  return { id: randomUUID(), by, sentAt: now, deadline: now + BRAWL_ROUNDS * BRAWL_ROUND_MS + 4000, sweepMs: between(650, 800), windows };
}
const brawlOf = (t: Theft, a: Account, now: number): BrawlChallenge =>
  ({ id: t.id, rounds: BRAWL_ROUNDS, sweepMs: t.fight!.sweepMs, windows: t.fight!.windows, thief: thiefName(t), victim: a.name, deadline: t.fight!.deadline, now, kind: 'theft' });
/** Treffer zählen: times[i] = ms seit Beginn von Runde i (−1 = verpasst); zusammen höchstens die vergangene Zeit. */
function countHits(f: Fight, rawTimes: unknown, now: number) {
  const times = Array.isArray(rawTimes) ? rawTimes.slice(0, BRAWL_ROUNDS).map(Number) : [];
  let hits = 0;
  if (now > f.deadline + GRACE) return 0;
  let budget = now - f.sentAt + 300;
  for (let i = 0; i < f.windows.length; i++) {
    const ms = times[i];
    if (ms === undefined || !(ms >= 0 && ms <= BRAWL_ROUND_MS) || ms > budget) continue;
    budget -= ms;
    const [s, w] = f.windows[i]!;
    const p = brawlPos(ms, f.sweepMs);
    if (p >= s && p <= s + w) hits++;
  }
  return hits;
}
const brawlChance = (hits: number) => Math.min(0.95, BRAWL_BASE + BRAWL_PER_HIT * hits);

/** times[i] = ms seit Beginn von Runde i, an denen zugeschlagen wurde (oder −1 = verpasst). */
export function hitBrawl(a: Account, rawId: unknown, rawTimes: unknown, now = Date.now(), roll = Math.random()): BrawlResult {
  const t = db.thefts.find((x) => x.id === String(rawId ?? ''));
  if (!t || !t.fight || t.fight.by !== a.id || t.brawl) throw new AuthError('Diese Schlägerei läuft nicht.');
  return { ...resolve(t, a, countHits(t.fight, rawTimes, now), roll), view: klauView(a, now) };
}

function resolve(t: Theft, a: Account | null, hits: number, roll: number): Omit<BrawlResult, 'view'> {
  const chance = brawlChance(hits);
  const won = roll < chance;
  const thief = byId(t.thief);
  const byName = a?.name ?? 'Jemand';
  let amount = 0;
  if (won) {
    amount = Math.min(t.amount, thief?.korken ?? 0);
    if (thief && amount > 0) takeKorken(thief, amount, `🥊 ${byName} hat dich verprügelt und ${fmtKorken(amount)} zurückgeholt!`);
    if (t.kind === 'spieler') { const v = byId(t.victim); if (v && amount) addKorken(v, amount, `🥊 Zurückgeholt: +${fmtKorken(amount)}`); }
    else { const x = tischById(t.victim); if (x) { refundKasse(x, amount, byName, thiefName(t)); emit(x.members, { text: '', tisch: true }); } }
    if (thief) emit([thief.id], { text: `🥊 ${byName} hat dich verprügelt${amount ? ` und ${fmtKorken(amount)} zurückgeholt` : ''}.` });
  } else {
    if (t.kind === 'tisch') { const x = tischById(t.victim); if (x) { emit(x.members, { text: '', tisch: true }); tischInfo(x, `🥊 ${byName} hat sich mit ${thiefName(t)} geprügelt – und den Kürzeren gezogen. Die Korken bleiben weg.`); } }
    if (thief) emit([thief.id], { text: `🥊 ${byName} wollte sich die Korken zurückholen – du hast die Schlägerei gewonnen.` });
  }
  t.brawl = won ? 'won' : 'lost';
  t.fight = null;
  save();
  saveAccounts(true);
  return { won, hits, chance, amount };
}

// ---------------------------------------------------------------- Kopfgeld
/** Summe aller laufenden Kopfgelder auf ein Konto. */
export const bountyOn = (id: string, now = Date.now()) => db.bounties.reduce((s, b) => s + (b.thief === id && b.until > now ? b.pot : 0), 0);

/** Meistgesucht: alle mit laufendem Kopfgeld, höchstes zuerst (ohne Weg zu ihnen – man muss ihnen im Spiel begegnen). */
export function wantedList(now = Date.now()): Wanted[] {
  const by = new Map<string, Wanted>();
  for (const b of db.bounties) {
    if (b.until <= now) continue;
    const a = byId(b.thief);
    const w = by.get(b.thief) ?? { name: a?.name ?? '?', avatar: avatarUrl(a), pot: 0, until: 0, thefts: 0 };
    w.pot += b.pot; w.until = Math.max(w.until, b.until); w.thefts++;
    by.set(b.thief, w);
  }
  return [...by.values()].sort((x, y) => y.pot - x.pot || x.name.localeCompare(y.name, 'de')).slice(0, 10);
}

/** Kopfgeld auf den Dieb aussetzen (oder erhöhen). Gilt 48 Stunden ab dem ersten Einzahlen. */
export function setBounty(a: Account, rawId: unknown, rawAmount: unknown, now = Date.now()): KlauView {
  sweep(now);
  const t = db.thefts.find((x) => x.id === String(rawId ?? ''));
  if (!t || !isVictimSide(a, t)) throw new AuthError('Diesen Diebstahl gibt es nicht.');
  if (!canBounty(a, t, now)) throw new AuthError(t.hunted ? 'Das Kopfgeld wurde schon kassiert.' : t.brawl === 'won' ? 'Die Korken hast du dir schon zurückgeholt.' : 'Dafür ist es zu spät.');
  const n = Math.floor(Number(rawAmount));
  if (!(n >= KOPFGELD.min && n <= KOPFGELD.max)) throw new AuthError(`Kopfgeld: ${KOPFGELD.min} bis ${KOPFGELD.max} Korken.`);
  takeKorken(a, n, `🎯 Kopfgeld auf ${thiefName(t)}`);
  let b = bountyOfTheft(t, now);
  const fresh = !b;
  if (!b) { b = { id: randomUUID(), theftId: t.id, thief: t.thief, pot: 0, by: [], at: now, until: now + KOPFGELD.ms }; db.bounties.push(b); }
  b.pot += n;
  const mine = b.by.find((x) => x.id === a.id);
  if (mine) mine.amount += n; else b.by.push({ id: a.id, amount: n });
  save();
  saveAccounts(true);
  if (t.kind === 'tisch') { const x = tischById(t.victim); if (x) { tischInfo(x, `🎯 ${a.name} setzt ${fmtKorken(n)} Kopfgeld auf ${thiefName(t)} aus (jetzt ${fmtKorken(b.pot)}).`); emit(x.members, { text: '', tisch: true }); } }
  emit([t.thief], { text: fresh ? `🎯 Auf dich ist ein Kopfgeld ausgesetzt: ${fmtKorken(b.pot)}. Pass auf, mit wem du spielst!` : `🎯 Das Kopfgeld auf dich steigt auf ${fmtKorken(bountyOn(t.thief, now))}.` });
  return klauView(a, now);
}

/** Nach einem Online-Spiel: Wer mit einem Gesuchten gespielt hat, darf ihn (einmal) zur Schlägerei auffordern. */
export function gameEncounter(ids: string[], now = Date.now()) {
  const humans = [...new Set(ids.filter((id) => !!byId(id)))];
  if (humans.length < 2) return;
  let dirty = false;
  for (const wanted of humans) {
    const pot = bountyOn(wanted, now);
    if (!pot) continue;
    const name = byId(wanted)!.name;
    const group = randomUUID();
    for (const hunter of humans) {
      if (hunter === wanted) continue;
      db.chances = db.chances.filter((c) => !(c.hunter === hunter && c.wanted === wanted && !c.fight));
      const c: Chance = { id: randomUUID(), group, hunter, wanted, until: now + KOPFGELD.chanceMs, fight: null };
      db.chances.push(c);
      dirty = true;
      emit([hunter], { text: `🎯 ${name} wird gesucht – Kopfgeld ${fmtKorken(pot)}! Wer zuerst zuschlägt, darf ihn herausfordern.`, chance: chanceView(c, now) });
    }
  }
  if (dirty) save();
}

export function startHunt(a: Account, rawId: unknown, now = Date.now()): BrawlChallenge {
  sweep(now);
  const c = db.chances.find((x) => x.id === String(rawId ?? '') && x.hunter === a.id);
  if (!c) throw new AuthError('Zu spät – jemand anderes war schneller.');
  if (c.until <= now) throw new AuthError('Die Gelegenheit ist vorbei.');
  const pot = bountyOn(c.wanted, now);
  if (!pot) throw new AuthError('Auf den ist kein Kopfgeld mehr ausgesetzt.');
  if (!c.fight) {
    // Der Schnellste bekommt ihn: alle anderen Gelegenheiten aus diesem Spiel verfallen
    const others = db.chances.filter((x) => x.group === c.group && x !== c);
    db.chances = db.chances.filter((x) => !others.includes(x));
    for (const o of others) emit([o.hunter], { text: `🎯 ${a.name} war schneller und fordert ${byId(c.wanted)?.name ?? 'den Gesuchten'} heraus.`, gone: o.id });
    c.fight = newFight(a.id, now);
    c.until = Math.max(c.until, c.fight.deadline + GRACE * 5);
    save();
  }
  const f = c.fight;
  return { id: c.id, rounds: BRAWL_ROUNDS, sweepMs: f.sweepMs, windows: f.windows, thief: byId(c.wanted)?.name ?? '?', victim: a.name, deadline: f.deadline, now, kind: 'kopfgeld', pot };
}

export function hitHunt(a: Account, rawId: unknown, rawTimes: unknown, now = Date.now(), roll = Math.random()): BrawlResult {
  const c = db.chances.find((x) => x.id === String(rawId ?? '') && x.hunter === a.id);
  if (!c || !c.fight) throw new AuthError('Diese Schlägerei läuft nicht.');
  return { ...resolveHunt(c, countHits(c.fight, rawTimes, now), roll, now), view: klauView(a, now) };
}

function resolveHunt(c: Chance, hits: number, roll: number, now: number): Omit<BrawlResult, 'view'> {
  db.chances = db.chances.filter((x) => x !== c);
  const chance = brawlChance(hits);
  const won = roll < chance;
  const hunter = byId(c.hunter), wanted = byId(c.wanted);
  const hName = hunter?.name ?? 'Jemand', wName = wanted?.name ?? 'Der Gesuchte';
  const bounties = db.bounties.filter((b) => b.thief === c.wanted && b.until > now);
  let amount = 0, back = 0;
  if (won && bounties.length) {
    amount = bounties.reduce((s, b) => s + b.pot, 0);
    if (hunter) addKorken(hunter, amount, `🎯 Kopfgeld auf ${wName} kassiert`);
    // Die Beklauten bekommen einen Anteil der Korken des Diebs zurück (höchstens, was geklaut wurde)
    const share = Math.floor(((wanted?.korken ?? 0) * KOPFGELD.pct) / bounties.length);
    for (const b of bounties) {
      const t = db.thefts.find((x) => x.id === b.theftId);
      if (t) t.hunted = true;
      const n = Math.min(share, t?.amount ?? 0, wanted?.korken ?? 0);
      if (!t || !wanted || n <= 0) continue;
      takeKorken(wanted, n, `🎯 ${hName} hat dich geschnappt – ${fmtKorken(n)} gehen zurück an ${victimLabel(t).name}`);
      back += n;
      if (t.kind === 'spieler') { const v = byId(t.victim); if (v) addKorken(v, n, `🎯 ${hName} hat ${wName} geschnappt: +${fmtKorken(n)} zurück`); }
      else { const x = tischById(t.victim); if (x) { refundKasse(x, n, hName, wName); emit(x.members, { text: '', tisch: true }); } }
    }
    db.bounties = db.bounties.filter((b) => !bounties.includes(b));
    if (wanted) emit([wanted.id], { text: `🎯 ${hName} hat dich verprügelt und das Kopfgeld (${fmtKorken(amount)}) kassiert. Du wirst nicht mehr gesucht.` });
  } else if (wanted) emit([wanted.id], { text: `🥊 ${hName} wollte das Kopfgeld auf dich kassieren – du hast dich gewehrt.` });
  save();
  saveAccounts(true);
  return { won: won && amount > 0, hits, chance, amount, back };
}

// ---------------------------------------------------------------- Aufräumen
/** Abgelaufene Coups zählen als erwischt, liegengelassene Schlägereien als verloren, Altes fliegt raus. */
export function sweep(now = Date.now()) {
  let dirty = false;
  for (const [id, h] of Object.entries(db.heists)) {
    if (now > (h.stages[h.stage]?.deadline ?? 0) + GRACE) {
      const a = byId(id);
      if (a) caught(a, h); else delete db.heists[id];
      dirty = true;
    }
  }
  for (const t of db.thefts) {
    if (t.fight && !t.brawl && now > t.fight.deadline + GRACE * 4) { resolve(t, byId(t.fight.by), 0, Math.random()); dirty = true; }
  }
  // Kopfgeld verfällt nach 48 Stunden: die Einzahler bekommen es zurück
  for (const b of db.bounties.filter((x) => x.until <= now)) {
    const w = byId(b.thief)?.name ?? 'den Dieb';
    for (const x of b.by) { const p = byId(x.id); if (p) addKorken(p, x.amount, `🎯 Kopfgeld auf ${w} verfallen – zurück`); }
    db.bounties = db.bounties.filter((y) => y !== b);
    dirty = true;
  }
  // Liegengelassene Kopfgeld-Schlägereien gelten als verloren, alte Gelegenheiten verfallen
  for (const c of db.chances.filter((x) => x.fight && now > x.fight.deadline + GRACE * 4)) { resolveHunt(c, 0, 1, now); dirty = true; }
  const live = db.chances.filter((c) => c.until > now || c.fight);
  if (live.length !== db.chances.length) { db.chances = live; dirty = true; }
  const keep = db.thefts.filter((t) => now - t.at < KEEP_MS);
  if (keep.length !== db.thefts.length) { db.thefts = keep; dirty = true; }
  for (const m of [db.cooldown, db.protect]) for (const [k, v] of Object.entries(m)) if (v < now) { delete m[k]; dirty = true; }
  if (dirty) save();
}

/** Nur für Tests: Lösung der aktuellen Stufe. */
export function _solution(a: Account): unknown {
  const h = db.heists[a.id];
  const st = h?.stages[h.stage];
  if (!st) return null;
  if (st.game !== 'tresor') return st.solution;
  const t = st.task as Extract<KlauTask, { game: 'tresor' }>;
  // Erste Umdrehung: Mitte jedes Fensters, danach jeweils die nächste passende Stelle.
  let last = -1;
  return t.windows.map(([s, w]) => {
    let ms = ((s + w / 2) / t.speed) * 1000;
    while (ms <= last) ms += (360 / t.speed) * 1000;
    last = ms;
    return ms;
  });
}
