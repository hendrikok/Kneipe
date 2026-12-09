// „Wer bin ich?" am Spieltisch: Figur für den Nachbarn ausdenken (mit Tippfehler-Korrektur),
// Ja/Nein-Fragen stellen, beantworten und raten. Der Server prüft das Raten (kleine Tippfehler zählen nicht).
import type { TableView, WerAnswer } from '../shared/korken';
import { FIGUREN, WER_MAX_LEN, WER_Q_LEN, correctFigur, guessIn } from '../shared/werbinich';
import { esc } from './ui';

/** Was gerade getippt wird – überlebt das Neuzeichnen des Tisches. */
export interface WerDraft { pick: string; ask: string; focus: string | null; exact: string | null }
export const werDraft = (): WerDraft => ({ pick: '', ask: '', focus: null, exact: null });

const ANSWER: Record<WerAnswer, string> = { ja: '✅ Ja', nein: '❌ Nein', egal: '🤷 Weiß nicht' };
let listHtml = '';
/** Vorschläge beim Ausdenken (alle bekannten Figuren). */
const datalist = () => (listHtml ||= `<datalist id="werfig">${FIGUREN.map((f) => `<option value="${esc(f[0])}">`).join('')}</datalist>`);

/** Zettel an der Stirn: Figur neben dem Namen in der Spielerliste. */
export function werChip(t: TableView, id: string, me: string) {
  if (t.phase === 'lobby') return '';
  const c = t.wChars?.[id];
  const done = t.wDone?.includes(id);
  if (t.wStep === 'pick' && t.phase === 'play') return t.wPicked?.includes(id) ? '<span class="postit wait">📝 steht</span>' : '<span class="postit wait">…</span>';
  return `<span class="postit ${done ? 'done' : ''} ${id === me && !c ? 'me' : ''}">${done ? '✓ ' : ''}${c ? esc(c) : '❓ ???'}</span>`;
}

/** „Meintest du …?“ beim Ausdenken. */
const sugHtml = (d: WerDraft) => {
  const fix = d.pick.trim().length >= 3 ? correctFigur(d.pick) : null;
  return fix?.corrected && d.exact !== d.pick ? `<div class="wersug">Meintest du <b>${esc(fix.name)}</b>?
    <button class="btn small primary" type="button" data-wfix="${esc(fix.name)}">Ja, so</button><button class="btn small ghost" type="button" data-wkeep>Nein, wie getippt</button></div>` : '';
};
const askHint = (d: WerDraft) => {
  const g = guessIn(d.ask);
  return g ? `Klingt nach Raten: „${esc(g)}“ – stimmt es, hast du es geschafft.` : 'Zum Raten einfach den Namen eintippen und „Raten“ drücken. Tippfehler sind egal.';
};

export function werHtml(t: TableView, me: string, nameOf: (id: string | null) => string, d: WerDraft): string {
  const playing = t.players.some((p) => p.id === me);
  const mine = t.turn === me;
  const last = t.wLast;
  const lastHtml = last ? `<p class="werlast ${last.result}">${esc(nameOf(last.by))}: „${esc(last.text)}“ → <b>${last.result === 'richtig' ? '🎉 richtig!' : last.result === 'falsch' ? '❌ falsch' : last.result === 'aufgegeben' ? '🏳️ aufgegeben' : ANSWER[last.result]}</b></p>` : '';
  const notes = (t.wNotes ?? []).length ? `<details class="wernotes" ${t.phase === 'play' ? 'open' : ''}><summary>📒 Deine Notizen (${t.wNotes!.length})</summary><ul>${t.wNotes!.slice().reverse().map((n) => `<li><span>${esc(n.q)}</span><b>${n.a === 'falsch' ? '❌ falsch' : ANSWER[n.a]}</b></li>`).join('')}</ul></details>` : '';

  if (t.phase === 'over') {
    const order = (t.wDone ?? []).map((id, i) => `<li>${i === 0 ? '🥇' : i === 1 ? '🥈' : i === 2 ? '🥉' : `${i + 1}.`} <b>${esc(nameOf(id))}</b> – ${esc(t.wChars?.[id] ?? '?')}</li>`).join('');
    const rest = t.players.filter((p) => !t.wDone?.includes(p.id)).map((p) => `<li>🙈 <b>${esc(p.name)}</b> war ${esc(t.wChars?.[p.id] ?? '?')}</li>`).join('');
    return `<ul class="werorder">${order}${rest}</ul>`;
  }

  if (t.wStep === 'pick') {
    const n = t.wPicked?.length ?? 0;
    const target = t.wPickFor;
    if (!playing || !target) return `<p class="center muted" style="margin:0">Alle denken sich gerade eine Figur aus … (${n}/${t.players.length})</p>`;
    const set = t.wChars?.[target];
    return `<div class="werpick">
      <p style="margin:0">Denk dir eine Figur für <b>${esc(nameOf(target))}</b> aus – echt oder erfunden, tot oder lebendig. ${esc(nameOf(target))} sieht sie nicht, alle anderen schon.</p>
      <form class="cform" id="werpick"><input id="wpick" class="text" maxlength="${WER_MAX_LEN}" list="werfig" placeholder="z. B. Albert Einstein, Pumuckl, Oma Erna" autocomplete="off" spellcheck="false" value="${esc(d.pick)}">
        <button class="btn primary" type="submit">${set ? 'Ändern' : 'Festlegen'}</button></form>${datalist()}
      <div id="wersug">${sugHtml(d)}</div>
      <div class="row"><button class="btn small ghost" type="button" data-wrandom>🎲 Zufällige Figur</button></div>
      ${set ? `<p class="ok" style="margin:0">✓ ${esc(nameOf(target))} ist: <b>${esc(set)}</b> – du kannst es noch ändern, bis alle fertig sind.</p>` : ''}
      <p class="muted small-note" style="margin:0">${n}/${t.players.length} Figuren stehen. Kleine Tippfehler werden bei bekannten Figuren korrigiert.</p></div>`;
  }

  const q = t.wQ;
  let body = '';
  if (q && (t.wStep === 'answer' || t.wStep === 'vote')) {
    const asker = nameOf(q.by);
    const who = t.wChars?.[q.by];
    const answered = q.answers[me];
    const canAnswer = playing && q.by !== me && !answered;
    const tally = Object.entries(q.answers).map(([id, a]) => `<span class="wa ${a}">${esc(nameOf(id))}: ${ANSWER[a]}</span>`).join('');
    body = `<div class="werq">
      <p class="wqtext">${t.wStep === 'vote' ? `🤔 <b>${esc(asker)}</b> rät: „${esc(q.text)}“` : `❓ <b>${esc(asker)}</b> fragt: „${esc(q.text)}“`}</p>
      ${q.by !== me && who ? `<p class="muted small-note" style="margin:0">${esc(asker)} ist <b>${esc(who)}</b>.${t.wStep === 'vote' ? ' Die Worterkennung hat es nicht als richtig erkannt – zählt es trotzdem?' : ''}</p>` : ''}
      ${canAnswer ? (t.wStep === 'vote'
        ? '<div class="weranswer"><button class="btn primary" type="button" data-wans="ja">✅ Zählt</button><button class="btn" type="button" data-wans="nein">❌ Zählt nicht</button></div>'
        : '<div class="weranswer"><button class="btn primary" type="button" data-wans="ja">✅ Ja</button><button class="btn" type="button" data-wans="nein">❌ Nein</button><button class="btn ghost" type="button" data-wans="egal">🤷 Weiß nicht</button></div>')
        : q.by === me ? '<p class="center muted" style="margin:0">Die anderen antworten …</p>' : answered ? '<p class="center muted" style="margin:0">Danke! Warte auf die anderen …</p>' : ''}
      ${tally ? `<div class="watally">${tally}</div>` : ''}</div>`;
  } else if (mine && playing) {
    body = `<div class="werask">
      <p style="margin:0"><b>Du bist dran!</b> Stell eine Ja/Nein-Frage über dich – bei „Ja“ darfst du weiterfragen.</p>
      <form id="werask" class="stack"><input id="wask" class="text" maxlength="${WER_Q_LEN}" placeholder="z. B. Bin ich ein Mensch? · Bin ich Albert Einstein?" autocomplete="off" value="${esc(d.ask)}">
        <div class="row"><button class="btn primary" type="submit" data-wkind="ask">❓ Fragen</button><button class="btn" type="button" data-wkind="guess">💡 Raten</button></div></form>
      <p class="muted small-note" id="waskhint" style="margin:0">${askHint(d)}</p>
      <button class="btn small ghost" type="button" data-wgiveup>🏳️ Aufgeben</button></div>`;
  } else {
    const done = t.wDone?.includes(me);
    body = `<p class="center muted" style="margin:0">${done ? '🎉 Du hast es geschafft! Hilf den anderen beim Antworten. ' : ''}${esc(nameOf(t.turn))} überlegt sich eine Frage …</p>`;
  }
  return `${lastHtml}${body}${notes}`;
}

/** Knöpfe und Eingaben verdrahten. send = st:act an den Server. */
export function wireWer(app: HTMLElement, t: TableView, d: WerDraft, send: (x: object) => Promise<{ ok: boolean }>, redraw: () => void) {
  const pick = app.querySelector<HTMLInputElement>('#wpick');
  const ask = app.querySelector<HTMLInputElement>('#wask');
  // Getipptes und Fokus wiederherstellen
  for (const [el, key] of [[pick, 'pick'], [ask, 'ask']] as const) {
    if (!el) continue;
    el.oninput = () => {
      d[key] = el.value;
      // Nur den Hinweis darunter neu schreiben (nicht den ganzen Tisch)
      const box = app.querySelector<HTMLElement>(key === 'pick' ? '#wersug' : '#waskhint');
      if (box) box.innerHTML = key === 'pick' ? sugHtml(d) : askHint(d);
    };
    el.onfocus = () => { d.focus = key; };
    el.onblur = () => { setTimeout(() => { if (d.focus === key && document.activeElement !== app.querySelector(key === 'pick' ? '#wpick' : '#wask')) d.focus = null; }, 0); };
    if (d.focus === key) el.focus();
  }
  const pf = app.querySelector<HTMLFormElement>('#werpick');
  if (pf) pf.onsubmit = async (e) => {
    e.preventDefault();
    const name = d.pick.trim();
    if (name.length < 2) return;
    const exact = d.exact === d.pick;
    const r = await send({ type: 'pick', name, exact });
    if (r.ok) { d.pick = ''; d.exact = null; d.focus = null; redraw(); }
  };
  // „Ja, so“ / „Nein, wie getippt“ (Knöpfe werden beim Tippen neu erzeugt → am Container lauschen)
  const sug = app.querySelector<HTMLElement>('#wersug');
  if (sug) sug.onclick = (e) => {
    const b = (e.target as HTMLElement).closest<HTMLElement>('[data-wfix],[data-wkeep]');
    if (!b) return;
    if (b.dataset.wfix) d.pick = b.dataset.wfix;
    d.exact = d.pick;
    d.focus = 'pick';
    redraw();
  };
  app.querySelector<HTMLButtonElement>('[data-wrandom]')?.addEventListener('click', () => { d.pick = FIGUREN[Math.floor(Math.random() * FIGUREN.length)][0]; d.exact = d.pick; d.focus = 'pick'; redraw(); });
  const af = app.querySelector<HTMLFormElement>('#werask');
  const fire = async (type: 'ask' | 'guess') => {
    const text = d.ask.trim();
    if (!text) return;
    const r = await send({ type, text });
    if (r.ok) { d.ask = ''; d.focus = 'ask'; }
  };
  if (af) af.onsubmit = (e) => { e.preventDefault(); void fire('ask'); };
  app.querySelector<HTMLButtonElement>('[data-wkind="guess"]')?.addEventListener('click', () => void fire('guess'));
  app.querySelector<HTMLButtonElement>('[data-wgiveup]')?.addEventListener('click', () => { if (confirm('Wirklich aufgeben? Dann siehst du, wer du bist – und bist raus.')) void send({ type: 'giveup' }); });
  app.querySelectorAll<HTMLButtonElement>('[data-wans]').forEach((b) => (b.onclick = () => void send({ type: 'answer', answer: b.dataset.wans })));
  void t;
}
