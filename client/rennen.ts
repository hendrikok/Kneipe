// Parkplatz-Rennen: 3 Runden um den Block. Gegen den Wirt (leicht, mittel, schwer – mit Einsatz) oder gegen den
// Geist einer Bestzeit (Freunde, Top 10, eigene). Auf der Erde fährt man Auto (1985: Oldtimer), auf dem Mond Mondauto,
// auf dem Mars Rover, auf dem Meeresgrund Mini-U-Boot. Auf der Erde wirkt das Wetter: Regen = nasse Straße, Schnee = Glatteis,
// Nebel = man sieht nur ein Stück weit.
// Lenken: ◀ ▶ (oder Pfeiltasten), Bremse: 🛑 (oder ↓ / Leertaste). Gas gibt das Auto von selbst.
import {
  CAR_L, CAR_W, MAX_TICKS, PATH, ROAD, RENN_STAKES, RUNDEN, STEPS, TPS, TRACK_H, TRACK_W, WIRT_SKILLS, code, fmtZeit, pack, startState, step, wirtFahrt,
  type Belag, type CarState, type Runs, type WirtSkill,
} from '../shared/rennen';
import { fmtKorken } from '../shared/korken';
import { ortInfo, type Ort } from '../shared/weltraum';
import { api, currentAccount } from './auth';
import { korkenCall, korkenPill } from './shop';
import { WALL, avatarHtml, esc, keepScroll, segmented, toast, wireControls } from './ui';
import { ortJetzt, zeit1985 } from './weltraum';
import type { WetterId } from '../shared/wetter';
import { aktuellesWetter } from './wetter';

const STAKE_KEY = 'kneipe-rennen-einsatz';
const WIRT_NAME: Record<WirtSkill, string> = { leicht: '🐢 Wirt gemütlich', mittel: '🍺 Wirt nach Feierabend', schwer: '🔥 Wirt mit Bleifuß' };
type Pos = { x: number; y: number; h: number };
interface RennenView { best: number | null; liste: { id: string; name: string; avatar: string | null; ticks: number; ort: Ort; belag: Belag; freund: boolean; ich: boolean }[]; wirt: Record<WirtSkill, number>; belag: Belag; belagText: string }
interface Ergebnis { ticks: number; ziel: number; won: boolean; gewinn: number; neu: boolean; best: number | null }

/** Fahrt nachrechnen: Lage für jeden Tick (für den Geist). */
function spur(runs: Runs, belag: Belag): Pos[] {
  const s = startState();
  const out: Pos[] = [];
  let t = 0;
  for (const [c, n] of runs) for (let k = 0; k < n && !s.done; k++) { t++; step(s, c, t, belag); out.push({ x: s.x, y: s.y, h: s.h }); }
  return out;
}

export function renderParkplatz(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let v: RennenView | null = null;
  let stake = RENN_STAKES.includes(Number(localStorage.getItem(STAKE_KEY))) ? Number(localStorage.getItem(STAKE_KEY)) : 0;
  let race: Race | null = null;
  let result: (Ergebnis & { gegner: string; stake: number }) | null = null;
  let lastGegner: { id: string; name: string } | null = null;

  const load = async () => {
    try { v = await api<RennenView>('/api/rennen'); } catch (e) { toast((e as Error).message, 'error'); }
    if (!race) draw();
  };

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'parkplatz');
    const ort = ortInfo(ortJetzt());
    const fz = ort.fahrzeug;
    if (!v) { app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`; return; }
    const res = result ? `<div class="card stack center rergebnis ${result.won ? 'won' : ''}">
        <h2 style="margin:0">${!result.ticks ? '🚧 Nicht angekommen' : result.won ? '🏁 Gewonnen!' : '🏁 Im Ziel'}</h2>
        ${result.ticks ? `<p style="margin:0">Deine Zeit: <b>${fmtZeit(result.ticks)}</b> · ${esc(result.gegner)}: ${fmtZeit(result.ziel)}</p>` : ''}
        ${result.ticks && !result.won ? `<p class="muted" style="margin:0">${fmtZeit(result.ticks - result.ziel).replace(/^0:/, '')} s zu langsam.</p>` : ''}
        ${result.gewinn ? `<p style="margin:0">💰 +${fmtKorken(result.gewinn)}</p>` : result.stake && !result.won ? `<p class="muted" style="margin:0">Der Einsatz (${fmtKorken(result.stake)}) bleibt beim Wirt.</p>` : ''}
        ${result.neu ? '<p style="margin:0">⭐ Neue Bestzeit!</p>' : ''}
        ${lastGegner ? '<button class="btn primary" id="again" type="button">🔁 Nochmal</button>' : ''}</div>` : '';
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🏎️ Parkplatz</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">${RUNDEN} Runden um den Block – ${ort.id === 'erde' ? 'um die Kneipe herum' : ort.id === 'mond' ? 'um die Mondbasis herum' : ort.id === 'mars' ? 'um die Mars-Station herum' : 'um die Unterwasser-Kuppel herum'}. Du fährst ${ort.id === 'mars' ? 'einen' : 'ein'} <b>${esc(ort.id === 'erde' && zeit1985() ? 'Oldtimer von 1985' : fz)}</b>${ort.id === 'erde' ? '' : ` (${ort.icon} ${esc(ort.name)})`}. Gas gibt es von selbst, du lenkst mit ◀ ▶ und bremst mit 🛑 – am PC mit den Pfeiltasten. Neben der Straße wird es langsam.</p>
        ${v.belagText ? `<p class="rbelag" style="margin:0">${esc(v.belagText)}. Der Wirt fährt bei dem Wetter auch langsamer.</p>` : ''}
        <p style="margin:0">⏱ Deine Bestzeit: <b>${v.best ? fmtZeit(v.best) : '–'}</b></p></div>
      ${res}
      <div class="card stack"><h3 style="margin:0">🍺 Gegen den Wirt</h3>
        <div class="setting"><div><b>Einsatz</b><small>Schneller als der Wirt = doppelt zurück.</small></div>${segmented('stake', RENN_STAKES.map((s) => ({ value: String(s), label: s ? String(s) : 'ohne' })), String(stake))}</div>
        ${WIRT_SKILLS.map((s) => `<button class="btn ${s === 'mittel' ? 'primary' : ''}" data-wirt="${s}" type="button" ${stake && a.korken < stake ? 'disabled' : ''}>${WIRT_NAME[s]}<small>Fährt ${fmtZeit(v!.wirt[s])}</small></button>`).join('')}</div>
      <div class="card stack"><h3 style="margin:0">👻 Bestzeiten · gegen den Geist fahren</h3>
        ${v.liste.length ? `<ul class="rliste">${v.liste.map((x, i) => `<li class="${x.ich ? 'ich' : ''}"><span class="rplatz">${i + 1}.</span>${avatarHtml(x.name, x.avatar, 'small')}
          <span class="ri"><b>${esc(x.name)}${x.ich ? ' <small>(du)</small>' : x.freund ? ' <small>👥</small>' : ''}</b><small>${fmtZeit(x.ticks)} · ${ortInfo(x.ort).icon}${x.belag === 'glatt' ? ' 🧊' : x.belag === 'nass' ? ' 💧' : ''}</small></span>
          <button class="btn small" data-geist="${x.id}" data-name="${esc(x.name)}" type="button">👻 Fahren</button></li>`).join('')}</ul>
          <small class="muted">Gegen Geister fährst du um die Ehre – ohne Einsatz.</small>` : '<p class="muted" style="margin:0">Noch keine Bestzeiten. Fahr die erste!</p>'}</div>
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    wireControls(app, (name, val) => { if (name === 'stake') { stake = Number(val); localStorage.setItem(STAKE_KEY, val); draw(); } }, () => {});
    app.querySelectorAll<HTMLButtonElement>('[data-wirt]').forEach((b) => (b.onclick = () => go(b.dataset.wirt!, WIRT_NAME[b.dataset.wirt as WirtSkill], stake)));
    app.querySelectorAll<HTMLButtonElement>('[data-geist]').forEach((b) => (b.onclick = () => go(b.dataset.geist!, `👻 ${b.dataset.name}`, 0)));
    app.querySelector<HTMLButtonElement>('#again')?.addEventListener('click', () => lastGegner && go(lastGegner.id, lastGegner.name, WIRT_SKILLS.includes(lastGegner.id as WirtSkill) ? stake : 0));
  };

  async function go(gegner: string, name: string, einsatz: number) {
    if (race) return;
    if (einsatz && !confirm(`Rennen gegen ${name} um ${einsatz} Korken?`)) return;
    lastGegner = { id: gegner, name };
    try {
      const wirt = WIRT_SKILLS.find((s) => s === gegner);
      const g = wirt ? null : await api<{ runs: Runs; belag?: Belag }>('/api/rennen/geist', { id: gegner });
      const r = await korkenCall<{ id: string; ziel: number; belag: Belag }>('/api/rennen/start', { gegner, stake: wirt ? einsatz : 0 });
      const ghost = wirt ? spur(wirtFahrt(wirt, r.belag), r.belag) : spur(g!.runs, g!.belag ?? 'trocken');
      result = null;
      const ort = ortJetzt();
      race = new Race(app, ort, ort === 'erde' ? aktuellesWetter().id : null, zeit1985(), r.belag, ghost, name, async (codes) => {
        try {
          const e = await korkenCall<Ergebnis>('/api/rennen/ziel', { id: r.id, runs: pack(codes) });
          result = { ...e, gegner: name, stake: wirt ? einsatz : 0 };
        } catch (err) { toast((err as Error).message, 'error'); }
        race?.destroy();
        race = null;
        await load();
      });
    } catch (e) { toast((e as Error).message, 'error'); }
  }

  draw();
  void load();
  return () => { alive = false; race?.destroy(); race = null; };
}

// ---------------------------------------------------------------- Das Rennen selbst
class Race {
  private cv: HTMLCanvasElement;
  private g: CanvasRenderingContext2D;
  private bg: HTMLCanvasElement | null = null;
  private s: CarState = startState();
  private codes: number[] = [];
  private tick = 0;
  private t0 = performance.now() + 3000;
  private acc = 0;
  private last = 0;
  private raf = 0;
  private keys = { left: false, right: false, brake: false };
  private k = 1;
  private dpr = 1;
  private over = false;
  private hud: HTMLElement;
  private ro: ResizeObserver;

  private flash = 0;
  private flocken: { x: number; y: number; v: number }[] = [];
  constructor(private app: HTMLElement, private ort: Ort, private wetter: WetterId | null, private alt: boolean, private belag: Belag, private ghost: Pos[], private gname: string, private done: (codes: number[]) => void) {
    for (let i = 0; i < 70; i++) this.flocken.push({ x: Math.random() * TRACK_W, y: Math.random() * TRACK_H, v: 25 + Math.random() * 40 });
    app.innerHTML = `<div class="screen rennscreen">${WALL}<div class="card stack rcard">
      <div class="rhud" id="rhud"></div>
      <div class="rbahn" id="rbahn"><canvas class="rcanvas"></canvas></div>
      <div class="rctl"><button class="btn big" data-k="left" type="button" aria-label="Links">◀</button><button class="btn big" data-k="brake" type="button" aria-label="Bremse">🛑</button><button class="btn big" data-k="right" type="button" aria-label="Rechts">▶</button></div>
      <button class="btn ghost small" id="rquit" type="button">Aufgeben</button></div></div>`;
    this.cv = app.querySelector('canvas')!;
    this.g = this.cv.getContext('2d')!;
    this.hud = app.querySelector('#rhud')!;
    app.querySelectorAll<HTMLButtonElement>('[data-k]').forEach((b) => {
      const k = b.dataset.k as keyof Race['keys'];
      const on = (e: Event) => { e.preventDefault(); this.keys[k] = true; b.classList.add('down'); };
      const off = () => { this.keys[k] = false; b.classList.remove('down'); };
      b.addEventListener('pointerdown', on);
      b.addEventListener('pointerup', off); b.addEventListener('pointerleave', off); b.addEventListener('pointercancel', off);
      b.addEventListener('contextmenu', (e) => e.preventDefault());
    });
    app.querySelector<HTMLButtonElement>('#rquit')!.onclick = () => { if (confirm('Aufgeben? Ein Einsatz bleibt beim Wirt.')) this.finish(); };
    document.addEventListener('keydown', this.onKey);
    document.addEventListener('keyup', this.onKey);
    this.ro = new ResizeObserver(() => this.resize());
    this.ro.observe(app.querySelector('#rbahn')!);
    this.resize();
    this.last = performance.now();
    this.raf = requestAnimationFrame(this.loop);
  }
  destroy() { cancelAnimationFrame(this.raf); this.ro.disconnect(); document.removeEventListener('keydown', this.onKey); document.removeEventListener('keyup', this.onKey); }

  private onKey = (e: KeyboardEvent) => {
    const down = e.type === 'keydown';
    const map: Record<string, keyof Race['keys']> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowDown: 'brake', ' ': 'brake', a: 'left', d: 'right', s: 'brake' };
    const k = map[e.key];
    if (!k) return;
    e.preventDefault();
    this.keys[k] = down;
  };

  private resize() {
    const host = this.cv.parentElement!;
    const w = Math.min(host.clientWidth, 520);
    const h = Math.min((w * TRACK_H) / TRACK_W, window.innerHeight * 0.62);
    const cw = (h * TRACK_W) / TRACK_H;
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.cv.style.width = `${cw}px`; this.cv.style.height = `${h}px`;
    this.cv.width = Math.round(cw * this.dpr); this.cv.height = Math.round(h * this.dpr);
    this.k = this.cv.width / TRACK_W;
    this.bg = null;
  }

  private loop = (now: number) => {
    if (this.over) return;
    const dt = Math.min(0.25, (now - this.last) / 1000);
    this.last = now;
    if (now >= this.t0) {
      this.acc += dt;
      while (this.acc >= 1 / TPS && !this.over) {
        this.acc -= 1 / TPS;
        const c = code(this.keys.left === this.keys.right ? 0 : this.keys.left ? -1 : 1, this.keys.brake);
        this.codes.push(c);
        this.tick++;
        step(this.s, c, this.tick, this.belag);
        if (this.s.done || this.tick >= MAX_TICKS) { this.finish(); return; }
      }
    }
    this.draw(now);
    this.raf = requestAnimationFrame(this.loop);
  };
  private finish() {
    if (this.over) return;
    this.over = true;
    this.draw(performance.now());
    this.done(this.codes);
  }

  // ---------------------------------------------------------------- Zeichnen
  private paintBg() {
    const c = document.createElement('canvas');
    c.width = this.cv.width; c.height = this.cv.height;
    const g = c.getContext('2d')!;
    g.scale(this.k, this.k);
    const o = this.ort;
    const col = o === 'mond' ? { ground: '#5f6169', spot: 'rgba(30,32,38,.45)', road: '#8d9097', edge: 'rgba(230,235,245,.5)', mid: 'rgba(60,62,70,.5)' }
      : o === 'mars' ? { ground: '#a9482a', spot: 'rgba(80,25,12,.45)', road: '#cf8a5c', edge: 'rgba(255,220,190,.45)', mid: 'rgba(120,50,25,.45)' }
      : o === 'meer' ? { ground: '#1d5f6e', spot: 'rgba(10,40,50,.45)', road: '#d9c48f', edge: 'rgba(255,245,215,.5)', mid: 'rgba(150,120,70,.55)' }
      : this.wetter === 'schnee' ? { ground: '#e9eef2', spot: 'rgba(170,185,200,.5)', road: '#6e737b', edge: '#ffffff', mid: '#f2c230' }
      : { ground: '#3e6d2c', spot: 'rgba(25,60,20,.5)', road: this.belag === 'nass' ? '#34363d' : '#4a4a50', edge: '#e8e8e8', mid: '#f2c230' };
    g.fillStyle = col.ground; g.fillRect(0, 0, TRACK_W, TRACK_H);
    // Bodenflecken: Grasbüschel, Krater oder Steine (fest verteilt)
    let seed = 7;
    const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
    for (let i = 0; i < 70; i++) {
      const x = rnd() * TRACK_W, y = rnd() * TRACK_H, r = o === 'erde' ? 2 + rnd() * 3 : 3 + rnd() * (o === 'mond' ? 12 : 6);
      if (o === 'meer') {
        // Seegras, Muscheln, Korallen
        const k = i % 3;
        if (k === 0) { g.strokeStyle = 'rgba(70,170,90,.7)'; g.lineWidth = 2; g.beginPath(); g.moveTo(x, y); g.quadraticCurveTo(x + 5, y - 8, x, y - 16); g.stroke(); }
        else if (k === 1) { g.fillStyle = 'rgba(255,140,120,.75)'; g.beginPath(); g.arc(x, y, r * 0.8, 0, Math.PI * 2); g.fill(); }
        else { g.fillStyle = 'rgba(245,230,200,.7)'; g.beginPath(); g.ellipse(x, y, 3, 2, rnd() * 3, 0, Math.PI * 2); g.fill(); }
        continue;
      }
      g.fillStyle = col.spot; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
      if (o === 'mond') { g.strokeStyle = 'rgba(200,205,215,.25)'; g.lineWidth = 1; g.beginPath(); g.arc(x - 1, y - 1, r, Math.PI * 0.9, Math.PI * 1.7); g.stroke(); }
    }
    const path = () => { g.beginPath(); PATH.forEach((p, i) => (i ? g.lineTo(p.x, p.y) : g.moveTo(p.x, p.y))); g.closePath(); };
    g.lineJoin = 'round';
    g.strokeStyle = col.edge; g.lineWidth = ROAD + 4; path(); g.stroke();
    g.strokeStyle = col.road; g.lineWidth = ROAD; path(); g.stroke();
    g.setLineDash([10, 12]); g.strokeStyle = col.mid; g.lineWidth = 2; path(); g.stroke(); g.setLineDash([]);
    // Start/Ziel: Schachbrett quer zur Straße
    const p0 = PATH[0], p1 = PATH[1];
    const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
    g.save(); g.translate(p0.x, p0.y); g.rotate(ang);
    for (let i = 0; i < 8; i++) for (let j = 0; j < 2; j++) { g.fillStyle = (i + j) % 2 ? '#111' : '#fff'; g.fillRect(-3 + j * 3, -ROAD / 2 + i * (ROAD / 8), 3, ROAD / 8); }
    g.restore();
    // Haus in der Mitte: Kneipe, Mondbasis oder Mars-Station
    if (o === 'erde') {
      g.fillStyle = '#6b3d1e'; g.fillRect(150, 145, 100, 270);
      g.fillStyle = '#8a5129'; for (let y = 150; y < 410; y += 12) g.fillRect(150, y, 100, 5);
      g.fillStyle = '#2b1a0e'; g.fillRect(196, 145, 8, 270);
      // Parkplätze
      g.strokeStyle = 'rgba(255,255,255,.6)'; g.lineWidth = 1.5;
      for (let i = 0; i < 5; i++) { g.strokeRect(112, 290 + i * 22 - 60, 30, 20); }
      g.fillStyle = '#ffd27a'; g.font = '700 16px "Pixelify Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
      g.save(); g.translate(200, 280); g.rotate(-Math.PI / 2); g.fillText(this.alt ? 'KNEIPE 1985' : 'KNEIPE', 0, 0); g.restore();
      if (this.wetter === 'schnee') { g.fillStyle = 'rgba(255,255,255,.85)'; g.fillRect(150, 145, 100, 10); g.fillRect(150, 405, 100, 10); }
      // Nasse Straße glänzt
      if (this.belag === 'nass') { g.strokeStyle = 'rgba(160,190,230,.18)'; g.lineWidth = ROAD * 0.4; path(); g.stroke(); }
    } else if (o === 'meer') {
      // Glaskuppel mit Kneipe drin, daneben ein Wrack
      const gr = g.createRadialGradient(185, 250, 10, 200, 280, 85);
      gr.addColorStop(0, 'rgba(220,250,255,.55)'); gr.addColorStop(1, 'rgba(120,200,220,.25)');
      g.fillStyle = gr; g.beginPath(); g.arc(200, 280, 80, 0, Math.PI * 2); g.fill();
      g.strokeStyle = 'rgba(230,250,255,.7)'; g.lineWidth = 2; g.stroke();
      g.fillStyle = '#6b3d1e'; g.fillRect(170, 255, 60, 45);
      g.fillStyle = '#ffd27a'; g.fillRect(180, 265, 10, 10); g.fillRect(210, 265, 10, 10);
      g.fillStyle = '#5a3a22'; g.beginPath(); g.moveTo(150, 420); g.lineTo(250, 420); g.lineTo(235, 440); g.lineTo(165, 440); g.closePath(); g.fill();
      g.strokeStyle = '#5a3a22'; g.lineWidth = 3; g.beginPath(); g.moveTo(200, 420); g.lineTo(212, 380); g.stroke();
      g.fillStyle = '#ffd27a'; g.font = '700 12px "Pixelify Sans", sans-serif'; g.textAlign = 'center';
      g.fillText('MEERES-KNEIPE', 200, 375);
    } else {
      const domes = o === 'mond' ? [[200, 230, 46], [200, 345, 38], [165, 290, 20]] : [[200, 210, 34], [190, 300, 42], [215, 385, 30]];
      g.strokeStyle = o === 'mond' ? '#c4c9d4' : '#f1e3d6'; g.lineWidth = 6;
      g.beginPath(); g.moveTo(200, 170); g.lineTo(200, 410); g.stroke();
      for (const [x, y, r] of domes) {
        const gr = g.createRadialGradient(x - r * 0.3, y - r * 0.3, r * 0.1, x, y, r);
        gr.addColorStop(0, o === 'mond' ? '#f4f6fb' : '#fff6ee'); gr.addColorStop(1, o === 'mond' ? '#8c93a3' : '#d39a76');
        g.fillStyle = gr; g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2); g.fill();
        g.strokeStyle = 'rgba(0,0,0,.25)'; g.lineWidth = 1; for (let k = -2; k <= 2; k++) { g.beginPath(); g.ellipse(x, y, Math.abs(k) * r * 0.3 + 1, r, 0, 0, Math.PI * 2); g.stroke(); }
      }
      // Solarfelder
      g.fillStyle = '#1d3a7a';
      for (let i = 0; i < 4; i++) g.fillRect(140 + (i % 2) * 90, 150 + Math.floor(i / 2) * 250, 28, 14);
      g.fillStyle = '#ffd27a'; g.font = '700 12px "Pixelify Sans", sans-serif'; g.textAlign = 'center';
      g.fillText(o === 'mond' ? 'MOND-KNEIPE' : 'MARS-KNEIPE', 200, 440);
    }
    this.bg = c;
  }

  private car(x: number, y: number, h: number, ghost: boolean) {
    const g = this.g;
    g.save();
    g.translate(x, y); g.rotate((h / STEPS) * Math.PI * 2);
    g.globalAlpha = ghost ? 0.45 : 1;
    const L = CAR_L, W = CAR_W;
    const body = ghost ? '#7fd6ff' : '#e23b2e';
    if (this.ort === 'erde' && this.alt) {
      // Oldtimer von 1985: runder Käfer-Buckel, Rallyestreifen, verchromte Stoßstangen
      g.fillStyle = '#111';
      for (const [wx, wy] of [[-L * 0.3, -W * 0.55], [L * 0.3, -W * 0.55], [-L * 0.3, W * 0.55], [L * 0.3, W * 0.55]]) { g.beginPath(); g.ellipse(wx, wy, 3, 1.8, 0, 0, Math.PI * 2); g.fill(); }
      g.fillStyle = ghost ? body : '#e08a1e'; g.beginPath(); g.ellipse(0, 0, L / 2, W / 2, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = 'rgba(20,30,45,.85)'; g.beginPath(); g.ellipse(L * 0.05, 0, L * 0.2, W * 0.34, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = '#222'; g.fillRect(-L / 2, -1, L, 2);
      g.fillStyle = '#d8d8d8'; g.fillRect(L / 2 - 1, -W * 0.35, 1.5, W * 0.7); g.fillRect(-L / 2 - 0.5, -W * 0.35, 1.5, W * 0.7);
    } else if (this.ort === 'meer') {
      // Mini-U-Boot: gelber Rumpf, Bullauge, Turm, Schraube hinten
      g.fillStyle = ghost ? body : '#f2c230'; g.beginPath(); g.ellipse(0, 0, L / 2, W * 0.45, 0, 0, Math.PI * 2); g.fill();
      g.fillStyle = ghost ? body : '#d9a514'; g.fillRect(-L * 0.12, -W * 0.25, L * 0.22, W * 0.5);
      g.fillStyle = '#7fd6ff'; g.beginPath(); g.arc(L * 0.25, 0, 2.2, 0, Math.PI * 2); g.fill();
      g.strokeStyle = '#333'; g.lineWidth = 1; g.stroke();
      g.fillStyle = '#555'; g.fillRect(-L / 2 - 2, -W * 0.35, 2, W * 0.7);
    } else if (this.ort === 'erde') {
      g.fillStyle = '#111';
      for (const [wx, wy] of [[-L * 0.32, -W * 0.55], [L * 0.32, -W * 0.55], [-L * 0.32, W * 0.55], [L * 0.32, W * 0.55]]) g.fillRect(wx - 2.5, wy - 1.5, 5, 3);
      g.fillStyle = body; g.beginPath(); g.roundRect(-L / 2, -W / 2, L, W, 3); g.fill();
      g.fillStyle = 'rgba(20,30,45,.85)'; g.fillRect(L * 0.05, -W * 0.38, L * 0.18, W * 0.76);
      g.fillStyle = '#ffe9a8'; g.fillRect(L / 2 - 1.5, -W * 0.4, 1.5, 2); g.fillRect(L / 2 - 1.5, W * 0.4 - 2, 1.5, 2);
    } else if (this.ort === 'mond') {
      // Mondauto: offener Rahmen, vier große Drahtreifen, Schüssel-Antenne
      g.strokeStyle = '#9aa0ab'; g.lineWidth = 1.5;
      for (const [wx, wy] of [[-L * 0.35, -W * 0.62], [L * 0.35, -W * 0.62], [-L * 0.35, W * 0.62], [L * 0.35, W * 0.62]]) {
        g.fillStyle = '#3a3d44'; g.beginPath(); g.ellipse(wx, wy, 3.5, 2, 0, 0, Math.PI * 2); g.fill(); g.stroke();
      }
      g.fillStyle = ghost ? body : '#d9dde5'; g.fillRect(-L / 2, -W * 0.42, L, W * 0.84);
      g.fillStyle = '#5c6370'; g.fillRect(-L * 0.15, -W * 0.35, 4, W * 0.3); g.fillRect(-L * 0.15, W * 0.05, 4, W * 0.3);
      g.fillStyle = '#e3b04b'; g.fillRect(L * 0.18, -W * 0.3, 3, W * 0.6);
      g.strokeStyle = '#eef1f6'; g.lineWidth = 1; g.beginPath(); g.moveTo(L * 0.3, 0); g.lineTo(L * 0.42, 0); g.stroke();
      g.fillStyle = '#f4f6fb'; g.beginPath(); g.arc(L * 0.46, 0, 2.6, 0, Math.PI * 2); g.fill();
    } else {
      // Mars-Rover: sechs Räder, weißer Körper, Solarflügel, Kamera-Mast
      g.fillStyle = '#2b2b2b';
      for (const wx of [-L * 0.38, 0, L * 0.38]) for (const s of [-1, 1]) { g.beginPath(); g.roundRect(wx - 2.5, s * W * 0.62 - 1.8, 5, 3.6, 1); g.fill(); }
      g.fillStyle = '#2e4f9c'; g.fillRect(-L * 0.5, -W * 0.5, L * 0.55, W);
      g.strokeStyle = 'rgba(255,255,255,.35)'; g.lineWidth = 0.6; for (let i = 1; i < 4; i++) { g.beginPath(); g.moveTo(-L * 0.5 + (i * L * 0.55) / 4, -W * 0.5); g.lineTo(-L * 0.5 + (i * L * 0.55) / 4, W * 0.5); g.stroke(); }
      g.fillStyle = ghost ? body : '#f3ede4'; g.beginPath(); g.roundRect(-L * 0.1, -W * 0.38, L * 0.55, W * 0.76, 2); g.fill();
      g.fillStyle = '#555'; g.fillRect(L * 0.28, -1, 4, 2);
      g.fillStyle = '#222'; g.beginPath(); g.arc(L * 0.42, 0, 2, 0, Math.PI * 2); g.fill();
    }
    g.restore();
  }

  /** Regen, Schnee, Nebel und Blitze auf der Strecke (nur auf der Erde). */
  private wetterZeichnen(now: number) {
    const g = this.g, w = this.wetter;
    if (!w) return;
    if (w === 'regen' || w === 'gewitter') {
      g.strokeStyle = 'rgba(190,210,240,.45)'; g.lineWidth = 1;
      g.beginPath();
      for (let i = 0; i < 60; i++) { const x = Math.random() * TRACK_W, y = Math.random() * TRACK_H; g.moveTo(x, y); g.lineTo(x - 3, y + 12); }
      g.stroke();
    }
    if (w === 'schnee') {
      g.fillStyle = 'rgba(255,255,255,.9)';
      const dt = 1 / 60;
      for (const f of this.flocken) {
        f.y += f.v * dt; f.x += Math.sin((now / 700) + f.v) * 0.3;
        if (f.y > TRACK_H) { f.y = -4; f.x = Math.random() * TRACK_W; }
        g.beginPath(); g.arc(f.x, f.y, 1.4, 0, Math.PI * 2); g.fill();
      }
    }
    if (w === 'nebel') {
      // Nur ein Stück um das eigene Auto ist frei
      const gr = g.createRadialGradient(this.s.x, this.s.y, 40, this.s.x, this.s.y, 150);
      gr.addColorStop(0, 'rgba(205,210,215,0)'); gr.addColorStop(1, 'rgba(205,210,215,.93)');
      g.fillStyle = gr; g.fillRect(0, 0, TRACK_W, TRACK_H);
    }
    if (w === 'gewitter' && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      // höchstens ein kurzer Blitz alle 7 Sekunden
      if (now - this.flash > 7000 && Math.random() < 0.004) this.flash = now;
      const t = now - this.flash;
      if (t < 160) { g.fillStyle = `rgba(255,255,255,${0.45 * (1 - t / 160)})`; g.fillRect(0, 0, TRACK_W, TRACK_H); }
    }
  }

  private draw(now: number) {
    const g = this.g;
    if (!this.bg) this.paintBg();
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.drawImage(this.bg!, 0, 0);
    g.setTransform(this.k, 0, 0, this.k, 0, 0);
    // Geist
    const gp = this.ghost[Math.min(this.ghost.length - 1, Math.max(0, this.tick - 1))];
    if (gp && this.tick > 0) this.car(gp.x, gp.y, gp.h, true);
    else { const s0 = startState(); this.car(s0.x, s0.y, s0.h, true); }
    this.car(this.s.x, this.s.y, this.s.h, false);
    if (this.ort === 'meer' && this.s.v > 20 && Math.random() < 0.6) {
      g.strokeStyle = 'rgba(220,250,255,.6)'; g.lineWidth = 0.8;
      const bx = this.s.x - (Math.cos((this.s.h / STEPS) * Math.PI * 2) * CAR_L) / 2, by = this.s.y - (Math.sin((this.s.h / STEPS) * Math.PI * 2) * CAR_L) / 2;
      for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(bx + (Math.random() - 0.5) * 6, by + (Math.random() - 0.5) * 6, 1 + Math.random() * 1.5, 0, Math.PI * 2); g.stroke(); }
    }
    this.wetterZeichnen(now);
    // Staub hinterm Mondauto / Rover, wenn neben der Straße
    if (this.s.off && this.s.v > 20) {
      g.fillStyle = this.ort === 'mars' ? 'rgba(230,140,90,.35)' : this.ort === 'mond' ? 'rgba(200,205,215,.35)' : 'rgba(120,90,40,.35)';
      for (let i = 0; i < 3; i++) { g.beginPath(); g.arc(this.s.x - Math.random() * 10, this.s.y + (Math.random() - 0.5) * 8, 2 + Math.random() * 3, 0, Math.PI * 2); g.fill(); }
    }
    // Countdown
    g.setTransform(1, 0, 0, 1, 0, 0);
    if (now < this.t0) {
      const n = Math.ceil((this.t0 - now) / 1000);
      g.font = `700 ${Math.round(this.cv.width * 0.2)}px "Pixelify Sans", sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 8 * this.dpr; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(String(n), this.cv.width / 2, this.cv.height / 2);
      g.fillStyle = '#ffd27a'; g.fillText(String(n), this.cv.width / 2, this.cv.height / 2);
    }
    const lap = Math.min(RUNDEN, this.s.lap + 1);
    const gt = this.ghost.length;
    this.hud.innerHTML = `<span>🏁 Runde <b>${lap}/${RUNDEN}</b></span><span>⏱ <b>${fmtZeit(this.tick)}</b></span><span class="muted">${esc(this.gname)}: ${gt ? fmtZeit(gt) : '–'}</span>`;
  }
}
