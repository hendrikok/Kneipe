// Glücksspiel-Ecke: Kneipen-Lotto (5 aus 30, Ziehung jeden Abend um 20 Uhr) und vier Rubbellose.
// Alles wird auf dem Server ausgelost – der Browser zeigt es nur an. Gespielt wird nur um Korken.
import { LOTTO, RUBBEL, STAKE_LIMIT_DAY, fmtKorken, lottoPrize, type LottoView, type RubbelId, type RubbelResult } from '../shared/korken';
import type { AccountView } from '../shared/types';
import { api, currentAccount, patchAccount } from './auth';
import { holdKorken, korkenCall, korkenPill } from './shop';
import { WALL, esc, keepScroll, kk, toast } from './ui';

const NOTE = `Lose und Lotto zählen zum Tageslimit (${fmtKorken(STAKE_LIMIT_DAY)} Einsatz pro Tag). Korken sind nur Spielgeld: nicht kaufbar, nicht auszahlbar.`;
const fmtDate = (t: number) => new Date(t).toLocaleString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
const countdown = (t: number) => {
  const s = Math.max(0, Math.floor((t - Date.now()) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`;
};
const ball = (n: number, cls = '') => `<span class="lball ${cls}">${n}</span>`;

// ---------------------------------------------------------------- Kneipen-Lotto
export function renderLotto(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let v: LottoView | null = null;
  let pick: number[] = [];
  let busy = false;

  const load = async () => {
    try { v = await api<LottoView>('/api/lotto'); } catch (e) { toast((e as Error).message, 'error'); }
    draw();
  };
  const ticketHtml = (nums: number[], hit: number[] | null, hits?: number, win?: number) => `<div class="lticket">
    <span class="lnums">${nums.map((n) => ball(n, hit?.includes(n) ? 'hit' : '')).join('')}</span>
    ${hits === undefined ? '<small class="muted">wartet auf die Ziehung</small>' : `<small>${hits} Richtige${win ? ` · <b class="ok">+${fmtKorken(win)}</b>` : ''}</small>`}</div>`;

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'lotto');
    const last = v?.history[0] ?? null;
    const next = v ? v.tickets.filter((t) => t.draw === v!.next) : [];
    const old = v && last ? v.tickets.filter((t) => t.draw === last.draw) : [];
    const full = next.length >= LOTTO.perDraw;
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack lotto">
        <div class="hrow"><h2 style="margin:0">🎱 Kneipen-Lotto</h2>${korkenPill(a)}</div>
        <div class="ljack"><small>Jackpot</small><b>${v ? fmtKorken(v.jackpot) : '…'}</b>
          <small>Ziehung ${v ? `${fmtDate(v.next)} · noch <span data-lclock="${v.next}">${countdown(v.next)}</span>` : '…'}${v ? ` · ${v.sold} ${v.sold === 1 ? 'Schein' : 'Scheine'} im Topf` : ''}</small></div>
        <p class="muted" style="margin:0">Kreuz ${LOTTO.pick} aus ${LOTTO.max} an. Ein Schein kostet ${LOTTO.price} Korken, höchstens ${LOTTO.perDraw} pro Ziehung.</p>
        <div class="lgrid" id="lgrid">${Array.from({ length: LOTTO.max }, (_, i) => i + 1).map((n) => `<button type="button" class="lcell ${pick.includes(n) ? 'on' : ''}" data-n="${n}" ${full ? 'disabled' : ''}>${n}</button>`).join('')}</div>
        <div class="row"><button class="btn small ghost" type="button" id="lclear" ${pick.length ? '' : 'disabled'}>✕ Leeren</button>
          <button class="btn small ghost" type="button" id="lquick" ${full || busy ? 'disabled' : ''}>🎲 Quicktipp (${LOTTO.price})</button></div>
        <button class="btn primary big" type="button" id="lbuy" ${pick.length === LOTTO.pick && !full && !busy ? '' : 'disabled'}>${full ? 'Alle Scheine für heute abgegeben' : `✍️ Schein abgeben · ${pick.length}/${LOTTO.pick} · ${LOTTO.price} Korken`}</button>
        ${next.length ? `<h3>Deine Scheine für die nächste Ziehung</h3>${next.map((t) => ticketHtml(t.nums, null)).join('')}` : ''}
      </div>
      ${last ? `<div class="card stack"><h3>Letzte Ziehung · ${fmtDate(last.draw)}</h3>
        <div class="lnums big">${last.nums.map((n) => ball(n, 'drawn')).join('')}</div>
        ${old.length ? `<h4 style="margin:0">Deine Scheine</h4>${old.map((t) => ticketHtml(t.nums, last.nums, t.hits, t.win)).join('')}` : ''}
        <p class="muted small-note" style="margin:0">${last.tickets} ${last.tickets === 1 ? 'Schein' : 'Scheine'} · Jackpot ${fmtKorken(last.jackpot)}${last.winners.some((w) => w.hits === LOTTO.pick) ? ' – geknackt!' : ' – nicht geknackt, er wächst weiter'}</p>
        ${last.winners.length ? `<ul class="paytable plist">${last.winners.map((w) => `<li><span>${esc(w.name)} · ${w.hits} Richtige</span><b>${kk(w.win)}</b></li>`).join('')}</ul>` : '<p class="muted" style="margin:0">Diesmal hat niemand gewonnen.</p>'}
      </div>` : ''}
      ${v && v.history.length > 1 ? `<div class="card stack"><h3>Frühere Ziehungen</h3><ul class="paytable plist">${v.history.slice(1).map((d) => `<li><span>${fmtDate(d.draw)}</span><span class="lnums">${d.nums.map((n) => ball(n, 'small')).join('')}</span></li>`).join('')}</ul></div>` : ''}
      <div class="card stack"><h3>Gewinne</h3>
        <ul class="paytable plist"><li><span>5 Richtige</span><b>Jackpot</b></li>${[4, 3, 2].map((h) => `<li><span>${h} Richtige</span><b>${kk(lottoPrize(h))}</b></li>`).join('')}</ul>
        <p class="muted small-note" style="margin:0">${Math.round(LOTTO.jackpotShare * 100)} % jedes Scheins wandern in den Jackpot. Knacken ihn mehrere, wird geteilt. ${NOTE}</p>
        <button class="btn ghost" id="back" type="button">← Zurück</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelector<HTMLElement>('#lgrid')!.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLButtonElement>('[data-n]');
      if (!b || b.disabled) return;
      const n = Number(b.dataset.n);
      if (pick.includes(n)) pick = pick.filter((x) => x !== n);
      else if (pick.length < LOTTO.pick) pick.push(n);
      else return toast(`Schon ${LOTTO.pick} angekreuzt.`, 'info');
      draw();
    };
    app.querySelector<HTMLButtonElement>('#lclear')!.onclick = () => { pick = []; draw(); };
    const buy = async (nums: number[] | 'quick') => {
      if (busy) return;
      busy = true;
      try {
        v = await korkenCall<LottoView>('/api/lotto/buy', { nums });
        pick = [];
        toast('Schein abgegeben – viel Glück bei der Ziehung!', 'info');
      } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    };
    app.querySelector<HTMLButtonElement>('#lbuy')!.onclick = () => buy([...pick]);
    app.querySelector<HTMLButtonElement>('#lquick')!.onclick = () => buy('quick');
  };

  draw();
  void load();
  const clock = setInterval(() => {
    const el = app.querySelector<HTMLElement>('[data-lclock]');
    if (!el) return;
    const t = Number(el.dataset.lclock);
    el.textContent = countdown(t);
    if (t <= Date.now() - 3000 && !busy) { busy = true; setTimeout(() => { busy = false; void load(); }, 4000); }
  }, 1000);
  return () => { alive = false; clearInterval(clock); };
}

// ---------------------------------------------------------------- Rubbellose
const LOS_KEY = 'kneipe-rubbellos';

export function renderRubbel(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let sel: RubbelId = (RUBBEL.find((l) => l.id === localStorage.getItem(LOS_KEY))?.id) ?? 'durst';
  let ticket: RubbelResult | null = null;
  let revealed = false;
  let busy = false;

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'rubbel');
    const los = RUBBEL.find((l) => l.id === sel)!;
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🎟️ Rubbellose</h2>${korkenPill(a)}</div>
        <div class="lospick">${RUBBEL.map((l) => `<button type="button" class="losbtn los-${l.id} ${l.id === sel ? 'on' : ''}" data-los="${l.id}" ${ticket && !revealed ? 'disabled' : ''}>
          <span class="losicon">${l.icon}</span><b>${esc(l.name)}</b><small>${l.price} Korken · bis ${fmtKorken(l.top)}</small></button>`).join('')}</div>
      </div>
      <div class="card stack">
        <div class="rlos los-${los.id}">
          <div class="rloshead"><span>${los.icon}</span><b>${esc(los.name)}</b><small>Dreimal derselbe Betrag gewinnt!</small></div>
          <div class="rfield" id="rfield">
            <div class="rcells">${(ticket?.cells ?? [0, 0, 0, 0, 0, 0]).map((c) => `<div class="rcell ${revealed && ticket?.win === c ? 'win' : ''}">${ticket ? kk(c) : '?'}</div>`).join('')}</div>
            ${ticket && !revealed ? '<canvas class="rscratch" id="rscratch" style="touch-action:none"></canvas>' : ''}
            ${!ticket ? '<div class="rcover">Los kaufen und freirubbeln</div>' : ''}
          </div>
        </div>
        <p class="rres" id="rres" aria-live="polite">${ticket && revealed ? (ticket.win ? `🎉 Gewonnen: <b>${kk(ticket.win)}</b>` : 'Leider nichts – vielleicht beim nächsten Los.') : ''}</p>
        ${ticket && !revealed
          ? '<button class="btn ghost" type="button" id="rall">✨ Alles aufdecken</button>'
          : `<button class="btn primary big" type="button" id="rbuy" ${busy ? 'disabled' : ''}>🎟️ ${ticket ? 'Noch ein Los' : 'Los kaufen'} · ${los.price} Korken</button>`}
      </div>
      <div class="card stack"><h3>${los.icon} ${esc(los.name)} – Gewinne</h3>
        <ul class="paytable plist">${[...los.prizes].reverse().map((p) => `<li><span>3 × ${fmtKorken(p.win)}</span><b>${kk(p.win)}</b><small class="muted">1 : ${Math.round(100_000 / p.per100k).toLocaleString('de-DE')}</small></li>`).join('')}</ul>
        <p class="muted small-note" style="margin:0">${esc(los.text)}. ${NOTE}</p>
        <button class="btn ghost" id="back" type="button">← Zurück</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelectorAll<HTMLButtonElement>('[data-los]').forEach((b) => (b.onclick = () => {
      sel = b.dataset.los as RubbelId;
      localStorage.setItem(LOS_KEY, sel);
      ticket = null; revealed = false;
      draw();
    }));
    app.querySelector<HTMLButtonElement>('#rbuy')?.addEventListener('click', async () => {
      if (busy) return;
      busy = true;
      try {
        const r = await api<RubbelResult & { me: AccountView }>('/api/rubbel/buy', { id: sel });
        // Stand erst nach dem Freirubbeln mit Gewinn zeigen
        holdKorken(r.korken - r.win);
        patchAccount(r.me);
        ticket = r;
        revealed = false;
      } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    });
    app.querySelector<HTMLButtonElement>('#rall')?.addEventListener('click', reveal);
    const cv = app.querySelector<HTMLCanvasElement>('#rscratch');
    if (cv) scratch(cv, los.id, reveal);
  };
  const reveal = () => {
    if (!ticket || revealed) return;
    revealed = true;
    holdKorken(null);
    if (ticket.win) toast(`🎉 ${fmtKorken(ticket.win)} gewonnen!`, 'big');
    draw();
  };
  draw();
  return () => { alive = false; holdKorken(null); };
}

const SCRATCH_COLOR: Record<RubbelId, [string, string]> = {
  durst: ['#c9c9c9', '#8d8d8d'], kronkorken: ['#d9c27a', '#9b8030'], fass: ['#e0b04a', '#8a5a16'], stammtisch: ['#d6b8ff', '#7a4fb0'],
};
/** Rubbelschicht: mit Finger/Maus freirubbeln; ab gut der Hälfte deckt sich der Rest von selbst auf. */
function scratch(cv: HTMLCanvasElement, id: RubbelId, done: () => void) {
  const box = cv.parentElement!;
  const dpr = Math.min(2, devicePixelRatio || 1);
  const w = box.clientWidth, h = box.clientHeight;
  cv.width = Math.round(w * dpr);
  cv.height = Math.round(h * dpr);
  const g = cv.getContext('2d')!;
  g.scale(dpr, dpr);
  const [c1, c2] = SCRATCH_COLOR[id];
  const grad = g.createLinearGradient(0, 0, w, h);
  grad.addColorStop(0, c1); grad.addColorStop(0.5, c2); grad.addColorStop(1, c1);
  g.fillStyle = grad;
  g.fillRect(0, 0, w, h);
  g.fillStyle = 'rgba(255,255,255,0.18)';
  for (let i = 0; i < 60; i++) g.fillRect((i * 37) % w, (i * 53) % h, 3, 3);
  g.fillStyle = 'rgba(40,25,10,0.75)';
  g.font = `bold ${Math.round(Math.min(28, w / 10))}px system-ui, sans-serif`;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.fillText('★ HIER RUBBELN ★', w / 2, h / 2);
  g.globalCompositeOperation = 'destination-out';
  let down = false;
  let last: [number, number] | null = null;
  let moves = 0;
  const at = (e: PointerEvent): [number, number] => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const rub = (p: [number, number]) => {
    g.lineWidth = 34; g.lineCap = 'round';
    g.beginPath();
    g.moveTo(...(last ?? p));
    g.lineTo(...p);
    g.stroke();
    g.beginPath(); g.arc(p[0], p[1], 17, 0, Math.PI * 2); g.fill();
    last = p;
    if (++moves % 12 === 0 && cleared() > 0.55) { down = false; done(); }
  };
  const cleared = () => {
    const d = g.getImageData(0, 0, cv.width, cv.height).data;
    let clear = 0, n = 0;
    for (let i = 3; i < d.length; i += 4 * 16) { n++; if (d[i] === 0) clear++; }
    return clear / n;
  };
  cv.onpointerdown = (e) => { down = true; last = null; cv.setPointerCapture(e.pointerId); rub(at(e)); };
  cv.onpointermove = (e) => { if (down) rub(at(e)); };
  cv.onpointerup = cv.onpointercancel = () => { down = false; last = null; if (cleared() > 0.55) done(); };
}
