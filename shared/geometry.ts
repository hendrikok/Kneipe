import {
  BOTTLE_R, CORK_R, CORNER_R, Cork, GAP, GOAL_X, H, Seat, SEATS, TEAMS, Team, W, otherTeam,
} from './types';

export interface Pt { x: number; y: number }
export interface Zone { points: number; poly: Pt[] }

const CY = H / 2;
// Aufbau wie auf dem Leberschuss-Brett: ein Keil vor dem Tor, durch schmale Linien in 3 | 2 | 1 geteilt.
const APEX = 898; // Spitze des 3er-Dreiecks (rechte Seite), direkt vor den Flaschen
const SLOPE = 0.8; // halbe Breite pro Einheit Abstand zur Spitze
const half = (x: number) => (APEX - x) * SLOPE;
const Z3_END = 805; // 3er: 898 … 805
const Z2_START = 797; // 2er: 797 … 700
const Z2_END = 700;
const Z1_START = 692; // 1er: 692 … breiteste Stelle bei 600 … Spitze bei 535
const Z1_WIDEST = 600;
const Z1_TIP = 535;

function trap(x1: number, x2: number): Pt[] {
  return [
    { x: x1, y: CY - half(x1) },
    { x: x2, y: CY - half(x2) },
    { x: x2, y: CY + half(x2) },
    { x: x1, y: CY + half(x1) },
  ];
}

// Zonen vor dem blauen Tor (rechts). Für Rot wird gespiegelt.
const BLUE_ZONES: Zone[] = [
  { points: 3, poly: [{ x: APEX, y: CY }, { x: Z3_END, y: CY + half(Z3_END) }, { x: Z3_END, y: CY - half(Z3_END) }] },
  { points: 2, poly: trap(Z2_END, Z2_START) },
  {
    points: 1,
    poly: [
      { x: Z1_START, y: CY - half(Z1_START) },
      { x: Z1_WIDEST, y: CY - half(Z1_WIDEST) },
      { x: Z1_TIP, y: CY },
      { x: Z1_WIDEST, y: CY + half(Z1_WIDEST) },
      { x: Z1_START, y: CY + half(Z1_START) },
    ],
  },
];

export function centroid(poly: Pt[]): Pt {
  return { x: poly.reduce((a, p) => a + p.x, 0) / poly.length, y: poly.reduce((a, p) => a + p.y, 0) / poly.length };
}

const mirror = (z: Zone): Zone => ({ points: z.points, poly: z.poly.map((p) => ({ x: W - p.x, y: p.y })) });

/** Zonen im Feld des Teams (vor dessen Leberknaller). */
export const ZONES: Record<Team, Zone[]> = { blau: BLUE_ZONES, rot: BLUE_ZONES.map(mirror) };

export function bottles(team: Team): Pt[] {
  const off = GAP / 2 + BOTTLE_R;
  return [{ x: GOAL_X[team], y: CY - off }, { x: GOAL_X[team], y: CY + off }];
}
export const ALL_BOTTLES: Pt[] = [...bottles('rot'), ...bottles('blau')];

/**
 * Das rote Feld hinter einem Leberknaller (wie auf dem Brett): breiter Balken an der Tischkante
 * und ein schmaler Steg zwischen den Flaschen bis zur Torlinie.
 */
export const RED_FIELD_SIZE = { half: 80, notch: BOTTLE_R + 6 };
function redField(team: Team): Pt[][] {
  const { half, notch } = RED_FIELD_SIZE;
  const by = GAP / 2 + BOTTLE_R;
  const xb = GOAL_X.rot - notch, sy = by - notch;
  const rect = (x0: number, x1: number, y0: number, y1: number): Pt[] => [{ x: x0, y: y0 }, { x: x1, y: y0 }, { x: x1, y: y1 }, { x: x0, y: y1 }];
  const polys = [rect(0, xb, CY - half, CY + half), rect(xb, GOAL_X.rot, CY - sy, CY + sy)];
  return team === 'rot' ? polys : polys.map((p) => p.map((q) => ({ x: W - q.x, y: q.y })));
}
export const RED_FIELD: Record<Team, Pt[][]> = { rot: redField('rot'), blau: redField('blau') };
/** Liegt der Korken (berührt er) das rote Feld hinter dem Leberknaller dieses Teams? */
export function onRedField(team: Team, p: Pt): boolean {
  return RED_FIELD[team].some((poly) => circleTouchesPoly(p, CORK_R, poly));
}

export const CORNER: Record<Seat, Pt> = {
  rot1: { x: 0, y: 0 },
  rot2: { x: 0, y: H },
  blau1: { x: W, y: 0 },
  blau2: { x: W, y: H },
};

const EDGE_MARGIN = 6;

/** Liegt der Mittelpunkt auf der abgerundeten Ecke des Spielers? */
export function inCornerZone(seat: Seat, p: Pt): boolean {
  const c = CORNER[seat];
  const u = Math.abs(p.x - c.x);
  const v = Math.abs(p.y - c.y);
  if (u < EDGE_MARGIN || v < EDGE_MARGIN || u > CORNER_R || v > CORNER_R) return false;
  if (p.x < 0 || p.x > W || p.y < 0 || p.y > H) return false;
  return (u - CORNER_R) ** 2 + (v - CORNER_R) ** 2 > CORNER_R * CORNER_R;
}

export function cornerOf(p: Pt): Seat | null {
  for (const s of SEATS) if (inCornerZone(s, p)) return s;
  return null;
}

export function defaultCorkPos(seat: Seat): Pt {
  const c = CORNER[seat];
  const o = (CORNER_R * (Math.SQRT2 - 1)) / 2 / Math.SQRT2;
  return { x: c.x === 0 ? o : W - o, y: c.y === 0 ? o : H - o };
}

export function onField(p: Pt): boolean {
  return p.x >= 0 && p.x <= W && p.y >= 0 && p.y <= H;
}

function distToSeg(p: Pt, a: Pt, b: Pt): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy)));
  return Math.hypot(p.x - (a.x + t * dx), p.y - (a.y + t * dy));
}

export function pointInPoly(p: Pt, poly: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i], b = poly[j];
    if ((a.y > p.y) !== (b.y > p.y) && p.x < ((b.x - a.x) * (p.y - a.y)) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}

/** Berührt der Korken das Feld auch nur mit einer kleinen Ecke? */
export function circleTouchesPoly(c: Pt, r: number, poly: Pt[]): boolean {
  if (pointInPoly(c, poly)) return true;
  for (let i = 0; i < poly.length; i++) if (distToSeg(c, poly[i], poly[(i + 1) % poly.length]) < r) return true;
  return false;
}

/** Punkte eines Korkens: höchste berührte Zone im gegnerischen Feld. */
/** In welchem Feld liegt der Korken (Feld = vor dem Tor dieses Teams) und wie viel ist es wert? */
export function zoneHit(k: Pt & { onTable: boolean }): { field: Team; points: number } | null {
  if (!k.onTable) return null;
  let hit: { field: Team; points: number } | null = null;
  for (const field of TEAMS) for (const z of ZONES[field]) {
    if (circleTouchesPoly(k, CORK_R, z.poly) && (!hit || z.points > hit.points)) hit = { field, points: z.points };
  }
  return hit;
}

/** Punkte, die dieser Korken seinem eigenen Team bringt (liegt er im gegnerischen Feld). */
export function corkPoints(k: Cork): number {
  const h = zoneHit(k);
  return h && h.field !== k.team ? h.points : 0;
}

/** Punkte, die dieser Korken den Gegnern schenkt (liegt er im eigenen Feld). */
export function corkGift(k: Cork): number {
  const h = zoneHit(k);
  return h && h.field === k.team ? h.points : 0;
}

/**
 * Wertung: Jeder Korken, der in einem Feld liegt, zählt für das Team, das auf dieses Feld spielt –
 * egal, wem er gehört. Wer seinen eigenen Korken ins eigene Feld schiebt, schenkt dem Gegner Punkte.
 */
export function roundScore(corks: Cork[]): Record<Team, number> {
  const s: Record<Team, number> = { rot: 0, blau: 0 };
  for (const k of corks) {
    const h = zoneHit(k);
    if (h) s[otherTeam(h.field)] += h.points;
  }
  return s;
}

/** Ist die Position für einen Korken auf der Ecke erlaubt (keine Überlappung)? */
export function validCornerPos(seat: Seat, p: Pt, corks: Cork[], selfId: string): boolean {
  if (!inCornerZone(seat, p)) return false;
  return corks.every((k) => k.id === selfId || !k.onTable || Math.hypot(k.x - p.x, k.y - p.y) >= 2 * CORK_R - 0.5);
}
