// Billard (8-Ball): Tisch, Physik, Regeln und Bot-Stöße. Der Server rechnet jeden Stoß und schickt die Bilder
// der Bewegung an die Browser; die zeigen sie nur noch ab. Maße in cm (Turniertisch 254 × 127).
export const BW = 254, BH = 127, BR = 2.86;
/** Kugeln: 0 = Weiße, 1–7 Volle, 8 = Schwarze, 9–15 Halbe. */
export type BGroup = 'voll' | 'halb';
export const groupOf = (n: number): BGroup | null => (n >= 1 && n <= 7 ? 'voll' : n >= 9 && n <= 15 ? 'halb' : null);
export const BALL_COLOR = ['#f4f1e6', '#f2c230', '#2456c9', '#d8382f', '#6a3fb0', '#f07a22', '#1f8a4c', '#8a2b1e', '#151515', '#f2c230', '#2456c9', '#d8382f', '#6a3fb0', '#f07a22', '#1f8a4c', '#8a2b1e'];
/** Öffnungen der Taschen: Ecken (Abstand vom Eck entlang der Bande) und Mitteltaschen (halbe Breite). */
const CORNER_GAP = 7.2, SIDE_GAP = 5.6;
/** Taschen: Mittelpunkt und Fangradius. */
export const POCKETS: { x: number; y: number; r: number }[] = [
  { x: -1.2, y: -1.2, r: 5.6 }, { x: BW / 2, y: -2.6, r: 5.2 }, { x: BW + 1.2, y: -1.2, r: 5.6 },
  { x: -1.2, y: BH + 1.2, r: 5.6 }, { x: BW / 2, y: BH + 2.6, r: 5.2 }, { x: BW + 1.2, y: BH + 1.2, r: 5.6 },
];
/** Zielpunkte für Bots (etwas in der Taschenöffnung). */
const AIM: { x: number; y: number }[] = [
  { x: 1.6, y: 1.6 }, { x: BW / 2, y: 0.4 }, { x: BW - 1.6, y: 1.6 }, { x: 1.6, y: BH - 1.6 }, { x: BW / 2, y: BH - 0.4 }, { x: BW - 1.6, y: BH - 1.6 },
];
/** Fußpunkt (Spitze des Dreiecks) und Kopflinie (Anstoß aus dem „Küchen“-Bereich links davon). */
export const FOOT = { x: BW * 0.75, y: BH / 2 };
export const HEAD_X = BW * 0.25;
export const MAX_SPEED = 620, MIN_SPEED = 30;

export type Balls = ({ x: number; y: number } | null)[];

/** Aufbau: Dreieck am Fußpunkt, die 8 in der Mitte, hinten links eine Volle, hinten rechts eine Halbe. */
export function rack(rnd: (n: number) => number = (n) => Math.floor(Math.random() * n)): Balls {
  const balls: Balls = Array(16).fill(null);
  balls[0] = { x: HEAD_X, y: BH / 2 };
  const spots: { x: number; y: number }[] = [];
  const dx = BR * Math.sqrt(3) + 0.02;
  for (let r = 0; r < 5; r++) for (let i = 0; i <= r; i++) spots.push({ x: FOOT.x + r * dx, y: FOOT.y + (i - r / 2) * (2 * BR + 0.02) });
  // Plätze: 0 = Spitze, 4 = Mitte (8), 10 = hinten oben, 14 = hinten unten
  const solids = [1, 2, 3, 4, 5, 6, 7], stripes = [9, 10, 11, 12, 13, 14, 15];
  const take = (arr: number[]) => arr.splice(rnd(arr.length), 1)[0]!;
  const at: number[] = Array(15).fill(0);
  at[4] = 8;
  at[10] = take(solids);
  at[14] = take(stripes);
  const rest = [...solids, ...stripes];
  for (let k = 0; k < 15; k++) if (!at[k]) at[k] = rest.splice(rnd(rest.length), 1)[0]!;
  at.forEach((n, k) => (balls[n] = { ...spots[k]! }));
  return balls;
}

export interface ShotEvents {
  /** Erste Kugel, die die Weiße berührt (null = keine). */
  first: number | null;
  /** Versenkte Kugeln in der Reihenfolge (0 = Weiße). */
  potted: number[];
  /** Hat nach dem ersten Kontakt eine Kugel eine Bande berührt? */
  rail: boolean;
}
export interface ShotSim { frames: number[][]; dt: number; balls: Balls; events: ShotEvents }

const STEP = 1 / 600, FRAME = 1 / 30;
/** Bremsen: fester Anteil (Rollreibung) plus Anteil der Geschwindigkeit. */
const DECEL = 24, DRAG = 0.22, E_BALL = 0.96, E_RAIL = 0.78;

function inGapY(y: number) { return y < CORNER_GAP || y > BH - CORNER_GAP; }
function inGapX(x: number) { return x < CORNER_GAP || x > BW - CORNER_GAP || Math.abs(x - BW / 2) < SIDE_GAP; }

/** Einen Stoß durchrechnen: angle in Bogenmaß, power 0…1. frames = alle 1/30 s die Lage (x·10, y·10; -1 = versenkt). */
export function simulate(start: Balls, angle: number, power: number): ShotSim {
  const p = start.map((b) => (b ? { x: b.x, y: b.y, vx: 0, vy: 0 } : null));
  const speed = MIN_SPEED + Math.max(0, Math.min(1, power)) * (MAX_SPEED - MIN_SPEED);
  p[0]!.vx = Math.cos(angle) * speed;
  p[0]!.vy = Math.sin(angle) * speed;
  const ev: ShotEvents = { first: null, potted: [], rail: false };
  const frames: number[][] = [];
  const snap = () => frames.push(p.flatMap((b) => (b ? [Math.round(b.x * 10), Math.round(b.y * 10)] : [-1, -1])));
  snap();
  let t = 0, nextFrame = FRAME;
  for (let step = 0; step < 600 * 40; step++) {
    let moving = false;
    for (const b of p) {
      if (!b) continue;
      const v = Math.hypot(b.vx, b.vy);
      if (v < 0.4) { b.vx = 0; b.vy = 0; continue; }
      moving = true;
      const nv = Math.max(0, v - (DECEL + DRAG * v) * STEP);
      b.vx *= nv / v; b.vy *= nv / v;
      b.x += b.vx * STEP; b.y += b.vy * STEP;
    }
    if (!moving) break;
    // Kugel gegen Kugel
    for (let i = 0; i < 16; i++) {
      const a = p[i];
      if (!a) continue;
      for (let j = i + 1; j < 16; j++) {
        const b = p[j];
        if (!b) continue;
        const dx = b.x - a.x, dy = b.y - a.y;
        const d2 = dx * dx + dy * dy;
        if (d2 >= 4 * BR * BR || d2 === 0) continue;
        // Genau zum Zeitpunkt der Berührung zurückrechnen: sonst stimmt bei festen Stößen (bis 1 cm pro Schritt)
        // die Stoßrichtung nicht und die Kugel läuft bis zu 9° neben die Ziellinie.
        const wx = b.vx - a.vx, wy = b.vy - a.vy, rw = dx * wx + dy * wy, w2 = wx * wx + wy * wy;
        let back = 0;
        if (rw < 0 && w2 > 0) back = Math.min(STEP * 2, (rw + Math.sqrt(rw * rw - w2 * (d2 - 4 * BR * BR))) / w2);
        a.x -= a.vx * back; a.y -= a.vy * back; b.x -= b.vx * back; b.y -= b.vy * back;
        const ex = b.x - a.x, ey = b.y - a.y, d = Math.hypot(ex, ey) || 1e-9, nx = ex / d, ny = ey / d;
        const rel = (a.vx - b.vx) * nx + (a.vy - b.vy) * ny;
        if (rel > 0) {
          const k = ((1 + E_BALL) / 2) * rel;
          a.vx -= k * nx; a.vy -= k * ny; b.vx += k * nx; b.vy += k * ny;
          if (ev.first === null && (i === 0 || j === 0)) ev.first = i === 0 ? j : i;
        }
        a.x += a.vx * back; a.y += a.vy * back; b.x += b.vx * back; b.y += b.vy * back;
        // falls sie (z. B. nach einer Kette) noch ineinander stecken: auseinanderschieben
        const fx = b.x - a.x, fy = b.y - a.y, f = Math.hypot(fx, fy);
        if (f < 2 * BR && f > 0) { const push = (2 * BR - f) / 2; a.x -= (fx / f) * push; a.y -= (fy / f) * push; b.x += (fx / f) * push; b.y += (fy / f) * push; }
      }
    }
    // Banden und Taschen
    for (let i = 0; i < 16; i++) {
      const b = p[i];
      if (!b) continue;
      if (POCKETS.some((q) => (b.x - q.x) ** 2 + (b.y - q.y) ** 2 < q.r * q.r) || b.x < -BR * 2 || b.x > BW + BR * 2 || b.y < -BR * 2 || b.y > BH + BR * 2) {
        p[i] = null;
        ev.potted.push(i);
        continue;
      }
      let hit = false;
      if (b.x < BR && !inGapY(b.y)) { b.x = BR; if (b.vx < 0) b.vx = -b.vx * E_RAIL; hit = true; }
      if (b.x > BW - BR && !inGapY(b.y)) { b.x = BW - BR; if (b.vx > 0) b.vx = -b.vx * E_RAIL; hit = true; }
      if (b.y < BR && !inGapX(b.x)) { b.y = BR; if (b.vy < 0) b.vy = -b.vy * E_RAIL; hit = true; }
      if (b.y > BH - BR && !inGapX(b.x)) { b.y = BH - BR; if (b.vy > 0) b.vy = -b.vy * E_RAIL; hit = true; }
      if (hit && ev.first !== null) ev.rail = true;
    }
    t += STEP;
    if (t >= nextFrame) { snap(); nextFrame += FRAME; }
  }
  snap();
  return { frames, dt: FRAME, balls: p.map((b) => (b ? { x: b.x, y: b.y } : null)), events: ev };
}

/** Frei zum Hinlegen der Weißen? (kitchen = nur links der Kopflinie, beim Anstoß) */
export function canPlace(balls: Balls, x: number, y: number, kitchen: boolean) {
  if (!(x >= BR && x <= BW - BR && y >= BR && y <= BH - BR)) return false;
  if (kitchen && x > HEAD_X) return false;
  return balls.every((b, i) => i === 0 || !b || (b.x - x) ** 2 + (b.y - y) ** 2 >= (2 * BR + 0.1) ** 2);
}
/** Freier Platz für die Weiße nach einem Foul: der Kopfpunkt oder so nah daran wie möglich (nie auf einer anderen Kugel). */
export function cueSpot(balls: Balls): { x: number; y: number } {
  for (let r = 0; r < BW; r += 0.5) {
    for (const [x, y] of [[HEAD_X - r, BH / 2], [HEAD_X, BH / 2 - r], [HEAD_X, BH / 2 + r], [HEAD_X + r, BH / 2]] as const) if (canPlace(balls, x, y, false)) return { x, y };
  }
  return { x: HEAD_X, y: BH / 2 };
}
/** Fußpunkt frei machen (für die 8 nach dem Anstoß): nach links rücken, bis Platz ist. */
export function spotBall(balls: Balls, n: number) {
  for (let x = FOOT.x; x < BW - BR; x += 0.5) if (canPlace(balls.map((b, i) => (i === n ? null : b)), x, FOOT.y, false)) { balls[n] = { x, y: FOOT.y }; return; }
  for (let x = FOOT.x; x > BR; x -= 0.5) if (canPlace(balls.map((b, i) => (i === n ? null : b)), x, FOOT.y, false)) { balls[n] = { x, y: FOOT.y }; return; }
}

/** Welche Kugeln darf der Spieler zuerst treffen? (null = offener Tisch: alles außer der 8) */
export function legalTargets(balls: Balls, group: BGroup | null): number[] {
  if (!group) return balls.map((b, i) => (b && i !== 0 && i !== 8 ? i : -1)).filter((i) => i > 0);
  const own = balls.map((b, i) => (b && groupOf(i) === group ? i : -1)).filter((i) => i > 0);
  return own.length ? own : balls[8] ? [8] : [];
}

// ---------------------------------------------------------------- Bots
const segDist = (ax: number, ay: number, bx: number, by: number, px: number, py: number) => {
  const vx = bx - ax, vy = by - ay;
  const l2 = vx * vx + vy * vy || 1;
  const t = Math.max(0, Math.min(1, ((px - ax) * vx + (py - ay) * vy) / l2));
  return Math.hypot(ax + t * vx - px, ay + t * vy - py);
};
const clear = (balls: Balls, ax: number, ay: number, bx: number, by: number, skip: number[]) =>
  balls.every((b, i) => !b || skip.includes(i) || segDist(ax, ay, bx, by, b.x, b.y) > 2 * BR - 0.05);

export interface BotShot { angle: number; power: number; place?: { x: number; y: number }; score: number }
/** Bester Stoß aus Sicht einer Lage (cue = Position der Weißen). */
function bestFrom(balls: Balls, cue: { x: number; y: number }, targets: number[]): BotShot | null {
  let best: BotShot | null = null;
  for (const t of targets) {
    const b = balls[t]!;
    for (const pk of AIM) {
      const tx = pk.x - b.x, ty = pk.y - b.y;
      const d2 = Math.hypot(tx, ty);
      if (d2 < 0.1) continue;
      const gx = b.x - (tx / d2) * 2 * BR, gy = b.y - (ty / d2) * 2 * BR;
      if (gx < BR || gx > BW - BR || gy < BR || gy > BH - BR) continue;
      const cx = gx - cue.x, cy = gy - cue.y;
      const d1 = Math.hypot(cx, cy);
      if (d1 < 0.5) continue;
      const cos = (cx * tx + cy * ty) / (d1 * d2);
      if (cos < 0.3) continue;
      if (!clear(balls, cue.x, cue.y, gx, gy, [0, t])) continue;
      if (!clear(balls, b.x, b.y, pk.x, pk.y, [0, t])) continue;
      const score = (cos * cos) / (1 + d1 / 120 + d2 / 120);
      if (!best || score > best.score) {
        const power = Math.max(0.22, Math.min(0.8, 0.16 + (d1 + d2 / Math.max(cos, 0.4)) / 330));
        best = { angle: Math.atan2(cy, cx), power, score };
      }
    }
  }
  return best;
}
export const BOT_AIM: Record<'leicht' | 'mittel' | 'schwer', number> = { leicht: 0.045, mittel: 0.02, schwer: 0.007 };
/** Bot-Stoß: Anstoß kräftig aufs Dreieck, sonst die leichteste Kugel; mit Ball in der Hand legt er sich die Weiße passend hin. */
export function botShot(balls: Balls, group: BGroup | null, inHand: boolean, kitchen: boolean, broken: boolean, skill: 'leicht' | 'mittel' | 'schwer', rnd = Math.random): BotShot {
  const noise = (s: number) => (rnd() + rnd() + rnd() - 1.5) * s * 1.4;
  if (!broken) {
    const place = inHand ? { x: HEAD_X - 4, y: BH / 2 + noise(6) } : undefined;
    const cue = place ?? balls[0]!;
    const apex = balls.reduce<{ x: number; y: number } | null>((m, b, i) => (b && i && (!m || b.x < m.x) ? b : m), null) ?? FOOT;
    return { angle: Math.atan2(apex.y - cue.y, apex.x - cue.x) + noise(0.01), power: 0.95 + rnd() * 0.05, place, score: 1 };
  }
  const targets = legalTargets(balls, group);
  let shot: BotShot | null = null;
  if (inHand) {
    // Weiße hinter eine gute Kugel legen
    for (const t of targets) {
      const b = balls[t]!;
      for (const pk of AIM) {
        const tx = pk.x - b.x, ty = pk.y - b.y, d = Math.hypot(tx, ty) || 1;
        for (const back of [22, 35, 50]) {
          const x = b.x - (tx / d) * (2 * BR + back), y = b.y - (ty / d) * (2 * BR + back);
          if (!canPlace(balls, x, y, kitchen)) continue;
          const s = bestFrom(balls, { x, y }, [t]);
          if (s && (!shot || s.score > shot.score)) shot = { ...s, place: { x, y } };
        }
      }
    }
    if (!shot) {
      for (let k = 0; k < 200 && !shot; k++) {
        const x = BR + rnd() * ((kitchen ? HEAD_X : BW) - 2 * BR), y = BR + rnd() * (BH - 2 * BR);
        if (canPlace(balls, x, y, kitchen)) shot = { ...(bestFrom(balls, { x, y }, targets) ?? safety(balls, { x, y }, targets)), place: { x, y } };
      }
    }
  } else shot = bestFrom(balls, balls[0]!, targets);
  shot ??= safety(balls, balls[0]!, targets);
  return { ...shot, angle: shot.angle + noise(BOT_AIM[skill]), power: Math.min(1, shot.power * (1 + noise(0.08))) };
}
/** Kein sicherer Stoß: die nächste erlaubte Kugel direkt anspielen. */
function safety(balls: Balls, cue: { x: number; y: number }, targets: number[]): BotShot {
  let t = targets[0] ?? 8, best = Infinity;
  for (const i of targets) { const b = balls[i]!; const d = Math.hypot(b.x - cue.x, b.y - cue.y) + (clear(balls, cue.x, cue.y, b.x, b.y, [0, i]) ? 0 : 400); if (d < best) { best = d; t = i; } }
  const b = balls[t] ?? FOOT;
  return { angle: Math.atan2(b.y - cue.y, b.x - cue.x), power: 0.45, score: 0 };
}

// ---------------------------------------------------------------- Regeln
export interface BillardState { balls: Balls; groups: Record<string, BGroup> | null; inHand: boolean; kitchen: boolean; broken: boolean }
export interface BillardOutcome {
  foul: string | null;
  /** Bleibt dran? */
  again: boolean;
  /** Spiel vorbei: true = Schütze gewinnt, false = Schütze verliert. */
  over: boolean | null;
  /** Neu zugeteilte Farbe des Schützen. */
  assigned: BGroup | null;
  text: string;
}
const NAME: Record<BGroup, string> = { voll: 'die Vollen', halb: 'die Halben' };
/** Regeln auf einen gerechneten Stoß anwenden (verändert state). shooter/other = Spieler-IDs. */
export function applyShot(state: BillardState, before: Balls, sim: ShotSim, shooter: string, other: string): BillardOutcome {
  const ev = sim.events;
  const mine = state.groups?.[shooter] ?? null;
  const ownLeftBefore = mine ? before.some((b, i) => b && groupOf(i) === mine) : true;
  const legal = legalTargets(before, mine);
  const breakShot = !state.broken;
  let foul: string | null = null;
  if (ev.potted.includes(0)) foul = 'Weiße versenkt';
  else if (ev.first === null) foul = 'keine Kugel getroffen';
  else if (!breakShot && !legal.includes(ev.first)) foul = ev.first === 8 ? 'die 8 zu früh angespielt' : 'zuerst eine fremde Kugel getroffen';
  state.balls = sim.balls.map((b) => (b ? { ...b } : null));
  state.broken = true;
  state.kitchen = false;
  const potted = ev.potted.filter((n) => n !== 0);
  let over: boolean | null = null, assigned: BGroup | null = null;
  if (potted.includes(8)) {
    if (breakShot) { spotBall(state.balls, 8); }
    else over = !foul && !!mine && !ownLeftBefore;
  }
  if (over === null && !foul && !state.groups) {
    const g = potted.map(groupOf).find((x) => x) ?? null;
    if (g && !breakShot) {
      assigned = g;
      state.groups = { [shooter]: g, [other]: g === 'voll' ? 'halb' : 'voll' };
    }
  }
  const now = state.groups?.[shooter] ?? null;
  const again = over === null && !foul && (now ? potted.some((n) => groupOf(n) === now) : potted.some((n) => n !== 8));
  if (foul) { state.inHand = true; if (!state.balls[0]) state.balls[0] = cueSpot(state.balls); }
  else state.inHand = false;
  const pots = potted.length ? `versenkt ${potted.join(', ')}` : 'nichts versenkt';
  const text = over === true ? 'versenkt die 8 – gewonnen!'
    : over === false ? (foul ? `versenkt die 8 mit Foul (${foul}) – verloren!` : 'versenkt die 8 zu früh – verloren!')
    : foul ? `Foul: ${foul}${potted.length ? ` (${pots})` : ''} – Ball in der Hand für den Gegner.`
    : `${pots}${assigned ? ` – spielt jetzt ${NAME[assigned]}` : ''}${again ? ' und bleibt dran.' : '.'}`;
  return { foul, again, over, assigned, text };
}
