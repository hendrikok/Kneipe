// Bot-Gehirn: wählt Schüsse und Schluckgrößen je nach Stärkestufe.
import { Pt, ZONES, centroid, cornerOf, corkPoints, inCornerZone, onRedField, pointInPoly, roundScore } from '../shared/geometry';
import { SimOpts, simulate } from '../shared/physics';
import { BotLevel, CHOKE_SIP, Cork, DECEL, MAX_SIP, MAX_SPEED, Seat, otherTeam, seatTeam } from '../shared/types';

type Rng = () => number;

interface LevelCfg {
  /** Wie viele Ziele durchgerechnet werden (1 = einfach drauflos). */
  candidates: number;
  /** Wie oft jedes Ziel mit Zitterhand probegerechnet wird. */
  samples: number;
  /** Streuung beim Ausführen: Winkel (rad) und Kraft (relativ). */
  angleSd: number;
  powerSd: number;
  /** Gegnerische Korken aus dem eigenen Feld schießen. */
  defense: boolean;
  /** Wartende Gegner-Korken von ihrer Ecke schießen. */
  attackCorners: boolean;
}

const CFG: Record<BotLevel, LevelCfg> = {
  leicht: { candidates: 1, samples: 1, angleSd: 0.05, powerSd: 0.09, defense: false, attackCorners: false },
  mittel: { candidates: 6, samples: 1, angleSd: 0.03, powerSd: 0.055, defense: false, attackCorners: false },
  schwer: { candidates: 14, samples: 2, angleSd: 0.018, powerSd: 0.035, defense: true, attackCorners: true },
  profi: { candidates: 24, samples: 3, angleSd: 0.01, powerSd: 0.02, defense: true, attackCorners: true },
};

export function gauss(rng: Rng = Math.random): number {
  let u = 0, v = 0;
  while (u === 0) u = rng();
  while (v === 0) v = rng();
  return Math.sqrt(-2 * Math.log(u)) * Math.cos(2 * Math.PI * v);
}

function randomPointIn(poly: Pt[], rng: Rng): Pt {
  const xs = poly.map((p) => p.x), ys = poly.map((p) => p.y);
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  for (let i = 0; i < 40; i++) {
    const p = { x: x0 + (x1 - x0) * rng(), y: y0 + (y1 - y0) * rng() };
    if (pointInPoly(p, poly)) return p;
  }
  return centroid(poly);
}

interface Velocity { vx: number; vy: number }

function velocityFor(from: Pt, to: Pt, extra: number, decel = DECEL): Velocity {
  const dx = to.x - from.x, dy = to.y - from.y;
  const d = Math.hypot(dx, dy) || 1;
  const v = Math.min(MAX_SPEED, Math.sqrt(2 * decel * (d + extra)));
  return { vx: (dx / d) * v, vy: (dy / d) * v };
}

function noisy(v: Velocity, cfg: LevelCfg, rng: Rng): Velocity {
  const sp = Math.hypot(v.vx, v.vy);
  const ang = Math.atan2(v.vy, v.vx) + gauss(rng) * cfg.angleSd;
  const s = Math.max(0, Math.min(MAX_SPEED, sp * (1 + gauss(rng) * cfg.powerSd)));
  return { vx: Math.cos(ang) * s, vy: Math.sin(ang) * s };
}

/** Wie gut ist ein Schuss für das Team des Schützen? (Punkte-Differenz plus Taktik) */
export function evaluateShot(corks: Cork[], corkId: string, seat: Seat, v: Velocity, penalty: number, opts: SimOpts = {}): number {
  const team = seatTeam(seat), opp = otherTeam(team);
  const sim = simulate(corks, corkId, v.vx, v.vy, opts);
  const after = corks.map((k) => {
    const f = sim.final[k.id];
    if (!f) return k;
    const c: Cork = { ...k, x: f.x, y: f.y, onTable: f.onTable };
    if (k.id === corkId) { c.shot = true; c.team = team; c.shooter = seat; }
    return c;
  });
  const sc = roundScore(after);
  let value = sc[team] - sc[opp];
  for (const g of sim.goals) value += g.team === opp ? penalty * 0.35 : -penalty * 0.6;
  // Leberknaller im eigenen Tor wegschnippen: die Strafe verfällt
  for (const k of corks) {
    if (!k.onTable || !onRedField(team, k)) continue;
    const now = after.find((c) => c.id === k.id)!;
    if (!now.onTable || !onRedField(team, now)) value += penalty * 0.8;
  }
  // Wartende Korken von ihrer Ecke geschossen → der Spieler darf nicht mehr schnippen
  for (const before of corks) {
    if (before.shot || before.id === corkId || !before.onTable || !inCornerZone(before.owner, before)) continue;
    const now = after.find((k) => k.id === before.id)!;
    if (now.onTable && inCornerZone(now.owner, now)) continue;
    value += seatTeam(before.owner) === opp ? 1.6 : -1.6;
  }
  // Mein Korken auf der Ecke des Gegners schenkt ihm einen Bonus-Schuss
  const mine = after.find((k) => k.id === corkId)!;
  if (mine.onTable) {
    const c = cornerOf(mine);
    if (c && seatTeam(c) === opp) value -= 1.2;
  }
  return value;
}

/** Wählt den Schuss eines Bots. */
export function chooseShot(corks: Cork[], corkId: string, seat: Seat, level: BotLevel, penalty: number, rng: Rng = Math.random, opts: SimOpts = {}) {
  const cfg = CFG[level];
  const decel = opts.decel ?? DECEL;
  const cork = corks.find((k) => k.id === corkId)!;
  const team = seatTeam(seat), opp = otherTeam(team);
  const zones = ZONES[opp]; // [3, 2, 1]
  const targets: { p: Pt; extra: number }[] = [{ p: centroid(zones[0].poly), extra: 0 }];
  for (let i = 1; i < cfg.candidates; i++) {
    const r = rng();
    const z = r < 0.5 ? zones[0] : r < 0.8 ? zones[1] : zones[2];
    targets.push({ p: randomPointIn(z.poly, rng), extra: 0 });
  }
  if (cfg.candidates === 1) {
    // Leicht: zufälliges Feld, ohne nachzudenken
    const r = rng();
    const z = r < 0.4 ? zones[0] : r < 0.7 ? zones[1] : zones[2];
    targets[0] = { p: randomPointIn(z.poly, rng), extra: 0 };
  }
  if (cfg.defense) {
    for (const k of corks) if (k.onTable && k.shot && k.team === opp && corkPoints(k) > 0) targets.push({ p: k, extra: 140 });
  }
  if (cfg.defense) {
    // Leberknaller im eigenen Tor retten
    for (const k of corks) if (k.onTable && k.id !== corkId && onRedField(team, k)) targets.push({ p: k, extra: 120 });
  }
  if (cfg.attackCorners) {
    for (const k of corks) {
      if (k.id !== corkId && k.onTable && !k.shot && seatTeam(k.owner) === opp && inCornerZone(k.owner, k)) targets.push({ p: k, extra: 160 });
    }
  }

  let best = targets[0];
  if (targets.length > 1) {
    let bestValue = -Infinity;
    for (const t of targets) {
      const base = velocityFor(cork, t.p, t.extra, decel);
      let total = 0;
      for (let s = 0; s < cfg.samples; s++) total += evaluateShot(corks, corkId, seat, s === 0 ? base : noisy(base, cfg, rng), penalty, opts);
      const value = total / cfg.samples + rng() * 0.05; // bei Gleichstand etwas Abwechslung
      if (value > bestValue) { bestValue = value; best = t; }
    }
  }
  const shot = noisy(velocityFor(cork, best.p, best.extra, decel), cfg, rng);
  return { x: cork.x, y: cork.y, vx: shot.vx, vy: shot.vy };
}

/** Schluck eines Bots: je besser, desto größer und desto seltener verschluckt. */
export function botSip(level: BotLevel, beerLeft: number, rng: Rng = Math.random, maxSip = MAX_SIP): { amount: number; choked: boolean } {
  const table: Record<BotLevel, [number, number, number]> = {
    leicht: [0.25, 0.55, 0.22],
    mittel: [0.4, 0.72, 0.14],
    schwer: [0.55, 0.85, 0.09],
    profi: [0.68, 0.95, 0.05],
  };
  const [lo, hi, choke] = table[level];
  if (rng() < choke) return { amount: CHOKE_SIP, choked: true };
  const q = lo + (hi - lo) * rng();
  return { amount: Math.min(beerLeft, q * maxSip), choked: false };
}

/** Wie viel langsamer (> 1) bzw. schneller (< 1) als die Menschen am Tisch ein Bot trinkt. */
// Verschlucker kosten auch einen Schluck – das ist hier schon eingerechnet (Ziel: Leicht ≈ 1,35×, Mittel ≈ wie du, Schwer ≈ 0,85×, Profi ≈ 0,7×)
export const SIP_PACE: Record<BotLevel, number> = { leicht: 1.02, mittel: 0.82, schwer: 0.74, profi: 0.64 };

/**
 * Schluck eines Bots, angepasst an die Menschen am Tisch: refSips = so viele Schlücke brauchen sie
 * normalerweise für ein Bier (Angabe im Menü). Leichte Bots brauchen mehr Schlücke, Profis weniger.
 */
export function botSipFor(level: BotLevel, beerLeft: number, refSips: number, rng: Rng = Math.random, maxSip = MAX_SIP): { amount: number; choked: boolean } {
  const choke: Record<BotLevel, number> = { leicht: 0.22, mittel: 0.14, schwer: 0.09, profi: 0.05 };
  if (rng() < choke[level]) return { amount: CHOKE_SIP, choked: true };
  const mean = 1 / Math.max(1, refSips * SIP_PACE[level]);
  const amount = mean * (0.75 + 0.5 * rng());
  return { amount: Math.min(beerLeft, maxSip, amount), choked: false };
}

/**
 * Soll ein Bot-Team omern (der Gegner darf dann diese Runde nicht trinken)? Das geht nur einmal pro Spiel,
 * also am liebsten, wenn der Gegner sonst austrinken und gewinnen könnte.
 */
export function botOmer(level: BotLevel, oppOwed: number, oppBeerLeft: number, rng: Rng = Math.random, maxSip = MAX_SIP): boolean {
  if (oppOwed <= 0) return false;
  const couldFinish = oppOwed * maxSip * 0.8 >= oppBeerLeft;
  // [Gegner könnte austrinken, Gegner hat viele Schlücke (≥ 5)]
  const chance: Record<BotLevel, [number, number]> = {
    leicht: [0.5, 0.35],
    mittel: [0.8, 0.35],
    schwer: [0.95, 0.25],
    profi: [1, 0.15],
  };
  const [finish, many] = chance[level];
  if (couldFinish) return rng() < finish;
  if (oppOwed >= 5) return rng() < many;
  return level === 'leicht' && oppOwed >= 3 && rng() < 0.15; // Anfänger verschenken es auch mal früh
}

/** Denkpause eines Bots vor dem Schuss (ms). */
export function thinkTime(level: BotLevel, rng: Rng = Math.random): number {
  const base: Record<BotLevel, number> = { leicht: 1700, mittel: 2000, schwer: 2300, profi: 2500 };
  return base[level] + rng() * 1300;
}
