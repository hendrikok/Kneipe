// Kneipenquiz: jede Woche 10 Fragen, jeder spielt einmal. Wer an einem angemeldeten Stammtisch sitzt,
// spielt fürs Team: Es zählen die besten 3 Ergebnisse. Am Wochenende (Montag 0 Uhr UTC) wird abgerechnet:
// Startgelder + Zuschuss der Kneipe gehen an Platz 1–3 (in die Stammtisch-Kasse), dazu Ranglisten-Punkte.
// Die Zeit misst der Server. Gespeichert in quiz.json neben den Konten.
import fs from 'node:fs';
import path from 'node:path';
import {
  QUIZ_BEST, QUIZ_FEE, QUIZ_HOUSE, QUIZ_KORKEN, QUIZ_POINTS, QUIZ_QUESTIONS, QUIZ_SECONDS, QUIZ_SHARE, QuizTeamRow, QuizView, weekEnd, weekKey,
} from '../shared/korken';
import { Account, AuthError, addKorken } from './accounts';
import { DATA_DIR, MEMORY_ONLY } from './datadir';
import { FRAGEN } from './quizfragen';
import { payTisch, setQuizRegister, tischById, tischOf } from './stammtische';

const FILE = path.join(DATA_DIR, 'quiz.json');
/** Etwas Luft für die Leitung, bevor eine Antwort zu spät ist. */
const GRACE_MS = 1500;
/** Pause zwischen zwei Fragen (Auflösung im Browser). */
const PAUSE_MS = 2500;

interface Play { score: number; correct: number; n: number; deadline: number; tisch: string | null }
interface Week { plays: Record<string, Play>; reg: string[]; settled?: (QuizTeamRow & { won: number; points: number })[] }
let db: { weeks: Record<string, Week> } = { weeks: {} };
if (!MEMORY_ONLY) {
  for (const f of [FILE, FILE + '.bak']) {
    try { db = { weeks: {}, ...JSON.parse(fs.readFileSync(f, 'utf8')) }; break; } catch { /* nächste Datei */ }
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
const week = (w: string): Week => (db.weeks[w] ??= { plays: {}, reg: [] });

setQuizRegister((tischId, w) => {
  const x = week(w);
  if (!x.reg.includes(tischId)) x.reg.push(tischId);
  save();
});

// ---------------------------------------------------------------- Fragen der Woche
function seeded(seed: string) {
  let h = 2166136261;
  for (const c of seed) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6d2b79f5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function shuffle<T>(xs: T[], r: () => number): T[] {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
/** Die 10 Fragen einer Woche, Antworten gemischt; `right` ist der Index der richtigen. Für alle gleich. */
export function questionsOf(w: string) {
  const r = seeded('kneipenquiz:' + w);
  return shuffle(FRAGEN, r).slice(0, QUIZ_QUESTIONS).map((f) => {
    const order = shuffle([0, 1, 2, 3], r);
    return { cat: f.cat, q: f.q, a: order.map((i) => f.a[i]), right: order.indexOf(0) };
  });
}

// ---------------------------------------------------------------- Abrechnung
function teamsOf(w: string): QuizTeamRow[] {
  const x = db.weeks[w];
  if (!x) return [];
  return x.reg.flatMap((id) => {
    const t = tischById(id);
    if (!t) return [];
    const scores = Object.values(x.plays).filter((p) => p.tisch === id).map((p) => p.score).sort((a, b) => b - a);
    return [{ id, name: t.name, icon: t.icon, players: scores.length, score: scores.slice(0, QUIZ_BEST).reduce((s, v) => s + v, 0) }];
  }).sort((a, b) => b.score - a.score || b.players - a.players || a.name.localeCompare(b.name, 'de'));
}
const potOf = (w: string) => (db.weeks[w]?.reg.length ?? 0) * QUIZ_FEE + QUIZ_HOUSE;

/** Vergangene Wochen abrechnen (einmal). */
export function settle(now = new Date()) {
  const cur = weekKey(now);
  let changed = false;
  for (const [w, x] of Object.entries(db.weeks)) {
    if (w >= cur || x.settled) continue;
    const pot = potOf(w);
    const rows = teamsOf(w).filter((r) => r.score > 0);
    x.settled = rows.map((r, i) => ({ ...r, won: i < QUIZ_SHARE.length ? Math.floor(pot * QUIZ_SHARE[i]) : 0, points: QUIZ_POINTS[i] ?? 0 }));
    for (const [i, r] of x.settled.entries()) {
      const t = tischById(r.id);
      if (t && (r.won || r.points)) payTisch(t, r.won, r.points, `Kneipenquiz ${w.replace('-W', ', Woche ')}: Platz ${i + 1}`);
    }
    changed = true;
  }
  // Alte Wochen wegräumen
  const keep = Object.keys(db.weeks).sort().slice(-8);
  for (const w of Object.keys(db.weeks)) if (!keep.includes(w)) { delete db.weeks[w]; changed = true; }
  if (changed) save();
}

// ---------------------------------------------------------------- Spielen
/** Abgelaufene Fragen als falsch werten (wer weggeklickt hat). */
function catchUp(p: Play, now: number) {
  while (p.n < QUIZ_QUESTIONS && now > p.deadline + GRACE_MS) {
    p.n++;
    p.deadline = now + QUIZ_SECONDS * 1000;
  }
}

export function quizView(a: Account, now = Date.now()): QuizView {
  settle(new Date(now));
  const w = weekKey(new Date(now));
  const x = db.weeks[w];
  const p = x?.plays[a.id];
  if (p) catchUp(p, now);
  const qs = questionsOf(w);
  const t = tischOf(a.id);
  const lastKey = Object.keys(db.weeks).filter((k) => k < w && db.weeks[k].settled).sort().at(-1);
  return {
    now,
    week: w,
    endsAt: weekEnd(new Date(now)),
    pot: potOf(w),
    teams: teamsOf(w),
    mine: p && p.n >= QUIZ_QUESTIONS ? { score: p.score, correct: p.correct } : null,
    progress: p && p.n < QUIZ_QUESTIONS ? { score: p.score, correct: p.correct, answered: p.n } : null,
    current: p && p.n < QUIZ_QUESTIONS
      ? { n: p.n + 1, of: QUIZ_QUESTIONS, q: qs[p.n].q, a: qs[p.n].a, cat: qs[p.n].cat, deadline: p.deadline }
      : null,
    registered: !!t && (x?.reg.includes(t.id) ?? false),
    last: lastKey ? { week: lastKey, rows: db.weeks[lastKey].settled! } : null,
  };
}

export function startQuiz(a: Account, now = Date.now()): QuizView {
  settle(new Date(now));
  const x = week(weekKey(new Date(now)));
  if (x.plays[a.id]) throw new AuthError('Du hast diese Woche schon mitgespielt.');
  x.plays[a.id] = { score: 0, correct: 0, n: 0, deadline: now + QUIZ_SECONDS * 1000, tisch: tischOf(a.id)?.id ?? null };
  save();
  return quizView(a, now);
}

/** Antwort auf Frage n (1-basiert); choice -1 = Zeit abgelaufen. */
export function answerQuiz(a: Account, rawN: unknown, rawChoice: unknown, now = Date.now()) {
  const w = weekKey(new Date(now));
  const p = db.weeks[w]?.plays[a.id];
  if (!p) throw new AuthError('Starte erst das Quiz.');
  const n = Number(rawN);
  if (n !== p.n + 1 || p.n >= QUIZ_QUESTIONS) throw new AuthError('Diese Frage ist schon vorbei.');
  const q = questionsOf(w)[p.n];
  const choice = Number(rawChoice);
  const inTime = now <= p.deadline + GRACE_MS;
  const ok = inTime && choice === q.right;
  let gained = 0;
  if (ok) {
    const left = Math.max(0, Math.min(1, (p.deadline - now) / (QUIZ_SECONDS * 1000)));
    gained = 10 + Math.round(5 * left);
    p.score += gained;
    p.correct++;
    addKorken(a, QUIZ_KORKEN, '');
  }
  p.n++;
  p.deadline = now + PAUSE_MS + QUIZ_SECONDS * 1000;
  save();
  return { ok, right: q.right, gained, late: !inTime, view: quizView(a, now) };
}

/** Nur für Tests. */
/** Quiz-Ergebnisse eines Kontos vergessen (Konto zurückgesetzt): darf diese Woche wieder spielen. */
export function forgetQuiz(id: string) { for (const w of Object.values(db.weeks)) delete w.plays[id]; save(); }
export function resetQuiz() { db = { weeks: {} }; }
