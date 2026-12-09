// Kneipenquiz im Hinterzimmer: jede Woche 10 Fragen, jeder spielt einmal.
// Für den Stammtisch zählen die besten 3 Ergebnisse; Platz 1–3 teilen sich den Topf (in die Stammtisch-Kasse)
// und bekommen Ranglisten-Punkte. Die Zeit misst der Server.
import {
  QUIZ_BEST, QUIZ_FEE, QUIZ_HOUSE, QUIZ_KORKEN, QUIZ_POINTS, QUIZ_QUESTIONS, QUIZ_SECONDS, QUIZ_SHARE, fmtKorken, type QuizView,
} from '../shared/korken';
import { tischCan } from '../shared/types';
import { api, currentAccount } from './auth';
import { korkenPill, paintKorken } from './shop';
import { WALL, esc, keepScroll, kk, toast } from './ui';

interface Answer { ok: boolean; right: number; gained: number; late: boolean; view: QuizView }

export function renderQuiz(app: HTMLElement, back: () => void, toTische: () => void): () => void {
  let v: QuizView | null = null;
  /** Abstand Server-Uhr minus eigene Uhr. */
  let skew = 0;
  let alive = true;
  let busy = false;
  /** Auflösung der letzten Frage (kurz anzeigen). */
  let shown: { choice: number; res: Answer; q: NonNullable<QuizView['current']> } | null = null;
  let timer = 0;
  let pause = 0;

  const accept = (next: QuizView) => { v = next; skew = next.now - Date.now(); };
  const left = () => (v?.current ? Math.max(0, (v.current.deadline - (Date.now() + skew)) / 1000) : 0);
  const ends = (at: number) => new Date(at).toLocaleString('de-DE', { weekday: 'long', hour: '2-digit', minute: '2-digit' });

  /** Eigener Punktestand während der Runde – steht immer oben in der Fragekarte. */
  const scoreBar = () => {
    const p = v?.progress ?? v?.mine;
    if (!p) return '';
    const answered = v?.progress?.answered ?? QUIZ_QUESTIONS;
    return `<div class="qscore"><span>⭐ <b>${p.score}</b> Punkte</span><span>✅ ${p.correct}/${answered} richtig</span></div>`;
  };

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'quiz');
    if (!v) { app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`; return; }
    let main: string;
    if (shown) {
      const q = shown.q;
      main = `<div class="card stack quizq"><div class="hrow"><small class="muted">${esc(q.cat)}</small><span class="tag">Frage ${q.n}/${q.of}</span></div>
        ${scoreBar()}
        <h3 style="margin:0">${esc(q.q)}</h3>
        <div class="qanswers">${q.a.map((x, i) => `<button class="btn qa ${i === shown!.res.right ? 'right' : i === shown!.choice ? 'wrong' : ''}" type="button" disabled>${esc(x)}</button>`).join('')}</div>
        <p class="center qres ${shown.res.ok ? 'ok' : 'bad'}" style="margin:0">${shown.res.ok ? `✅ Richtig! +${shown.res.gained} Punkte, +${fmtKorken(QUIZ_KORKEN)}` : shown.res.late || shown.choice < 0 ? '⏱ Zu spät.' : '❌ Leider falsch.'}</p></div>`;
    } else if (v.current) {
      const q = v.current;
      const s = left();
      main = `<div class="card stack quizq"><div class="hrow"><small class="muted">${esc(q.cat)}</small><span class="tag">Frage ${q.n}/${q.of}</span></div>
        ${scoreBar()}
        <div class="qtime"><div id="qbar" style="width:${(s / QUIZ_SECONDS) * 100}%"></div></div>
        <h3 style="margin:0">${esc(q.q)}</h3>
        <div class="qanswers">${q.a.map((x, i) => `<button class="btn qa" data-ans="${i}" type="button">${esc(x)}</button>`).join('')}</div></div>`;
    } else if (v.mine) {
      main = `<div class="card stack center"><h3 style="margin:0">Deine Runde diese Woche</h3><p class="kbig" style="margin:0">${v.mine.score} Punkte</p>
        <p class="muted" style="margin:0">${v.mine.correct} von ${QUIZ_QUESTIONS} richtig · nächste Woche gibt es neue Fragen.</p></div>`;
    } else {
      main = `<div class="card stack"><h3 style="margin:0">Bereit?</h3>
        <p style="margin:0">${QUIZ_QUESTIONS} Fragen, je ${QUIZ_SECONDS} Sekunden. Richtig: 10 Punkte plus bis zu 5 für Tempo – und ${fmtKorken(QUIZ_KORKEN)} für dich.</p>
        <p class="muted small-note" style="margin:0">Du spielst einmal pro Woche. ${a.tisch ? (v.registered ? `Du spielst für <b>${a.tisch.icon} ${esc(a.tisch.name)}</b> – die besten ${QUIZ_BEST} zählen.` : `Dein Stammtisch ist nicht angemeldet – du spielst nur für dich. Wirt oder Kassenwart melden ihn in der Kasse an (${fmtKorken(QUIZ_FEE)}).`) : 'Ohne Stammtisch spielst du nur für dich.'}</p>
        <button class="btn primary big" id="startquiz" type="button">🧠 Quiz starten</button></div>`;
    }
    const pot = v.pot;
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🧠 Kneipenquiz</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Jede Woche im Hinterzimmer – Stammtische spielen gegeneinander. Abrechnung ${esc(ends(v.endsAt))} Uhr.</p>
        <div class="statgrid tstats"><div><b>${kk(pot)}</b><small>Korken im Topf</small></div><div><b>${v.teams.length}</b><small>Stammtische</small></div><div><b>${QUIZ_POINTS[0]}</b><small>Punkte für Platz 1</small></div></div></div>
      ${main}
      <div class="card stack"><h3>🏆 Stammtische diese Woche</h3>
        ${v.teams.length ? `<ol class="qteams">${v.teams.map((t, i) => `<li class="${a.tisch?.id === t.id ? 'me' : ''}"><span>${t.icon} ${esc(t.name)}</span><small>${t.players} gespielt</small><b>${t.score}</b>${i < 3 ? `<small class="muted">≈ ${fmtKorken(Math.floor(pot * QUIZ_SHARE[i]))}</small>` : ''}</li>`).join('')}</ol>`
          : '<p class="muted" style="margin:0">Noch kein Stammtisch angemeldet.</p>'}
        <p class="muted small-note" style="margin:0">Topf: ${fmtKorken(QUIZ_FEE)} Startgeld pro Stammtisch + ${fmtKorken(QUIZ_HOUSE)} von der Kneipe. Platz 1–3 bekommen ${QUIZ_SHARE.map((x) => `${x * 100} %`).join(' / ')} in die Stammtisch-Kasse und ${QUIZ_POINTS.join(' / ')} Ranglisten-Punkte. Es zählen die besten ${QUIZ_BEST} Ergebnisse jedes Stammtischs.</p>
        ${a.tisch && !v.registered ? `<button class="btn" id="totische" type="button">💰 Zur Stammtisch-Kasse${tischCan(a.tisch.role, 'kasse') ? ' – anmelden' : ''}</button>` : ''}</div>
      ${v.last ? `<div class="card stack"><h3>📜 Letzte Woche</h3>${v.last.rows.length ? `<ol class="qteams">${v.last.rows.map((r) => `<li><span>${r.icon} ${esc(r.name)}</span><b>${r.score}</b>${r.won ? `<small>+${fmtKorken(r.won)} · +${r.points} P.</small>` : ''}</li>`).join('')}</ol>` : '<p class="muted" style="margin:0">Kein Stammtisch hat gepunktet.</p>'}</div>` : ''}
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { stop(); back(); };
    app.querySelector<HTMLButtonElement>('#totische')?.addEventListener('click', () => { stop(); toTische(); });
    app.querySelector<HTMLButtonElement>('#startquiz')?.addEventListener('click', async () => {
      if (!confirm(`Jetzt starten? Du spielst nur einmal pro Woche – ${QUIZ_QUESTIONS} Fragen am Stück.`)) return;
      try { accept(await api<QuizView>('/api/quiz/start', {})); draw(); } catch (e) { toast((e as Error).message, 'error'); }
    });
    app.querySelectorAll<HTMLButtonElement>('[data-ans]').forEach((b) => (b.onclick = () => answer(Number(b.dataset.ans))));
  };

  async function answer(choice: number) {
    if (busy || !v?.current) return;
    busy = true;
    const q = v.current;
    try {
      const res = await api<Answer>('/api/quiz/answer', { n: q.n, choice });
      shown = { choice, res, q };
      accept(res.view);
      paintKorken();
      draw();
      pause = window.setTimeout(() => { shown = null; draw(); }, 2200);
    } catch (e) {
      toast((e as Error).message, 'error');
      try { accept(await api<QuizView>('/api/quiz')); } catch { /* egal */ }
      draw();
    }
    busy = false;
  }

  // Zeitbalken; bei Ablauf automatisch „zu spät“
  timer = window.setInterval(() => {
    if (!v?.current || shown) return;
    const s = left();
    const bar = app.querySelector<HTMLElement>('#qbar');
    if (bar) { bar.style.width = `${(s / QUIZ_SECONDS) * 100}%`; bar.classList.toggle('hurry', s < 5); }
    if (s <= 0) answer(-1);
  }, 200);

  const stop = () => { alive = false; clearInterval(timer); clearTimeout(pause); };
  draw();
  api<QuizView>('/api/quiz').then((r) => { accept(r); draw(); }).catch((e) => toast((e as Error).message, 'error'));
  return stop;
}
