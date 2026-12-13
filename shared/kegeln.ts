// Kegeln (Neun-Kegel, „In die Vollen“): Bahn, Physik und Bot-Würfe. Der Server rechnet jeden Wurf und schickt die
// Bilder der Bewegung an die Browser; die zeigen sie nur noch ab. Maße in cm, von oben gesehen:
// x = quer (Mitte 0), y = längs (0 = Abwurflinie, die Kegel stehen hinten bei PIN_Y).
export const LANE_W = 110, GUTTER = 14, LANE_LEN = 380;
export const BALL_R = 10, PIN_R = 5;
/** Mitte des Kegelstands (Raute) und Abstand der Kegel entlang einer Rautenseite. */
export const PIN_Y = 300, PIN_GAP = 30;
const D = PIN_GAP / Math.SQRT2;
/** Hinterkante der Bahn (dahinter der Kugelfang). */
export const BACK_Y = PIN_Y + 2 * D + 34;
/** Wie lang ein umgefallener Kegel liegt (von oben gesehen). */
export const PIN_LEN = 26;
/** Kugeln pro Runde und Runden pro Spiel. */
export const KEGEL_WUERFE = 3, KEGEL_RUNDEN = 3;
/** Größter Winkel beim Abwurf (Bogenmaß) und erlaubte Startstelle. */
export const MAX_ANGLE = 0.14;
export const START_X = LANE_W / 2 - BALL_R;
/** Kraft: im grünen Bereich läuft die Kugel sauber, darüber eiert sie (mehr Streuung). */
export const POWER_GOOD: [number, number] = [0.55, 0.85];

/** Kegelstand: 0 = Vorderkegel, 4 = König (Mitte), 8 = Hinterkegel. */
export const PINS: { x: number; y: number }[] = (() => {
  const out: { x: number; y: number; r: number }[] = [];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 3; j++) out.push({ x: (i - j) * D, y: PIN_Y + (i + j - 2) * D, r: i + j });
  return out.sort((a, b) => a.r - b.r || a.x - b.x).map(({ x, y }) => ({ x, y }));
})();
export const KOENIG = 4;
export const FRONT_Y = PIN_Y - 2 * D;

export interface KegelSim {
  /** Bilder (30 pro Sekunde): [Kugel x, Kugel y, dann je Kegel x, y]. */
  frames: number[][];
  dt: number;
  /** In welchem Bild ein Kegel umfällt (-1 = bleibt stehen) und in welche Richtung (Bogenmaß). */
  fall: number[];
  dir: number[];
  /** Kugel in der Rinne (ab Bild …, -1 = nein). */
  gutter: number;
  holz: number;
  kranz: boolean;
}

const STEP = 1 / 480, FRAME = 1 / 30;
const M_BALL = 5, M_PIN = 1, E_BP = 0.7, E_PP = 0.65, E_WALL = 0.3;
/** Ab dieser Geschwindigkeit nach einem Stoß kippt ein Kegel. */
const TOPPLE = 14;
const PIN_DECEL = 380, BALL_DECEL = 12;
/** Kippen dauert etwas: so lange nach dem Umfallen trifft die Kegelspitze ihre Nachbarn. */
const TIP_DELAY = 0.12;

export const ballSpeed = (power: number) => 240 + 560 * Math.max(0, Math.min(1, power));

/** Ein Wurf: Startstelle x0, Winkel (0 = gerade), Kraft 0…1. */
export function simulate(x0: number, angle: number, power: number): KegelSim {
  x0 = Math.max(-START_X, Math.min(START_X, x0));
  angle = Math.max(-MAX_ANGLE, Math.min(MAX_ANGLE, angle));
  const sp = ballSpeed(power);
  const b = { x: x0, y: 0, vx: Math.sin(angle) * sp, vy: Math.cos(angle) * sp, gone: false, gutter: false };
  const pins = PINS.map((p) => ({ x: p.x, y: p.y, vx: 0, vy: 0, down: false, at: -1, dir: 0, tip: -1, tipSp: 0, out: false }));
  const frames: number[][] = [];
  const snap = () => {
    const f = [r1(b.x), r1(b.y)];
    for (const p of pins) f.push(r1(p.x), r1(p.y));
    frames.push(f);
  };
  let gutterAt = -1, t = 0, nextFrame = 0, quiet = 0;
  const topple = (p: (typeof pins)[number], vx: number, vy: number) => {
    if (p.down) return;
    p.down = true;
    p.at = frames.length;
    p.dir = Math.atan2(vy, vx);
    p.tip = t + TIP_DELAY;
    p.tipSp = Math.hypot(vx, vy);
  };
  const half = LANE_W / 2, wall = half + GUTTER;
  while (t < 6) {
    if (t >= nextFrame) { snap(); nextFrame += FRAME; }
    // Kugel
    if (!b.gone) {
      const v = Math.hypot(b.vx, b.vy);
      if (v > 0) { const nv = Math.max(0, v - BALL_DECEL * STEP); b.vx *= nv / v; b.vy *= nv / v; }
      b.x += b.vx * STEP; b.y += b.vy * STEP;
      if (!b.gutter && Math.abs(b.x) > half) {
        // In die Rinne: läuft außen weiter und trifft nichts mehr
        b.gutter = true; gutterAt = frames.length;
        b.x = Math.sign(b.x) * (half + GUTTER / 2); b.vx = 0;
      }
      if (b.y > BACK_Y + BALL_R) b.gone = true;
      if (!b.gutter) for (const p of pins) {
        if (p.out) continue;
        const dx = p.x - b.x, dy = p.y - b.y, dist = Math.hypot(dx, dy), min = BALL_R + PIN_R;
        if (dist >= min || dist === 0) continue;
        const nx = dx / dist, ny = dy / dist;
        const rel = (b.vx - p.vx) * nx + (b.vy - p.vy) * ny;
        // auseinanderschieben
        const push = min - dist;
        p.x += nx * push * 0.85; p.y += ny * push * 0.85; b.x -= nx * push * 0.15; b.y -= ny * push * 0.15;
        if (rel <= 0) continue;
        const j = ((1 + E_BP) * rel) / (1 / M_BALL + 1 / M_PIN);
        b.vx -= (j / M_BALL) * nx; b.vy -= (j / M_BALL) * ny;
        p.vx += (j / M_PIN) * nx; p.vy += (j / M_PIN) * ny;
        if (Math.hypot(p.vx, p.vy) > TOPPLE) topple(p, p.vx, p.vy);
      }
    }
    // Kegel untereinander
    for (let i = 0; i < pins.length; i++) {
      const a = pins[i];
      if (a.out) continue;
      for (let k = i + 1; k < pins.length; k++) {
        const c = pins[k];
        if (c.out) continue;
        const dx = c.x - a.x, dy = c.y - a.y, dist = Math.hypot(dx, dy), min = 2 * PIN_R;
        if (dist >= min || dist === 0) continue;
        const nx = dx / dist, ny = dy / dist;
        const push = (min - dist) / 2;
        a.x -= nx * push; a.y -= ny * push; c.x += nx * push; c.y += ny * push;
        const rel = (a.vx - c.vx) * nx + (a.vy - c.vy) * ny;
        if (rel <= 0) continue;
        const j = ((1 + E_PP) * rel) / 2;
        a.vx -= j * nx; a.vy -= j * ny; c.vx += j * nx; c.vy += j * ny;
        if (Math.hypot(a.vx, a.vy) > TOPPLE) topple(a, a.vx, a.vy);
        if (Math.hypot(c.vx, c.vy) > TOPPLE) topple(c, c.vx, c.vy);
      }
    }
    // Kippende Kegel: die Spitze schlägt in Fallrichtung auf und reißt stehende Nachbarn mit
    for (const p of pins) {
      if (p.tip < 0 || t < p.tip) continue;
      p.tip = -1;
      const ux = Math.cos(p.dir), uy = Math.sin(p.dir);
      for (const q of pins) {
        if (q === p || q.down || q.out) continue;
        const rx = q.x - p.x, ry = q.y - p.y;
        const along = rx * ux + ry * uy;
        if (along < 0 || along > PIN_LEN + PIN_R) continue;
        const side = Math.abs(rx * uy - ry * ux);
        if (side > 2 * PIN_R) continue;
        const sp = Math.max(TOPPLE * 1.5, p.tipSp * 0.45);
        // Weg von der Mittellinie des fallenden Kegels
        const s = Math.sign(ux * ry - uy * rx) || 1;
        const kx = ux * 0.8 - uy * s * 0.6, ky = uy * 0.8 + ux * s * 0.6;
        const kl = Math.hypot(kx, ky);
        q.vx += (kx / kl) * sp; q.vy += (ky / kl) * sp;
        topple(q, q.vx, q.vy);
      }
    }
    // Rutschen, Wände
    let moving = !b.gone && !(b.y > BACK_Y);
    for (const p of pins) {
      if (p.out) continue;
      const v = Math.hypot(p.vx, p.vy);
      if (v > 0) {
        const nv = Math.max(0, v - PIN_DECEL * STEP);
        p.vx *= nv / v; p.vy *= nv / v;
        p.x += p.vx * STEP; p.y += p.vy * STEP;
        if (nv > 1) moving = true;
      }
      if (Math.abs(p.x) > half + PIN_R) {
        // In die Rinne gefallen: dort bleibt er liegen
        if (!p.down) topple(p, p.vx || Math.sign(p.x), p.vy);
        p.x = Math.sign(p.x) * Math.min(Math.abs(p.x), wall - PIN_R);
        if (Math.abs(p.x) >= wall - PIN_R) p.vx = -p.vx * E_WALL;
      }
      if (p.y > BACK_Y - PIN_R) { p.y = BACK_Y - PIN_R; p.vy = -Math.abs(p.vy) * E_WALL; }
      if (p.tip >= 0) moving = true;
    }
    t += STEP;
    if (!moving) { quiet += STEP; if (quiet > 0.4) break; } else quiet = 0;
  }
  snap();
  const holz = pins.filter((p) => p.down).length;
  const kranz = holz === 8 && !pins[KOENIG].down;
  return { frames, dt: FRAME, fall: pins.map((p) => p.at), dir: pins.map((p) => r2(p.dir)), gutter: gutterAt, holz, kranz };
}
const r1 = (n: number) => Math.round(n * 10) / 10;
const r2 = (n: number) => Math.round(n * 100) / 100;

/** Punkte für einen Wurf: Holz zählt, der Kranz (alle außer dem König) zählt 12. */
export const kegelPunkte = (holz: number, kranz: boolean) => (kranz ? 12 : holz);
export const kegelText = (holz: number, kranz: boolean) =>
  kranz ? 'Kranz! 👑' : holz === 9 ? 'Alle Neune! 🎉' : holz === 0 ? 'Pudel 🐩' : `${holz} Holz`;

/** Bester Treffpunkt auf Höhe des Vorderkegels (seitlich versetzt, „in die Gasse“). */
export const GASSE_X = 9;
/** Wurf eines Bots: Ziel neben dem Vorderkegel, gute Bots treffen genauer. */
export function botWurf(skill: 'leicht' | 'mittel' | 'schwer', rnd: () => number = Math.random): { x: number; angle: number; power: number } {
  const g = () => { let u = 0; while (!u) u = rnd(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * rnd()); };
  const x = (rnd() * 2 - 1) * 30;
  const tx = (rnd() < 0.5 ? -1 : 1) * GASSE_X;
  const sig = skill === 'schwer' ? 4 : skill === 'mittel' ? 8 : 15;
  const angle = Math.atan2(tx + g() * sig - x, FRONT_Y);
  const power = Math.max(0.3, Math.min(1, (skill === 'leicht' ? 0.6 : 0.75) + g() * (skill === 'schwer' ? 0.05 : 0.12)));
  return { x, angle, power };
}
