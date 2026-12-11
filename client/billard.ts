// Billardtisch im Browser: zeichnet den Tisch, spielt die vom Server gerechneten Stöße ab und nimmt Stöße an.
// Zielen: auf den Tisch tippen (oder ziehen), wohin die Weiße laufen soll; mit den Feinknöpfen (0,1° / 1°) nachdrehen,
// die Stärke am Regler wählen und „Stoßen“. Bei Ball in der Hand zieht man zuerst die Weiße dorthin, wo sie liegen soll.
// Am Computer geht es auch mit Tasten: ← → drehen (mit Umschalt 1°), ↑ ↓ Stärke, Enter stößt.
import { BALL_COLOR, BH, BR, BW, HEAD_X, POCKETS, canPlace, groupOf, legalTargets, simulate, type Balls } from '../shared/billard';
import { wirkt } from './rausch';
import type { TableView } from '../shared/korken';

const M = 11; // Bande in cm
const DEG = Math.PI / 180;
type Pt = { x: number; y: number };

export class BillardBoard {
  readonly el: HTMLCanvasElement;
  /** Bedienung unter dem Tisch (Feinknöpfe, Stärke, Stoßen) – bleibt beim Neuzeichnen der Seite dieselbe. */
  readonly ctl: HTMLDivElement;
  private ctx: CanvasRenderingContext2D;
  private v: TableView | null = null;
  private me = '';
  private lastSeq = -1;
  private anim: { frames: number[][]; dt: number; t0: number } | null = null;
  private raf = 0;
  private vertical = false;
  private k = 1;
  /** Eigene Lage der Weißen bei Ball in der Hand (noch nicht gestoßen). */
  private place: Pt | null = null;
  private drag: 'aim' | 'place' | null = null;
  private sent = false;
  /** Zielrichtung (Bogenmaß) und Stärke 0…1 – bleiben stehen, bis gestoßen wird. */
  private angle: number | null = null;
  private power = 0.5;
  private ro: ResizeObserver;
  private rep: { t: number; i: number } | null = null;

  constructor(private shoot: (angle: number, power: number, place: Pt | null) => void, private hint: (t: string) => void) {
    this.el = document.createElement('canvas');
    this.el.className = 'billtable';
    this.ctx = this.el.getContext('2d')!;
    this.el.addEventListener('pointerdown', (e) => this.down(e));
    this.el.addEventListener('pointermove', (e) => this.move(e));
    this.el.addEventListener('pointerup', () => this.up());
    this.el.addEventListener('pointercancel', () => this.up());
    this.ro = new ResizeObserver(() => this.resize());

    this.ctl = document.createElement('div');
    this.ctl.className = 'bctl';
    this.ctl.innerHTML = `
      <div class="bfine" role="group" aria-label="Richtung fein drehen">
        <button class="btn small ghost" type="button" data-rot="-1" aria-label="1 Grad gegen den Uhrzeigersinn">⟲ 1°</button>
        <button class="btn small ghost" type="button" data-rot="-0.1" aria-label="0,1 Grad gegen den Uhrzeigersinn">‹ 0,1°</button>
        <button class="btn small ghost" type="button" data-rot="0.1" aria-label="0,1 Grad im Uhrzeigersinn">0,1° ›</button>
        <button class="btn small ghost" type="button" data-rot="1" aria-label="1 Grad im Uhrzeigersinn">1° ⟳</button>
      </div>
      <label class="bpow"><span>Stärke</span><input type="range" min="1" max="100" step="1" value="50" aria-label="Stärke in Prozent"><b>50 %</b></label>
      <button class="btn primary bshoot" type="button">🎱 Stoßen</button>`;
    const range = this.ctl.querySelector<HTMLInputElement>('input')!;
    range.oninput = () => { this.power = Number(range.value) / 100; this.syncCtl(); this.draw(); };
    this.ctl.querySelector<HTMLButtonElement>('.bshoot')!.onclick = () => this.fire();
    this.ctl.querySelectorAll<HTMLButtonElement>('[data-rot]').forEach((b) => {
      const deg = Number(b.dataset.rot);
      // Gedrückt halten = weiterdrehen
      b.onpointerdown = (e) => {
        e.preventDefault();
        this.rotate(deg);
        this.stopRep();
        this.rep = { t: window.setTimeout(() => { if (this.rep) this.rep.i = window.setInterval(() => this.rotate(deg), 70); }, 380), i: 0 };
      };
      b.onpointerup = b.onpointerleave = b.onpointercancel = () => this.stopRep();
      b.onclick = (e) => { if (e.detail === 0) this.rotate(deg); }; // Tastatur (Enter/Leertaste auf dem Knopf)
    });
    document.addEventListener('keydown', this.onKey);
  }

  /** In den Platzhalter der (neu gezeichneten) Seite hängen – Animation und Zielrichtung bleiben. */
  mount(host: HTMLElement | null) {
    if (!host) return;
    host.append(this.el, this.ctl);
    this.ro.disconnect();
    this.ro.observe(host);
    this.resize();
    this.syncCtl();
  }
  destroy() { cancelAnimationFrame(this.raf); this.ro.disconnect(); this.stopRep(); document.removeEventListener('keydown', this.onKey); }

  update(v: TableView, me: string) {
    const first = this.v === null;
    this.v = v;
    this.me = me;
    const s = v.bShot;
    if (s && s.seq !== this.lastSeq) {
      // Beim ersten Laden nicht den alten Stoß abspielen, außer er ist noch ganz frisch
      if (!first && s.frames.length) { this.anim = { frames: s.frames, dt: s.dt, t0: performance.now() }; this.loop(); }
      this.lastSeq = s.seq;
      this.place = null;
      this.sent = false;
      this.angle = null; // neue Lage: neu zielen
    }
    if (!this.myTurn()) { this.place = null; this.drag = null; }
    if (v.phase !== 'play') this.sent = false;
    this.paintHint();
    this.syncCtl();
    this.draw();
  }
  get animating() { return !!this.anim; }
  /** Stoß wurde vom Server abgelehnt → nochmal zielen lassen. */
  unlock() { this.sent = false; this.paintHint(); this.syncCtl(); this.draw(); }

  private myTurn() { const v = this.v; return !!v && v.phase === 'play' && v.turn === this.me && !this.anim && !this.sent; }

  private paintHint() {
    const v = this.v;
    if (!v || v.phase !== 'play') return this.hint('');
    if (this.anim) return this.hint('Die Kugeln rollen …');
    if (!this.myTurn()) return this.hint('');
    const keys = matchMedia('(pointer: fine)').matches ? ' Tasten: ← → drehen (Umschalt = 1°), ↑ ↓ Stärke, Enter stößt.' : '';
    this.hint((v.bInHand
      ? v.bKitchen ? 'Anstoß: Weiße links der Linie hinziehen. Dann tippen, wohin sie laufen soll, und stoßen.' : 'Ball in der Hand: Weiße hinziehen, wo du willst – dann zielen und stoßen.'
      : 'Tippe dorthin, wohin die Weiße laufen soll, dreh mit ‹ › fein nach, wähl die Stärke und stoß.') + keys);
  }
  /** Bedienung nur zeigen, wenn ich dran bin; Stärke-Anzeige nachführen. */
  private syncCtl() {
    const mine = this.myTurn();
    this.ctl.hidden = !mine;
    const range = this.ctl.querySelector<HTMLInputElement>('input')!;
    const pct = Math.round(this.power * 100);
    if (Number(range.value) !== pct) range.value = String(pct);
    this.ctl.querySelector('.bpow b')!.textContent = `${pct} %`;
    this.ctl.style.setProperty('--pow', `${pct}%`);
  }

  // ---------------------------------------------------------------- Maße
  private resize() {
    const host = this.el.parentElement;
    if (!host) return;
    const w = host.clientWidth;
    this.vertical = w < 560;
    const ww = this.vertical ? BH + 2 * M : BW + 2 * M, wh = this.vertical ? BW + 2 * M : BH + 2 * M;
    let cssW = w;
    // Hochkant nicht höher als der Bildschirm
    const maxH = window.innerHeight * 0.72;
    if ((cssW * wh) / ww > maxH) cssW = (maxH * ww) / wh;
    const cssH = (cssW * wh) / ww;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    this.el.style.width = `${cssW}px`;
    this.el.style.height = `${cssH}px`;
    this.el.width = Math.round(cssW * dpr);
    this.el.height = Math.round(cssH * dpr);
    this.k = (cssW * dpr) / ww;
    this.draw();
  }
  /** Tisch-Koordinaten → Pixel im Canvas. */
  private S(x: number, y: number): Pt {
    return this.vertical ? { x: (y + M) * this.k, y: (BW - x + M) * this.k } : { x: (x + M) * this.k, y: (y + M) * this.k };
  }
  /** Zeiger → Tisch-Koordinaten. */
  private W(e: PointerEvent): Pt {
    const r = this.el.getBoundingClientRect();
    const dpr = this.el.width / r.width;
    const px = (e.clientX - r.left) * dpr / this.k - M, py = (e.clientY - r.top) * dpr / this.k - M;
    return this.vertical ? { x: BW - py, y: px } : { x: px, y: py };
  }

  // ---------------------------------------------------------------- Eingabe
  private cue(): Pt | null {
    const b = this.balls();
    return this.place ?? b[0] ?? null;
  }
  private down(e: PointerEvent) {
    if (!this.myTurn()) return;
    const p = this.W(e);
    const c = this.cue();
    try { this.el.setPointerCapture(e.pointerId); } catch { /* egal */ }
    this.drag = this.v!.bInHand && c && Math.hypot(p.x - c.x, p.y - c.y) < BR * 3.2 ? 'place' : 'aim';
    this.move(e);
  }
  private move(e: PointerEvent) {
    if (!this.drag) return;
    const p = this.W(e);
    if (this.drag === 'place') {
      const kitchen = !!this.v!.bKitchen;
      const x = Math.max(BR, Math.min((kitchen ? HEAD_X : BW) - BR, p.x)), y = Math.max(BR, Math.min(BH - BR, p.y));
      if (canPlace(this.balls(), x, y, kitchen)) this.place = { x, y };
    } else {
      // Zeigen, wohin die Weiße laufen soll (je weiter weg getippt, desto genauer)
      const c = this.cue();
      if (c && Math.hypot(p.x - c.x, p.y - c.y) > BR) this.angle = Math.atan2(p.y - c.y, p.x - c.x);
    }
    this.draw();
  }
  private up() { this.drag = null; this.draw(); }
  private rotate(deg: number) {
    if (!this.myTurn()) return;
    this.angle = (this.angle ?? this.defaultAngle() ?? 0) + deg * DEG;
    this.draw();
  }
  private stopRep() { if (this.rep) { clearTimeout(this.rep.t); clearInterval(this.rep.i); this.rep = null; } }
  private fire() {
    if (!this.myTurn()) return;
    const angle = this.angle ?? this.defaultAngle();
    const c = this.cue();
    if (angle === null || !c) return;
    this.sent = true;
    this.stopRep();
    this.paintHint();
    this.syncCtl();
    this.draw();
    this.shoot(angle, this.power, this.v!.bInHand ? c : null);
  }
  private onKey = (e: KeyboardEvent) => {
    if (!this.el.isConnected || !this.myTurn() || e.altKey || e.ctrlKey || e.metaKey) return;
    const t = e.target as HTMLElement | null;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight') this.rotate((e.key === 'ArrowLeft' ? -1 : 1) * (e.shiftKey ? 1 : 0.1));
    else if (e.key === 'ArrowUp' || e.key === 'ArrowDown') { this.power = Math.max(0.01, Math.min(1, this.power + (e.key === 'ArrowUp' ? 0.02 : -0.02))); this.syncCtl(); this.draw(); }
    else if (e.key === 'Enter' && !(t && t.tagName === 'BUTTON')) this.fire();
    else return;
    e.preventDefault();
  };
  /** Erste Zielrichtung: aufs Dreieck (Anstoß) bzw. auf die nächste Kugel, die man treffen darf. */
  private defaultAngle(): number | null {
    const v = this.v, c = this.cue();
    if (!v || !c) return null;
    const balls = this.balls();
    const group = v.bGroups?.[this.me] ?? null;
    const targets = v.bBroken ? legalTargets(balls, group) : balls.map((b, i) => (b && i ? i : -1)).filter((i) => i > 0);
    let best: Pt | null = null, bd = Infinity;
    for (const i of targets) { const b = balls[i]!; const d = Math.hypot(b.x - c.x, b.y - c.y); if (d < bd) { bd = d; best = b; } }
    return best ? Math.atan2(best.y - c.y, best.x - c.x) : 0;
  }

  // ---------------------------------------------------------------- Zeichnen
  private balls(): Balls {
    const v = this.v;
    if (this.anim) {
      // zwischen den Einzelbildern (30 pro Sekunde) weich überblenden
      const f = this.anim.frames;
      const pos = (performance.now() - this.anim.t0) / 1000 / this.anim.dt;
      const i = Math.max(0, Math.min(f.length - 1, Math.floor(pos))), j = Math.min(f.length - 1, i + 1), u = Math.min(1, Math.max(0, pos - i));
      const a = f[i]!, b = f[j]!;
      return Array.from({ length: 16 }, (_, n) => {
        if (a[n * 2]! < 0) return null;
        if (b[n * 2]! < 0) return { x: a[n * 2]! / 10, y: a[n * 2 + 1]! / 10 };
        return { x: (a[n * 2]! + (b[n * 2]! - a[n * 2]!) * u) / 10, y: (a[n * 2 + 1]! + (b[n * 2 + 1]! - a[n * 2 + 1]!) * u) / 10 };
      });
    }
    return v?.bBalls ?? [];
  }
  private loop = () => {
    cancelAnimationFrame(this.raf);
    const step = () => {
      if (!this.anim) return;
      const done = (performance.now() - this.anim.t0) / 1000 > this.anim.frames.length * this.anim.dt;
      if (done) { this.anim = null; this.paintHint(); this.syncCtl(); }
      this.draw();
      if (this.anim) this.raf = requestAnimationFrame(step);
    };
    this.raf = requestAnimationFrame(step);
  };

  draw() {
    const c = this.ctx, k = this.k, cw = this.el.width, ch = this.el.height;
    if (!cw) return;
    c.clearRect(0, 0, cw, ch);
    // Holz und Tuch
    c.fillStyle = '#5a3418';
    c.fillRect(0, 0, cw, ch);
    c.fillStyle = '#3e220e';
    c.fillRect(k * 2, k * 2, cw - k * 4, ch - k * 4);
    const tl = this.S(0, 0), br = this.S(BW, BH);
    const x0 = Math.min(tl.x, br.x), y0 = Math.min(tl.y, br.y), x1 = Math.max(tl.x, br.x), y1 = Math.max(tl.y, br.y);
    c.fillStyle = '#1d7a46';
    c.fillRect(x0 - k * 1.6, y0 - k * 1.6, x1 - x0 + k * 3.2, y1 - y0 + k * 3.2);
    const g = c.createRadialGradient((x0 + x1) / 2, (y0 + y1) / 2, 10, (x0 + x1) / 2, (y0 + y1) / 2, Math.max(x1 - x0, y1 - y0) * 0.7);
    g.addColorStop(0, '#2a9a5c'); g.addColorStop(1, '#17683b');
    c.fillStyle = g;
    c.fillRect(x0, y0, x1 - x0, y1 - y0);
    // Diamanten
    c.fillStyle = '#e8d9a8';
    for (let i = 1; i < 8; i++) if (i !== 4) for (const y of [-M / 2, BH + M / 2]) { const p = this.S((BW * i) / 8, y); c.beginPath(); c.arc(p.x, p.y, k * 0.8, 0, 7); c.fill(); }
    for (let i = 1; i < 4; i++) for (const x of [-M / 2, BW + M / 2]) { const p = this.S(x, (BH * i) / 4); c.beginPath(); c.arc(p.x, p.y, k * 0.8, 0, 7); c.fill(); }
    // Kopflinie und Fußpunkt
    c.strokeStyle = 'rgba(255,255,255,0.14)';
    c.lineWidth = Math.max(1, k * 0.3);
    const h0 = this.S(HEAD_X, 0), h1 = this.S(HEAD_X, BH);
    c.beginPath(); c.moveTo(h0.x, h0.y); c.lineTo(h1.x, h1.y); c.stroke();
    // Taschen
    c.fillStyle = '#080503';
    for (const q of POCKETS) { const p = this.S(q.x, q.y); c.beginPath(); c.arc(p.x, p.y, q.r * k * 1.05, 0, 7); c.fill(); }
    const balls = this.balls();
    const v = this.v;
    const myTurn = this.myTurn();
    // Ball in der Hand: erlaubter Bereich
    if (myTurn && v?.bInHand && v.bKitchen) {
      const a = this.S(0, 0), b = this.S(HEAD_X, BH);
      c.fillStyle = 'rgba(255,255,255,0.05)';
      c.fillRect(Math.min(a.x, b.x), Math.min(a.y, b.y), Math.abs(b.x - a.x), Math.abs(b.y - a.y));
    }
    const shown = balls.map((b, i) => (i === 0 && myTurn && this.place ? this.place : b));
    // Zielhilfe: steht, solange ich dran bin
    const cue = shown[0];
    const angle = myTurn && this.drag !== 'place' ? this.angle ?? this.defaultAngle() : null;
    if (angle !== null && cue) { if (wirkt('gras')) this.drawHelp(shown, angle, this.power); this.drawAim(cue, angle, this.power, shown); }
    // Kugeln
    for (let i = 15; i >= 0; i--) { const b = shown[i]; if (b) this.drawBall(i, b); }
    if (myTurn && v?.bInHand && cue) {
      const p = this.S(cue.x, cue.y);
      c.strokeStyle = 'rgba(255,224,102,0.9)';
      c.setLineDash([k * 1.2, k * 1.2]);
      c.lineWidth = k * 0.5;
      c.beginPath(); c.arc(p.x, p.y, BR * k * 1.9, 0, 7); c.stroke();
      c.setLineDash([]);
    }
  }

  private drawBall(n: number, b: Pt) {
    const c = this.ctx, k = this.k, p = this.S(b.x, b.y), r = BR * k;
    c.save();
    c.beginPath(); c.arc(p.x, p.y, r, 0, 7); c.clip();
    const stripe = groupOf(n) === 'halb';
    c.fillStyle = stripe || n === 0 ? '#f4f1e6' : BALL_COLOR[n]!;
    c.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    if (stripe) { c.fillStyle = BALL_COLOR[n]!; if (this.vertical) c.fillRect(p.x - r * 0.55, p.y - r, r * 1.1, r * 2); else c.fillRect(p.x - r, p.y - r * 0.55, r * 2, r * 1.1); }
    const sh = c.createRadialGradient(p.x - r * 0.35, p.y - r * 0.4, r * 0.1, p.x, p.y, r * 1.05);
    sh.addColorStop(0, 'rgba(255,255,255,0.45)'); sh.addColorStop(0.5, 'rgba(255,255,255,0)'); sh.addColorStop(1, 'rgba(0,0,0,0.35)');
    c.fillStyle = sh;
    c.fillRect(p.x - r, p.y - r, r * 2, r * 2);
    c.restore();
    if (n > 0 && r >= 6) {
      c.fillStyle = '#f8f5ea';
      c.beginPath(); c.arc(p.x, p.y, r * 0.48, 0, 7); c.fill();
      c.fillStyle = '#111';
      c.font = `bold ${Math.round(r * 0.62)}px system-ui, sans-serif`;
      c.textAlign = 'center'; c.textBaseline = 'middle';
      c.fillText(String(n), p.x, p.y + r * 0.04);
    }
  }

  /** 🌿 Zielhilfe (Marihuana): den Stoß mit derselben Physik wie der Server durchrechnen –
   *  Laufwege aller Kugeln, wo sie liegen bleiben und welche versenkt werden. */
  private helpKey = '';
  private helpSim: ReturnType<typeof simulate> | null = null;
  private drawHelp(balls: Balls, angle: number, power: number) {
    if (!balls[0]) return;
    const key = `${angle.toFixed(4)}|${power.toFixed(3)}|${balls.map((b) => (b ? `${b.x.toFixed(1)},${b.y.toFixed(1)}` : '-')).join(';')}`;
    if (key !== this.helpKey) { this.helpKey = key; this.helpSim = simulate(balls, angle, power); }
    const sim = this.helpSim!;
    const c = this.ctx, k = this.k;
    c.save();
    c.lineWidth = Math.max(1, k * 0.4);
    c.setLineDash([k * 0.8, k * 1.4]);
    balls.forEach((b, i) => {
      if (!b) return;
      const pts: { x: number; y: number }[] = [];
      let potted = false;
      for (const f of sim.frames) {
        const x = f[2 * i], y = f[2 * i + 1];
        if (x === undefined || y === undefined) break;
        if (x < 0) { potted = true; break; }
        pts.push({ x: x / 10, y: y / 10 });
      }
      const last = pts[pts.length - 1];
      if (!last || (!potted && Math.hypot(last.x - b.x, last.y - b.y) < 0.5)) return;
      c.strokeStyle = i === 0 ? 'rgba(125,255,138,0.95)' : 'rgba(255,180,255,0.9)';
      c.beginPath();
      const p0 = this.S(b.x, b.y); c.moveTo(p0.x, p0.y);
      for (const p of pts) { const q = this.S(p.x, p.y); c.lineTo(q.x, q.y); }
      c.stroke();
      const e = this.S(last.x, last.y);
      if (potted) {
        c.fillStyle = '#7dff8a'; c.font = `bold ${Math.round(BR * k * 1.6)}px system-ui, sans-serif`; c.textAlign = 'center'; c.textBaseline = 'middle';
        c.fillText('✓', e.x, e.y);
      } else {
        c.setLineDash([]);
        c.beginPath(); c.arc(e.x, e.y, BR * k, 0, 7); c.stroke();
        c.setLineDash([k * 0.8, k * 1.4]);
      }
    });
    c.restore();
  }

  /** Weg eines Kugelmittelpunkts von p in Richtung (dx,dy) bis zur Bande. */
  private static toRail(p: Pt, dx: number, dy: number) {
    const tx = dx > 1e-9 ? (BW - BR - p.x) / dx : dx < -1e-9 ? (BR - p.x) / dx : Infinity;
    const ty = dy > 1e-9 ? (BH - BR - p.y) / dy : dy < -1e-9 ? (BR - p.y) / dy : Infinity;
    return { t: Math.max(0, Math.min(tx, ty)), side: tx < ty ? 'x' as const : 'y' as const };
  }
  private line(a: Pt, b: Pt, color: string, dash: number[] | null, width = 0.35) {
    const c = this.ctx, k = this.k, p = this.S(a.x, a.y), q = this.S(b.x, b.y);
    c.strokeStyle = color;
    c.lineWidth = Math.max(1, k * width);
    c.setLineDash(dash ? dash.map((d) => d * k) : []);
    c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(q.x, q.y); c.stroke();
    c.setLineDash([]);
  }

  /** Queue, Laufweg der Weißen bis zur ersten Kugel (Geisterkugel), Weg der getroffenen Kugel bis zur Bande
   *  und wohin die Weiße danach abprallt. Ohne Treffer: Weg bis zur Bande und der Abprall dort. */
  private drawAim(cue: Pt, angle: number, power: number, balls: Balls) {
    const c = this.ctx, k = this.k;
    const dx = Math.cos(angle), dy = Math.sin(angle);
    // erste Kugel auf dem Weg
    let tHit = Infinity, hit = -1;
    balls.forEach((b, i) => {
      if (!b || i === 0) return;
      const fx = b.x - cue.x, fy = b.y - cue.y;
      const along = fx * dx + fy * dy;
      if (along <= 0) return;
      const off2 = fx * fx + fy * fy - along * along;
      const rr = 4 * BR * BR;
      if (off2 > rr) return;
      const t = along - Math.sqrt(rr - off2);
      if (t < tHit) { tHit = t; hit = i; }
    });
    const wall = BillardBoard.toRail(cue, dx, dy);
    const t = Math.min(tHit, wall.t);
    const end = { x: cue.x + dx * t, y: cue.y + dy * t };
    this.line(cue, end, 'rgba(255,255,255,0.8)', [1.5, 1.2]);
    if (hit >= 0) {
      const e = this.S(end.x, end.y);
      c.strokeStyle = 'rgba(255,255,255,0.7)';
      c.lineWidth = Math.max(1, k * 0.3);
      c.beginPath(); c.arc(e.x, e.y, BR * k, 0, 7); c.stroke();
      // getroffene Kugel läuft entlang der Verbindungslinie der Mittelpunkte
      const o = balls[hit]!;
      const nl = Math.hypot(o.x - end.x, o.y - end.y) || 1, nx = (o.x - end.x) / nl, ny = (o.y - end.y) / nl;
      const r = BillardBoard.toRail(o, nx, ny);
      this.line(o, { x: o.x + nx * r.t, y: o.y + ny * r.t }, 'rgba(255,224,102,0.95)', null, 0.45);
      // Weiße gleitet im rechten Winkel dazu weiter (je dünner getroffen, desto mehr)
      const along = dx * nx + dy * ny, tx = dx - along * nx, ty = dy - along * ny, tl = Math.hypot(tx, ty);
      if (tl > 0.02) {
        const len = Math.min(BillardBoard.toRail(end, tx / tl, ty / tl).t, 10 + 40 * tl);
        this.line(end, { x: end.x + (tx / tl) * len, y: end.y + (ty / tl) * len }, 'rgba(255,255,255,0.45)', [0.8, 1]);
      }
    } else if (t > 0) {
      // Abprall an der Bande
      const rx = wall.side === 'x' ? -dx : dx, ry = wall.side === 'y' ? -dy : dy;
      const r2 = BillardBoard.toRail(end, rx, ry);
      const len = Math.min(r2.t, 45);
      this.line(end, { x: end.x + rx * len, y: end.y + ry * len }, 'rgba(255,255,255,0.4)', [0.8, 1]);
    }
    // Queue: hinter der Weißen, je fester desto weiter zurück
    const back = BR * 1.6 + power * 22;
    const q0 = this.S(cue.x - dx * back, cue.y - dy * back), q1 = this.S(cue.x - dx * (back + 95), cue.y - dy * (back + 95));
    const grad = c.createLinearGradient(q0.x, q0.y, q1.x, q1.y);
    grad.addColorStop(0, '#f1e3c0'); grad.addColorStop(0.08, '#2a6fb0'); grad.addColorStop(0.1, '#d9b27a'); grad.addColorStop(0.7, '#a0662e'); grad.addColorStop(1, '#3a1d0a');
    c.strokeStyle = grad;
    c.lineWidth = k * 1.3;
    c.lineCap = 'round';
    c.beginPath(); c.moveTo(q0.x, q0.y); c.lineTo(q1.x, q1.y); c.stroke();
    c.lineCap = 'butt';
  }
}
