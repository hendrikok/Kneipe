import { ALL_BOTTLES, cornerOf, onRedField } from './geometry';
import { BOTTLE_R, CORK_R, Chaos, Cork, DECEL, H, MAX_SPEED, Seat, TEAMS, Team, W } from './types';

/** Sonderregeln für die Physik (Chaos-Runden). */
export interface SimOpts {
  /** Gleitreibung statt DECEL. */
  decel?: number;
  /** Klebrige Bierlache: hier bremsen die Korken viel stärker. */
  puddle?: { x: number; y: number; r: number };
  /** Ständige Beschleunigung auf rollende Korken. */
  wind?: { x: number; y: number };
  /** Flip-Korken: Der geschossene Korken überschlägt sich und schlingert. */
  flip?: FlipOpts;
}

// ---- Flip-Korken: Wie in echt klappt der Korken beim Schnippen manchmal um und gerät außer Kontrolle ----
/** Chance pro Schuss. */
export const FLIP_CHANCE = 1 / 25;
/** Ab dieser Stärke (Anteil von MAX_SPEED, angezeigt als 100 %) flippt er immer. */
export const FLIP_FULL = 0.995;
export interface FlipOpts {
  /** Grundlegende Drift (rad/s): in welche Richtung er wegzieht. */
  curve: number;
  /** Schlingern (rad/s Ausschlag) und wie schnell (rad/s). */
  wobble: number;
  freq: number;
  phase: number;
  /** So lange (s) überschlägt er sich; danach rutscht er normal weiter. */
  tumble: number;
}
/** Würfelt, ob der Schuss flippt. Wenn ja: verzogene Richtung und Stärke plus Schlinger-Werte für die Physik. */
export function rollFlip(vx: number, vy: number, rand: () => number = Math.random): { vx: number; vy: number; flip: FlipOpts } | null {
  let sp = Math.hypot(vx, vy);
  if (sp > MAX_SPEED) { vx *= MAX_SPEED / sp; vy *= MAX_SPEED / sp; sp = MAX_SPEED; }
  if (sp < 1 || (sp / MAX_SPEED < FLIP_FULL && rand() >= FLIP_CHANCE)) return null;
  const sgn = () => (rand() < 0.5 ? -1 : 1);
  // Verrutscht: 10–36° daneben, 60–105 % der Kraft
  const a = sgn() * (0.17 + rand() * 0.45);
  const k = 0.6 + rand() * 0.45;
  const c = Math.cos(a), s = Math.sin(a);
  return {
    vx: (vx * c - vy * s) * k,
    vy: (vx * s + vy * c) * k,
    flip: { curve: sgn() * (0.8 + rand() * 1.6), wobble: 1.5 + rand() * 2.5, freq: 8 + rand() * 8, phase: rand() * Math.PI * 2, tumble: 0.5 + rand() * 0.6 },
  };
}
/** Überschlagen bremst stärker als Gleiten. */
const FLIP_DRAG = 1.8;
export const PUDDLE_DRAG = 4;
export const SLICK_DECEL = DECEL * 0.55;

/** Physik-Regeln einer Chaos-Karte. */
export function chaosPhysics(c: Chaos | null | undefined): SimOpts {
  if (!c) return {};
  if (c.id === 'glatt') return { decel: SLICK_DECEL };
  if (c.id === 'bierlache' && c.puddle) return { puddle: c.puddle };
  if (c.id === 'wind' && c.wind) return { wind: c.wind };
  return {};
}

export interface SimResult {
  ids: string[];
  frames: number[][];
  final: Record<string, { x: number; y: number; onTable: boolean }>;
  /** Leberknaller: Korken, die nach dem Schuss neu auf dem roten Feld hinter den Flaschen liegen (egal, auf welchem Weg). */
  goals: { id: string; team: Team }[];
  /** Korken, die über die Tischkante geflogen sind. */
  offTable: string[];
  /** Geräusche für den Client: Frame, Art, Stärke 0–1. */
  events: SimEvent[];
  /** Ruhende Korken, die auf einer Ecke lagen und angestoßen wurden (mit Ecke). */
  cornerTouches: { id: string; corner: Seat }[];
}

export interface SimEvent { f: number; type: 'cork' | 'bottle' | 'goal' | 'off'; v: number }

interface Body { id: string; x: number; y: number; vx: number; vy: number; active: boolean; off: boolean; fall: number }

const DT = 1 / 240;
const FRAME_EVERY = 4; // 60 fps
const MAX_STEPS = 240 * 12;
const E_CORK = 0.85;
const E_BOTTLE = 0.55;
/** So lange fliegt ein Korken nach dem Verlassen des Tisches noch sichtbar weiter (in Simulationsschritten). */
const FALL_STEPS = 60;

const r1 = (n: number) => Math.round(n * 10) / 10;

/** Simuliert einen Schuss. Rein deterministisch. */
export function simulate(corks: Cork[], shooterId: string, vx: number, vy: number, opts: SimOpts = {}): SimResult {
  const baseDecel = opts.decel ?? DECEL;
  const pud = opts.puddle;
  const wind = opts.wind;
  const flip = opts.flip;
  const sp = Math.hypot(vx, vy);
  if (sp > MAX_SPEED) { vx *= MAX_SPEED / sp; vy *= MAX_SPEED / sp; }

  const bodies: Body[] = corks
    .filter((k) => k.onTable)
    .map((k) => ({ id: k.id, x: k.x, y: k.y, vx: k.id === shooterId ? vx : 0, vy: k.id === shooterId ? vy : 0, active: true, off: false, fall: 0 }));

  const res: SimResult = { ids: bodies.map((b) => b.id), frames: [], final: {}, goals: [], offTable: [], cornerTouches: [], events: [] };
  let step = 0;
  const ev = (type: SimEvent['type'], speed: number) => {
    if (res.events.length < 60) res.events.push({ f: Math.ceil(step / FRAME_EVERY), type, v: Math.min(1, speed / MAX_SPEED) });
  };
  // Leberknaller: Wer schon vor dem Schuss auf einem roten Feld lag, zählt dort nicht nochmal.
  // Für den Sound merken wir uns, wann ein Korken ein rotes Feld zum ersten Mal berührt hat.
  const redKey = (id: string, t: Team) => `${id}:${t}`;
  const redBefore = new Set<string>();
  for (const b of bodies) for (const t of TEAMS) if (onRedField(t, b)) redBefore.add(redKey(b.id, t));
  const redFirst = new Map<string, { f: number; v: number }>();
  const snap = () => res.frames.push(bodies.flatMap((b) => (b.active ? [r1(b.x), r1(b.y)] : [NaN, NaN])));
  const touch = (b: Body) => {
    const c = cornerOf(b);
    if (c) res.cornerTouches.push({ id: b.id, corner: c });
  };
  snap();

  // Keine Bande, nirgends – auch nicht hinter dem Leberknaller: Wer über die Kante rutscht, fliegt vom Tisch.
  // Für die Animation fliegt er noch kurz weiter und verschwindet dann.
  const wall = (b: Body) => {
    if (!b.active || b.off) return;
    if (b.x < 0 || b.x > W || b.y < 0 || b.y > H) {
      ev('off', Math.hypot(b.vx, b.vy));
      b.off = true;
      b.fall = FALL_STEPS;
      res.offTable.push(b.id);
    }
  };
  for (step = 1; step <= MAX_STEPS; step++) {
    let moving = false;
    for (const b of bodies) {
      if (!b.active) continue;
      if (b.off) {
        b.x += b.vx * DT;
        b.y += b.vy * DT;
        if (--b.fall <= 0) b.active = false;
        moving = true;
        continue;
      }
      const s = Math.hypot(b.vx, b.vy);
      if (s === 0) continue;
      const inPuddle = !!pud && Math.hypot(b.x - pud.x, b.y - pud.y) < pud.r;
      const tumbling = !!flip && b.id === shooterId && step * DT < flip.tumble;
      const dec = baseDecel * (inPuddle ? PUDDLE_DRAG : 1) * (tumbling ? FLIP_DRAG : 1) * DT;
      if (s <= dec) { b.vx = 0; b.vy = 0; continue; }
      b.vx *= (s - dec) / s;
      b.vy *= (s - dec) / s;
      if (tumbling) {
        // Schlingern: Richtung dreht sich hin und her, Tempo bleibt
        const w = (flip.curve + flip.wobble * Math.sin(flip.phase + flip.freq * step * DT)) * DT;
        const c = Math.cos(w), sn = Math.sin(w);
        [b.vx, b.vy] = [b.vx * c - b.vy * sn, b.vx * sn + b.vy * c];
      }
      if (wind) { b.vx += wind.x * DT; b.vy += wind.y * DT; }
      const px = b.x;
      b.x += b.vx * DT;
      b.y += b.vy * DT;
      moving = true;

      for (const t of TEAMS) {
        const key = redKey(b.id, t);
        if (!redBefore.has(key) && !redFirst.has(key) && onRedField(t, b)) redFirst.set(key, { f: Math.ceil(step / FRAME_EVERY), v: Math.min(1, s / MAX_SPEED) });
      }
      wall(b);
    }

    // Kollisionen Korken–Korken
    for (let i = 0; i < bodies.length; i++) {
      const a = bodies[i];
      if (!a.active || a.off) continue;
      for (let j = i + 1; j < bodies.length; j++) {
        const b = bodies[j];
        if (!b.active || b.off) continue;
        let dx = b.x - a.x, dy = b.y - a.y;
        const d = Math.hypot(dx, dy);
        if (d >= 2 * CORK_R) continue;
        if (d === 0) { dx = 1; dy = 0; } else { dx /= d; dy /= d; }
        const ov = (2 * CORK_R - d) / 2;
        a.x -= dx * ov; a.y -= dy * ov; b.x += dx * ov; b.y += dy * ov;
        const rel = (b.vx - a.vx) * dx + (b.vy - a.vy) * dy;
        if (rel < 0) {
          // Nur ein ruhig liegender Korken gilt als „berührt“.
          const aRest = a.vx === 0 && a.vy === 0;
          const bRest = b.vx === 0 && b.vy === 0;
          const j2 = (-(1 + E_CORK) * rel) / 2;
          a.vx -= j2 * dx; a.vy -= j2 * dy; b.vx += j2 * dx; b.vy += j2 * dy;
          if (-rel > 15) ev('cork', -rel);
          if (aRest) touch(a);
          if (bRest) touch(b);
          moving = true;
        }
      }
      // Kollision mit Flaschen (fest)
      for (const f of ALL_BOTTLES) {
        let dx = a.x - f.x, dy = a.y - f.y;
        const d = Math.hypot(dx, dy);
        if (d >= CORK_R + BOTTLE_R || d === 0) continue;
        dx /= d; dy /= d;
        a.x = f.x + dx * (CORK_R + BOTTLE_R);
        a.y = f.y + dy * (CORK_R + BOTTLE_R);
        const vn = a.vx * dx + a.vy * dy;
        if (vn < 0) { a.vx -= (1 + E_BOTTLE) * vn * dx; a.vy -= (1 + E_BOTTLE) * vn * dy; if (-vn > 15) ev('bottle', -vn); }
      }
    }

    for (const b of bodies) wall(b); // auch nach dem Wegdrücken bei Kollisionen
    if (step % FRAME_EVERY === 0) snap();
    if (!moving) break;
  }
  snap();

  for (const b of bodies) res.final[b.id] = { x: b.x, y: b.y, onTable: b.active && !b.off };
  // Leberknaller: am Ende neu auf einem roten Feld (berühren reicht). Daneben oder hinten runter zählt nicht.
  for (const b of bodies) {
    const f = res.final[b.id];
    if (!f.onTable) continue;
    for (const t of TEAMS) {
      const key = redKey(b.id, t);
      if (redBefore.has(key) || !onRedField(t, f)) continue;
      res.goals.push({ id: b.id, team: t });
      const first = redFirst.get(key) ?? { f: res.frames.length - 1, v: 0.3 };
      res.events.push({ f: first.f, type: 'goal', v: first.v });
    }
  }
  res.events.sort((p, q) => p.f - q.f);
  return res;
}
