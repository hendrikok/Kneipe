// Glücksspielautomaten in der Ecke: ein Automat zum Auswählen (wie ein einarmiger Bandit),
// darin Kneipen-Walze (3×3, bis 5 Linien, Joker, Freirunden, Risikoleiter), Blackjack, Roulette und Pferderennen.
// Gespielt wird nur um Korken – die gibt es nie für Geld und man kann sie nicht auszahlen lassen.
// Alle Ergebnisse würfelt der Server aus; der Browser zeigt sie nur an.
import {
  BJ_BETS, HORSES, HORSE_BETS, horseChance, type RaceResult, ROU_CHIPS, ROU_MAX, ROU_RED, ROU_WHEEL, SLOT_BETS, SLOT_FACE, SLOT_FREE, SLOT_LINES, SLOT_LINE_COUNTS, SLOT_PAY, SLOT_RISK_MAX, SLOT_SYMS,
  STAKE_LIMIT_DAY, cardLabel, fmtKorken, handValue, rouKey, rouPay, type BlackjackView, type Card, type RouKind, type SlotSym,
} from '../shared/korken';
import type { AccountView } from '../shared/types';
import { api, currentAccount, patchAccount } from './auth';
import { holdKorken, korkenCall, korkenPill, paintKorken } from './shop';
import { WALL, esc, keepScroll, kk, toast } from './ui';

const LIMIT_NOTE = `Höchstens ${fmtKorken(STAKE_LIMIT_DAY)} Einsatz pro Tag an den Automaten. Korken sind nur Spielgeld: nicht kaufbar, nicht auszahlbar.`;
const reduced = () => matchMedia('(prefers-reduced-motion: reduce)').matches;
const bulbs = (n: number) => `<span class="bulbs" aria-hidden="true">${'<i></i>'.repeat(n)}</span>`;

// ---------------------------------------------------------------- Auswahl-Automat
type Pick = 'slots' | 'blackjack' | 'roulette' | 'pferde';
export interface AutomatenActions { back: () => void; go: (to: Pick | 'shop') => void }
const GAMES: { id: Pick; icon: string; name: string; text: string }[] = [
  { id: 'slots', icon: '🎰', name: 'Kneipen-Walze', text: '3×3 Walzen · bis 5 Linien · Joker · Freirunden · Risikoleiter' },
  { id: 'blackjack', icon: '🃏', name: 'Blackjack', text: 'Gegen die Bank · Blackjack zahlt 3:2 · Verdoppeln' },
  { id: 'roulette', icon: '🎡', name: 'Roulette', text: 'Europäisch, eine Null · Zahl zahlt 35:1 · bis 500 pro Dreh' },
  { id: 'pferde', icon: '🏇', name: 'Pferderennen', text: 'Sechs Pferde · Favorit oder Außenseiter · bis 15-fach' },
];
const PICK_KEY = 'kneipe-automat-wahl';

export function renderAutomaten(app: HTMLElement, act: AutomatenActions) {
  const a = currentAccount();
  let sel = Math.max(0, GAMES.findIndex((g) => g.id === localStorage.getItem(PICK_KEY)));
  let busy = false;
  keepScroll(app, 'automaten');
  const item = (i: number) => GAMES[((i % GAMES.length) + GAMES.length) % GAMES.length];
  app.innerHTML = `<div class="screen">${WALL}
    <div class="cabinet pickcab">
      <div class="marquee">${bulbs(9)}<b>KNEIPEN-AUTOMAT</b>${bulbs(9)}</div>
      <div class="cabbody">
        <div class="cabscreen">
          <button class="pickarrow" type="button" data-step="-1" aria-label="Vorheriges Spiel">▲</button>
          <div class="pickwin" id="pickwin" aria-live="polite"><div class="pickstrip" id="pickstrip"></div></div>
          <button class="pickarrow" type="button" data-step="1" aria-label="Nächstes Spiel">▼</button>
        </div>
        <div class="lever" id="lever" role="button" tabindex="0" aria-label="Hebel ziehen: Spiel starten"><span class="leverstick"></span><span class="leverknob"></span></div>
      </div>
      <div class="lcdrow"><div class="lcd"><small>Guthaben</small><b data-korken-lcd>${(a?.korken ?? 0).toLocaleString('de-DE')}</b></div><div class="lcd"><small>Spiel</small><b id="pickname"></b></div></div>
      <p class="pickdesc" id="pickdesc"></p>
      <div class="cabbtns"><button class="btn small ghost" type="button" id="zufall">🎲 Zufall</button><button class="btn primary big startbtn" type="button" id="start">▶ START</button></div>
      <div class="coinslot" aria-hidden="true"><span></span></div>
    </div>
    <div class="card stack">
      <div class="hrow"><span class="muted">Dein Stand</span>${korkenPill(a)}</div>
      <p class="muted small-note" style="margin:0">${LIMIT_NOTE}</p>
      <div class="row"><button class="btn ghost" data-go="shop" type="button">🛒 Korken-Shop</button><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div></div>`;
  const strip = app.querySelector<HTMLElement>('#pickstrip')!;
  const paint = () => {
    strip.style.transition = 'none';
    strip.style.transform = 'translateY(0)';
    strip.innerHTML = [-1, 0, 1].map((d) => { const g = item(sel + d); return `<div class="pickitem ${d ? '' : 'on'}"><span>${g.icon}</span>${esc(g.name)}</div>`; }).join('');
    const g = item(sel);
    app.querySelector('#pickname')!.textContent = g.name;
    app.querySelector('#pickdesc')!.textContent = g.text;
    localStorage.setItem(PICK_KEY, g.id);
  };
  /** Auswahl-Walze drehen (n Schritte) und dort stehen bleiben. */
  const roll = (n: number, ms: number) => new Promise<void>((done) => {
    if (reduced() || ms < 50) { sel += n; paint(); return done(); }
    const dir = Math.sign(n) || 1;
    const items = Array.from({ length: Math.abs(n) + 3 }, (_, k) => item(sel - dir + dir * k));
    if (dir < 0) items.reverse();
    strip.style.transition = 'none';
    strip.innerHTML = items.map((g) => `<div class="pickitem"><span>${g.icon}</span>${esc(g.name)}</div>`).join('');
    const h = strip.firstElementChild!.getBoundingClientRect().height;
    const from = dir > 0 ? 0 : -(items.length - 3) * h, to = dir > 0 ? -(items.length - 3) * h : 0;
    strip.style.transform = `translateY(${from}px)`;
    void strip.offsetHeight;
    strip.style.transition = `transform ${ms}ms cubic-bezier(.2,.7,.2,1)`;
    strip.style.transform = `translateY(${to}px)`;
    setTimeout(() => { sel += n; paint(); done(); }, ms + 20);
  });
  const start = async () => {
    if (busy) return;
    busy = true;
    const lever = app.querySelector('#lever')!;
    lever.classList.add('pull');
    app.querySelector('.pickcab')!.classList.add('flash');
    await new Promise((r) => setTimeout(r, reduced() ? 0 : 450));
    act.go(item(sel).id);
  };
  paint();
  app.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) => (b.onclick = async () => { if (busy) return; busy = true; await roll(Number(b.dataset.step), 260); busy = false; }));
  app.querySelector<HTMLButtonElement>('#zufall')!.onclick = async () => { if (busy) return; busy = true; await roll(GAMES.length * 2 + Math.floor(Math.random() * GAMES.length), 1400); busy = false; };
  app.querySelector<HTMLButtonElement>('#start')!.onclick = start;
  const lever = app.querySelector<HTMLElement>('#lever')!;
  lever.onclick = start;
  lever.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void start(); } };
  // Am Handy: nach oben/unten wischen wechselt das Spiel
  let y0: number | null = null;
  const win = app.querySelector<HTMLElement>('#pickwin')!;
  win.addEventListener('touchstart', (e) => { y0 = e.touches[0].clientY; }, { passive: true });
  win.addEventListener('touchend', async (e) => {
    if (y0 === null || busy) return;
    const dy = e.changedTouches[0].clientY - y0;
    y0 = null;
    if (Math.abs(dy) < 25) return;
    busy = true; await roll(dy < 0 ? 1 : -1, 260); busy = false;
  });
  app.querySelector<HTMLButtonElement>('#back')!.onclick = act.back;
  app.querySelector<HTMLButtonElement>('[data-go="shop"]')!.onclick = () => act.go('shop');
}

// ---------------------------------------------------------------- Kneipen-Walze
const BET_KEY = 'kneipe-slots-einsatz';
const LINES_KEY = 'kneipe-slots-linien';
const CELL_ROWS = 3;
/** Mittelpunkte der Linien im 300×300-Fenster (für die leuchtenden Gewinnlinien). */
const linePath = (l: number[]) => l.map((row, r) => `${50 + r * 100},${50 + row * 100}`).join(' ');
const LINE_COLORS = ['#ffd27a', '#ff6b8b', '#3fc6ff', '#7be07b', '#d38cff'];
/**
 * Nummer einer Linie am Rand (col 0 = links, 2 = rechts). Die Zeilen sitzen mittig auf ihrer Reihe,
 * die beiden Diagonalen in den Ecken – sonst lägen sie auf den Zeilen-Nummern und man sähe nur 3.
 */
const lineMark = (l: number[], i: number, col: 0 | 2, active: number) => {
  const diag = l[0] !== l[2];
  const pos = diag ? (l[col] === 0 ? 'top:0' : 'top:auto;bottom:0') : `top:calc(${l[col]} * 33.33% + 16.66% - 9px)`;
  return `<span class="lm ${diag ? 'diag' : ''} ${i < active ? 'on' : ''}" style="${pos};--c:${LINE_COLORS[i]}" title="Linie ${i + 1}">${i + 1}</span>`;
};

interface SpinResult { stops: number[]; grid: SlotSym[][]; win: number; wins: { line: number; sym: SlotSym; pay: number }[]; tickets: number; freeSpin: boolean; freeWon: number; free: number; bet: number; lines: number; risk: number }

export function renderSlots(app: HTMLElement, back: () => void): () => void {
  let bet = Number(localStorage.getItem(BET_KEY)) || 1;
  if (!SLOT_BETS.includes(bet)) bet = 1;
  let lines = Number(localStorage.getItem(LINES_KEY)) || 5;
  if (!SLOT_LINE_COUNTS.includes(lines)) lines = 5;
  let grid: SlotSym[][] = [['bier', 'korken', 'glocke'], ['brezel', 'leber', 'bier'], ['hufeisen', 'joker', 'brezel']];
  let spinning = false;
  let alive = true;
  let free = 0, freeBet = 0, freeLines = 0, risk = 0;
  let last: SpinResult | null = null;
  let riskCard: Card | null = null;
  let msg = 'Viel Glück!';
  let auto = false;
  const timers: number[] = [];
  const face = () => SLOT_FACE[currentAccount()?.slotSkin ?? 'klassik'];

  const total = () => (free ? 0 : bet * lines);
  const reelHtml = (col: SlotSym[], r: number) => `<div class="sreel" data-reel="${r}"><div class="sstrip">${col.map((s) => `<div class="scell ${s}">${face()[s]}</div>`).join('')}</div></div>`;

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    const f = face();
    keepScroll(app, 'slots');
    const showRisk = risk > 0 && !spinning && !free;
    app.innerHTML = `<div class="screen">${WALL}
      <div class="cabinet slotcab skin-${a.slotSkin}">
        <div class="marquee">${bulbs(8)}<b>KNEIPEN-WALZE</b>${bulbs(8)}</div>
        ${free ? `<div class="freebanner">🎟️ FREIRUNDEN: <b>${free}</b> · ${freeLines} ${freeLines === 1 ? 'Linie' : 'Linien'} × ${freeBet}</div>` : ''}
        <div class="cabbody">
          <div class="slotwin">
            <div class="linemarks left">${SLOT_LINES.map((l, i) => lineMark(l, i, 0, free ? freeLines : lines)).join('')}</div>
            <div class="sreels" id="sreels">${grid.map(reelHtml).join('')}
              <svg class="slines" viewBox="0 0 300 300" preserveAspectRatio="none" aria-hidden="true" id="slines">${!spinning && !last?.wins.length ? SLOT_LINES.slice(0, free ? freeLines : lines).map((l, i) => `<polyline class="pv" points="${linePath(l)}" style="stroke:${LINE_COLORS[i]}"/>`).join('') : ''}${!spinning && last ? last.wins.map((w) => `<polyline points="${linePath(SLOT_LINES[w.line])}" style="stroke:${LINE_COLORS[w.line]}"/>`).join('') : ''}</svg></div>
            <div class="linemarks right">${SLOT_LINES.map((l, i) => lineMark(l, i, 2, free ? freeLines : lines)).join('')}</div>
          </div>
          <div class="lever" id="lever" role="button" tabindex="0" aria-label="Hebel ziehen: drehen"><span class="leverstick"></span><span class="leverknob"></span></div>
        </div>
        <div class="slotmsg" id="slotmsg" aria-live="polite">${esc(msg)}</div>
        <div class="lcdrow">
          <div class="lcd"><small>Guthaben</small><b>${a.korken.toLocaleString('de-DE')}</b></div>
          <div class="lcd"><small>Einsatz</small><b>${free ? 'frei' : total()}</b></div>
          <div class="lcd win"><small>Gewinn</small><b id="lcdwin">${last && !spinning ? last.win : 0}</b></div>
        </div>
        ${showRisk ? `<div class="riskbox">
            <div class="riskcard">${riskCard ? cardHtml(riskCard) : '<span class="pcard back big">🂠</span>'}</div>
            <div class="riskinfo"><b>Risikoleiter: ${risk} → ${risk * 2}?</b><small>Rot oder Schwarz – richtig verdoppelt, falsch ist der Gewinn weg.${risk > SLOT_RISK_MAX ? ' (Zu hoch – nur noch einsacken.)' : ''}</small>
              <div class="row">${risk <= SLOT_RISK_MAX ? '<button class="btn small riskred" type="button" data-risk="rot">🟥 Rot</button><button class="btn small riskblack" type="button" data-risk="schwarz">⬛ Schwarz</button>' : ''}<button class="btn small primary" type="button" id="collect">💰 Einsacken</button></div></div></div>` : ''}
        <div class="cabctl ${free ? 'locked' : ''}">
          <div><label class="field">Linien</label><div class="seg">${SLOT_LINE_COUNTS.map((n) => `<button type="button" class="${n === lines ? 'on' : ''}" data-lines="${n}" ${free ? 'disabled' : ''}>${n}</button>`).join('')}</div></div>
          <div><label class="field">Einsatz pro Linie</label><div class="seg">${SLOT_BETS.map((b) => `<button type="button" class="${b === bet ? 'on' : ''}" data-bet="${b}" ${free ? 'disabled' : ''}>${kk(b)}</button>`).join('')}</div></div>
        </div>
        <div class="cabbtns"><button class="btn small ${auto ? 'primary' : 'ghost'}" type="button" id="auto" title="Automatisch weiterdrehen">🔁 Auto${auto ? ' an' : ''}</button>
          <button class="btn primary big startbtn" id="spin" type="button" ${spinning ? 'disabled' : ''}>${free ? `🎟️ Freidrehen (${free})` : `🎰 DREHEN · ${total()}`}</button></div>
        <div class="coinslot" aria-hidden="true"><span></span></div>
      </div>
      <div class="card stack"><h3>Gewinnplan <small class="muted">(mal Einsatz pro Linie)</small></h3>
        <ul class="paytable">${(['joker', 'leber', 'glocke', 'hufeisen', 'korken', 'brezel', 'bier'] as const).map((s) => `<li><span>${f[s]}${f[s]}${f[s]}</span><b>${SLOT_PAY[s]}×</b></li>`).join('')}
          <li><span>${f.joker} Joker</span><b>ersetzt alles</b></li>
          <li><span>${f.ticket}${f.ticket}${f.ticket} irgendwo</span><b>${SLOT_FREE} Freirunden</b></li></ul>
        <ul class="notes"><li>1 Linie = Mitte, 3 Linien = alle Zeilen, 5 Linien = dazu beide Diagonalen.</li>
          <li><b>Risikoleiter:</b> Nach einem Gewinn kannst du ihn auf Rot oder Schwarz setzen (50:50) – oder einsacken.</li></ul>
        <p class="muted small-note" style="margin:0">${LIMIT_NOTE} Weitere Walzen-Designs gibt es im Korken-Shop.</p>
        <button class="btn ghost" id="back" type="button">← Zum Automaten</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { stop(); back(); };
    app.querySelectorAll<HTMLButtonElement>('[data-bet]').forEach((b) => (b.onclick = () => { if (spinning) return; bet = Number(b.dataset.bet); localStorage.setItem(BET_KEY, String(bet)); draw(); }));
    app.querySelectorAll<HTMLButtonElement>('[data-lines]').forEach((b) => (b.onclick = () => { if (spinning) return; lines = Number(b.dataset.lines); localStorage.setItem(LINES_KEY, String(lines)); draw(); }));
    app.querySelector<HTMLButtonElement>('#spin')!.onclick = () => void spin();
    const lever = app.querySelector<HTMLElement>('#lever')!;
    lever.onclick = () => void spin();
    lever.onkeydown = (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); void spin(); } };
    app.querySelector<HTMLButtonElement>('#auto')!.onclick = () => { auto = !auto; risk = auto ? 0 : risk; draw(); if (auto && !spinning) void spin(); };
    app.querySelectorAll<HTMLButtonElement>('[data-risk]').forEach((b) => (b.onclick = () => void gamble(b.dataset.risk!)));
    app.querySelector<HTMLButtonElement>('#collect')?.addEventListener('click', async () => {
      try { await api('/api/slots/collect', {}); } catch { /* egal */ }
      msg = `💰 ${fmtKorken(risk)} eingesackt.`;
      risk = 0; riskCard = null; draw();
    });
  };

  /** Walzen ablaufen lassen: jede Walze läuft eine Weile durch und bleibt nacheinander stehen. */
  const animate = (to: SlotSym[][]) => new Promise<void>((done) => {
    const els = [...app.querySelectorAll<HTMLElement>('.sreel .sstrip')];
    if (!els.length || reduced()) return done();
    const f = face();
    const filler = SLOT_SYMS.filter((s) => s !== 'ticket');
    els.forEach((strip, r) => {
      const n = 14 + r * 6;
      const cells = [...grid[r], ...Array.from({ length: n }, () => filler[Math.floor(Math.random() * filler.length)]), ...to[r]];
      strip.innerHTML = cells.map((s) => `<div class="scell ${s}">${f[s]}</div>`).join('');
      const h = strip.firstElementChild!.getBoundingClientRect().height;
      strip.style.transition = 'none';
      strip.style.transform = 'translateY(0)';
      strip.parentElement!.classList.add('spinning');
      void strip.offsetHeight;
      const ms = 700 + r * 380;
      strip.style.transition = `transform ${ms}ms cubic-bezier(.15,.6,.25,1.04)`;
      strip.style.transform = `translateY(${-(cells.length - CELL_ROWS) * h}px)`;
      timers.push(window.setTimeout(() => { strip.parentElement!.classList.remove('spinning'); strip.parentElement!.classList.add('stop'); if (r === els.length - 1) done(); }, ms + 30));
    });
  });

  async function spin() {
    if (spinning || !alive) return;
    if (risk && !free) { try { await api('/api/slots/collect', {}); } catch { /* egal */ } risk = 0; riskCard = null; }
    spinning = true;
    last = null;
    msg = free ? '🎟️ Freirunde …' : 'Läuft …';
    draw();
    app.querySelector('#lever')?.classList.add('pull');
    let r: SpinResult;
    try {
      r = await korkenCall<SpinResult>('/api/slots/spin', { bet, lines });
    } catch (e) {
      spinning = false; auto = false; msg = 'Nichts passiert.';
      draw();
      return toast((e as Error).message, 'error');
    }
    await animate(r.grid);
    if (!alive) return;
    grid = r.grid;
    last = r;
    free = r.free; freeBet = r.bet; freeLines = r.lines; risk = r.free ? 0 : r.risk; riskCard = null;
    spinning = false;
    const big = r.win >= r.bet * 50;
    msg = r.freeWon ? `🎟️🎟️🎟️ ${SLOT_FREE} FREIRUNDEN!${r.win ? ` Und +${r.win}` : ''}`
      : r.win ? `${big ? '💥 JACKPOT! ' : ''}+${fmtKorken(r.win)} (${r.wins.length} ${r.wins.length === 1 ? 'Linie' : 'Linien'})`
      : free ? `Noch ${free} Freirunden` : 'Leider nichts. Nochmal?';
    draw();
    app.querySelector('.slotcab')?.classList.toggle('win', r.win > 0 || r.freeWon > 0);
    if (big) toast(`💥 JACKPOT! +${fmtKorken(r.win)}`, 'big');
    paintKorken();
    if ((free || auto) && alive) {
      // Freirunden laufen von selbst; Auto stoppt bei großem Gewinn oder Freirunden-Ende
      if (auto && (big || r.freeWon)) auto = false;
      timers.push(window.setTimeout(() => {
        // Auto nicht ungesehen im Hintergrund weiterlaufen lassen
        if (auto && !free && document.hidden) { auto = false; if (alive) draw(); return; }
        if (alive && (free || auto)) void spin();
      }, r.win ? 1500 : 700));
    }
  }

  async function gamble(choice: string) {
    if (spinning) return;
    spinning = true;
    try {
      const r = await korkenCall<{ card: Card; won: boolean; risk: number }>('/api/slots/risiko', { choice });
      riskCard = r.card;
      risk = r.risk;
      msg = r.won ? `✅ Richtig! Jetzt ${fmtKorken(r.risk)}.` : '❌ Daneben – der Gewinn ist weg.';
      spinning = false;
      if (!r.won) { last = null; draw(); const box = app.querySelector('.slotcab'); box?.classList.add('lose'); return; }
      draw();
    } catch (e) { spinning = false; toast((e as Error).message, 'error'); draw(); }
  }

  const stop = () => { alive = false; auto = false; timers.forEach((t) => { clearInterval(t); clearTimeout(t); }); };
  draw();
  api<{ free: number; freeBet: number; freeLines: number; risk: number }>('/api/slots').then((s) => {
    if (!alive) return;
    free = s.free; freeBet = s.freeBet; freeLines = s.freeLines; risk = s.risk;
    if (free) msg = `🎟️ Du hast noch ${free} Freirunden!`;
    draw();
  }).catch(() => {});
  return stop;
}

// ---------------------------------------------------------------- Blackjack
const BJ_KEY = 'kneipe-bj-einsatz';
const RANK = (r: number) => (r === 1 ? 'A' : r === 11 ? 'B' : r === 12 ? 'D' : r === 13 ? 'K' : String(r));
/** Spielkarte mit Ecken und großem Zeichen in der Mitte. */
function cardHtml(c: Card | null, cls = '') {
  if (!c) return `<span class="pcard back ${cls}" aria-label="verdeckte Karte"></span>`;
  const red = c.s === '♥' || c.s === '♦';
  return `<span class="pcard ${red ? 'red' : ''} ${cls}" aria-label="${esc(cardLabel(c))}"><i class="tl">${RANK(c.r)}<br>${c.s}</i><b>${c.r > 10 ? RANK(c.r) : c.s}</b><i class="br">${RANK(c.r)}<br>${c.s}</i></span>`;
}

export function renderBlackjack(app: HTMLElement, back: () => void): () => void {
  let bet = Number(localStorage.getItem(BJ_KEY)) || 10;
  if (!BJ_BETS.includes(bet)) bet = 10;
  let hand: BlackjackView | null = null;
  let busy = false;
  let alive = true;
  // Schon gezeigte Karten (nur neue fliegen herein)
  let shownP = 0, shownD = 0;

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    const h = hand;
    const pv = h ? handValue(h.player) : null;
    const dv = h ? handValue(h.dealer) : null;
    keepScroll(app, 'blackjack');
    const cards = (cs: Card[], shown: number) => cs.map((c, i) => cardHtml(c, i >= shown ? 'deal' : '')).join('');
    const res = h?.done ? (h.payout! > h.bet ? 'win' : h.payout === h.bet ? 'push' : 'lose') : '';
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🃏 Blackjack</h2>${korkenPill(a)}</div>
        <div class="felt bjtable">
          <div class="arc">BLACKJACK 3:2 · BANK ZIEHT BIS 16</div>
          <div class="bjrow dealer"><small>Bank${h ? ` · <b>${h.done ? dv!.total : handValue(h.dealer).total}</b>` : ''}</small><div class="cards">${h ? cards(h.dealer, shownD) + (h.done ? '' : cardHtml(null, shownD === 0 ? 'deal' : '')) : '<span class="pcard ghost"></span><span class="pcard ghost"></span>'}</div></div>
          <div class="bjmid">${h?.done ? `<div class="bjres ${res}">${esc(h.result ?? '')}${h.payout ? ` · +${fmtKorken(h.payout)}` : ''}</div>` : h ? `<div class="chipstack" title="Einsatz">${kk(h.bet)}</div>` : '<div class="bjhint">Einsatz wählen und geben lassen</div>'}</div>
          <div class="bjrow player"><small>Du${h ? ` · <b>${pv!.total}</b>${pv!.soft && pv!.total < 21 ? ' (weich)' : ''}` : ''}</small><div class="cards">${h ? cards(h.player, shownP) : '<span class="pcard ghost"></span><span class="pcard ghost"></span>'}</div></div>
        </div>
        ${h && !h.done ? `<div class="bjact"><button class="btn primary" data-bj="hit" type="button">➕ Karte</button><button class="btn" data-bj="stand" type="button">✋ Bleiben</button>
            ${h.canDouble ? `<button class="btn" data-bj="double" type="button">✖️2 Verdoppeln</button>` : ''}</div>`
          : `<label class="field">Einsatz</label><div class="seg chips">${BJ_BETS.map((b) => `<button type="button" class="${b === bet ? 'on' : ''}" data-bet="${b}">${kk(b)}</button>`).join('')}</div>
            <button class="btn primary big" id="deal" type="button">🃏 ${h ? 'Neue Hand' : 'Geben'} · ${fmtKorken(bet)}</button>`}
      </div>
      <div class="card stack"><h3>Regeln</h3>
        <ul class="notes"><li>Komm näher an 21 als die Bank, ohne drüber zu gehen. Bube, Dame, König zählen 10, das Ass 1 oder 11.</li>
          <li>Die Bank zieht bis 16 und bleibt ab 17. Gewinn zahlt 1:1, <b>Blackjack</b> (Ass + 10er mit den ersten zwei Karten) 3:2.</li>
          <li><b>Verdoppeln</b>: doppelter Einsatz, genau eine Karte mehr.</li></ul>
        <p class="muted small-note" style="margin:0">${LIMIT_NOTE}</p>
        <button class="btn ghost" id="back" type="button">← Zum Automaten</button></div></div>`;
    if (h) { shownP = h.player.length; shownD = h.dealer.length + (h.done ? 0 : 1); }
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { stop(); back(); };
    app.querySelectorAll<HTMLButtonElement>('[data-bet]').forEach((b) => (b.onclick = () => { bet = Number(b.dataset.bet); localStorage.setItem(BJ_KEY, String(bet)); draw(); }));
    app.querySelector<HTMLButtonElement>('#deal')?.addEventListener('click', () => { shownP = 0; shownD = 0; void go('/api/blackjack/deal', { bet }); });
    app.querySelectorAll<HTMLButtonElement>('[data-bj]').forEach((b) => (b.onclick = () => void go(`/api/blackjack/${b.dataset.bj}`)));
  };

  async function go(url: string, body: object = {}) {
    if (busy) return;
    busy = true;
    try {
      const r = await korkenCall<{ hand: BlackjackView }>(url, body);
      // Die verdeckte Karte der Bank wird aufgedeckt, nicht neu ausgeteilt
      if (r.hand.done && hand && !hand.done) shownD = Math.min(shownD, hand.dealer.length);
      hand = r.hand;
      if (hand.done && hand.payout && hand.payout > hand.bet) toast(`🃏 +${fmtKorken(hand.payout)}`, 'big');
    } catch (e) { toast((e as Error).message, 'error'); }
    busy = false;
    draw();
  }

  const stop = () => { alive = false; };
  draw();
  api<{ hand: BlackjackView | null }>('/api/blackjack').then((r) => { if (alive && r.hand && !r.hand.done) { hand = r.hand; draw(); } }).catch(() => {});
  return stop;
}

// ---------------------------------------------------------------- Roulette
interface RouChip { k: RouKind; n?: number; amount: number }
const CHIP_KEY = 'kneipe-roulette-chip';
const colorOf = (x: number) => (x === 0 ? 'gruen' : ROU_RED.has(x) ? 'rot' : 'schwarz');
const FIELD_NAME: Partial<Record<RouKind, string>> = { rot: 'Rot', schwarz: 'Schwarz', gerade: 'Gerade', ungerade: 'Ungerade', tief: '1–18', hoch: '19–36' };

export function renderRoulette(app: HTMLElement, back: () => void): () => void {
  let chip = Number(localStorage.getItem(CHIP_KEY)) || 5;
  if (!ROU_CHIPS.includes(chip)) chip = 5;
  let bets = new Map<string, RouChip>();
  let history: RouChip[] = [];
  let lastBets: RouChip[] = [];
  let lastNums: number[] = [];
  let result: { number: number; win: number; total: number } | null = null;
  let spinning = false;
  let alive = true;
  let wheelAngle = 0;
  let raf = 0;

  const sum = () => [...bets.values()].reduce((s, b) => s + b.amount, 0);
  const place = (k: RouKind, n?: number) => {
    if (spinning) return;
    if (sum() + chip > ROU_MAX) return toast(`Höchstens ${fmtKorken(ROU_MAX)} pro Dreh.`, 'error');
    if (result) { result = null; }
    const key = rouKey({ k, n });
    const b = bets.get(key) ?? { k, n, amount: 0 };
    b.amount += chip;
    bets.set(key, b);
    history.push({ k, n, amount: chip });
    paintTable();
  };
  const chipOn = (k: RouKind, n?: number) => { const b = bets.get(rouKey({ k, n })); return b ? `<span class="rchip">${b.amount}</span>` : ''; };
  const hit = (k: RouKind, n?: number) => (result && rouPay({ k, n }, result.number) ? 'hit' : '');

  const tableHtml = () => {
    const cells: string[] = [];
    cells.push(`<button type="button" class="rf zero gruen ${hit('zahl', 0)}" data-k="zahl" data-n="0" style="grid-column:2/5;grid-row:1">0${chipOn('zahl', 0)}</button>`);
    for (let r = 1; r <= 12; r++) for (let c = 1; c <= 3; c++) {
      const x = (r - 1) * 3 + c;
      cells.push(`<button type="button" class="rf num ${colorOf(x)} ${hit('zahl', x)}" data-k="zahl" data-n="${x}" style="grid-column:${c + 1};grid-row:${r + 1}">${x}${chipOn('zahl', x)}</button>`);
    }
    for (let d = 1; d <= 3; d++) cells.push(`<button type="button" class="rf out dz ${hit('dutzend', d)}" data-k="dutzend" data-n="${d}" style="grid-column:1;grid-row:${(d - 1) * 4 + 2}/span 4"><span>${d === 1 ? '1–12' : d === 2 ? '13–24' : '25–36'}</span>${chipOn('dutzend', d)}</button>`);
    (['tief', 'gerade', 'rot', 'schwarz', 'ungerade', 'hoch'] as RouKind[]).forEach((k, i) => cells.push(`<button type="button" class="rf out ev ${k} ${hit(k)}" data-k="${k}" style="grid-column:5;grid-row:${i * 2 + 2}/span 2"><span>${k === 'rot' ? '◆' : k === 'schwarz' ? '◆' : FIELD_NAME[k]}</span>${chipOn(k)}</button>`));
    for (let c = 1; c <= 3; c++) cells.push(`<button type="button" class="rf out col ${hit('kolonne', c)}" data-k="kolonne" data-n="${c}" style="grid-column:${c + 1};grid-row:14">2:1${chipOn('kolonne', c)}</button>`);
    return cells.join('');
  };
  const paintTable = () => {
    const t = app.querySelector<HTMLElement>('#rtable');
    if (t) t.innerHTML = tableHtml();
    const s = app.querySelector('#rsum');
    if (s) s.textContent = String(sum());
    const sp = app.querySelector<HTMLButtonElement>('#rspin');
    if (sp) { sp.disabled = spinning || !sum(); sp.textContent = spinning ? 'Die Kugel rollt …' : `🎡 Drehen · ${sum()}`; }
  };

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'roulette');
    app.innerHTML = `<div class="screen wide">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🎡 Roulette</h2>${korkenPill(a)}</div>
        <div class="rlayout">
          <div class="rwheelbox">
            <canvas id="rwheel" class="rwheel" width="300" height="300" aria-label="Roulette-Kessel"></canvas>
            <div class="rresult ${result ? colorOf(result.number) : ''}" id="rresult" aria-live="polite">${result ? `<b>${result.number}</b><small>${result.win ? `+${fmtKorken(result.win)}` : 'nichts'}</small>` : '<small>Setz deine Chips</small>'}</div>
            <div class="rlast">${lastNums.map((x) => `<span class="${colorOf(x)}">${x}</span>`).join('')}</div>
          </div>
          <div class="rside">
            <div class="rtable" id="rtable">${tableHtml()}</div>
          </div>
        </div>
        <label class="field">Chip</label>
        <div class="seg chips">${ROU_CHIPS.map((c) => `<button type="button" class="${c === chip ? 'on' : ''}" data-chip="${c}">${kk(c)}</button>`).join('')}</div>
        <div class="row rbtns"><button class="btn small ghost" type="button" id="rundo">↶ Zurück</button><button class="btn small ghost" type="button" id="rclear">✕ Leeren</button>
          <button class="btn small ghost" type="button" id="ragain" ${lastBets.length ? '' : 'disabled'}>🔁 Wie eben</button><button class="btn small ghost" type="button" id="rdouble">×2</button></div>
        <p class="muted small-note" style="margin:0">Auf dem Tisch: <b id="rsum">${sum()}</b> von höchstens ${ROU_MAX} Korken.</p>
        <button class="btn primary big" id="rspin" type="button" ${spinning || !sum() ? 'disabled' : ''}>🎡 Drehen · ${sum()}</button>
      </div>
      <div class="card stack"><h3>Auszahlung</h3>
        <ul class="paytable"><li><span>Zahl (0–36)</span><b>35:1</b></li><li><span>Dutzend · Kolonne</span><b>2:1</b></li>
          <li><span>Rot/Schwarz · Gerade/Ungerade · 1–18/19–36</span><b>1:1</b></li></ul>
        <p class="muted small-note" style="margin:0">Bei der Null verlieren alle einfachen Chancen. ${LIMIT_NOTE}</p>
        <button class="btn ghost" id="back" type="button">← Zum Automaten</button></div></div>`;
    paintWheel(null);
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { stop(); back(); };
    app.querySelector<HTMLElement>('#rtable')!.onclick = (e) => {
      const b = (e.target as HTMLElement).closest<HTMLElement>('[data-k]');
      if (b) place(b.dataset.k as RouKind, b.dataset.n === undefined ? undefined : Number(b.dataset.n));
    };
    app.querySelectorAll<HTMLButtonElement>('[data-chip]').forEach((b) => (b.onclick = () => { chip = Number(b.dataset.chip); localStorage.setItem(CHIP_KEY, String(chip)); app.querySelectorAll('[data-chip]').forEach((x) => x.classList.toggle('on', x === b)); }));
    app.querySelector<HTMLButtonElement>('#rundo')!.onclick = () => {
      if (spinning) return;
      const l = history.pop();
      if (!l) return;
      const key = rouKey(l);
      const b = bets.get(key)!;
      b.amount -= l.amount;
      if (b.amount <= 0) bets.delete(key);
      paintTable();
    };
    app.querySelector<HTMLButtonElement>('#rclear')!.onclick = () => { if (spinning) return; bets.clear(); history = []; paintTable(); };
    app.querySelector<HTMLButtonElement>('#ragain')!.onclick = () => {
      if (spinning || !lastBets.length) return;
      const t = lastBets.reduce((s, b) => s + b.amount, 0);
      if (t > ROU_MAX) return;
      bets = new Map(lastBets.map((b) => [rouKey(b), { ...b }]));
      history = lastBets.map((b) => ({ ...b }));
      result = null;
      paintTable();
    };
    app.querySelector<HTMLButtonElement>('#rdouble')!.onclick = () => {
      if (spinning || !sum()) return;
      if (sum() * 2 > ROU_MAX) return toast(`Höchstens ${fmtKorken(ROU_MAX)} pro Dreh.`, 'error');
      for (const b of bets.values()) { history.push({ ...b }); b.amount *= 2; }
      paintTable();
    };
    app.querySelector<HTMLButtonElement>('#rspin')!.onclick = () => void spin();
  };

  /** Kessel zeichnen; ball = Winkel der Kugel (null = keine). */
  function paintWheel(ball: number | null) {
    const cv = app.querySelector<HTMLCanvasElement>('#rwheel');
    const g = cv?.getContext('2d');
    if (!cv || !g) return;
    const S = 300, c = S / 2, R = 140, n = ROU_WHEEL.length, step = (Math.PI * 2) / n;
    g.clearRect(0, 0, S, S);
    // Holzrand
    g.fillStyle = '#5a3414'; g.beginPath(); g.arc(c, c, R + 8, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#2a1508'; g.beginPath(); g.arc(c, c, R, 0, Math.PI * 2); g.fill();
    g.save();
    g.translate(c, c);
    g.rotate(wheelAngle);
    for (let i = 0; i < n; i++) {
      const x = ROU_WHEEL[i];
      g.fillStyle = x === 0 ? '#0f8a3c' : ROU_RED.has(x) ? '#c4161c' : '#16110d';
      g.beginPath(); g.moveTo(0, 0); g.arc(0, 0, R - 4, i * step - step / 2 - Math.PI / 2, i * step + step / 2 - Math.PI / 2); g.closePath(); g.fill();
      g.strokeStyle = '#d8b46a'; g.lineWidth = 1; g.stroke();
      g.save();
      g.rotate(i * step);
      g.fillStyle = '#fff'; g.font = 'bold 12px system-ui, sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.fillText(String(x), 0, -(R - 18));
      g.restore();
    }
    // Innenkegel
    g.fillStyle = '#6b3d16'; g.beginPath(); g.arc(0, 0, R - 34, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#c9a25a'; g.beginPath(); g.arc(0, 0, 22, 0, Math.PI * 2); g.fill();
    g.strokeStyle = '#e9cf8f'; g.lineWidth = 4;
    for (let k = 0; k < 4; k++) { g.beginPath(); g.moveTo(0, 0); g.lineTo(Math.cos(k * Math.PI / 2) * 40, Math.sin(k * Math.PI / 2) * 40); g.stroke(); }
    g.restore();
    if (ball !== null) {
      const br = R - 30;
      g.fillStyle = '#fff'; g.shadowColor = 'rgba(0,0,0,.6)'; g.shadowBlur = 4;
      g.beginPath(); g.arc(c + Math.sin(ball) * br, c - Math.cos(ball) * br, 6, 0, Math.PI * 2); g.fill();
      g.shadowBlur = 0;
    }
  }

  async function spin() {
    if (spinning || !sum()) return;
    spinning = true;
    paintTable();
    const placed = [...bets.values()].map((b) => ({ ...b }));
    let r: { number: number; win: number; total: number; last: number[] };
    try {
      r = await korkenCall('/api/roulette/spin', { bets: placed });
    } catch (e) { spinning = false; paintTable(); return toast((e as Error).message, 'error'); }
    lastBets = placed;
    // Kessel dreht rechts herum, die Kugel links herum und fällt am Ende ins Fach der Zahl
    const n = ROU_WHEEL.length, step = (Math.PI * 2) / n;
    const idx = ROU_WHEEL.indexOf(r.number);
    const dur = reduced() ? 0 : 4200;
    const w0 = wheelAngle, w1 = w0 + Math.PI * 2 * 1.5;
    const endBall = w1 + idx * step; // Fach-Mitte (relativ zur Drehung des Kessels)
    const b0 = endBall + Math.PI * 2 * 4;
    const t0 = performance.now();
    await new Promise<void>((done) => {
      const frame = (now: number) => {
        if (!alive) return done();
        const t = dur ? Math.min(1, (now - t0) / dur) : 1;
        const e = 1 - Math.pow(1 - t, 3);
        wheelAngle = w0 + (w1 - w0) * e;
        paintWheel(b0 + (endBall - b0) * e);
        if (t < 1) raf = requestAnimationFrame(frame); else done();
      };
      raf = requestAnimationFrame(frame);
    });
    if (!alive) return;
    wheelAngle %= Math.PI * 2;
    spinning = false;
    result = r;
    lastNums = r.last;
    bets.clear();
    history = [];
    draw();
    paintWheel(wheelAngle + idx * step);
    if (r.win >= r.total * 10) toast(`🎡 ${r.number}! +${fmtKorken(r.win)}`, 'big');
    paintKorken();
  }

  const stop = () => { alive = false; cancelAnimationFrame(raf); };
  draw();
  api<{ last: number[] }>('/api/roulette').then((v) => { if (alive && v.last.length && !lastNums.length) { lastNums = v.last; draw(); } }).catch(() => {});
  return stop;
}

// ---------------------------------------------------------------- Pferderennen
const HORSE_KEY = 'kneipe-pferd';
const HBET_KEY = 'kneipe-pferd-einsatz';
export function renderPferde(app: HTMLElement, back: () => void): () => void {
  let horse = Math.min(HORSES.length - 1, Math.max(0, Number(localStorage.getItem(HORSE_KEY)) || 0));
  let bet = Number(localStorage.getItem(HBET_KEY)) || 10;
  if (!HORSE_BETS.includes(bet)) bet = 10;
  let race: RaceResult | null = null;
  let running = false;
  let alive = true;
  let raf = 0;
  const pct = (i: number) => `${Math.round(horseChance(i) * 1000) / 10} %`;

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'pferde');
    const place = (i: number) => (race && !running ? race.order.indexOf(i) + 1 : 0);
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🏇 Pferderennen</h2>${korkenPill(a)}</div>
        <div class="track" id="track">${HORSES.map((h, i) => `<div class="lane ${i === horse ? 'mine' : ''}">
          <span class="lnum" style="background:${h.color}">${i + 1}</span>
          <span class="runner" data-h="${i}" style="--c:${h.color}"><span class="hemo">🏇</span></span>
          ${place(i) ? `<span class="hplace p${place(i)}">${place(i)}.</span>` : ''}</div>`).join('')}<span class="finish"></span></div>
        <p class="rres" id="hres" aria-live="polite">${race && !running ? (race.win ? `🎉 ${esc(HORSES[race.horse].name)} gewinnt! <b>+${fmtKorken(race.win)}</b>` : `${esc(HORSES[race.order[0]].name)} gewinnt. Dein Pferd wurde ${race.order.indexOf(race.horse) + 1}.`) : running ? 'Und los geht’s …' : 'Wähl ein Pferd und setz Korken.'}</p>
        <div class="hpick">${HORSES.map((h, i) => `<button type="button" class="hbtn ${i === horse ? 'on' : ''}" data-horse="${i}" ${running ? 'disabled' : ''}>
          <span class="lnum" style="background:${h.color}">${i + 1}</span><b>${esc(h.name)}</b><small>Quote ${h.quote.toLocaleString('de-DE')} · ${pct(i)}</small></button>`).join('')}</div>
        <label class="field">Einsatz</label>
        <div class="seg chips">${HORSE_BETS.map((c) => `<button type="button" class="${c === bet ? 'on' : ''}" data-hbet="${c}" ${running ? 'disabled' : ''}>${kk(c)}</button>`).join('')}</div>
        <button class="btn primary big" id="hgo" type="button" ${running ? 'disabled' : ''}>🏁 ${esc(HORSES[horse].name)} · ${bet} Korken → ${fmtKorken(Math.floor(bet * HORSES[horse].quote))}</button>
      </div>
      <div class="card stack"><p class="muted small-note" style="margin:0">Gewinnt dein Pferd, bekommst du Einsatz × Quote. Favoriten gewinnen öfter, Außenseiter zahlen mehr. ${LIMIT_NOTE}</p>
        <button class="btn ghost" id="back" type="button">← Zum Automaten</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { alive = false; cancelAnimationFrame(raf); back(); };
    app.querySelectorAll<HTMLButtonElement>('[data-horse]').forEach((b) => (b.onclick = () => { horse = Number(b.dataset.horse); localStorage.setItem(HORSE_KEY, String(horse)); race = null; draw(); }));
    app.querySelectorAll<HTMLButtonElement>('[data-hbet]').forEach((b) => (b.onclick = () => { bet = Number(b.dataset.hbet); localStorage.setItem(HBET_KEY, String(bet)); draw(); }));
    app.querySelector<HTMLButtonElement>('#hgo')!.onclick = go;
    if (race && !running) place0();
  };
  /** Nach dem Rennen: alle Pferde im Ziel. */
  const place0 = () => app.querySelectorAll<HTMLElement>('.runner').forEach((r) => (r.style.left = 'calc(100% - 40px)'));

  const go = async () => {
    if (running) return;
    running = true;
    race = null;
    draw();
    let r: RaceResult;
    try {
      const x = await api<RaceResult & { me: AccountView }>('/api/pferde/race', { horse, bet });
      holdKorken(x.korken - x.win); // Gewinn erst im Ziel zeigen
      patchAccount(x.me);
      r = x;
    }
    catch (e) { running = false; toast((e as Error).message, 'error'); return draw(); }
    if (!alive) return;
    const speed = reduced() ? 8 : 1;
    const phase = HORSES.map(() => Math.random() * 6);
    const t0 = performance.now();
    const runners = [...app.querySelectorAll<HTMLElement>('.runner')];
    const end = Math.max(...r.times);
    const frame = (now: number) => {
      if (!alive) return;
      const t = (now - t0) * speed;
      runners.forEach((el, i) => {
        const u = Math.min(1, t / r.times[i]);
        const p = Math.min(1, u + 0.06 * Math.sin(Math.PI * u) * Math.sin(t / (380 + i * 55) + phase[i]));
        el.style.left = `calc(${(p * 100).toFixed(2)}% - ${(p * 40).toFixed(1)}px)`;
        el.classList.toggle('gallop', u < 1);
      });
      if (t < end + 300) raf = requestAnimationFrame(frame);
      else { race = r; running = false; holdKorken(null); if (r.win) toast(`🏇 ${HORSES[r.horse].name} gewinnt – +${fmtKorken(r.win)}!`, 'big'); draw(); }
    };
    raf = requestAnimationFrame(frame);
  };
  draw();
  return () => { alive = false; cancelAnimationFrame(raf); holdKorken(null); };
}
