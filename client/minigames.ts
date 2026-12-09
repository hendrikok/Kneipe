// Zehn Trink-Minispiele. Jedes entscheidet per Geschicklichkeit, wie groß der Schluck wird.
import { DrinkDifficulty, LEVEL_LABEL, MAX_SIP, MINIGAME_TITLE, MiniGameId, SipFail } from '../shared/types';
import { esc } from './ui';
import { HOW_TO } from './howto';

export interface Outcome { quality: number; fail?: SipFail }
interface Rect { x: number; y: number; w: number; h: number }

const pick = <T,>(d: DrinkDifficulty, leicht: T, mittel: T, schwer: T): T => (d === 'leicht' ? leicht : d === 'mittel' ? mittel : schwer);
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v));

const GOLD = '#ffcf6e';
const MUTED = '#bfa98b';
const GREEN = '#6fcf6a';
const RED = '#ff5a4a';

export { HOW_TO };

/** Kurzer Text für den Spieler, wenn ein Versuch schiefgeht. */
export const FAIL_SHORT: Record<SipFail, string> = {
  verschluckt: 'Verschluckt! 🤧 Nur genippt',
  daneben: 'Daneben! Nur genippt',
  verschuettet: 'Verschüttet! 💦 Nur genippt',
  takt: 'Aus dem Takt! Nur genippt',
  luft: 'Keine Luft mehr! 🤧 Nur genippt',
  zufrueh: 'Zu früh! Nur genippt',
  umgekippt: 'Umgekippt! 🫨 Nur genippt',
};

function rr(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  r = Math.min(r, w / 2, h / 2);
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function text(g: CanvasRenderingContext2D, s: string, x: number, y: number, size: number, color: string, align: CanvasTextAlign = 'center', weight = 800) {
  g.font = `${weight >= 700 ? 600 : 400} ${size}px 'Pixelify Sans', ui-rounded, system-ui, sans-serif`;
  g.textAlign = align;
  g.textBaseline = 'middle';
  g.fillStyle = color;
  g.fillText(s, x, y);
}

/** Senkrechter Balken mit Füllstand. */
function bar(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, level: number, fill: string | CanvasGradient) {
  rr(g, x, y, w, h, 8);
  g.fillStyle = 'rgba(0,0,0,0.4)';
  g.fill();
  g.save();
  rr(g, x, y, w, h, 8);
  g.clip();
  g.fillStyle = fill;
  const fh = h * clamp(level, 0, 1);
  g.fillRect(x, y + h - fh, w, fh);
  g.restore();
  rr(g, x, y, w, h, 8);
  g.strokeStyle = 'rgba(255,255,255,0.45)';
  g.lineWidth = 1.5;
  g.stroke();
}

abstract class Game {
  running = false;
  /** Größte sinnvolle Qualität (wenn das Bier fast leer ist). */
  cap = 1;
  /** Größter Schluck (Anteil eines Biers), aus den Einstellungen. */
  maxSip = MAX_SIP;
  abstract readonly idleLabel: string;
  abstract readonly activeLabel: string;
  constructor(protected diff: DrinkDifficulty, protected done: (o: Outcome) => void) {}
  /** Neuer Versuch. */
  abstract reset(): void;
  abstract press(): void;
  release() {}
  abstract update(dt: number): void;
  abstract draw(g: CanvasRenderingContext2D, r: Rect): void;
  /** Wie groß der Schluck gerade wäre (0..1) – für die Anzeige im Glas. */
  preview() { return 0; }
}

// ---------------------------------------------------------------- 1. Ex-Meter
/** Halten lässt den Schluck exponentiell wachsen; eine wandernde rote Linie bedeutet Verschlucken. */
class ExMeter extends Game {
  idleLabel = 'Halten';
  activeLabel = 'Loslassen!';
  private m = 0;
  private t = Math.random() * 10;
  private ph = Math.random() * Math.PI * 2;
  private center = pick(this.diff, 0.78, 0.7, 0.62);
  private amp = pick(this.diff, 0.14, 0.2, 0.26);
  private speed = pick(this.diff, 1.0, 1.4, 1.9);
  private base = pick(this.diff, 0.14, 0.16, 0.19);
  private growth = pick(this.diff, 1.0, 1.15, 1.35);

  reset() {
    this.m = 0;
    this.running = false;
  }
  private limit() {
    const l = this.center + this.amp * Math.sin(this.t * this.speed + this.ph) + 0.06 * Math.sin(this.t * this.speed * 2.6 + 1);
    return clamp(l, 0.18, 0.97);
  }
  press() {
    if (this.running) return;
    this.running = true;
    this.m = 0;
  }
  release() {
    if (!this.running) return;
    this.running = false;
    if (this.m < 0.03) { this.m = 0; return; } // nur angetippt: zählt nicht
    this.done({ quality: this.m });
  }
  update(dt: number) {
    this.t += dt;
    if (!this.running) return;
    this.m += dt * (this.base + this.growth * this.m);
    if (this.m >= this.limit()) {
      this.running = false;
      this.done({ quality: 0, fail: 'verschluckt' });
    } else if (this.m >= this.cap) {
      // Bier ist leer getrunken
      this.m = this.cap;
      this.running = false;
      this.done({ quality: this.cap });
    }
  }
  preview() { return this.m; }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    const mw = 40, mx = r.x + r.w * 0.36 - mw / 2, my = r.y + 6, mh = r.h - 12;
    const grad = g.createLinearGradient(0, my + mh, 0, my);
    grad.addColorStop(0, GREEN);
    grad.addColorStop(0.6, '#f2c33b');
    grad.addColorStop(1, '#e4483b');
    bar(g, mx, my, mw, mh, this.m, grad);
    g.fillStyle = 'rgba(255,255,255,0.25)';
    for (const q of [0.25, 0.5, 0.75]) g.fillRect(mx + mw - 8, my + mh * (1 - q), 8, 1.5);
    const ly = my + mh * (1 - this.limit());
    g.fillStyle = '#ff3b2f';
    g.fillRect(mx - 12, ly - 2, mw + 24, 4);
    text(g, '🤧', mx - 26, ly, 16, '#fff');
    const pct = Math.round(Math.min(this.m, this.cap) * this.maxSip * 100);
    text(g, `${pct} %`, r.x + r.w * 0.76, r.y + r.h / 2 - 8, 30, GOLD);
    text(g, 'Schluck', r.x + r.w * 0.76, r.y + r.h / 2 + 18, 12, MUTED, 'center', 600);
  }
}

// ---------------------------------------------------------------- 2. Zielwasser
/** Ein Zeiger pendelt hin und her – im richtigen Moment stoppen. */
class Zielwasser extends Game {
  idleLabel = 'Stopp!';
  activeLabel = 'Stopp!';
  private pos = 0;
  private dir = 1;
  private t = 0;
  private zone = 0.5;
  private stopped = false;
  private width = pick(this.diff, 0.26, 0.2, 0.16);
  private speed = pick(this.diff, 1.0, 1.3, 1.6);
  private wobble = pick(this.diff, 0, 0.12, 0.2);

  reset() {
    this.zone = this.width / 2 + 0.05 + Math.random() * (1 - this.width - 0.1);
    this.pos = Math.random() < 0.5 ? 0 : 1;
    this.dir = this.pos === 0 ? 1 : -1;
    this.stopped = false;
    this.running = true; // der Zeiger läuft sofort
  }
  private quality() {
    const d = Math.abs(this.pos - this.zone);
    return d <= this.width / 2 ? 0.35 + 0.65 * (1 - d / (this.width / 2)) : 0;
  }
  press() {
    if (!this.running) return;
    this.running = false;
    this.stopped = true;
    const q = this.quality();
    this.done(q > 0 ? { quality: q } : { quality: 0, fail: 'daneben' });
  }
  update(dt: number) {
    this.t += dt;
    if (!this.running) return;
    this.pos += this.dir * this.speed * (1 + this.wobble * Math.sin(this.t * 3.1)) * dt;
    if (this.pos > 1) { this.pos = 2 - this.pos; this.dir = -1; }
    if (this.pos < 0) { this.pos = -this.pos; this.dir = 1; }
  }
  preview() { return this.quality(); }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    const bh = 42, by = r.y + r.h / 2 - bh / 2 + 10;
    const x0 = r.x + 6, bw = r.w - 12;
    rr(g, x0, by, bw, bh, 10);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fill();
    const zx = x0 + bw * (this.zone - this.width / 2), zw = bw * this.width;
    const zg = g.createLinearGradient(zx, 0, zx + zw, 0);
    zg.addColorStop(0, 'rgba(111,207,106,0.3)');
    zg.addColorStop(0.5, 'rgba(111,207,106,0.95)');
    zg.addColorStop(1, 'rgba(111,207,106,0.3)');
    g.fillStyle = zg;
    g.fillRect(zx, by, zw, bh);
    g.fillStyle = '#eaffdf';
    g.fillRect(x0 + bw * this.zone - 1, by, 2, bh);
    rr(g, x0, by, bw, bh, 10);
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = 1.5;
    g.stroke();
    const mx = x0 + bw * this.pos;
    g.fillStyle = this.stopped ? (this.quality() > 0 ? GREEN : RED) : '#fff';
    g.fillRect(mx - 2, by - 6, 4, bh + 12);
    g.beginPath();
    g.moveTo(mx - 9, by - 20);
    g.lineTo(mx + 9, by - 20);
    g.lineTo(mx, by - 7);
    g.closePath();
    g.fill();
    text(g, `Mitte = ${Math.round(this.maxSip * 100)} %`, r.x + r.w / 2, r.y + 12, 12, MUTED, 'center', 600);
  }
}

// ---------------------------------------------------------------- 3. Ruhige Hand
/** Den Schaum mit Gefühl im wandernden grünen Bereich halten. */
class RuhigeHand extends Game {
  idleLabel = 'Start (halten)';
  activeLabel = 'Halten = hoch';
  private T = 3.5;
  private width = pick(this.diff, 0.3, 0.24, 0.2);
  private acc = pick(this.diff, 1.6, 2.0, 2.3);
  private bandSpeed = pick(this.diff, 0.25, 0.4, 0.5);
  private bt = Math.random() * 20;
  private ph1 = Math.random() * Math.PI * 2;
  private ph2 = Math.random() * Math.PI * 2;
  private level = 0.5;
  private v = 0;
  private holding = false;
  private t = 0;
  private inside = 0;

  reset() {
    this.running = false;
    this.holding = false;
    this.t = 0;
    this.inside = 0;
    this.v = 0;
    this.level = this.center();
  }
  private center() {
    const A = 0.5 - this.width / 2 - 0.03;
    const w = this.bandSpeed / (A * 1.455);
    return 0.5 + A * (0.65 * Math.sin(w * this.bt + this.ph1) + 0.35 * Math.sin(2.3 * w * this.bt + this.ph2));
  }
  private isInside() {
    return Math.abs(this.level - this.center()) <= this.width / 2;
  }
  press() {
    this.holding = true;
    if (!this.running && this.t === 0) {
      this.running = true;
      this.level = this.center();
      this.v = 0;
    }
  }
  release() { this.holding = false; }
  update(dt: number) {
    this.bt += dt;
    if (!this.running) {
      if (this.t === 0) this.level = this.center(); // vor dem Start: fairer Beginn in der Mitte
      return;
    }
    const a = this.holding ? this.acc : -this.acc * 0.9;
    this.v = (this.v + a * dt) * Math.exp(-1.6 * dt);
    this.level += this.v * dt;
    if (this.level < 0) { this.level = 0; this.v = Math.max(0, this.v); }
    if (this.level > 1) { this.level = 1; this.v = Math.min(0, this.v); }
    this.t += dt;
    if (this.isInside()) this.inside += dt;
    if (this.t >= this.T) {
      this.running = false;
      this.holding = false;
      const q = Math.min(1, this.inside / this.T);
      this.done(q < 0.25 ? { quality: 0, fail: 'verschuettet' } : { quality: q });
    }
  }
  preview() { return Math.min(1, this.inside / this.T); }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    const tw = 60, tx = r.x + r.w * 0.34 - tw / 2, ty = r.y + 4, th = r.h - 22;
    const y = (v: number) => ty + th * (1 - v);
    rr(g, tx, ty, tw, th, 10);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fill();
    const c = this.center();
    const inside = this.isInside();
    g.fillStyle = inside ? 'rgba(111,207,106,0.6)' : 'rgba(111,207,106,0.3)';
    g.fillRect(tx, y(c + this.width / 2), tw, th * this.width);
    g.fillStyle = GREEN;
    g.fillRect(tx, y(c + this.width / 2), tw, 2);
    g.fillRect(tx, y(c - this.width / 2) - 2, tw, 2);
    rr(g, tx, ty, tw, th, 10);
    g.strokeStyle = 'rgba(255,255,255,0.45)';
    g.lineWidth = 1.5;
    g.stroke();
    rr(g, tx - 8, y(this.level) - 6, tw + 16, 12, 6);
    g.fillStyle = '#fff6dc';
    g.fill();
    // Zeit
    const p = this.running ? this.t / this.T : this.t >= this.T ? 1 : 0;
    g.fillStyle = 'rgba(255,255,255,0.15)';
    g.fillRect(r.x + 4, r.y + r.h - 7, r.w - 8, 5);
    g.fillStyle = GOLD;
    g.fillRect(r.x + 4, r.y + r.h - 7, (r.w - 8) * p, 5);
    text(g, `${Math.round(this.preview() * 100)} %`, r.x + r.w * 0.77, r.y + r.h / 2 - 12, 28, GOLD);
    text(g, 'im Ziel', r.x + r.w * 0.77, r.y + r.h / 2 + 12, 12, MUTED, 'center', 600);
  }
}

// ---------------------------------------------------------------- 4. Gluck-Gluck
/** Rhythmus: Glucks laufen auf einen Ring zu und müssen im Takt getroffen werden. */
class GluckGluck extends Game {
  idleLabel = 'Start';
  activeLabel = 'Gluck!';
  private N = 6;
  private interval = pick(this.diff, 0.62, 0.52, 0.42);
  private win = pick(this.diff, 0.18, 0.13, 0.09);
  private lead = 1.3;
  private t = 0;
  private notes: { at: number; acc: number | null }[] = [];
  private judge: { text: string; good: boolean; at: number } | null = null;

  reset() {
    this.running = false;
    this.t = 0;
    this.judge = null;
    this.notes = Array.from({ length: this.N }, (_, i) => ({ at: this.lead + i * this.interval, acc: null }));
  }
  press() {
    if (!this.running) {
      this.running = true;
      this.t = 0;
      return;
    }
    const n = this.notes.find((x) => x.acc === null);
    if (!n) return;
    const err = this.t - n.at;
    if (Math.abs(err) <= this.win) {
      n.acc = 0.3 + 0.7 * (1 - Math.abs(err) / this.win);
      this.judge = { text: n.acc > 0.8 ? 'Perfekt!' : 'Gut', good: true, at: this.t };
    } else if (err > -this.interval / 2) {
      n.acc = 0;
      this.judge = { text: 'Zu früh', good: false, at: this.t };
    }
    this.checkEnd();
  }
  update(dt: number) {
    if (!this.running) return;
    this.t += dt;
    for (const n of this.notes) {
      if (n.acc === null && this.t > n.at + this.win) {
        n.acc = 0;
        this.judge = { text: 'Verpasst', good: false, at: this.t };
      }
    }
    this.checkEnd();
  }
  private checkEnd() {
    if (!this.running || this.notes.some((n) => n.acc === null)) return;
    this.running = false;
    const misses = this.notes.filter((n) => n.acc === 0).length;
    const q = this.notes.reduce((a, n) => a + (n.acc ?? 0), 0) / this.N;
    this.done(misses >= 3 ? { quality: 0, fail: 'takt' } : { quality: q });
  }
  preview() { return this.notes.reduce((a, n) => a + (n.acc ?? 0), 0) / this.N; }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    const ly = r.y + r.h / 2 + 10;
    const x0 = r.x + 40;
    const pps = (r.w - 54) / this.lead;
    rr(g, r.x, ly - 24, r.w, 48, 24);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fill();
    // Ring (Ziel)
    g.lineWidth = 3;
    g.strokeStyle = GOLD;
    g.beginPath();
    g.arc(x0, ly, 17, 0, Math.PI * 2);
    g.stroke();
    if (this.judge?.good && this.t - this.judge.at < 0.3) {
      const k = (this.t - this.judge.at) / 0.3;
      g.strokeStyle = `rgba(111,207,106,${1 - k})`;
      g.beginPath();
      g.arc(x0, ly, 17 + 16 * k, 0, Math.PI * 2);
      g.stroke();
    }
    g.save();
    g.beginPath();
    g.rect(r.x, r.y, r.w, r.h);
    g.clip();
    for (const n of this.notes) {
      if (n.acc !== null && n.acc > 0) continue; // getroffen: weg
      const x = x0 + (n.at - this.t) * pps;
      if (x > r.x + r.w + 20 || x < r.x - 20) continue;
      const miss = n.acc === 0;
      const bg = g.createRadialGradient(x - 4, ly - 4, 1, x, ly, 12);
      bg.addColorStop(0, miss ? '#ffc2b8' : '#fff3c4');
      bg.addColorStop(1, miss ? '#c43a2c' : '#e3a21f');
      g.fillStyle = bg;
      g.beginPath();
      g.arc(x, ly, 12, 0, Math.PI * 2);
      g.fill();
    }
    g.restore();
    if (this.judge && this.t - this.judge.at < 0.7) text(g, this.judge.text, x0 + 4, ly - 40, 15, this.judge.good ? GREEN : '#ff8a7a', 'left');
    const hits = this.notes.filter((n) => n.acc !== null && n.acc > 0).length;
    text(g, `${hits}/${this.N}`, r.x + r.w - 6, r.y + 10, 14, MUTED, 'right');
  }
}

// ---------------------------------------------------------------- 5. Luft anhalten
/** Schnell tippen = schlucken, aber die Luft geht aus. Kurze Pausen = atmen. */
class LuftAnhalten extends Game {
  idleLabel = 'Schlucken!';
  activeLabel = 'Schlucken!';
  private T = 4;
  private perTap = pick(this.diff, 0.06, 0.06, 0.055);
  private airPerTap = pick(this.diff, 0.095, 0.11, 0.12);
  private breathe = pick(this.diff, 0.6, 0.5, 0.45);
  private t = 0;
  private drink = 0;
  private used = 0; // verbrauchte Luft (1 = keine Luft mehr)
  private lastTap = 0;

  reset() {
    this.running = false;
    this.t = 0;
    this.drink = 0;
    this.used = 0;
    this.lastTap = 0;
  }
  press() {
    if (!this.running) {
      this.running = true;
      this.t = 0;
    }
    this.drink += this.perTap;
    this.used += this.airPerTap;
    this.lastTap = this.t;
    if (this.used >= 1) {
      this.used = 1;
      this.running = false;
      this.done({ quality: 0, fail: 'luft' });
    } else if (this.drink >= Math.min(1, this.cap)) {
      this.drink = Math.min(1, this.cap);
      this.running = false;
      this.done({ quality: this.drink });
    }
  }
  private breathing() {
    return this.running && this.t - this.lastTap > 0.3;
  }
  update(dt: number) {
    if (!this.running) return;
    this.t += dt;
    this.used = Math.max(0, this.used - (this.breathing() ? this.breathe : 0.1) * dt);
    if (this.t >= this.T) {
      this.running = false;
      this.done({ quality: Math.min(1, this.drink) });
    }
  }
  preview() { return Math.min(1, this.drink); }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    const bw = 36, by = r.y + 4, bh = r.h - 30;
    const x1 = r.x + r.w * 0.25 - bw / 2, x2 = r.x + r.w * 0.75 - bw / 2;
    const dg = g.createLinearGradient(0, by + bh, 0, by);
    dg.addColorStop(0, '#d98510');
    dg.addColorStop(1, '#ffd66e');
    bar(g, x1, by, bw, bh, this.preview(), dg);
    text(g, 'Schluck', x1 + bw / 2, by + bh + 14, 12, MUTED, 'center', 600);
    const air = 1 - this.used;
    bar(g, x2, by, bw, bh, air, air > 0.5 ? GREEN : air > 0.25 ? '#f2c33b' : RED);
    text(g, this.breathing() ? 'atmen…' : 'Luft', x2 + bw / 2, by + bh + 14, 12, this.breathing() ? GREEN : MUTED, 'center', 600);
    const left = this.running ? Math.max(0, this.T - this.t) : this.t > 0 ? 0 : this.T;
    text(g, `${left.toFixed(1)} s`, r.x + r.w / 2, r.y + r.h / 2 - 6, 20, '#f6ead8');
  }
}

// ---------------------------------------------------------------- 6. Zapfhahn
/** Bier zapfen: halten füllt das Glas (immer schneller), loslassen im grünen Bereich. */
class Zapfhahn extends Game {
  idleLabel = 'Zapfen (halten)';
  activeLabel = 'Loslassen!';
  private level = 0;
  private foam = 0;
  private target = 0.7;
  private width = pick(this.diff, 0.2, 0.15, 0.11);
  private speed = pick(this.diff, 0.2, 0.26, 0.32);
  private result: 'ok' | 'bad' | null = null;

  reset() {
    this.level = 0;
    this.foam = 0;
    this.result = null;
    this.running = false;
    this.target = 0.58 + Math.random() * (0.88 - this.width / 2 - 0.58);
  }
  private quality() {
    const d = Math.abs(this.level - this.target);
    return d <= this.width / 2 ? 0.4 + 0.6 * (1 - d / (this.width / 2)) : 0;
  }
  press() {
    if (this.running || this.result) return;
    this.running = true;
  }
  release() {
    if (!this.running) return;
    this.running = false;
    if (this.level < 0.05) { this.level = 0; return; }
    const q = this.quality();
    if (q > 0) { this.result = 'ok'; this.done({ quality: q }); return; }
    if (this.level < this.target) { this.result = 'ok'; this.done({ quality: 0.25 * this.level / this.target }); return; } // zu wenig: kleiner Schluck
    this.result = 'bad';
    this.done({ quality: 0, fail: 'verschuettet' });
  }
  update(dt: number) {
    if (!this.running) { this.foam = Math.max(0, this.foam - dt * 0.2); return; }
    this.level += dt * this.speed * (1 + 1.4 * this.level);
    this.foam = Math.min(0.12, this.foam + dt * 0.15);
    if (this.level >= 1) {
      this.level = 1;
      this.running = false;
      this.result = 'bad';
      this.done({ quality: 0, fail: 'verschuettet' });
    }
  }
  preview() { return this.quality() || (this.level < this.target ? 0.25 * this.level / this.target : 0); }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    // Zapfhahn oben, darunter ein großes Glas
    const gw = Math.min(110, r.w * 0.42), gh = r.h - 34;
    const gx = r.x + r.w * 0.38 - gw / 2, gy = r.y + 30;
    g.fillStyle = '#b8a07a';
    g.fillRect(gx + gw / 2 - 26, r.y, 52, 10);
    g.fillRect(gx + gw / 2 - 5, r.y + 10, 10, 14);
    if (this.running) { g.fillStyle = '#f2b632'; g.fillRect(gx + gw / 2 - 2, r.y + 24, 4, gh * (1 - this.level) + 6); }
    g.save();
    rr(g, gx, gy, gw, gh, 6);
    g.clip();
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(gx, gy, gw, gh);
    const ty = gy + gh * (1 - this.target - this.width / 2);
    g.fillStyle = 'rgba(111,207,106,0.28)';
    g.fillRect(gx, ty, gw, gh * this.width);
    const lh = gh * this.level;
    const bg = g.createLinearGradient(0, gy, 0, gy + gh);
    bg.addColorStop(0, '#ffd66e');
    bg.addColorStop(1, '#d98510');
    g.fillStyle = bg;
    g.fillRect(gx, gy + gh - lh, gw, lh);
    g.fillStyle = '#fff8e8';
    g.fillRect(gx, gy + gh - lh - gh * this.foam, gw, gh * this.foam);
    g.restore();
    g.strokeStyle = GREEN;
    g.lineWidth = 2;
    g.setLineDash([5, 4]);
    for (const y of [ty, ty + gh * this.width]) { g.beginPath(); g.moveTo(gx - 6, y); g.lineTo(gx + gw + 6, y); g.stroke(); }
    g.setLineDash([]);
    rr(g, gx, gy, gw, gh, 6);
    g.strokeStyle = this.result === 'bad' ? RED : 'rgba(255,255,255,0.8)';
    g.lineWidth = 2.5;
    g.stroke();
    const pct = Math.round(Math.min(this.preview(), this.cap) * this.maxSip * 100);
    text(g, `${pct} %`, r.x + r.w * 0.8, r.y + r.h / 2 - 8, 26, GOLD);
    text(g, 'Schluck', r.x + r.w * 0.8, r.y + r.h / 2 + 16, 12, MUTED, 'center', 600);
  }
}

// ---------------------------------------------------------------- 7. Anstoßen
/** Zwei Gläser schwingen aufeinander zu – im Moment des Zusammenstoßens tippen. Dreimal. */
class Anstossen extends Game {
  idleLabel = 'Prost!';
  activeLabel = 'Prost!';
  private phase = 0;
  private hits: number[] = [];
  private speed = pick(this.diff, 1.5, 1.85, 2.2);
  private tol = pick(this.diff, 0.34, 0.27, 0.21);
  private flash = 0;
  private miss = false;

  reset() {
    this.phase = Math.random() * 0.3;
    this.hits = [];
    this.flash = 0;
    this.miss = false;
    this.running = true; // die Gläser schwingen sofort
  }
  /** Abstand der Gläser: 0 = berühren sich, 1 = ganz außen. */
  private gap() {
    return (1 + Math.cos(this.phase * Math.PI)) / 2;
  }
  press() {
    if (!this.running) return;
    const d = this.gap();
    if (d > this.tol) {
      this.running = false;
      this.miss = true;
      this.done({ quality: 0, fail: 'daneben' });
      return;
    }
    this.hits.push(1 - d / this.tol);
    this.flash = 0.25;
    this.phase = Math.round((this.phase - 1) / 2) * 2 + 1; // ab dem Berührpunkt wieder auseinander
    if (this.hits.length >= 3) {
      this.running = false;
      const avg = this.hits.reduce((a, b) => a + b, 0) / this.hits.length;
      this.done({ quality: 0.35 + 0.65 * avg });
    }
  }
  update(dt: number) {
    this.flash = Math.max(0, this.flash - dt);
    if (this.running) this.phase += dt * this.speed * (1 + 0.22 * this.hits.length);
  }
  preview() { return this.hits.length ? 0.35 + 0.65 * (this.hits.reduce((a, b) => a + b, 0) / this.hits.length) : 0; }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2 + 4;
    const d = this.gap();
    const off = 19 + d * (r.w / 2 - 55); // bei 0 berühren sich die Glasränder
    const mug = (x: number, flip: number) => {
      g.save();
      g.translate(x, cy);
      g.rotate(flip * (0.12 + d * 0.25));
      rr(g, -18, -32, 36, 60, 5);
      g.fillStyle = '#e8a62a';
      g.fill();
      g.fillStyle = '#fff8e8';
      g.fillRect(-18, -32, 36, 10);
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.lineWidth = 2;
      rr(g, -18, -32, 36, 60, 5);
      g.stroke();
      g.beginPath();
      g.arc(flip * -24, -2, 10, Math.PI / 2, Math.PI * 1.5, flip > 0);
      g.stroke();
      g.restore();
    };
    // Trefferzone in der Mitte
    g.fillStyle = `rgba(111,207,106,${0.12 + this.flash})`;
    g.fillRect(cx - 4 - this.tol * 30, r.y + 18, 8 + this.tol * 60, r.h - 30);
    mug(cx - off, 1);
    mug(cx + off, -1);
    if (this.flash > 0) text(g, 'KLONK!', cx, r.y + 14, 16, GOLD);
    for (let i = 0; i < 3; i++) {
      g.beginPath();
      g.arc(cx - 20 + i * 20, r.y + r.h - 6, 5, 0, Math.PI * 2);
      g.fillStyle = i < this.hits.length ? GREEN : this.miss && i === this.hits.length ? RED : 'rgba(255,255,255,0.2)';
      g.fill();
    }
  }
}

// ---------------------------------------------------------------- 8. Prost-Reflex
/** Warten, bis „PROST!“ erscheint – dann so schnell wie möglich tippen. Auf „Schwer“ gibt es Finten. */
class Reflex extends Game {
  idleLabel = 'Start';
  activeLabel = 'Warte…';
  private t = 0;
  private go = 0;
  private fake = -1;
  private shownAt = -1;
  private slow = pick(this.diff, 0.75, 0.6, 0.5);
  private reaction = -1;

  reset() {
    this.running = false;
    this.t = 0;
    this.shownAt = -1;
    this.reaction = -1;
    this.activeLabel = 'Warte…';
  }
  press() {
    if (!this.running) {
      if (this.reaction >= 0) return;
      this.running = true;
      this.t = 0;
      this.go = 1.3 + Math.random() * 2.4;
      this.fake = this.diff !== 'leicht' && Math.random() < (this.diff === 'schwer' ? 0.6 : 0.3) ? 0.4 + Math.random() * (this.go - 1.0) : -1;
      return;
    }
    if (this.t < this.go) {
      this.running = false;
      this.reaction = 0;
      this.done({ quality: 0, fail: 'zufrueh' });
      return;
    }
    this.running = false;
    this.reaction = this.t - this.go;
    const q = clamp(1 - (this.reaction - 0.22) / (this.slow - 0.22), 0.15, 1);
    this.done({ quality: q });
  }
  update(dt: number) {
    if (!this.running) return;
    this.t += dt;
    if (this.t >= this.go) this.activeLabel = 'PROST!';
    if (this.t - this.go > 2) { this.running = false; this.reaction = 2; this.done({ quality: 0.1 }); }
  }
  preview() { return this.running && this.t >= this.go ? clamp(1 - (this.t - this.go - 0.22) / (this.slow - 0.22), 0.15, 1) : 0; }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    const cx = r.x + r.w / 2, cy = r.y + r.h / 2;
    const live = this.running && this.t >= this.go;
    const faking = this.running && this.fake > 0 && this.t >= this.fake && this.t < this.fake + 0.45;
    rr(g, r.x + 4, r.y + 4, r.w - 8, r.h - 8, 14);
    g.fillStyle = live ? 'rgba(111,207,106,0.35)' : faking ? 'rgba(255,90,74,0.25)' : 'rgba(0,0,0,0.35)';
    g.fill();
    if (live) text(g, 'PROST! 🍻', cx, cy, 40, '#eaffdf');
    else if (faking) text(g, 'PROSIT?', cx, cy, 34, '#ffb3a8');
    else if (this.running) text(g, '…warten…', cx, cy, 24, MUTED);
    else if (this.reaction > 0 && this.reaction < 2) text(g, `${Math.round(this.reaction * 1000)} ms`, cx, cy, 34, GOLD);
    else if (this.reaction === 0) text(g, 'Zu früh!', cx, cy, 30, RED);
    else text(g, 'Tippen zum Start', cx, cy, 20, MUTED);
    text(g, this.diff === 'leicht' ? 'Nur bei „PROST!“ tippen' : 'Nur bei „PROST!“ – nicht bei Finten!', cx, r.y + r.h - 16, 12, MUTED, 'center', 600);
  }
}

// ---------------------------------------------------------------- 9. Bierdeckel-Turm
/** Ein Bierdeckel pendelt über dem Turm – fallen lassen, möglichst mittig. Drei Stück, der Versatz summiert sich. */
class Bierdeckel extends Game {
  idleLabel = 'Fallen lassen';
  activeLabel = 'Fallen lassen';
  private t = 0;
  /** Mittelpunkte der Deckel in Deckelbreiten; [0] ist der Untersetzer auf dem Tisch. */
  private stack: number[] = [0];
  private offs: number[] = [];
  private dropping: { x: number; y: number } | null = null;
  private speed = pick(this.diff, 1.3, 1.7, 2.1);
  private over = pick(this.diff, 0.6, 0.48, 0.4);
  private fell = false;

  reset() {
    this.t = Math.random() * 3;
    this.stack = [0];
    this.offs = [];
    this.dropping = null;
    this.fell = false;
    this.running = true;
  }
  private swing() { return Math.sin(this.t * this.speed * (1 + 0.2 * this.offs.length)) * 1.5; }
  press() {
    if (!this.running || this.dropping) return;
    this.dropping = { x: this.swing(), y: 0 };
  }
  update(dt: number) {
    if (!this.running) return;
    this.t += dt;
    if (!this.dropping) return;
    this.dropping.y += dt * 3.2;
    if (this.dropping.y < 1) return;
    const x = this.dropping.x;
    const top = this.stack[this.stack.length - 1];
    const off = Math.abs(x - top);
    this.dropping = null;
    this.stack.push(x);
    this.offs.push(off);
    // Schwerpunkt der oberen Deckel darf nicht über den Untersetzer hinausragen
    const upper = this.stack.slice(1);
    const com = upper.reduce((a, b) => a + b, 0) / upper.length;
    if (off > this.over || Math.abs(com) > 0.5) {
      this.fell = true;
      this.running = false;
      this.done({ quality: 0, fail: 'umgekippt' });
      return;
    }
    if (this.offs.length >= 3) {
      this.running = false;
      this.done({ quality: this.quality() });
    }
  }
  private quality() {
    if (!this.offs.length) return 0;
    const avg = this.offs.reduce((a, b) => a + b, 0) / this.offs.length;
    return clamp(1 - (0.7 * avg) / this.over, 0.3, 1);
  }
  preview() { return this.offs.length ? this.quality() : 0; }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    const cx = r.x + r.w / 2, base = r.y + r.h - 8;
    const dw = Math.min(80, r.w * 0.26), dh = 10;
    const coaster = (x: number, y: number, c: string) => {
      rr(g, cx + x * dw - dw / 2, y - dh, dw, dh, 4);
      g.fillStyle = c;
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.5)';
      g.lineWidth = 1;
      g.stroke();
    };
    g.fillStyle = '#6a4a2a';
    g.fillRect(r.x, base, r.w, 6);
    const last = this.stack[this.stack.length - 1];
    const tilt = this.fell ? (last < 0 ? -0.5 : 0.5) : 0;
    this.stack.forEach((x, i) => {
      g.save();
      if (tilt && i > 0) { g.translate(cx, base); g.rotate(tilt * i * 0.4); g.translate(-cx, -base); }
      coaster(x, base - i * dh, i === 0 ? '#c9a77a' : this.fell && i === this.stack.length - 1 ? RED : i % 2 ? '#e7d3a6' : '#d0b07a');
      g.restore();
    });
    if (this.running) {
      const topY = base - this.stack.length * dh; // Oberkante des Turms
      const sx = this.dropping ? this.dropping.x : this.swing();
      const startY = r.y + 24;
      const sy = this.dropping ? startY + (topY - startY) * this.dropping.y : startY;
      if (!this.dropping) {
        g.strokeStyle = 'rgba(255,255,255,0.3)';
        g.beginPath();
        g.moveTo(cx, r.y);
        g.lineTo(cx + sx * dw, sy - dh);
        g.stroke();
      }
      coaster(sx, sy, GOLD);
    }
    text(g, `${this.offs.length}/3`, r.x + r.w - 20, r.y + 12, 14, MUTED, 'center', 600);
  }
}

// ---------------------------------------------------------------- 10. Tresen-Rutsche
/** Glas über den Tresen schieben: Schwung holen, loslassen, im grünen Feld stehen bleiben. */
class Rutsche extends Game {
  idleLabel = 'Schwung holen (halten)';
  activeLabel = 'Loslassen!';
  private power = 0;
  private dir = 1;
  private pos = 0;
  private v = 0;
  private sliding = false;
  private zone = 0.7;
  private width = pick(this.diff, 0.2, 0.15, 0.11);
  private charge = pick(this.diff, 0.75, 0.95, 1.15);
  private result: 'ok' | 'bad' | null = null;
  private static FRICTION = 1.6;

  reset() {
    this.power = 0;
    this.dir = 1;
    this.pos = 0;
    this.v = 0;
    this.sliding = false;
    this.result = null;
    this.running = false;
    this.zone = 0.5 + Math.random() * (0.88 - this.width / 2 - 0.5);
  }
  private quality() {
    const d = Math.abs(this.pos - this.zone);
    return d <= this.width / 2 ? 0.4 + 0.6 * (1 - d / (this.width / 2)) : 0;
  }
  press() {
    if (this.running || this.sliding || this.result) return;
    this.running = true;
    this.power = 0;
    this.dir = 1;
  }
  release() {
    if (!this.running) return;
    this.running = false;
    if (this.power < 0.04) { this.power = 0; return; }
    // Kraft → Startgeschwindigkeit; Strecke = v² / (2·Reibung), volle Kraft rutscht über das Ende hinaus
    this.v = Math.sqrt(2 * Rutsche.FRICTION * 1.15 * this.power);
    this.sliding = true;
  }
  update(dt: number) {
    if (this.running) {
      // Kraftanzeige pendelt hoch und runter
      this.power += this.dir * this.charge * dt;
      if (this.power >= 1) { this.power = 1; this.dir = -1; }
      if (this.power <= 0) { this.power = 0; this.dir = 1; }
    }
    if (!this.sliding) return;
    this.pos += this.v * dt;
    this.v = Math.max(0, this.v - Rutsche.FRICTION * dt);
    if (this.pos > 1) {
      this.sliding = false;
      this.result = 'bad';
      this.done({ quality: 0, fail: 'verschuettet' });
    } else if (this.v <= 0) {
      this.sliding = false;
      const q = this.quality();
      this.result = q > 0 ? 'ok' : 'bad';
      this.done(q > 0 ? { quality: q } : { quality: 0, fail: 'daneben' });
    }
  }
  preview() { return this.sliding || this.result ? this.quality() : 0; }
  draw(g: CanvasRenderingContext2D, r: Rect) {
    const x0 = r.x + 4, x1 = r.x + r.w - 10, ty = r.y + r.h * 0.6;
    const bx = (p: number) => x0 + (x1 - x0) * p;
    g.fillStyle = '#5a3a20';
    g.fillRect(x0, ty, x1 - x0, 14);
    g.fillStyle = 'rgba(255,255,255,0.08)';
    g.fillRect(x0, ty, x1 - x0, 3);
    g.fillStyle = 'rgba(111,207,106,0.6)';
    g.fillRect(bx(this.zone - this.width / 2), ty - 2, (x1 - x0) * this.width, 5);
    g.fillStyle = RED;
    g.fillRect(x1, ty - 30, 4, 44);
    // Glas
    const gx = bx(Math.min(this.pos, 1.05));
    g.save();
    if (this.pos > 1) { g.translate(gx, ty); g.rotate((this.pos - 1) * 6); g.translate(-gx, -ty); }
    rr(g, gx - 10, ty - 30, 20, 30, 3);
    g.fillStyle = '#e8a62a';
    g.fill();
    g.fillStyle = '#fff8e8';
    g.fillRect(gx - 10, ty - 30, 20, 6);
    g.strokeStyle = this.result === 'bad' ? RED : this.result === 'ok' ? GREEN : 'rgba(255,255,255,0.8)';
    g.lineWidth = 2;
    rr(g, gx - 10, ty - 30, 20, 30, 3);
    g.stroke();
    g.restore();
    // Kraftbalken
    rr(g, x0, r.y + 6, (x1 - x0) * 0.6, 12, 6);
    g.fillStyle = 'rgba(0,0,0,0.4)';
    g.fill();
    const pg = g.createLinearGradient(x0, 0, x0 + (x1 - x0) * 0.6, 0);
    pg.addColorStop(0, GREEN);
    pg.addColorStop(1, RED);
    g.fillStyle = pg;
    g.fillRect(x0, r.y + 6, (x1 - x0) * 0.6 * this.power, 12);
    text(g, 'Schwung', x0 + (x1 - x0) * 0.6 + 34, r.y + 12, 12, MUTED, 'center', 600);
  }
}

const GAMES: Record<MiniGameId, new (d: DrinkDifficulty, done: (o: Outcome) => void) => Game> = {
  exmeter: ExMeter,
  zielwasser: Zielwasser,
  ruhigehand: RuhigeHand,
  gluckgluck: GluckGluck,
  luftanhalten: LuftAnhalten,
  zapfhahn: Zapfhahn,
  anstossen: Anstossen,
  reflex: Reflex,
  bierdeckel: Bierdeckel,
  rutsche: Rutsche,
};

export interface DrinkPanelOptions {
  game: MiniGameId;
  difficulty: DrinkDifficulty;
  /** Bier im Glas (0..1). */
  beer: number;
  /** Größter Schluck (Anteil eines Biers); Standard MAX_SIP. */
  maxSip?: number;
  /** Ein Schluck ist fertig. amount = Anteil des Biers. */
  onSip: (amount: number, choked: boolean, fail?: SipFail) => void;
  /** Nach jedem Versuch: welches Minispiel als Nächstes (sonst bleibt es gleich). */
  next?: () => MiniGameId;
  /** Nummer des ersten Schlucks (für die Anzeige „Schluck 2“). */
  firstSip?: number;
}

/** Rahmen um ein Minispiel: Glas, Spielfläche, großer Knopf, Rückmeldung. */
export class DrinkPanel {
  beer: number;
  private game: Game;
  private gameId: MiniGameId;
  private maxSip: number;
  private sipNo: number;
  private titleEl: HTMLElement;
  private howEl: HTMLElement;
  private stepEl: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private btn: HTMLButtonElement;
  private fb: HTMLElement;
  private raf = 0;
  private last = performance.now();
  private cooldown = 0;
  private time = 0;
  private pressed = false;
  private cw = 320;
  private readonly ch = 190;
  private dpr = 1;
  private cleanup: (() => void)[] = [];

  constructor(container: HTMLElement, private opts: DrinkPanelOptions) {
    this.beer = opts.beer;
    this.maxSip = opts.maxSip ?? MAX_SIP;
    this.gameId = opts.game;
    this.sipNo = opts.firstSip ?? 1;
    container.innerHTML = `<div class="mg">
      <div class="mg-head"><span class="mg-title">${esc(MINIGAME_TITLE[opts.game])}</span><span class="mg-tags">${opts.next ? '<span class="tag mg-step"></span>' : ''}<span class="tag">${LEVEL_LABEL[opts.difficulty]}</span></span></div>
      <p class="mg-how">${esc(HOW_TO[opts.game])}</p>
      <canvas class="mg-canvas"></canvas>
      <button type="button" class="btn primary mg-btn"></button>
      <div class="feedback"></div>
    </div>`;
    this.canvas = container.querySelector('.mg-canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.btn = container.querySelector('.mg-btn')!;
    this.fb = container.querySelector('.feedback')!;
    this.titleEl = container.querySelector('.mg-title')!;
    this.howEl = container.querySelector('.mg-how')!;
    this.stepEl = container.querySelector('.mg-step') ?? document.createElement('span');
    this.stepEl.textContent = `Schluck ${this.sipNo}`;
    this.game = this.makeGame(opts.game);

    const down = (e: Event) => { e.preventDefault(); this.press(); };
    const up = (e: Event) => { e.preventDefault(); this.release(); };
    for (const el of [this.btn, this.canvas]) {
      this.on(el, 'pointerdown', down);
      this.on(el, 'pointerup', up);
      this.on(el, 'pointerleave', up);
      this.on(el, 'pointercancel', up);
      this.on(el, 'contextmenu', (e) => e.preventDefault());
    }
    const isSpace = (e: KeyboardEvent) => (e.code === 'Space' || e.key === ' ') && !(e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement);
    this.on(window, 'keydown', (e) => {
      const k = e as KeyboardEvent;
      if (!isSpace(k)) return;
      k.preventDefault();
      if (!k.repeat) this.press();
    });
    this.on(window, 'keyup', (e) => {
      const k = e as KeyboardEvent;
      if (!isSpace(k)) return;
      k.preventDefault();
      this.release();
    });
    this.resize();
    if (typeof ResizeObserver !== 'undefined') {
      const ro = new ResizeObserver(() => this.resize());
      ro.observe(this.canvas);
      this.cleanup.push(() => ro.disconnect());
    }
    this.raf = requestAnimationFrame(this.loop);
  }

  private makeGame(id: MiniGameId): Game {
    const g = new GAMES[id](this.opts.difficulty, (o) => this.outcome(o));
    g.maxSip = this.maxSip;
    g.reset();
    return g;
  }

  /** Nächster Schluck: anderes Minispiel (Titel und Anleitung wechseln mit). */
  private nextGame() {
    this.sipNo++;
    this.stepEl.textContent = `Schluck ${this.sipNo}`;
    const id = this.opts.next?.();
    if (!id || id === this.gameId) return this.game.reset();
    this.gameId = id;
    this.titleEl.textContent = MINIGAME_TITLE[id];
    this.howEl.textContent = HOW_TO[id];
    this.game = this.makeGame(id);
    this.titleEl.classList.remove('flip');
    void this.titleEl.offsetWidth;
    this.titleEl.classList.add('flip');
  }

  private on(el: EventTarget, ev: string, fn: (e: Event) => void) {
    el.addEventListener(ev, fn);
    this.cleanup.push(() => el.removeEventListener(ev, fn));
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    this.cleanup.forEach((f) => f());
    this.cleanup = [];
  }

  private resize() {
    this.dpr = window.devicePixelRatio || 1;
    this.cw = Math.max(240, Math.round(this.canvas.clientWidth || 320));
    this.canvas.width = this.cw * this.dpr;
    this.canvas.height = this.ch * this.dpr;
  }

  private press() {
    if (this.cooldown > 0 || this.beer <= 0) return;
    this.pressed = true;
    this.game.press();
  }

  private release() {
    if (!this.pressed) return;
    this.pressed = false;
    this.game.release();
  }

  private outcome(o: Outcome) {
    const amount = o.fail ? 0 : Math.min(this.beer, o.quality * this.maxSip);
    const pct = Math.round(amount * 100);
    if (o.fail) this.feedback(FAIL_SHORT[o.fail], false);
    else this.feedback(o.quality >= 0.8 ? `Riesenschluck! ${pct} % 🍺` : o.quality >= 0.5 ? `Guter Schluck: ${pct} %` : `Kleiner Schluck: ${pct} %`, true);
    this.cooldown = o.fail ? 1.2 : 0.9;
    this.pressed = false;
    this.opts.onSip(amount, !!o.fail, o.fail);
  }

  private feedback(textStr: string, good: boolean) {
    this.fb.textContent = textStr;
    this.fb.className = `feedback ${good ? 'good' : 'bad'}`;
  }

  private loop = (now: number) => {
    const dt = Math.min(0.05, Math.max(0, (now - this.last) / 1000));
    this.last = now;
    this.time += dt;
    this.game.cap = clamp(this.beer / this.maxSip, 0.001, 1);
    if (this.cooldown > 0) {
      this.cooldown -= dt;
      if (this.cooldown <= 0) {
        this.cooldown = 0;
        if (this.opts.next) this.nextGame();
        else this.game.reset();
      }
    } else this.game.update(dt);
    const label = this.beer <= 0 ? 'Bier leer' : this.cooldown > 0 ? '…' : this.game.running ? this.game.activeLabel : this.game.idleLabel;
    if (this.btn.textContent !== label) this.btn.textContent = label;
    this.btn.classList.toggle('holding', this.pressed);
    this.btn.disabled = this.beer <= 0;
    this.draw();
    this.raf = requestAnimationFrame(this.loop);
  };

  private draw() {
    const g = this.ctx;
    g.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    g.clearRect(0, 0, this.cw, this.ch);
    const sip = this.game.running && this.cooldown <= 0 ? Math.min(this.beer, this.game.preview() * this.maxSip) : 0;
    this.drawGlass(g, 8, 18, 50, this.ch - 48, sip);
    this.game.draw(g, { x: 74, y: 10, w: this.cw - 82, h: this.ch - 20 });
  }

  private drawGlass(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, sip: number) {
    const beer = clamp(this.beer, 0, 1);
    g.save();
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + w, y);
    g.lineTo(x + w - 6, y + h);
    g.lineTo(x + 6, y + h);
    g.closePath();
    g.clip();
    g.fillStyle = 'rgba(255,255,255,0.06)';
    g.fillRect(x, y, w, h);
    const fillH = h * beer;
    const bg = g.createLinearGradient(0, y, 0, y + h);
    bg.addColorStop(0, '#ffd66e');
    bg.addColorStop(1, '#d98510');
    g.fillStyle = bg;
    g.fillRect(x, y + h - fillH, w, fillH);
    if (sip > 0) {
      g.fillStyle = 'rgba(255,255,255,0.55)';
      g.fillRect(x, y + h - fillH, w, h * sip);
    }
    if (beer > 0) {
      g.fillStyle = '#fff8e8';
      g.fillRect(x, y + h - fillH - 5, w, 6);
      g.fillStyle = 'rgba(255,255,255,0.5)';
      for (let i = 0; i < 6; i++) {
        const bx = x + 8 + ((i * 29) % (w - 16));
        const by = y + h - ((this.time * 35 + i * 41) % Math.max(1, fillH - 6));
        if (fillH > 10) { g.beginPath(); g.arc(bx, by, 1.5, 0, Math.PI * 2); g.fill(); }
      }
    }
    g.restore();
    g.strokeStyle = 'rgba(255,255,255,0.8)';
    g.lineWidth = 2.5;
    g.beginPath();
    g.moveTo(x, y);
    g.lineTo(x + 6, y + h);
    g.lineTo(x + w - 6, y + h);
    g.lineTo(x + w, y);
    g.stroke();
    text(g, `${Math.round(beer * 100)} %`, x + w / 2, y + h + 14, 12, MUTED, 'center', 700);
  }
}

/** Für Tests: ein Minispiel ohne Oberfläche. */
export function createMiniGame(id: MiniGameId, difficulty: DrinkDifficulty, done: (o: Outcome) => void) {
  const g = new GAMES[id](difficulty, done);
  g.reset();
  return g;
}
