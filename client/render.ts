// Zeichnet das Spielfeld im Look des Leberschuss-Bretts: schwarzes Brett, gelbe Felder, rote T-Tore.
import { CORNER, Pt, RED_FIELD_SIZE, ZONES, bottles, centroid } from '../shared/geometry';
import { Brew } from '../shared/looks';
import { FLIP_FULL } from '../shared/physics';
import { BOTTLE_R, CORK_R, CORNER_R, Chaos, Cork, GAP, GOAL_X, H, MAX_SPEED, SEATS, Seat, TEAMS, TableTheme, Team, W, seatTeam } from '../shared/types';

// Neon-Teamfarben (wie im CSS: --rot, --blau)
export const COLORS: Record<Team, string> = { rot: '#ff4f5e', blau: '#3fc6ff' };
const DARK: Record<Team, string> = { rot: '#b3261e', blau: '#0f6a92' };
const CORNER_TINT: Record<Team, string> = { rot: 'rgba(255,79,94,0.5)', blau: 'rgba(63,198,255,0.45)' };
const GOAL_RED = '#e0322a';

/** Tisch-Looks: Rahmen, Brett, Felder, Linien. Das rote Tor bleibt immer rot. */
interface Palette {
  /** Holzrahmen oben → unten und Lampenlicht drumherum. */
  wood: [string, string, string];
  glow: string;
  board: [string, string];
  /** Felder, Ecken-Bögen, Kreuz. */
  field: string;
  /** Schriftzug und Rand (mit Alpha). */
  ink: (a: number) => string;
  pattern: 'none' | 'rauten' | 'dielen';
}
const rgba = (r: number, g: number, b: number) => (a: number) => `rgba(${r},${g},${b},${a})`;
export const PALETTE: Record<TableTheme, Palette> = {
  kneipe: { wood: ['#5a3a20', '#43291a', '#33200f'], glow: 'rgba(255,160,40,0.28)', board: ['#1d2024', '#15171a'], field: '#f2b632', ink: rgba(242, 182, 50), pattern: 'none' },
  biergarten: { wood: ['#a07a4c', '#86623a', '#6a4a29'], glow: 'rgba(255,240,190,0.22)', board: ['#24452c', '#16301d'], field: '#f1e6c6', ink: rgba(241, 230, 198), pattern: 'dielen' },
  wiesn: { wood: ['#b48a58', '#97703f', '#7a5830'], glow: 'rgba(120,180,255,0.25)', board: ['#1c3f78', '#112a55'], field: '#f5f8fc', ink: rgba(245, 248, 252), pattern: 'rauten' },
  // Korken-Shop: Neon-Kellerbar
  neon: { wood: ['#2a1640', '#1d0f2e', '#12081f'], glow: 'rgba(255,60,200,0.35)', board: ['#0d0b16', '#07060d'], field: '#3df2ff', ink: rgba(61, 242, 255), pattern: 'none' },
};
let P: Palette = PALETTE.kneipe;
const TABLE_PAD = 26;
const CY = H / 2;
const FONT = `ui-rounded, 'SF Pro Rounded', system-ui, sans-serif`; // Schriftzug auf dem Brett
const PIXEL = `'VT323', ui-monospace, monospace`; // Beschriftungen im Pixel-Look

/** Welt ↔ Bildschirm. Das eigene Tor liegt unten (Hochformat) bzw. links (Querformat). */
export class View {
  a = 1; b = 0; c = 0; d = 1; e = 0; f = 0; scale = 1;
  readonly portrait: boolean;
  constructor(public w: number, public h: number, side: Team, reserve?: { top?: number; bottom?: number }) {
    const portrait = (this.portrait = h > w * 1.05);
    const angle = portrait ? (side === 'rot' ? -Math.PI / 2 : Math.PI / 2) : side === 'rot' ? 0 : Math.PI;
    const fw = portrait ? H : W;
    const fh = portrait ? W : H;
    // Handy quer: wenig Höhe – Leiste oben schmal, unten nur die Knöpfe, damit das Feld groß bleibt
    const flat = !portrait && h < 520;
    // PC quer: Ansage-Leiste sitzt zwischen den Teamtafeln, oben reicht ein schmaler Rand
    const topReserve = reserve?.top ?? (portrait ? 120 : flat ? 50 : w >= 900 ? 78 : 96);
    const bottomReserve = reserve?.bottom ?? (portrait ? 96 : flat ? 40 : 52);
    const availH = Math.max(80, h - topReserve - bottomReserve);
    this.scale = Math.min((w - 16) / (fw + 2 * TABLE_PAD), availH / (fh + 2 * TABLE_PAD));
    const cos = Math.cos(angle) * this.scale, sin = Math.sin(angle) * this.scale;
    this.a = cos; this.b = sin; this.c = -sin; this.d = cos;
    const cx = w / 2, cy = topReserve + availH / 2;
    this.e = cx - (this.a * (W / 2) + this.c * (H / 2));
    this.f = cy - (this.b * (W / 2) + this.d * (H / 2));
  }
  toScreen(p: Pt): Pt {
    return { x: this.a * p.x + this.c * p.y + this.e, y: this.b * p.x + this.d * p.y + this.f };
  }
  toWorld(x: number, y: number): Pt {
    const det = this.a * this.d - this.b * this.c;
    const dx = x - this.e, dy = y - this.f;
    return { x: (this.d * dx - this.c * dy) / det, y: (-this.b * dx + this.a * dy) / det };
  }
  apply(ctx: CanvasRenderingContext2D, dpr: number) {
    ctx.setTransform(this.a * dpr, this.b * dpr, this.c * dpr, this.d * dpr, this.e * dpr, this.f * dpr);
  }
}

export interface Aim { from: Pt; vx: number; vy: number; ghost?: boolean; /** 🌿 Zielhilfe: Flugbahn und Endlagen angestoßener Korken. */ help?: { path: Pt[]; ends: Pt[] } | null }

export interface Scene {
  corks: Cork[];
  hidden: Set<string>;
  turn: { seat: Seat; corkId: string } | null;
  names: Partial<Record<Seat, string>>;
  aims: Aim[];
  time: number;
  /** Designs pro Platz (Korken des Besitzers, Flasche vor seiner Ecke). */
  looks?: Partial<Record<Seat, { cork: Brew; bottle: Brew }>>;
  theme?: TableTheme;
  /** Sonderregel der Runde: Bierlache und Wind sieht man auf dem Brett. */
  chaos?: Chaos | null;
  /** Läuft gerade die Zeitlupe? Dann mit Beschriftung. */
  replay?: string | null;
  /** Flip-Korken an: bei 100 % am Pfeil warnen. */
  flipWarn?: boolean;
  /** Flip-Korken: Drehwinkel des sich überschlagenden Korkens (rad). */
  flips?: Map<string, number>;
}

/** Bierlache, Wind oder frisch gewischter Tisch. */
function drawChaos(ctx: CanvasRenderingContext2D, c: Chaos, t: number) {
  ctx.save();
  if (c.id === 'bierlache' && c.puddle) {
    const { x, y, r } = c.puddle;
    ctx.beginPath();
    for (let i = 0; i <= 48; i++) {
      const a = (i / 48) * Math.PI * 2;
      const rr = r + Math.sin(a * 5 + 1.3) * 3 + Math.sin(a * 3) * 2;
      i ? ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr) : ctx.moveTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    const g = ctx.createRadialGradient(x - r * 0.3, y - r * 0.3, 4, x, y, r);
    g.addColorStop(0, 'rgba(250,190,60,0.85)');
    g.addColorStop(1, 'rgba(170,95,10,0.75)');
    ctx.fillStyle = g;
    ctx.fill();
    ctx.strokeStyle = 'rgba(110,60,5,0.8)';
    ctx.lineWidth = 2.5;
    ctx.stroke();
    // Schaumbläschen
    ctx.fillStyle = 'rgba(255,255,240,0.6)';
    for (let i = 0; i < 7; i++) {
      const a = i * 2.4 + t * 0.3;
      ctx.beginPath(); ctx.arc(x + Math.cos(a) * r * 0.55, y + Math.sin(a * 1.3) * r * 0.5, 2 + (i % 3), 0, Math.PI * 2); ctx.fill();
    }
  } else if (c.id === 'wind' && c.wind) {
    const dir = Math.sign(c.wind.y) || 1;
    ctx.strokeStyle = 'rgba(120,200,255,0.75)';
    ctx.lineWidth = 5;
    ctx.lineCap = 'round';
    for (const x of [260, 400, 600, 740]) {
      for (let k = 0; k < 3; k++) {
        const y = ((t * 60 * dir + k * (H / 3) + x) % H + H) % H;
        ctx.beginPath();
        ctx.moveTo(x - 12, y - dir * 8); ctx.lineTo(x, y + dir * 4); ctx.lineTo(x + 12, y - dir * 8);
        ctx.stroke();
      }
    }
  } else if (c.id === 'glatt') {
    // Glanzstreifen: frisch gewischt
    const off = (t * 80) % 400;
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    for (let x = -400 + off; x < W + 200; x += 400) {
      ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 90, 0); ctx.lineTo(x - 60, H); ctx.lineTo(x - 150, H); ctx.closePath(); ctx.fill();
    }
  }
  ctx.restore();
}

function poly(ctx: CanvasRenderingContext2D, pts: Pt[]) {
  ctx.beginPath();
  pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
  ctx.closePath();
}

function roundedPoly(ctx: CanvasRenderingContext2D, pts: Pt[], r: number) {
  const n = pts.length;
  const last = pts[n - 1], first = pts[0];
  ctx.beginPath();
  ctx.moveTo((last.x + first.x) / 2, (last.y + first.y) / 2);
  for (let i = 0; i < n; i++) {
    const p = pts[i], q = pts[(i + 1) % n];
    ctx.arcTo(p.x, p.y, q.x, q.y, r);
  }
  ctx.closePath();
}

/** Kronkorken je Biersorte: Rand, Kante und ein kleines Motiv auf dem Teamfarben-Kern. */
const CAP: Record<Brew, { stops: [string, string, string]; edge: string }> = {
  wiesn: { stops: ['#ffffff', '#9cc3ef', '#1d4f9a'], edge: '#123a73' },
  gluehwein: { stops: ['#ffd6c8', '#b0242e', '#4a0810'], edge: '#30050a' },
  pils: { stops: ['#fff6d0', '#d9b24a', '#8a6a1c'], edge: '#5c4410' },
  weizen: { stops: ['#ffffff', '#ece5d2', '#9c917a'], edge: '#6b634f' },
  radler: { stops: ['#fbffd0', '#d6e64a', '#6f8a1c'], edge: '#4a5c10' },
  alt: { stops: ['#f2c7a0', '#a3592a', '#4a2008'], edge: '#2e1404' },
  gold: { stops: ['#fffbe0', '#ffd23a', '#a8780a'], edge: '#6b4a02' },
  sekt: { stops: ['#ffffff', '#e8e0c0', '#9c9070'], edge: '#6b634f' },
};
/** Flaschen von oben: Glasfarbe und Kronkorken obendrauf. */
const GLASS: Record<Brew, { stops: [string, string, string]; neck: string; cap: string }> = {
  wiesn: { stops: ['#ffe08a', '#c98a1c', '#5a3a08'], neck: '#6a4410', cap: '#2f6fc4' },
  gluehwein: { stops: ['#e7738a', '#7a1020', '#2a040a'], neck: '#3a0710', cap: '#e8c060' },
  pils: { stops: ['#7fd06a', '#2a6a21', '#0f2a0b'], neck: '#16380f', cap: '#d9b24a' },
  weizen: { stops: ['#f0b860', '#9a5514', '#43200a'], neck: '#5a2f0c', cap: '#f1ecdf' },
  radler: { stops: ['#e4fbd6', '#94c982', '#3c6a30'], neck: '#4f7f40', cap: '#ffe34a' },
  alt: { stops: ['#b8742f', '#5a2f0c', '#2e1704'], neck: '#3b1e06', cap: '#d8402f' },
  gold: { stops: ['#fff3b0', '#d9a520', '#6b4a02'], neck: '#4a3402', cap: '#fff1a0' },
  // Sektflasche: dunkelgrünes Glas, Goldfolie, Drahtkorb
  sekt: { stops: ['#5f8f5a', '#1d3b1c', '#081407'], neck: '#c9a53a', cap: '#f4e2a0' },
};

function capMotif(ctx: CanvasRenderingContext2D, x: number, y: number, brew: Brew) {
  ctx.save();
  ctx.fillStyle = 'rgba(255,255,255,0.8)';
  ctx.strokeStyle = 'rgba(255,255,255,0.8)';
  ctx.lineWidth = 1.2;
  if (brew === 'pils' || brew === 'gold') {
    ctx.beginPath();
    for (let i = 0; i < 10; i++) {
      const a = -Math.PI / 2 + (i * Math.PI) / 5, r = i % 2 ? 1.6 : 4;
      i ? ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r) : ctx.moveTo(x + Math.cos(a) * r, y + Math.sin(a) * r);
    }
    ctx.closePath();
    ctx.fill();
  } else if (brew === 'weizen') {
    ctx.beginPath(); ctx.moveTo(x, y + 4.5); ctx.lineTo(x, y - 4.5); ctx.stroke();
    for (const dy of [-3, 0, 3]) for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.ellipse(x + s * 1.6, y + dy - 0.5, 1.3, 0.8, s * 0.6, 0, Math.PI * 2); ctx.fill();
    }
  } else if (brew === 'wiesn') {
    // Rauten wie auf der Wiesn
    for (const [dx, dy] of [[-2.2, 0], [2.2, 0], [0, -2.6], [0, 2.6]]) {
      ctx.beginPath(); ctx.moveTo(x + dx, y + dy - 2); ctx.lineTo(x + dx + 1.5, y + dy); ctx.lineTo(x + dx, y + dy + 2); ctx.lineTo(x + dx - 1.5, y + dy); ctx.closePath();
      ctx.fill();
    }
  } else if (brew === 'gluehwein') {
    // Schneeflocke
    for (let i = 0; i < 3; i++) {
      const a = (i * Math.PI) / 3, c = Math.cos(a), s = Math.sin(a);
      ctx.beginPath(); ctx.moveTo(x - c * 4.5, y - s * 4.5); ctx.lineTo(x + c * 4.5, y + s * 4.5); ctx.stroke();
    }
    ctx.beginPath(); ctx.arc(x, y, 1.2, 0, Math.PI * 2); ctx.fill();
  } else if (brew === 'radler') {
    ctx.beginPath(); ctx.arc(x, y, 4, 0, Math.PI * 2); ctx.stroke();
    for (let i = 0; i < 6; i++) {
      const a = (i * Math.PI) / 3;
      ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x + Math.cos(a) * 4, y + Math.sin(a) * 4); ctx.stroke();
    }
  } else {
    ctx.beginPath(); ctx.moveTo(x, y - 4.5); ctx.lineTo(x + 3.6, y + 4); ctx.lineTo(x - 3.6, y + 4); ctx.closePath(); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 1.8, y + 1); ctx.lineTo(x + 1.8, y + 1); ctx.stroke();
  }
  ctx.restore();
}

/** Flip-Korken: Der Kronkorken überschlägt sich – mal Deckel, mal Unterseite (Blech mit Dichtung), hochkant gestaucht. */
function drawFlipping(ctx: CanvasRenderingContext2D, k: Cork, spin: number, brew: Brew = 'pils') {
  const c = Math.cos(spin);
  const sq = Math.max(0.12, Math.abs(c));
  ctx.save();
  ctx.translate(k.x, k.y);
  ctx.rotate(spin * 0.35);
  // Etwas angehoben: Schatten weiter weg, Korken leicht größer
  const lift = 1 + 0.18 * Math.abs(Math.sin(spin / 2));
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  ctx.beginPath();
  ctx.ellipse(5, 7, CORK_R, CORK_R * sq, 0, 0, Math.PI * 2);
  ctx.fill();
  ctx.scale(lift, sq * lift);
  if (c >= 0) {
    drawCork(ctx, { ...k, x: 0, y: 0 }, false, 0, brew);
  } else {
    // Unterseite: blankes Blech, Dichtungsring, gezackter Rand
    ctx.beginPath();
    ctx.arc(0, 0, CORK_R, 0, Math.PI * 2);
    ctx.fillStyle = '#b9b2a4';
    ctx.fill();
    ctx.lineWidth = 1.6;
    ctx.strokeStyle = '#6f685c';
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(0, 0, CORK_R - 4, 0, Math.PI * 2);
    ctx.fillStyle = '#d9d2c2';
    ctx.fill();
    ctx.beginPath();
    ctx.arc(0, 0, CORK_R - 7, 0, Math.PI * 2);
    ctx.strokeStyle = 'rgba(0,0,0,0.18)';
    ctx.lineWidth = 1;
    ctx.stroke();
  }
  ctx.restore();
}

function drawCork(ctx: CanvasRenderingContext2D, k: Cork, highlight: boolean, t: number, brew: Brew = 'pils') {
  const cap = CAP[brew];
  const { x, y } = k;
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.5)';
  ctx.beginPath();
  ctx.ellipse(x + 2.5, y + 3, CORK_R + 1, CORK_R + 1, 0, 0, Math.PI * 2);
  ctx.fill();
  // Gezackter Rand (21 Zacken wie ein echter Kronkorken)
  const teeth = 21;
  ctx.beginPath();
  for (let i = 0; i <= teeth * 2; i++) {
    const a = (i / (teeth * 2)) * Math.PI * 2;
    const r = i % 2 ? CORK_R : CORK_R - 1.8;
    const px = x + Math.cos(a) * r, py = y + Math.sin(a) * r;
    i ? ctx.lineTo(px, py) : ctx.moveTo(px, py);
  }
  ctx.closePath();
  const g = ctx.createRadialGradient(x - 4, y - 4, 1, x, y, CORK_R);
  g.addColorStop(0, cap.stops[0]);
  g.addColorStop(0.55, cap.stops[1]);
  g.addColorStop(1, cap.stops[2]);
  ctx.fillStyle = g;
  ctx.fill();
  ctx.lineWidth = 0.8;
  ctx.strokeStyle = cap.edge;
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(x, y, CORK_R - 5, 0, Math.PI * 2);
  ctx.fillStyle = COLORS[k.team];
  ctx.fill();
  capMotif(ctx, x, y, brew);
  ctx.beginPath();
  ctx.arc(x - 3, y - 3, 2, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(255,255,255,0.3)';
  ctx.fill();
  if (highlight) {
    const p = (Math.sin(t * 5) + 1) / 2;
    ctx.beginPath();
    ctx.arc(x, y, CORK_R + 5 + p * 4, 0, Math.PI * 2);
    ctx.strokeStyle = `rgba(255,214,110,${0.5 + p * 0.5})`;
    ctx.lineWidth = 2.5;
    ctx.stroke();
  }
  ctx.restore();
}

function drawBottle(ctx: CanvasRenderingContext2D, p: Pt, brew: Brew = 'pils') {
  const gl = GLASS[brew];
  ctx.save();
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.beginPath();
  ctx.arc(p.x + 4, p.y + 5, BOTTLE_R, 0, Math.PI * 2);
  ctx.fill();
  const g = ctx.createRadialGradient(p.x - 8, p.y - 8, 2, p.x, p.y, BOTTLE_R);
  g.addColorStop(0, gl.stops[0]);
  g.addColorStop(0.7, gl.stops[1]);
  g.addColorStop(1, gl.stops[2]);
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(p.x, p.y, BOTTLE_R, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = gl.neck;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 11, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = gl.cap;
  ctx.beginPath();
  ctx.arc(p.x, p.y, 8, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255,255,255,0.35)';
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.arc(p.x, p.y, BOTTLE_R - 5, Math.PI * 1.05, Math.PI * 1.45);
  ctx.stroke();
  ctx.restore();
}

/** Rotes T: Balken an der Tischkante, Stiel durch die Lücke zwischen den Flaschen. */
function drawGoal(ctx: CanvasRenderingContext2D, team: Team) {
  // Wie auf dem echten Brett: breiter roter Balken direkt an der Tischkante, davor ein
  // schmaler Steg zwischen den Flaschen. Die Flaschen stehen in runden Aussparungen.
  const sx = (x: number) => (team === 'rot' ? x : W - x);
  const by = GAP / 2 + BOTTLE_R; // Abstand Flaschenmitte von der Mittellinie
  const rn = RED_FIELD_SIZE.notch; // Aussparung größer als die Flasche: schwarzer Rand sichtbar wie auf dem Brett
  const half = RED_FIELD_SIZE.half; // halbe Balkenbreite (ragt wie auf dem Brett über die Flaschen hinaus)
  const xb = GOAL_X.rot - rn; // Innenkante des Balkens = Beginn der Aussparung
  const rc = 5; // kleine Rundung der Balkenecken
  const sy = by - rn; // halbe Stegbreite (passt genau zwischen die Aussparungen)
  ctx.beginPath();
  ctx.moveTo(sx(0), CY - half);
  ctx.lineTo(sx(xb - rc), CY - half);
  ctx.quadraticCurveTo(sx(xb), CY - half, sx(xb), CY - half + rc);
  ctx.lineTo(sx(xb), CY - by);
  // Aussparung um die obere Flasche, dann der Steg bis zur Torlinie
  const ccw = team === 'rot';
  ctx.arc(sx(GOAL_X.rot), CY - by, rn, team === 'rot' ? Math.PI : 0, Math.PI / 2, ccw);
  ctx.lineTo(sx(GOAL_X.rot), CY + sy);
  ctx.arc(sx(GOAL_X.rot), CY + by, rn, -Math.PI / 2, team === 'rot' ? Math.PI : 0, ccw);
  ctx.lineTo(sx(xb), CY + half - rc);
  ctx.quadraticCurveTo(sx(xb), CY + half, sx(xb - rc), CY + half);
  ctx.lineTo(sx(0), CY + half);
  ctx.closePath();
  ctx.fillStyle = GOAL_RED;
  ctx.fill();
}

/** Abgerundetes Kreuz mit rotem X in der Mitte. */
function drawCross(ctx: CanvasRenderingContext2D) {
  const cx = W / 2, a = 30, b = 12;
  const pts: Pt[] = [
    { x: cx - b, y: CY - a }, { x: cx + b, y: CY - a }, { x: cx + b, y: CY - b }, { x: cx + a, y: CY - b },
    { x: cx + a, y: CY + b }, { x: cx + b, y: CY + b }, { x: cx + b, y: CY + a }, { x: cx - b, y: CY + a },
    { x: cx - b, y: CY + b }, { x: cx - a, y: CY + b }, { x: cx - a, y: CY - b }, { x: cx - b, y: CY - b },
  ];
  roundedPoly(ctx, pts, 5);
  ctx.strokeStyle = P.field;
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.strokeStyle = GOAL_RED;
  ctx.lineWidth = 4;
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(cx - 8, CY - 8); ctx.lineTo(cx + 8, CY + 8);
  ctx.moveTo(cx + 8, CY - 8); ctx.lineTo(cx - 8, CY + 8);
  ctx.stroke();
  ctx.lineCap = 'butt';
}

/** Schriftzug wie auf dem Brett: LEBER fett, SCHUSS dünn. */
function drawLogo(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, rot: number) {
  ctx.save();
  ctx.translate(x, y);
  ctx.rotate(rot);
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'left';
  ctx.font = `900 ${size}px ${FONT}`;
  const w1 = ctx.measureText('LEBER').width;
  ctx.font = `300 ${size}px ${FONT}`;
  const w2 = ctx.measureText('SCHUSS').width;
  const x0 = -(w1 + w2) / 2;
  ctx.fillStyle = P.ink(0.55);
  ctx.font = `900 ${size}px ${FONT}`;
  ctx.fillText('LEBER', x0, 0);
  ctx.font = `300 ${size}px ${FONT}`;
  ctx.fillText('SCHUSS', x0 + w1, 0);
  ctx.restore();
}

function drawHelp(ctx: CanvasRenderingContext2D, h: NonNullable<Aim["help"]>, t: number) {
  if (h.path.length < 2) return;
  ctx.save();
  ctx.strokeStyle = 'rgba(125,255,138,0.9)';
  ctx.lineWidth = 3;
  ctx.setLineDash([4, 9]);
  ctx.lineDashOffset = -t * 30;
  ctx.beginPath();
  ctx.moveTo(h.path[0].x, h.path[0].y);
  for (const p of h.path) ctx.lineTo(p.x, p.y);
  ctx.stroke();
  ctx.setLineDash([]);
  const end = h.path[h.path.length - 1];
  ctx.fillStyle = 'rgba(125,255,138,0.25)';
  ctx.beginPath(); ctx.arc(end.x, end.y, CORK_R, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
  ctx.strokeStyle = 'rgba(255,255,255,0.6)';
  ctx.lineWidth = 2;
  for (const e of h.ends) { ctx.beginPath(); ctx.arc(e.x, e.y, CORK_R, 0, Math.PI * 2); ctx.stroke(); }
  ctx.restore();
}

function drawArrow(ctx: CanvasRenderingContext2D, a: Aim) {
  const sp = Math.hypot(a.vx, a.vy);
  if (sp < 1) return;
  const power = sp / MAX_SPEED;
  const ux = a.vx / sp, uy = a.vy / sp;
  const len = 40 + power * 200;
  ctx.save();
  ctx.globalAlpha = a.ghost ? 0.45 : 1;
  ctx.strokeStyle = `hsl(${120 - power * 120},85%,52%)`;
  ctx.fillStyle = ctx.strokeStyle;
  ctx.lineWidth = 5;
  ctx.lineCap = 'round';
  ctx.setLineDash([10, 8]);
  const sx = a.from.x + ux * (CORK_R + 4), sy = a.from.y + uy * (CORK_R + 4);
  const ex = a.from.x + ux * len, ey = a.from.y + uy * len;
  ctx.beginPath();
  ctx.moveTo(sx, sy);
  ctx.lineTo(ex, ey);
  ctx.stroke();
  ctx.setLineDash([]);
  ctx.beginPath();
  ctx.moveTo(ex + ux * 14, ey + uy * 14);
  ctx.lineTo(ex - uy * 9, ey + ux * 9);
  ctx.lineTo(ex + uy * 9, ey - ux * 9);
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

/** Fläche einer Ecke: zwischen Tischecke und Abrundung. */
function cornerGeom(seat: Seat) {
  const c = CORNER[seat];
  const sx = c.x === 0 ? 1 : -1, sy = c.y === 0 ? 1 : -1;
  const cx = c.x + sx * CORNER_R, cy = c.y + sy * CORNER_R;
  const start = c.x === 0 ? (c.y === 0 ? Math.PI : Math.PI / 2) : c.y === 0 ? -Math.PI / 2 : 0;
  return { c, cx, cy, start };
}

// ---------------------------------------------------------------- Vorgezeichnete Ebenen
// Holz, Lichtschein, Felder, Tore und Flaschen ändern sich nie während des Spiels. Sie werden einmal in
// eine unsichtbare Leinwand gezeichnet und pro Bild nur noch kopiert – das spart vor allem am Handy
// viel Rechenzeit und Akku (der weiche Lichtschein ist das Teuerste am ganzen Bild).
interface Layer { key: string; canvas: HTMLCanvasElement }
let under: Layer | null = null;
let over: Layer | null = null;
function cached(old: Layer | null, key: string, pw: number, ph: number, paint: (c: CanvasRenderingContext2D) => void): Layer {
  if (old && old.key === key) return old;
  const canvas = old?.canvas ?? document.createElement('canvas');
  if (canvas.width !== pw) canvas.width = pw;
  if (canvas.height !== ph) canvas.height = ph;
  const c = canvas.getContext('2d')!;
  c.setTransform(1, 0, 0, 1, 0, 0);
  c.clearRect(0, 0, pw, ph);
  paint(c);
  return { key, canvas };
}
/** Ebenen freigeben (z. B. beim Verlassen des Spiels). */
export function dropLayers() { under = over = null; }

export function draw(ctx: CanvasRenderingContext2D, view: View, dpr: number, s: Scene) {
  const { w, h } = view;
  P = PALETTE[s.theme ?? 'kneipe'] ?? PALETTE.kneipe;
  const pw = Math.round(w * dpr), ph = Math.round(h * dpr);
  const viewKey = `${pw}x${ph}|${dpr}|${view.a},${view.b},${view.c},${view.d},${view.e},${view.f}|${s.theme ?? 'kneipe'}`;
  const bottleKey = TEAMS.flatMap((team) => bottles(team).map((b) => s.looks?.[`${team}${b.y < CY ? 1 : 2}` as Seat]?.bottle ?? 'pils')).join(',');
  // Mit Chaos-Karte liegt das Chaos zwischen Tisch und Toren → zwei Ebenen, sonst reicht eine
  const split = !!s.chaos;
  under = cached(under, `${viewKey}|${split ? 'unten' : bottleKey}`, pw, ph, (c) => {
    view.apply(c, dpr);
    paintTable(c);
    if (!split) paintTop(c, s);
  });
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, pw, ph);
  ctx.drawImage(under.canvas, 0, 0);
  view.apply(ctx, dpr);
  // Wer dran ist: seine Ecke pulsiert
  for (const seat of SEATS) {
    if (s.turn?.seat !== seat) continue;
    const { cx, cy, start } = cornerGeom(seat);
    const p = (Math.sin(s.time * 4) + 1) / 2;
    ctx.beginPath();
    ctx.arc(cx, cy, CORNER_R, start, start + Math.PI / 2);
    ctx.strokeStyle = `rgba(255,236,170,${0.7 + 0.3 * p})`;
    ctx.lineWidth = 4 + 2 * p;
    ctx.stroke();
  }
  if (split) {
    drawChaos(ctx, s.chaos!, s.time);
    over = cached(over, `${viewKey}|${bottleKey}`, pw, ph, (c) => { view.apply(c, dpr); paintTop(c, s); });
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.drawImage(over.canvas, 0, 0);
    view.apply(ctx, dpr);
  } else over = null;
  drawMoving(ctx, view, dpr, s);
}

/** Tisch, Brett, Ecken und Felder (unbewegt). */
function paintTable(ctx: CanvasRenderingContext2D) {
  // Tischrahmen: Holzdielen, Lampenlicht drumherum (je nach Tisch-Look)
  const T = TABLE_PAD;
  ctx.save();
  ctx.shadowColor = P.glow;
  ctx.shadowBlur = 70;
  ctx.fillStyle = '#0b0603';
  ctx.fillRect(-T - 6, -T - 6, W + 2 * T + 12, H + 2 * T + 12);
  ctx.restore();
  const wood = ctx.createLinearGradient(0, -T, 0, H + T);
  wood.addColorStop(0, P.wood[0]);
  wood.addColorStop(0.5, P.wood[1]);
  wood.addColorStop(1, P.wood[2]);
  ctx.fillStyle = wood;
  ctx.fillRect(-T, -T, W + 2 * T, H + 2 * T);
  // Dielenfugen und Maserung (harte Pixel-Kanten)
  ctx.fillStyle = 'rgba(0,0,0,0.35)';
  for (let x = -T + 120; x < W + T; x += 160) { ctx.fillRect(x, -T, 3, T); ctx.fillRect(x + 70, H, 3, T); }
  for (let y = -T + 90; y < H + T; y += 130) { ctx.fillRect(-T, y, T, 3); ctx.fillRect(W, y + 55, T, 3); }
  ctx.fillStyle = 'rgba(255,210,150,0.06)';
  for (let i = 0; i < 4; i++) { ctx.fillRect(-T, -T + 5 + i * 5, W + 2 * T, 1); ctx.fillRect(-T, H + 5 + i * 5, W + 2 * T, 1); }
  ctx.strokeStyle = 'rgba(255,200,120,0.18)';
  ctx.lineWidth = 2;
  ctx.strokeRect(-T + 1, -T + 1, W + 2 * T - 2, H + 2 * T - 2);
  ctx.strokeStyle = '#0b0603';
  ctx.lineWidth = 4;
  ctx.strokeRect(-2, -2, W + 4, H + 4);

  // Brett
  const board = ctx.createRadialGradient(W / 2, CY, 40, W / 2, CY, W * 0.6);
  board.addColorStop(0, P.board[0]);
  board.addColorStop(1, P.board[1]);
  ctx.fillStyle = board;
  ctx.fillRect(0, 0, W, H);
  if (P.pattern === 'rauten') {
    // Weiß-blaue Rauten, ganz dezent
    ctx.save();
    ctx.beginPath(); ctx.rect(0, 0, W, H); ctx.clip();
    ctx.fillStyle = 'rgba(255,255,255,0.06)';
    const dw = 40, dh = 26;
    for (let row = 0; row * dh / 2 < H + dh; row++) {
      for (let x = (row % 2) * (dw / 2); x < W + dw; x += dw) {
        const y = (row * dh) / 2;
        ctx.beginPath(); ctx.moveTo(x, y - dh / 2); ctx.lineTo(x + dw / 2, y); ctx.lineTo(x, y + dh / 2); ctx.lineTo(x - dw / 2, y); ctx.closePath();
        if ((row + Math.round(x / dw)) % 2 === 0) ctx.fill();
      }
    }
    ctx.restore();
  } else if (P.pattern === 'dielen') {
    // Bierbank: lange Holzbretter
    ctx.fillStyle = 'rgba(0,0,0,0.18)';
    for (let y = H / 5; y < H; y += H / 5) ctx.fillRect(0, y - 1, W, 2);
    ctx.fillStyle = 'rgba(255,255,255,0.025)';
    for (let y = 0; y < H; y += H / 5) ctx.fillRect(0, y + 6, W, 3);
  }

  // Ecken (Teamfarbe, gelbe Abrundung; wer dran ist, leuchtet)
  for (const seat of SEATS) {
    const { c, cx, cy, start } = cornerGeom(seat);
    ctx.beginPath();
    ctx.moveTo(c.x, c.y);
    ctx.lineTo(cx + Math.cos(start) * CORNER_R, cy + Math.sin(start) * CORNER_R);
    ctx.arc(cx, cy, CORNER_R, start, start + Math.PI / 2);
    ctx.closePath();
    ctx.fillStyle = CORNER_TINT[seatTeam(seat)];
    ctx.fill();
    ctx.beginPath();
    ctx.arc(cx, cy, CORNER_R, start, start + Math.PI / 2);
    ctx.strokeStyle = P.field;
    ctx.lineWidth = 3;
    ctx.stroke();
  }

  // Felder: gelb, die schmalen Lücken bilden die schwarzen Trennlinien
  for (const team of TEAMS) {
    for (const z of ZONES[team]) {
      poly(ctx, z.poly);
      ctx.fillStyle = P.field;
      ctx.fill();
    }
  }

}

/** Kreuz, Logos, Tore, Rand und Flaschen (unbewegt, liegen über einer Chaos-Pfütze). */
function paintTop(ctx: CanvasRenderingContext2D, s: Scene) {
  drawCross(ctx);
  drawLogo(ctx, W / 2, H - 26, 22, 0);
  drawLogo(ctx, W / 2, 26, 22, Math.PI);

  for (const team of TEAMS) drawGoal(ctx, team);

  ctx.lineWidth = 2;
  ctx.strokeStyle = P.ink(0.35);
  ctx.strokeRect(0, 0, W, H);

  // Jede Flasche des Leberknallers gehört dem Spieler auf ihrer Seite (oben: X1, unten: X2)
  for (const team of TEAMS) for (const b of bottles(team)) drawBottle(ctx, b, s.looks?.[`${team}${b.y < CY ? 1 : 2}` as Seat]?.bottle);
}

/** Alles, was sich bewegt oder ändert: Korken, Pfeile, Beschriftungen, Zeitlupe. */
function drawMoving(ctx: CanvasRenderingContext2D, view: View, dpr: number, s: Scene) {
  // Korken
  const hl = s.turn?.corkId;
  for (const k of s.corks) {
    if (!k.onTable || s.hidden.has(k.id)) continue;
    const spin = s.flips?.get(k.id);
    if (spin === undefined) drawCork(ctx, k, k.id === hl, s.time, s.looks?.[k.owner]?.cork);
    else drawFlipping(ctx, k, spin, s.looks?.[k.owner]?.cork);
  }

  for (const a of s.aims) { if (a.help) drawHelp(ctx, a.help, s.time); drawArrow(ctx, a); }

  // Beschriftungen (in Bildschirm-Koordinaten, damit sie nicht mitdrehen)
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const label = (p: Pt, text: string, color: string, size: number, stroke: string | null, weight = 800) => {
    const q = view.toScreen(p);
    // Zahlen der Felder wie auf dem Brett gedruckt, alles andere in Pixelschrift (wirkt kleiner, daher größer)
    ctx.font = weight >= 900 ? `${weight} ${size}px ${FONT}` : `${Math.round(size * 1.4)}px ${PIXEL}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    if (stroke) {
      ctx.lineWidth = 3;
      ctx.lineJoin = 'round';
      ctx.strokeStyle = stroke;
      ctx.strokeText(text, q.x, q.y);
    }
    ctx.fillStyle = color;
    ctx.fillText(text, q.x, q.y);
  };
  const fs = Math.max(11, Math.min(30, 34 * view.scale));
  for (const team of TEAMS) for (const z of ZONES[team]) label(centroid(z.poly), String(z.points), DARK[team], fs, null, 900);

  const nfs = Math.max(10, Math.min(15, 22 * view.scale));
  for (const team of TEAMS) {
    const [a, b] = bottles(team).map((p) => view.toScreen(p));
    const y = Math.max(a.y, b.y) + BOTTLE_R * view.scale + 9;
    label(view.toWorld((a.x + b.x) / 2, y), 'Leberknaller', P.ink(0.85), Math.max(9, nfs - 2), 'rgba(0,0,0,0.7)', 700);
  }
  for (const seat of SEATS) {
    const name = s.names[seat];
    if (!name) continue;
    const c = CORNER[seat];
    label({ x: c.x === 0 ? 95 : W - 95, y: c.y === 0 ? 28 : H - 28 }, name, COLORS[seatTeam(seat)], nfs, 'rgba(0,0,0,0.8)');
  }
  // Stärke an der Pfeilspitze
  for (const a of s.aims) {
    const sp = Math.hypot(a.vx, a.vy);
    if (a.ghost || sp < 1) continue;
    const power = sp / MAX_SPEED;
    const len = 40 + power * 200 + 34;
    label({ x: a.from.x + (a.vx / sp) * len, y: a.from.y + (a.vy / sp) * len }, `${Math.round(power * 100)} %${s.flipWarn && power >= FLIP_FULL ? ' 🙃 flippt!' : ''}`, `hsl(${120 - power * 120},85%,60%)`, Math.max(12, nfs + 1), 'rgba(0,0,0,0.8)');
  }
  // Zeitlupe: Rahmen und Beschriftung wie bei einer Wiederholung im Fernsehen
  if (s.replay) {
    const tl = view.toScreen({ x: 0, y: 0 }), br = view.toScreen({ x: W, y: H });
    const x0 = Math.min(tl.x, br.x), y0 = Math.min(tl.y, br.y), x1 = Math.max(tl.x, br.x), y1 = Math.max(tl.y, br.y);
    ctx.save();
    ctx.strokeStyle = 'rgba(255,214,110,0.8)';
    ctx.lineWidth = 3;
    ctx.setLineDash([14, 8]);
    ctx.strokeRect(x0 - 4, y0 - 4, x1 - x0 + 8, y1 - y0 + 8);
    ctx.setLineDash([]);
    const text = `ZEITLUPE · ${s.replay}`;
    ctx.font = `${Math.round(Math.max(18, nfs * 1.6))}px ${PIXEL}`;
    const tw = ctx.measureText(text).width;
    // In der Feldmitte: Tore und Felder (wo die Szene spielt) bleiben frei
    const cx = (x0 + x1) / 2, cy = (y0 + y1) / 2 + 44;
    ctx.fillStyle = 'rgba(10,8,4,0.8)';
    ctx.fillRect(cx - tw / 2 - 26, cy - 15, tw + 40, 30);
    ctx.fillStyle = Math.sin(s.time * 6) > 0 ? '#ff4f5e' : 'rgba(255,79,94,0.25)';
    ctx.beginPath(); ctx.arc(cx - tw / 2 - 12, cy, 6, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffd66e';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(text, cx + 8, cy + 1);
    ctx.restore();
  }
}

/** Vorschau für die Profilseite: ein Korken oder eine Flasche auf dunklem Grund. */
export function drawLookPreview(canvas: HTMLCanvasElement, kind: 'cork' | 'bottle', brew: Brew, team: Team = 'rot') {
  const dpr = Math.min(3, window.devicePixelRatio || 1);
  const size = canvas.clientWidth || 64;
  canvas.width = size * dpr;
  canvas.height = size * dpr;
  const ctx = canvas.getContext('2d')!;
  const r = kind === 'cork' ? CORK_R + 3 : BOTTLE_R + 5;
  const k = (size / 2 / r) * dpr;
  ctx.setTransform(k, 0, 0, k, (size * dpr) / 2, (size * dpr) / 2);
  if (kind === 'cork') drawCork(ctx, { id: 'p', owner: team === 'rot' ? 'rot1' : 'blau1', team, x: 0, y: 0, onTable: true } as Cork, false, 0, brew);
  else drawBottle(ctx, { x: 0, y: 0 }, brew);
}
