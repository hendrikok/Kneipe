// Schnipp-Steuerung: Korken auf der Ecke verschieben, dann wie eine Schleuder ziehen und loslassen.
import { Pt, validCornerPos } from '../shared/geometry';
import { Cork, MAX_SPEED, Seat } from '../shared/types';
import { View } from './render';

export interface ShotTarget {
  /** Der Korken, der jetzt geschnippt werden darf (sonst null). */
  cork(): Cork | null;
  canMove(): boolean;
  /** Ecke, auf der verschoben werden darf. */
  seat(): Seat;
  corks(): Cork[];
  shoot(x: number, y: number, vx: number, vy: number): void;
  /** Live-Vorschau (z. B. für die anderen Spieler). */
  preview?(p: { x: number; y: number; vx: number; vy: number } | null): void;
  hint?(text: string): void;
  /** Promille-Modus: wie stark die Richtung wackelt (Bogenmaß, 0 = nüchtern). */
  wobble?(): number;
}

export class ShotInput {
  localCork: Pt | null = null;
  /** Gezogene Richtung ohne Wackeln. */
  private raw: { vx: number; vy: number } | null = null;
  private born = performance.now();
  private drag: { mode: 'move' | 'aim'; startX: number; startY: number; off: Pt; id: number } | null = null;
  private lastPreview = 0;
  private detach: () => void;

  constructor(private canvas: HTMLCanvasElement, private view: () => View | null, private target: ShotTarget) {
    const down = (e: PointerEvent) => this.down(e);
    const move = (e: PointerEvent) => this.move(e);
    const up = (e: PointerEvent) => this.up(e);
    const cancel = () => this.cancel();
    canvas.addEventListener('pointerdown', down);
    canvas.addEventListener('pointermove', move);
    canvas.addEventListener('pointerup', up);
    canvas.addEventListener('pointercancel', cancel);
    this.detach = () => {
      canvas.removeEventListener('pointerdown', down);
      canvas.removeEventListener('pointermove', move);
      canvas.removeEventListener('pointerup', up);
      canvas.removeEventListener('pointercancel', cancel);
    };
  }

  /** Schuss, wie er jetzt losginge – im Promille-Modus wackelt die Richtung (und etwas die Kraft). */
  get aim(): { vx: number; vy: number } | null {
    const a = this.raw;
    const amp = this.target.wobble?.() ?? 0;
    if (!a || amp <= 0) return a;
    const t = (performance.now() - this.born) / 1000;
    const ang = amp * (0.65 * Math.sin(t * 2.3) + 0.35 * Math.sin(t * 5.1 + 1.3));
    const pw = 1 + (amp / 0.2) * 0.08 * Math.sin(t * 3.7 + 0.4);
    const c = Math.cos(ang) * pw, si = Math.sin(ang) * pw;
    const vx = a.vx * c - a.vy * si, vy = a.vx * si + a.vy * c;
    const sp = Math.hypot(vx, vy);
    return sp > MAX_SPEED ? { vx: (vx / sp) * MAX_SPEED, vy: (vy / sp) * MAX_SPEED } : { vx, vy };
  }

  destroy() {
    this.detach();
  }

  reset() {
    this.localCork = null;
    this.raw = null;
    this.drag = null;
  }

  /** Aktuelle Position des eigenen Korkens (verschoben oder original). */
  corkPos(): Pt | null {
    const k = this.target.cork();
    return k ? this.localCork ?? { x: k.x, y: k.y } : null;
  }

  private pos(e: PointerEvent) {
    const r = this.canvas.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  }

  private down(e: PointerEvent) {
    const k = this.target.cork();
    const view = this.view();
    if (!k || !view || this.drag) return;
    const sp = this.pos(e);
    const wp = view.toWorld(sp.x, sp.y);
    const cp = this.localCork ?? k;
    const grab = Math.max(30, 34 / view.scale);
    try { this.canvas.setPointerCapture(e.pointerId); } catch { /* z. B. synthetische Events */ }
    const mode = this.target.canMove() && Math.hypot(wp.x - cp.x, wp.y - cp.y) < grab ? 'move' : 'aim';
    this.drag = { mode, startX: sp.x, startY: sp.y, off: { x: cp.x - wp.x, y: cp.y - wp.y }, id: e.pointerId };
    if (mode === 'aim') this.target.hint?.('Ziehen – weg vom Ziel');
  }

  private move(e: PointerEvent) {
    const k = this.target.cork();
    const view = this.view();
    if (!this.drag || e.pointerId !== this.drag.id || !k || !view) return;
    const sp = this.pos(e);
    if (this.drag.mode === 'move') {
      const wp = view.toWorld(sp.x, sp.y);
      const want = { x: wp.x + this.drag.off.x, y: wp.y + this.drag.off.y };
      const from = this.localCork ?? { x: k.x, y: k.y };
      const seat = this.target.seat();
      const corks = this.target.corks();
      if (validCornerPos(seat, want, corks, k.id)) this.localCork = want;
      else {
        // so weit wie möglich in Richtung Finger schieben
        let lo = 0, hi = 1;
        for (let i = 0; i < 12; i++) {
          const m = (lo + hi) / 2;
          const p = { x: from.x + (want.x - from.x) * m, y: from.y + (want.y - from.y) * m };
          if (validCornerPos(seat, p, corks, k.id)) lo = m; else hi = m;
        }
        this.localCork = { x: from.x + (want.x - from.x) * lo, y: from.y + (want.y - from.y) * lo };
      }
    } else {
      const maxPx = Math.max(110, Math.min(200, 0.32 * Math.min(view.w, view.h)));
      const dx = this.drag.startX - sp.x, dy = this.drag.startY - sp.y;
      const len = Math.hypot(dx, dy);
      if (len < 4) this.raw = null;
      else {
        const a = view.toWorld(this.drag.startX, this.drag.startY), b = view.toWorld(sp.x, sp.y);
        const wx = a.x - b.x, wy = a.y - b.y;
        const wl = Math.hypot(wx, wy) || 1;
        const power = Math.min(1, len / maxPx);
        this.raw = { vx: (wx / wl) * power * MAX_SPEED, vy: (wy / wl) * power * MAX_SPEED };
      }
    }
    this.sendPreview();
  }

  private up(e: PointerEvent) {
    if (!this.drag || e.pointerId !== this.drag.id) return;
    const k = this.target.cork();
    const aim = this.aim;
    const mode = this.drag.mode;
    this.drag = null;
    this.raw = null;
    if (mode === 'aim' && aim && k && Math.hypot(aim.vx, aim.vy) > MAX_SPEED * 0.04) {
      const p = this.localCork ?? k;
      this.target.shoot(p.x, p.y, aim.vx, aim.vy);
    }
    this.target.preview?.(null);
  }

  private cancel() {
    this.drag = null;
    this.raw = null;
    this.target.preview?.(null);
  }

  private sendPreview() {
    if (!this.target.preview) return;
    const now = performance.now();
    if (now - this.lastPreview < 70) return;
    this.lastPreview = now;
    const p = this.corkPos();
    // Ganze Zahlen reichen für die Vorschau der anderen – spart Daten bei jedem Zielen
    if (p) this.target.preview({ x: Math.round(p.x), y: Math.round(p.y), vx: Math.round(this.aim?.vx ?? 0), vy: Math.round(this.aim?.vy ?? 0) });
  }
}
