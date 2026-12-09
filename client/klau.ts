// Klauen: Freunde oder fremde Stammtisch-Kassen beklauen – mit 5 schweren Minispielen.
// Wer beklaut wurde, kann sich hier (freiwillig) mit dem Dieb prügeln, um die Korken zurückzuholen.
// Aufgaben, Fristen und Ergebnisse kommen vom Server; hier wird nur gespielt und angezeigt.
import {
  BRAWL_BASE, BRAWL_PER_HIT, BRAWL_ROUND_MS, BrawlChallenge, BrawlResult, KLAU, KLAU_COOLDOWN_MS, KLAU_GAME_INFO, KOPFGELD, KlauChallenge, KlauEvent, KlauResult,
  KlauTarget, KlauTask, KlauView, brawlPos, fmtKorken, tresorAngle,
} from '../shared/korken';
import { api, currentAccount, reloadAccount } from './auth';
import { korkenPill, paintKorken } from './shop';
import { listen } from './net';
import { WALL, avatarHtml, esc, toast } from './ui';

type Stage =
  | { s: 'home' }
  | { s: 'heist'; c: KlauChallenge }
  | { s: 'result'; r: KlauResult }
  | { s: 'brawl'; b: BrawlChallenge }
  | { s: 'brawled'; r: BrawlResult; b: BrawlChallenge };

const SIMON = ['#ff4f5e', '#3fc6ff', '#7dff8a', '#ffd27a'];
const mmss = (ms: number) => {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return s >= 3600 ? `${Math.floor(s / 3600)} Std ${Math.floor((s % 3600) / 60)} Min` : `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

const BOUNTY_STEPS = [10, 25, 50, 100, 250, 500];

/** hunt = Gelegenheit nach einem Spiel: gleich die Kopfgeld-Schlägerei starten. */
export function renderKlau(app: HTMLElement, back: () => void, hunt?: string): () => void {
  let alive = true;
  let v: KlauView | null = null;
  let st: Stage = { s: 'home' };
  let busy = false;
  /** Laufende Animationen und Zeitgeber der aktuellen Ansicht. */
  let raf = 0;
  const timers = new Set<number>();
  const later = (fn: () => void, ms: number) => { const id = window.setTimeout(() => { timers.delete(id); if (alive) fn(); }, ms); timers.add(id); };
  const stopAll = () => { cancelAnimationFrame(raf); raf = 0; timers.forEach((id) => clearTimeout(id)); timers.clear(); };

  const load = async () => {
    try {
      v = await api<KlauView>('/api/klau');
      if (!alive) return;
      if (v.heist && st.s === 'home') st = { s: 'heist', c: v.heist };
      draw();
      if (hunt && st.s === 'home') { const id = hunt; hunt = undefined; void brawl(id, 'kopfgeld'); }
    } catch (e) { toast((e as Error).message, 'error'); }
  };

  // ---------------------------------------------------------------- Start
  const draw = () => {
    if (!alive) return;
    stopAll();
    const a = currentAccount();
    if (!a) return back();
    if (st.s === 'heist') return drawHeist(st.c);
    if (st.s === 'result') return drawResult(st.r);
    if (st.s === 'brawl') return drawBrawl(st.b);
    if (st.s === 'brawled') return drawBrawled(st.r, st.b);
    if (!v) { app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`; return; }
    const cool = v.cooldownUntil - v.now;
    const target = (kind: 'spieler' | 'tisch', t: KlauTarget) => `<div class="shopitem ${t.ok ? '' : 'off'}">
        <span class="sicon">${kind === 'spieler' ? avatarHtml(t.name, t.avatar ?? null, 'small') : esc(t.icon ?? '🍻')}</span>
        <div class="sbody"><b>${esc(t.name)}</b><small class="muted">${t.ok ? `Kaution ${fmtKorken(KLAU[kind].loss)}` : esc(t.why ?? '')}</small></div>
        <div class="sbuy"><button class="btn small ${t.ok ? 'primary' : ''}" data-steal="${kind}:${t.id}" type="button" ${t.ok && cool <= 0 && a.korken >= KLAU[kind].loss ? '' : 'disabled'}>🦝 Klauen</button></div></div>`;
    const ev = (e: KlauEvent) => {
      const who = e.mine ? `Du hast ${e.tisch ? `bei ${esc(e.tisch.icon)} ${esc(e.tisch.name)}` : esc(e.victim)}` : `${esc(e.thief)} hat ${e.tisch ? `bei ${esc(e.tisch.icon)} ${esc(e.tisch.name)}` : 'dir'}`;
      const how = e.brawl === 'won' ? ' · 🥊 zurückgeholt' : e.brawl === 'lost' ? ' · 🥊 Schlägerei verloren' : '';
      return `<li><span>${who} ${fmtKorken(e.amount)} geklaut${how}</span><small class="muted">${new Date(e.at).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}</small></li>`;
    };
    app.innerHTML = `<div class="screen klau">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🦝 Klauen</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Schleich dich an Freunde oder fremde Stammtisch-Kassen ran. Dafür musst du <b>5 schwere Minispiele</b> hintereinander schaffen. Vorher hinterlegst du eine Kaution – wirst du erwischt, ist sie weg.</p></div>
      ${v.open.map((e) => `<div class="card stack klaualarm"><h3>🚨 ${esc(e.thief)} hat ${e.tisch ? `eurem Stammtisch ${esc(e.tisch.icon)} ${esc(e.tisch.name)}` : 'dir'} ${fmtKorken(e.amount)} geklaut!</h3>
          <p style="margin:0">Du kannst dich mit ${esc(e.thief)} prügeln, um die Korken zurückzuholen – musst du aber nicht. Jeder Treffer erhöht die Chance (${Math.round(BRAWL_BASE * 100)} % + ${Math.round(BRAWL_PER_HIT * 100)} % pro Treffer), aber es kann trotzdem schiefgehen. Dann bleiben die Korken weg.</p>
          <small class="muted">Noch ${mmss(e.until - v!.now)} möglich.</small>
          <button class="btn primary" data-brawl="${e.id}" type="button">🥊 Schlägerei mit ${esc(e.thief)}</button></div>`).join('')}
      ${v.chances.map((c) => `<div class="card stack klaujagd"><h3>🎯 ${esc(c.wanted)} wird gesucht!</h3>
          <p style="margin:0">Ihr habt gerade zusammen gespielt. Kopfgeld: <b>${fmtKorken(c.pot)}</b>. Wer zuerst zuschlägt, darf ${esc(c.wanted)} herausfordern. Gewinnst du die Schlägerei, kassierst du das Kopfgeld – und die Beklauten bekommen ${Math.round(KOPFGELD.pct * 100)} % seiner Korken zurück.</p>
          <small class="muted">Noch ${mmss(c.until - v!.now)}.</small>
          <button class="btn primary" data-hunt="${c.id}" type="button">🥊 ${esc(c.wanted)} herausfordern</button></div>`).join('')}
      ${v.myBounty ? `<div class="card stack klaualarm"><h3>🎯 Du wirst gesucht!</h3><p style="margin:0">Auf dich sind <b>${fmtKorken(v.myBounty.pot)}</b> Kopfgeld ausgesetzt. Wer mit dir spielt, kann dich danach zur Schlägerei herausfordern. Noch ${mmss(v.myBounty.until - v.now)}.</p></div>` : ''}
      ${bountyCard(v.recent.filter((e) => e.canBounty && !e.mine))}
      ${cool > 0 ? `<div class="card center"><p style="margin:0">🕶️ Lass dich erst mal nicht blicken. Nächster Coup in <b data-cool>${mmss(cool)}</b>.</p></div>` : ''}
      <div class="card stack"><h3>📜 So läuft's</h3>
        <ul class="klaurules">
          <li><b>👥 Freunde:</b> Beute ${Math.round(KLAU.spieler.pct * 100)} % ihrer Korken (${KLAU.spieler.min}–${KLAU.spieler.max}), Kaution ${fmtKorken(KLAU.spieler.loss)}.</li>
          <li><b>🍻 Stammtische:</b> noch schwerer – Beute ${Math.round(KLAU.tisch.pct * 100)} % der Kasse (${KLAU.tisch.min}–${KLAU.tisch.max}), Kaution ${fmtKorken(KLAU.tisch.loss)}.</li>
          <li>Nach jedem Versuch ${Math.round(KLAU_COOLDOWN_MS / 60_000)} Minuten Pause. Wer beklaut wurde, ist eine Weile geschützt.</li>
          <li>Der Beklaute bekommt Bescheid und kann sich 24 Stunden lang mit dir prügeln.</li>
          <li><b>🎯 Kopfgeld:</b> Beklaute können ${KOPFGELD.min}–${KOPFGELD.max} Korken auf den Dieb aussetzen. ${Math.round(KOPFGELD.ms / 3600_000)} Stunden lang ist er „Gesucht“ (Abzeichen am Namen, Meistgesucht in der Kneipe). Wer danach mit ihm spielt, kann ihn herausfordern – der Schnellste zuerst. Verfällt es, gibt es die Korken zurück.</li>
        </ul></div>
      <div class="card stack"><h3>👥 Freunde</h3>
        ${v.friends.length ? `<div class="shoplist">${v.friends.map((t) => target('spieler', t)).join('')}</div>` : '<p class="muted" style="margin:0">Du hast noch keine Freunde – beklauen kann man nur Freunde.</p>'}</div>
      <div class="card stack"><h3>🍻 Fremde Stammtische</h3>
        ${v.tische.length ? `<div class="shoplist">${v.tische.map((t) => target('tisch', t)).join('')}</div>` : '<p class="muted" style="margin:0">Hier gibt es noch keine anderen Stammtische.</p>'}</div>
      ${v.recent.length ? `<div class="card stack"><h3>🗞️ Zuletzt</h3><ul class="klaulog">${v.recent.map(ev).join('')}</ul></div>` : ''}
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelectorAll<HTMLButtonElement>('[data-steal]').forEach((b) => (b.onclick = () => {
      const [kind, id] = b.dataset.steal!.split(':') as ['spieler' | 'tisch', string];
      const t = (kind === 'spieler' ? v!.friends : v!.tische).find((x) => x.id === id);
      if (!t || busy) return;
      if (!confirm(`${t.name} beklauen?\n\nKaution: ${fmtKorken(KLAU[kind].loss)} – die sind weg, wenn du bei einem der 5 Minispiele scheiterst oder zu langsam bist.`)) return;
      void start(kind, id);
    }));
    app.querySelectorAll<HTMLButtonElement>('[data-brawl]').forEach((b) => (b.onclick = () => void brawl(b.dataset.brawl!, 'theft')));
    app.querySelectorAll<HTMLButtonElement>('[data-hunt]').forEach((b) => (b.onclick = () => void brawl(b.dataset.hunt!, 'kopfgeld')));
    app.querySelectorAll<HTMLButtonElement>('[data-bounty]').forEach((b) => (b.onclick = async () => {
      const id = b.dataset.bounty!;
      const amount = Number(app.querySelector<HTMLSelectElement>(`[data-bamount="${id}"]`)?.value);
      const e = v!.recent.find((x) => x.id === id);
      if (!e || busy || !confirm(`${fmtKorken(amount)} Kopfgeld auf ${e.thief} aussetzen?\n\n${Math.round(KOPFGELD.ms / 3600_000)} Stunden lang wird ${e.thief} gesucht. Kassiert es niemand, bekommst du die Korken zurück.`)) return;
      busy = true;
      try { v = await api<KlauView>('/api/klau/kopfgeld', { id, amount }); paintKorken(); toast(`🎯 ${e.thief} wird jetzt gesucht!`, 'info'); draw(); }
      catch (err) { toast((err as Error).message, 'error'); }
      finally { busy = false; }
    }));
    if (cool > 0) {
      const end = performance.now() + cool;
      const tick = () => {
        const el = app.querySelector('[data-cool]');
        const left = end - performance.now();
        if (!el) return;
        if (left <= 0) return void load();
        el.textContent = mmss(left);
        later(tick, 1000);
      };
      later(tick, 1000);
    }
  };

  async function start(kind: 'spieler' | 'tisch', target: string) {
    busy = true;
    try {
      const r = await api<{ heist: KlauChallenge; view: KlauView }>('/api/klau/start', { kind, target });
      v = r.view;
      st = { s: 'heist', c: r.heist };
      draw();
    } catch (e) { toast((e as Error).message, 'error'); void load(); }
    finally { busy = false; }
  }

  // ---------------------------------------------------------------- Coup
  let sent = false;
  async function answer(c: KlauChallenge, ans: unknown) {
    if (sent) return;
    sent = true;
    stopAll();
    try {
      const r = await api<KlauResult>('/api/klau/answer', { id: c.id, answer: ans });
      v = r.view;
      paintKorken();
      if (!alive) return;
      if (r.ok && r.next) { st = { s: 'heist', c: r.next }; flash('✅ Geschafft!'); }
      else { st = { s: 'result', r }; void reloadAccount().catch(() => {}); }
      draw();
    } catch (e) { toast((e as Error).message, 'error'); st = { s: 'home' }; void load(); }
  }
  const flash = (text: string) => toast(text, 'info');

  function drawHeist(c: KlauChallenge) {
    sent = false;
    const info = KLAU_GAME_INFO[c.task.game];
    const end = performance.now() + (c.deadline - c.now);
    app.innerHTML = `<div class="screen klau">${WALL}
      <div class="card stack heist">
        <div class="hrow"><h2 style="margin:0">${info.icon} ${esc(info.name)}</h2><span class="tag">${c.kind === 'tisch' ? '🍻' : '👤'} ${esc(c.target)}</span></div>
        <div class="kdots">${Array.from({ length: c.of }, (_, i) => `<span class="${i < c.stage ? 'done' : i === c.stage ? 'now' : ''}"></span>`).join('')}<small>${c.stage + 1} / ${c.of}</small></div>
        <p class="muted" style="margin:0">${esc(info.text)}</p>
        <div class="ktime"><i></i></div>
        <div class="kgame" id="kgame"></div>
      </div></div>`;
    const bar = app.querySelector<HTMLElement>('.ktime i')!;
    const total = Math.max(1, c.deadline - c.now);
    // Zeitbalken: grob einmal pro 200 ms reicht
    const tick = () => {
      const left = end - performance.now();
      bar.style.width = `${Math.max(0, (left / total) * 100)}%`;
      bar.classList.toggle('hurry', left < 5000);
      if (left <= 0) return void answer(c, null);
      later(tick, 200);
    };
    tick();
    const box = app.querySelector<HTMLElement>('#kgame')!;
    const t = c.task;
    switch (t.game) {
      case 'code': return gameCode(box, t, (x) => answer(c, x));
      case 'simon': return gameSimon(box, t, (x) => answer(c, x));
      case 'rechnen': return gameRechnen(box, t, (x) => answer(c, x));
      case 'huetchen': return gameHuetchen(box, t, (x) => answer(c, x));
      case 'tresor': return gameTresor(box, t, (x) => answer(c, x));
    }
  }

  function gameCode(box: HTMLElement, t: Extract<KlauTask, { game: 'code' }>, done: (x: string) => void) {
    box.innerHTML = `<div class="kcode">${t.digits.split('').map((d) => `<span>${d}</span>`).join('')}</div>`;
    later(() => {
      box.innerHTML = `<form class="stack" id="f"><input class="text code kin" id="kin" inputmode="numeric" autocomplete="off" maxlength="${t.digits.length}" placeholder="${'•'.repeat(t.digits.length)}" aria-label="Code">
        <button class="btn primary" type="submit">🔓 Knacken</button></form>`;
      const inp = box.querySelector<HTMLInputElement>('#kin')!;
      inp.focus();
      box.querySelector<HTMLFormElement>('#f')!.onsubmit = (e) => { e.preventDefault(); done(inp.value); };
    }, t.showMs);
  }

  function gameSimon(box: HTMLElement, t: Extract<KlauTask, { game: 'simon' }>, done: (x: number[]) => void) {
    box.innerHTML = `<div class="ksimon">${SIMON.map((col, i) => `<button type="button" data-p="${i}" style="--c:${col}" disabled aria-label="Licht ${i + 1}"></button>`).join('')}</div><p class="center muted" id="sh">Pass auf…</p>`;
    const pads = [...box.querySelectorAll<HTMLButtonElement>('[data-p]')];
    const light = (i: number, ms: number) => { pads[i]!.classList.add('lit'); later(() => pads[i]!.classList.remove('lit'), ms); };
    t.seq.forEach((p, k) => later(() => light(p, t.stepMs * 0.7), 800 + k * t.stepMs));
    later(() => {
      const got: number[] = [];
      box.querySelector('#sh')!.textContent = `Jetzt du: 0 / ${t.seq.length}`;
      pads.forEach((b) => {
        b.disabled = false;
        b.onclick = () => {
          const i = Number(b.dataset.p);
          light(i, 160);
          got.push(i);
          box.querySelector('#sh')!.textContent = `Jetzt du: ${got.length} / ${t.seq.length}`;
          if (got.length === t.seq.length) { pads.forEach((x) => (x.disabled = true)); done(got); }
        };
      });
    }, 800 + t.seq.length * t.stepMs);
  }

  function gameRechnen(box: HTMLElement, t: Extract<KlauTask, { game: 'rechnen' }>, done: (x: number[]) => void) {
    box.innerHTML = `<form class="stack" id="f">${t.tasks.map((q, i) => `<label class="krech"><span>${esc(q)} =</span><input class="text" data-i="${i}" inputmode="numeric" autocomplete="off" aria-label="Ergebnis ${i + 1}"></label>`).join('')}
      <button class="btn primary" type="submit">🧾 Abgeben</button></form>`;
    const ins = [...box.querySelectorAll<HTMLInputElement>('input')];
    ins[0]?.focus();
    ins.forEach((x, i) => (x.onkeydown = (e) => { if (e.key === 'Enter' && i < ins.length - 1) { e.preventDefault(); ins[i + 1]!.focus(); } }));
    box.querySelector<HTMLFormElement>('#f')!.onsubmit = (e) => { e.preventDefault(); done(ins.map((x) => Number(x.value.replace(/[^\d-]/g, '').replace(/^-?$/, 'NaN')))); };
  }

  function gameHuetchen(box: HTMLElement, t: Extract<KlauTask, { game: 'huetchen' }>, done: (slot: number) => void) {
    box.innerHTML = `<div class="kcups" style="--n:${t.cups}">${Array.from({ length: t.cups }, (_, i) => `<button type="button" class="kcup" data-c="${i}" disabled aria-label="Becher"><span class="cup">🥤</span>${i === t.start ? '<span class="ball">🟡</span>' : ''}</button>`).join('')}</div><p class="center muted" id="hh">Da liegt er …</p>`;
    const cups = [...box.querySelectorAll<HTMLButtonElement>('.kcup')];
    // slot[c] = Platz, auf dem Becher c gerade steht
    const slot = cups.map((_, i) => i);
    const place = () => cups.forEach((c, i) => (c.style.transform = `translateX(${(slot[i]! - i) * 100}%)`));
    cups.forEach((c) => (c.style.transition = `transform ${Math.round(t.stepMs * 0.85)}ms ease-in-out`));
    later(() => {
      cups.forEach((c) => c.classList.add('down'));
      box.querySelector('#hh')!.textContent = 'Augen auf!';
      t.swaps.forEach(([x, y], k) => later(() => {
        const cx = slot.indexOf(x), cy = slot.indexOf(y);
        slot[cx] = y; slot[cy] = x;
        place();
      }, 400 + k * t.stepMs));
      later(() => {
        box.querySelector('#hh')!.textContent = 'Wo ist der Kronkorken?';
        cups.forEach((c, i) => { c.disabled = false; c.onclick = () => { cups.forEach((x) => (x.disabled = true)); c.classList.remove('down'); done(slot[i]!); }; });
      }, 400 + t.swaps.length * t.stepMs + 150);
    }, 1200);
  }

  function gameTresor(box: HTMLElement, t: Extract<KlauTask, { game: 'tresor' }>, done: (ms: number[]) => void) {
    const arc = ([s, w]: [number, number]) => {
      const r = 80, rad = (d: number) => ((d - 90) * Math.PI) / 180;
      const p = (d: number) => `${100 + r * Math.cos(rad(d))} ${100 + r * Math.sin(rad(d))}`;
      return `<path d="M ${p(s)} A ${r} ${r} 0 0 1 ${p(s + w)}" class="kwin"/>`;
    };
    box.innerHTML = `<svg class="ktresor" viewBox="0 0 200 200" aria-hidden="true"><circle cx="100" cy="100" r="80" class="kring"/>${t.windows.map(arc).join('')}
        <line x1="100" y1="100" x2="100" y2="26" class="kneedle"/><circle cx="100" cy="100" r="9" class="khub"/></svg>
      <button class="btn primary big" id="stop" type="button">✋ Stopp${t.windows.length > 1 ? ` <small>${t.windows.length}× – erst das eine, dann das andere Feld</small>` : ''}</button>`;
    const needle = box.querySelector<SVGLineElement>('.kneedle')!;
    const times: number[] = [];
    const t0 = performance.now();
    const frame = () => {
      needle.setAttribute('transform', `rotate(${tresorAngle(performance.now() - t0, t.speed)} 100 100)`);
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    const stop = () => {
      const ms = performance.now() - t0;
      times.push(ms);
      const hit = (() => { const [s, w] = t.windows[times.length - 1]!; return ((tresorAngle(ms, t.speed) - s + 360) % 360) <= w; })();
      box.querySelectorAll('.kwin')[times.length - 1]?.classList.add(hit ? 'hit' : 'miss');
      if (times.length >= t.windows.length) { cancelAnimationFrame(raf); raf = 0; later(() => done(times), 350); }
    };
    box.querySelector<HTMLButtonElement>('#stop')!.onclick = stop;
  }

  function drawResult(r: KlauResult) {
    const won = r.ok && (r.amount ?? 0) > 0;
    app.innerHTML = `<div class="screen klau">${WALL}
      <div class="card stack center ${won ? 'kwon' : 'klost'}">
        <div class="kbig">${won ? '💰' : r.lost ? '🚔' : '🤷'}</div>
        <h2 style="margin:0">${won ? `Beute: +${fmtKorken(r.amount!)}` : r.lost ? 'Erwischt!' : 'Abgebrochen'}</h2>
        <p style="margin:0">${won ? 'Alle 5 geschafft – Kaution zurück plus Beute. Der Beklaute weiß Bescheid und kann sich 24 Stunden lang mit dir prügeln.' : esc(r.why ?? '')}${r.lost ? ` Deine Kaution von ${fmtKorken(r.lost)} ist weg.` : ''}</p>
        <button class="btn primary" id="home" type="button">Weiter</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#home')!.onclick = () => { st = { s: 'home' }; draw(); };
  }

  /** Kopfgeld aussetzen: für eigene Diebstähle (bzw. die am eigenen Stammtisch), solange es geht. */
  function bountyCard(list: KlauEvent[]) {
    if (!list.length) return '';
    const a = currentAccount()!;
    return `<div class="card stack"><h3>🎯 Kopfgeld aussetzen</h3>
      <p class="muted small-note" style="margin:0">Mach den Dieb zum Gesuchten. Wer mit ihm spielt und die Schlägerei gewinnt, kassiert das Kopfgeld – und ihr bekommt ${Math.round(KOPFGELD.pct * 100)} % seiner Korken zurück (höchstens, was geklaut wurde).</p>
      <div class="shoplist">${list.map((e) => `<div class="shopitem"><span class="sicon">🎯</span>
        <div class="sbody"><b>${esc(e.thief)}</b><small class="muted">hat ${e.tisch ? `bei ${esc(e.tisch.icon)} ${esc(e.tisch.name)}` : 'dir'} ${fmtKorken(e.amount)} geklaut${e.bounty ? ` · Kopfgeld jetzt ${fmtKorken(e.bounty)}` : ''}</small></div>
        <div class="sbuy"><select class="text bsel" data-bamount="${e.id}" aria-label="Kopfgeld">${BOUNTY_STEPS.map((n) => `<option value="${n}" ${n > a.korken ? 'disabled' : ''}>${n}</option>`).join('')}</select>
          <button class="btn small primary" data-bounty="${e.id}" type="button" ${a.korken < KOPFGELD.min ? 'disabled' : ''}>${e.bounty ? 'Erhöhen' : 'Aussetzen'}</button></div></div>`).join('')}</div></div>`;
  }

  // ---------------------------------------------------------------- Schlägerei
  async function brawl(id: string, kind: 'theft' | 'kopfgeld') {
    if (busy) return;
    busy = true;
    try {
      const b = await api<BrawlChallenge>(kind === 'kopfgeld' ? '/api/klau/jagd' : '/api/klau/brawl', { id });
      st = { s: 'brawl', b };
      draw();
    } catch (e) { toast((e as Error).message, 'error'); void load(); }
    finally { busy = false; }
  }

  function drawBrawl(b: BrawlChallenge) {
    const a = currentAccount()!;
    app.innerHTML = `<div class="screen klau">${WALL}
      <div class="card stack brawl">
        <h2 style="margin:0" class="center">${b.kind === 'kopfgeld' ? '🎯 Kopfgeldjagd' : '🥊 Schlägerei'}</h2>${b.kind === 'kopfgeld' ? `<p class="center muted" style="margin:0">Kopfgeld: ${fmtKorken(b.pot ?? 0)}</p>` : ''}
        <div class="fighters"><div class="fighter me">${avatarHtml(a.name, a.avatar, 'big')}<b>${esc(b.victim)}</b></div><span class="vs">VS</span><div class="fighter foe"><span class="foeface">😈</span><b>${esc(b.thief)}</b></div></div>
        <p class="center" id="bmsg">Triff im grünen Feld! ${b.rounds} Runden.</p>
        <div class="bbar"><span class="bwin"></span><span class="bmark"></span></div>
        <div class="bhits">${Array.from({ length: b.rounds }, () => '<span>·</span>').join('')}</div>
        <button class="btn primary big" id="punch" type="button" disabled>👊 Zuschlagen</button>
        <small class="muted center bnote">Leertaste geht auch.</small>
      </div></div>`;
    const win = app.querySelector<HTMLElement>('.bwin')!, mark = app.querySelector<HTMLElement>('.bmark')!;
    const msg = app.querySelector<HTMLElement>('#bmsg')!, btn = app.querySelector<HTMLButtonElement>('#punch')!;
    const foe = app.querySelector<HTMLElement>('.foe')!, me = app.querySelector<HTMLElement>('.me')!;
    const marks = [...app.querySelectorAll<HTMLElement>('.bhits span')];
    const times: number[] = [];
    let round = -1, t0 = 0, live = false;
    const next = () => {
      round++;
      if (round >= b.rounds) return void finishBrawl(b, times);
      const [s, w] = b.windows[round]!;
      win.style.left = `${s}%`; win.style.width = `${w}%`;
      msg.textContent = `Runde ${round + 1} von ${b.rounds} …`;
      later(() => {
        msg.textContent = 'Jetzt!';
        live = true; btn.disabled = false; t0 = performance.now();
        const frame = () => {
          const ms = performance.now() - t0;
          if (ms > BRAWL_ROUND_MS) { punch(true); return; }
          mark.style.left = `${brawlPos(ms, b.sweepMs)}%`;
          raf = requestAnimationFrame(frame);
        };
        raf = requestAnimationFrame(frame);
      }, 900);
    };
    const punch = (timeout = false) => {
      if (!live) return;
      live = false; btn.disabled = true;
      cancelAnimationFrame(raf); raf = 0;
      const ms = timeout ? -1 : performance.now() - t0;
      times.push(ms);
      const [s, w] = b.windows[round]!;
      const p = brawlPos(ms, b.sweepMs);
      const hit = ms >= 0 && p >= s && p <= s + w;
      marks[round]!.textContent = hit ? '💥' : '💨';
      (hit ? foe : me).classList.add('hurt');
      later(() => (hit ? foe : me).classList.remove('hurt'), 400);
      msg.textContent = hit ? 'Treffer!' : timeout ? 'Zu zögerlich …' : 'Daneben!';
      later(next, 700);
    };
    btn.onclick = () => punch();
    onKey = (e) => { if (e.code === 'Space' && st.s === 'brawl') { e.preventDefault(); punch(); } };
    next();
  }

  async function finishBrawl(b: BrawlChallenge, times: number[]) {
    try {
      const r = await api<BrawlResult>(b.kind === 'kopfgeld' ? '/api/klau/jagd/hit' : '/api/klau/brawl/hit', { id: b.id, times });
      v = r.view;
      paintKorken();
      void reloadAccount().catch(() => {});
      st = { s: 'brawled', r, b };
      draw();
    } catch (e) { toast((e as Error).message, 'error'); st = { s: 'home' }; void load(); }
  }

  function drawBrawled(r: BrawlResult, b: BrawlChallenge) {
    app.innerHTML = `<div class="screen klau">${WALL}
      <div class="card stack center ${r.won ? 'kwon' : 'klost'}">
        <div class="kbig">${r.won ? '🏆' : '🤕'}</div>
        <h2 style="margin:0">${r.won ? 'Gewonnen!' : 'Verloren …'}</h2>
        <p style="margin:0">${r.hits} von ${b.rounds} Treffern – Chance ${Math.round(r.chance * 100)} %.</p>
        <p style="margin:0">${b.kind === 'kopfgeld'
          ? (r.won ? `Du kassierst das Kopfgeld: +${fmtKorken(r.amount)}.${r.back ? ` Die Beklauten bekommen ${fmtKorken(r.back)} von ${esc(b.thief)} zurück.` : ''} ${esc(b.thief)} wird nicht mehr gesucht.` : `${esc(b.thief)} hat sich gewehrt. Das Kopfgeld bleibt ausgesetzt – vielleicht schnappt ihn jemand anderes.`)
          : r.won ? (r.amount ? `Du hast ${fmtKorken(r.amount)} von ${esc(b.thief)} zurückgeholt.` : `${esc(b.thief)} hatte nichts mehr – aber die Genugtuung bleibt.`) : `${esc(b.thief)} ist entkommen. Die Korken bleiben weg.`}</p>
        <button class="btn primary" id="home" type="button">Weiter</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#home')!.onclick = () => { st = { s: 'home' }; draw(); };
  }

  // ---------------------------------------------------------------- Leben
  let onKey: ((e: KeyboardEvent) => void) | null = null;
  const key = (e: KeyboardEvent) => onKey?.(e);
  window.addEventListener('keydown', key);
  // Neue Diebstähle (oder Schlägereien) live: auf der Startansicht neu laden
  const off = listen({ klau: () => { if (st.s === 'home') void load(); }, korken: () => { if (st.s === 'home') void load(); } });
  draw();
  void load();
  return () => { alive = false; stopAll(); off(); window.removeEventListener('keydown', key); };
}
