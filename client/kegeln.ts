// Kegelbahn im Browser: zeichnet die Bahn schräg von hinten, spielt die vom Server gerechneten Würfe ab und nimmt Würfe an.
// Schieben in drei Tipps (wie beim Dart): 1. Startstelle stoppen, 2. Richtung stoppen, 3. Kraft stoppen.
// Tippen auf die Bahn, auf den Knopf oder Leertaste/Enter.
import { BACK_Y, BALL_R, GUTTER, KOENIG, LANE_W, MAX_ANGLE, PINS, PIN_LEN, PIN_R, POWER_GOOD, START_X, kegelText } from '../shared/kegeln';
import { wirkt } from './rausch';
import type { TableView } from '../shared/korken';

type Shot = NonNullable<TableView['kShot']>;
const PIN_H = 38;
/** Abstand der Kamera hinter der Abwurflinie (cm). */
const Z0 = 260;
const NEAR_Y = -25;
const STEP_TEXT = ['1/3 · Tippen, wenn die Kugel an der richtigen Stelle steht', '2/3 · Tippen, wenn die Richtung stimmt', '3/3 · Kraft: tippen, wenn der Balken im grünen Feld ist'];
/** Dreieck-Welle: läuft gleichmäßig von -1 nach 1 und zurück. */
const tri = (sec: number, period: number, ph: number) => { const p = ((sec / period + ph) % 1 + 1) % 1; return 1 - 4 * Math.abs(p - 0.5); };

export class KegelBoard {
  readonly el: HTMLCanvasElement;
  readonly ctl: HTMLDivElement;
  private ctx: CanvasRenderingContext2D;
  private v: TableView | null = null;
  private me = '';
  private lastSeq = -1;
  private anim: { s: Shot; t0: number } | null = null;
  /** Letzter Wurf, der liegen bleibt, bis der nächste kommt (und kurz sein Ergebnis zeigt). */
  private shown: { s: Shot; end: number } | null = null;
  private raf = 0;
  private ro: ResizeObserver;
  private w = 0;
  private h = 0;
  private dpr = 1;
  private sent = false;
  private stage: 0 | 1 | 2 = 0;
  private x = 0;
  private angle = 0;
  private t0 = performance.now();
  private ph = Math.random();

  constructor(private bowl: (x: number, angle: number, power: number) => void, private period: () => number) {
    this.el = document.createElement('canvas');
    this.el.className = 'kegelbahn';
    this.ctx = this.el.getContext('2d')!;
    this.el.addEventListener('pointerdown', (e) => { e.preventDefault(); this.tap(); });
    this.ro = new ResizeObserver(() => this.resize());
    this.ctl = document.createElement('div');
    this.ctl.className = 'kctl stack';
    this.ctl.innerHTML = `<p class="center dstep" style="margin:0"></p>
      <div class="dpow kpow" aria-hidden="true"><div class="dzone"></div><div class="dmark"></div></div>
      <button class="btn primary dhold" type="button">🎳 Tippen</button>`;
    this.ctl.querySelector<HTMLButtonElement>('.dhold')!.onpointerdown = (e) => { e.preventDefault(); this.tap(); };
    const zone = this.ctl.querySelector<HTMLElement>('.dzone')!;
    zone.style.left = `${POWER_GOOD[0] * 100}%`;
    zone.style.width = `${(POWER_GOOD[1] - POWER_GOOD[0]) * 100}%`;
    document.addEventListener('keydown', this.onKey);
  }

  mount(host: HTMLElement | null) {
    if (!host) return;
    host.append(this.el, this.ctl);
    this.ro.disconnect();
    this.ro.observe(host);
    this.resize();
    this.syncCtl();
  }
  destroy() { cancelAnimationFrame(this.raf); this.raf = 0; this.ro.disconnect(); document.removeEventListener('keydown', this.onKey); }

  update(v: TableView, me: string) {
    const first = this.v === null;
    const turnKey = (x: TableView | null) => `${x?.turn}|${x?.kShot?.seq ?? 0}`;
    if (turnKey(this.v) !== turnKey(v)) this.restart();
    this.v = v;
    this.me = me;
    const s = v.kShot;
    if (s && s.seq !== this.lastSeq) {
      this.lastSeq = s.seq;
      this.sent = false;
      if (!first && s.frames.length) this.anim = { s, t0: performance.now() };
      else this.shown = null;
    }
    if (v.phase !== 'play') this.sent = false;
    this.syncCtl();
    this.kick();
  }
  unlock() { this.sent = false; this.restart(); this.syncCtl(); this.kick(); }

  private myTurn() { const v = this.v; return !!v && v.phase === 'play' && v.turn === this.me && !this.anim && !this.sent; }
  private restart() { this.stage = 0; this.t0 = performance.now(); this.ph = Math.random(); }
  private sweep() { return tri((performance.now() - this.t0) / 1000, this.stage === 2 ? this.period() * 0.8 : this.period(), this.ph); }

  private onKey = (e: KeyboardEvent) => {
    if (!this.el.isConnected || !this.myTurn()) return;
    if ((e.target as HTMLElement)?.closest('input, textarea, select')) return;
    if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); this.tap(); }
  };
  private tap() {
    if (!this.myTurn()) return;
    const val = this.sweep();
    if (this.stage === 0) { this.x = val * START_X; this.stage = 1; }
    else if (this.stage === 1) { this.angle = val * MAX_ANGLE; this.stage = 2; }
    else {
      const power = (val + 1) / 2;
      this.sent = true;
      this.stage = 0;
      this.bowl(this.x, this.angle, power);
    }
    this.t0 = performance.now(); this.ph = Math.random();
    if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* egal */ }
    this.syncCtl();
  }
  private syncCtl() {
    const mine = this.myTurn();
    this.ctl.hidden = !mine;
    const st = this.ctl.querySelector('.dstep');
    if (st) st.textContent = STEP_TEXT[this.stage];
  }

  // ---------------------------------------------------------------- Zeichnen
  private resize() {
    const host = this.el.parentElement;
    if (!host) return;
    const cssW = Math.min(host.clientWidth, 520);
    const cssH = Math.min(cssW * 1.15, window.innerHeight * 0.6);
    this.dpr = Math.min(2, window.devicePixelRatio || 1);
    this.el.style.width = `${cssW}px`;
    this.el.style.height = `${cssH}px`;
    this.el.width = Math.round(cssW * this.dpr);
    this.el.height = Math.round(cssH * this.dpr);
    this.w = this.el.width; this.h = this.el.height;
    this.draw();
  }
  /** Bahn-Punkt → Bildschirm, dazu der Maßstab an dieser Stelle. */
  private P(x: number, y: number): { x: number; y: number; s: number } {
    const z = y + Z0;
    const zn = NEAR_Y + Z0, zf = BACK_Y + 10 + Z0;
    const F = (this.w * 0.96 * zn) / (LANE_W + 2 * GUTTER);
    const yn = this.h * 0.97, yf = this.h * 0.16;
    const C = (yn - yf) / (1 / zn - 1 / zf);
    const hz = yn - C / zn;
    return { x: this.w / 2 + (x * F) / z, y: hz + C / z, s: F / z };
  }

  private kick() { if (!this.raf) this.raf = requestAnimationFrame(this.loop); }
  private loop = () => {
    this.raf = 0;
    if (!this.el.isConnected) return;
    this.draw();
    const busy = !!this.anim || this.myTurn() || (this.shown && performance.now() < this.shown.end);
    if (busy && !document.hidden) this.raf = requestAnimationFrame(this.loop);
  };

  private draw() {
    const g = this.ctx;
    if (!this.w) return;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.clearRect(0, 0, this.w, this.h);
    // Hintergrund (Kneipenwand) und Bahn
    const bg = g.createLinearGradient(0, 0, 0, this.h);
    bg.addColorStop(0, '#1a0f08'); bg.addColorStop(1, '#2b1a0e');
    g.fillStyle = bg; g.fillRect(0, 0, this.w, this.h);
    const quad = (x0: number, x1: number, y0: number, y1: number, fill: string | CanvasGradient) => {
      const a = this.P(x0, y0), b = this.P(x1, y0), c = this.P(x1, y1), d = this.P(x0, y1);
      g.fillStyle = fill; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.lineTo(c.x, c.y); g.lineTo(d.x, d.y); g.closePath(); g.fill();
    };
    const half = LANE_W / 2;
    const far = BACK_Y + 10;
    // Kugelfang hinten
    const top = this.P(0, far);
    g.fillStyle = '#0c0705'; g.fillRect(0, top.y - this.h * 0.12, this.w, this.h * 0.12);
    quad(-half - GUTTER, -half, NEAR_Y, far, '#3a2a1f');
    quad(half, half + GUTTER, NEAR_Y, far, '#3a2a1f');
    const wood = g.createLinearGradient(0, this.P(0, far).y, 0, this.h);
    wood.addColorStop(0, '#b98a55'); wood.addColorStop(1, '#e0b47a');
    quad(-half, half, NEAR_Y, far, wood);
    // Dielen
    g.strokeStyle = 'rgba(90,55,25,.25)'; g.lineWidth = this.dpr;
    for (let i = -5; i <= 5; i++) { const xx = (i / 5.5) * half; const a = this.P(xx, NEAR_Y), b = this.P(xx, far); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
    // Abwurflinie und Kegelpunkte
    g.strokeStyle = 'rgba(160,30,30,.85)'; g.lineWidth = 2 * this.dpr;
    { const a = this.P(-half, 0), b = this.P(half, 0); g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
    g.fillStyle = 'rgba(60,30,10,.45)';
    for (const p of PINS) { const q = this.P(p.x, p.y); g.beginPath(); g.ellipse(q.x, q.y, PIN_R * q.s * 1.3, PIN_R * q.s * 0.5, 0, 0, Math.PI * 2); g.fill(); }
    // Zielhilfe 🌿 und Zielen
    const mine = this.myTurn();
    if (mine) this.drawAim();
    // Wurf (läuft oder liegt noch)
    const now = performance.now();
    let frame: number[] | null = null, idx = 0, shot: Shot | null = null;
    if (this.anim) {
      shot = this.anim.s;
      idx = Math.floor((now - this.anim.t0) / 1000 / shot.dt);
      if (idx >= shot.frames.length) {
        idx = shot.frames.length - 1;
        this.shown = { s: shot, end: now + 2200 };
        this.anim = null;
        this.syncCtl();
      }
      frame = shot.frames[idx];
    } else if (this.shown && now < this.shown.end && !mine) {
      shot = this.shown.s;
      idx = shot.frames.length - 1;
      frame = shot.frames[idx];
    }
    // Kegel und Kugel von hinten nach vorn zeichnen
    type Item = { y: number; draw: () => void };
    const items: Item[] = [];
    for (let i = 0; i < PINS.length; i++) {
      const x = frame ? frame[2 + i * 2] : PINS[i].x, y = frame ? frame[3 + i * 2] : PINS[i].y;
      let k = 0;
      // Nach einem Wurf (Ergebnis wird gezeigt) stehen nur noch die Kegel, die nicht gefallen sind
      if (shot && frame && shot.fall[i] >= 0 && idx >= shot.fall[i]) k = Math.min(1, (idx - shot.fall[i]) / 7);
      const dir = shot?.dir[i] ?? 0;
      items.push({ y, draw: () => this.drawPin(x, y, k, dir, i === KOENIG) });
    }
    if (frame && this.anim) {
      const bx = frame[0], by = frame[1];
      if (by < BACK_Y + BALL_R) items.push({ y: by, draw: () => this.drawBall(bx, by, 1) });
    }
    if (mine && this.stage > 0) items.push({ y: 0, draw: () => this.drawBall(this.x, 0, 1) });
    else if (mine) items.push({ y: 0, draw: () => this.drawBall(this.sweep() * START_X, 0, 1) });
    items.sort((a, b) => b.y - a.y).forEach((it) => it.draw());
    // Ergebnis
    if (this.shown && !this.anim && now < this.shown.end) {
      const s = this.shown.s;
      const text = kegelText(s.holz, s.kranz);
      g.font = `700 ${Math.round(this.w * 0.075)}px "Pixelify Sans", sans-serif`;
      g.textAlign = 'center'; g.textBaseline = 'middle';
      g.lineWidth = 6 * this.dpr; g.strokeStyle = 'rgba(0,0,0,.7)'; g.strokeText(text, this.w / 2, this.h * 0.55);
      g.fillStyle = s.holz === 9 || s.kranz ? '#ffe066' : '#fff'; g.fillText(text, this.w / 2, this.h * 0.55);
    }
    // Kraftbalken
    const mark = this.ctl.querySelector<HTMLElement>('.dmark');
    const pow = this.ctl.querySelector<HTMLElement>('.kpow');
    if (mark && pow) { pow.classList.toggle('live', mine && this.stage === 2); mark.style.left = `${mine && this.stage === 2 ? ((this.sweep() + 1) / 2) * 100 : 50}%`; }
  }

  private drawAim() {
    const g = this.ctx;
    const x0 = this.stage === 0 ? this.sweep() * START_X : this.x;
    const ang = this.stage === 0 ? 0 : this.stage === 1 ? this.sweep() * MAX_ANGLE : this.angle;
    if (this.stage === 0) {
      // Startbereich
      const a = this.P(-START_X, 0), b = this.P(START_X, 0);
      g.strokeStyle = 'rgba(61,242,255,.6)'; g.lineWidth = 3 * this.dpr;
      g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke();
      return;
    }
    const len = wirkt('gras') ? BACK_Y : 150;
    const steps = 24;
    g.strokeStyle = this.stage === 1 ? '#3df2ff' : 'rgba(255,224,102,.9)';
    g.lineWidth = 2.5 * this.dpr;
    g.setLineDash([6 * this.dpr, 6 * this.dpr]);
    g.beginPath();
    for (let i = 0; i <= steps; i++) {
      const d = (i / steps) * len;
      const p = this.P(x0 + Math.sin(ang) * d, Math.cos(ang) * d);
      if (i) g.lineTo(p.x, p.y); else g.moveTo(p.x, p.y);
    }
    g.stroke();
    g.setLineDash([]);
    // 🌿 Zielhilfe: wo die Kugel auf die Kegel trifft
    if (wirkt('gras')) {
      const d = (PINS[0].y - 20) / Math.cos(ang);
      const p = this.P(x0 + Math.sin(ang) * d, Math.cos(ang) * d);
      g.strokeStyle = '#7dff8a'; g.fillStyle = 'rgba(125,255,138,.35)'; g.lineWidth = 2 * this.dpr;
      g.beginPath(); g.ellipse(p.x, p.y, BALL_R * p.s, BALL_R * p.s * 0.45, 0, 0, Math.PI * 2); g.fill(); g.stroke();
    }
  }

  /** Kegel: k = 0 steht, 1 liegt (in Richtung dir). */
  private drawPin(x: number, y: number, k: number, dir: number, koenig: boolean) {
    const g = this.ctx;
    const base = this.P(x, y);
    const tip = this.P(x + Math.cos(dir) * PIN_LEN * k, y + Math.sin(dir) * PIN_LEN * k);
    const tx = tip.x, ty = tip.y - PIN_H * (1 - k) * tip.s;
    const wBase = PIN_R * 2 * base.s;
    // Schatten
    g.fillStyle = 'rgba(0,0,0,.25)';
    g.beginPath(); g.ellipse(base.x, base.y, wBase * 0.7, wBase * 0.25, 0, 0, Math.PI * 2); g.fill();
    g.lineCap = 'round';
    // Körper (unten dick, oben dünn)
    const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
    const seg = (t0: number, t1: number, w: number, col: string) => {
      g.strokeStyle = col; g.lineWidth = Math.max(1, w);
      g.beginPath(); g.moveTo(lerp(base.x, tx, t0), lerp(base.y, ty, t0)); g.lineTo(lerp(base.x, tx, t1), lerp(base.y, ty, t1)); g.stroke();
    };
    seg(0.05, 0.5, wBase, '#f4efe4');
    seg(0.45, 0.72, wBase * 0.55, '#f4efe4');
    seg(0.6, 0.68, wBase * 0.6, koenig ? '#f2c230' : '#c8302a');
    seg(0.72, 0.95, wBase * 0.75, '#f4efe4');
    g.lineCap = 'butt';
  }
  private drawBall(x: number, y: number, alpha: number) {
    const g = this.ctx;
    const p = this.P(x, y);
    const r = BALL_R * p.s;
    g.globalAlpha = alpha;
    g.fillStyle = 'rgba(0,0,0,.3)';
    g.beginPath(); g.ellipse(p.x, p.y, r, r * 0.35, 0, 0, Math.PI * 2); g.fill();
    const grd = g.createRadialGradient(p.x - r * 0.35, p.y - r * 1.35, r * 0.1, p.x, p.y - r, r);
    grd.addColorStop(0, '#9b6a44'); grd.addColorStop(1, '#3b2213');
    g.fillStyle = grd;
    g.beginPath(); g.arc(p.x, p.y - r, r, 0, Math.PI * 2); g.fill();
    g.globalAlpha = 1;
  }
}
