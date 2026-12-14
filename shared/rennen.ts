// Parkplatz-Rennen: drei Runden um den Block (um die Kneipe herum), von oben gesehen.
// Die Fahrt wird als Liste von Eingaben aufgezeichnet (60 pro Sekunde). Der Server rechnet sie mit genau dieser
// Physik nach – nur seine Zeit zählt. Damit Browser und Server dasselbe rechnen, kommen hier nur +, −, ×, ÷ und
// Wurzel vor (die sind überall gleich genau); Richtungen stehen in einer festen Tabelle.
export const TRACK_W = 400, TRACK_H = 560, ROAD = 48;
export const CAR_L = 18, CAR_W = 10;
export const RUNDEN = 3;
export const TPS = 60;
const DT = 1 / TPS;
/** Längste Fahrt (danach gilt: nicht angekommen). */
export const MAX_TICKS = TPS * 240;
export const RENN_STAKES = [0, 5, 10, 25, 50, 100];
export type WirtSkill = 'leicht' | 'mittel' | 'schwer';
/** Straße je nach Wetter: trocken, nass (Regen, Gewitter) oder glatt (Schnee). Auf nassem und glattem Belag rutscht
 *  das Auto: es fährt nicht sofort dorthin, wohin es zeigt (slide = wie schnell die Fahrtrichtung nachkommt). */
export type Belag = 'trocken' | 'nass' | 'glatt';
export const BELAEGE: Belag[] = ['trocken', 'nass', 'glatt'];
const BELAG: Record<Belag, { slide: number; acc: number; brake: number }> = {
  trocken: { slide: 1024, acc: 1, brake: 1 },
  nass: { slide: 6, acc: 0.9, brake: 0.75 },
  glatt: { slide: 4, acc: 0.7, brake: 0.5 },
};
export const BELAG_TEXT: Record<Belag, string> = { trocken: '', nass: '💧 Nasse Straße – das Auto rutscht ein wenig', glatt: '🧊 Glatteis – bremse früh, das Auto rutscht stark' };
export const WIRT_SKILLS: WirtSkill[] = ['leicht', 'mittel', 'schwer'];

// ---------------------------------------------------------------- Strecke
/** Stützpunkte der Mittellinie (im Uhrzeigersinn), daraus wird eine runde Kurve. */
const CTRL: [number, number][] = [
  [200, 58], [300, 60], [350, 110], [345, 200], [290, 250], [292, 300], [350, 345], [352, 460], [300, 508],
  [205, 500], [160, 455], [100, 505], [52, 450], [50, 300], [98, 255], [52, 205], [55, 105], [110, 60],
];
/** Mittellinie: viele Punkte (Catmull-Rom). */
export const PATH: { x: number; y: number }[] = (() => {
  const out: { x: number; y: number }[] = [];
  const n = CTRL.length, steps = 12;
  for (let i = 0; i < n; i++) {
    const p0 = CTRL[(i - 1 + n) % n], p1 = CTRL[i], p2 = CTRL[(i + 1) % n], p3 = CTRL[(i + 2) % n];
    for (let s = 0; s < steps; s++) {
      const t = s / steps, t2 = t * t, t3 = t2 * t;
      const f = (a: number, b: number, c: number, d: number) => 0.5 * (2 * b + (-a + c) * t + (2 * a - 5 * b + 4 * c - d) * t2 + (-a + 3 * b - 3 * c + d) * t3);
      out.push({ x: f(p0[0], p1[0], p2[0], p3[0]), y: f(p0[1], p1[1], p2[1], p3[1]) });
    }
  }
  return out;
})();
const NP = PATH.length;
/** Kontrollpunkte: so viele Abschnitte muss man der Reihe nach durchfahren, damit eine Runde zählt. */
const SECTORS = 8;
const sectorOf = (i: number) => Math.floor((i * SECTORS) / NP);

// ---------------------------------------------------------------- Richtungen (feste Tabelle)
export const STEPS = 1024;
const C1 = 0.9999811752826011, S1 = 0.006135884649154475; // cos und sin von 2π/1024
export const COS: number[] = [], SIN: number[] = [];
{
  let c = 1, s = 0;
  for (let i = 0; i < STEPS; i++) {
    COS.push(c); SIN.push(s);
    const nc = c * C1 - s * S1, ns = s * C1 + c * S1;
    // jede Vierteldrehung auf genaue Werte zurücksetzen, damit sich nichts aufsummiert
    if ((i + 1) % 256 === 0) { const q = (i + 1) / 256; c = [1, 0, -1, 0][q % 4]; s = [0, 1, 0, -1][q % 4]; } else { c = nc; s = ns; }
  }
}
/** Startrichtung: entlang der Strecke vom ersten zum nächsten Punkt (fest eingetragen, damit überall gleich). */
const START_H = 0;

// ---------------------------------------------------------------- Fahren
/** Eingabe-Code: Lenken (0 links, 1 gerade, 2 rechts) + 3 × Bremse. */
export const code = (steer: -1 | 0 | 1, brake: boolean) => steer + 1 + (brake ? 3 : 0);
export interface CarState { x: number; y: number; h: number; m: number; v: number; idx: number; sector: number; lap: number; off: boolean; done: number }
export function startState(): CarState {
  const p = PATH[0];
  return { x: p.x - 14, y: p.y, h: START_H, m: START_H, v: 0, idx: 0, sector: 0, lap: 0, off: false, done: 0 };
}
const ACC = 150, VMAX = 230, VMAX_OFF = 75, BRAKE = 380, DRAG = 0.35;

/** Nächster Punkt der Mittellinie (gesucht nur in der Nähe des letzten). */
function nearest(s: CarState): { i: number; d2: number } {
  let best = s.idx, bd = Infinity;
  for (let k = -8; k <= 14; k++) {
    const i = (s.idx + k + NP) % NP;
    const p = PATH[i], dx = s.x - p.x, dy = s.y - p.y, d = dx * dx + dy * dy;
    if (d < bd) { bd = d; best = i; }
  }
  return { i: best, d2: bd };
}

/** Ein Schritt (1/60 s). tick = laufende Nummer, für die Zielzeit. */
export function step(s: CarState, c: number, tick: number, belag: Belag = 'trocken') {
  const b = BELAG[belag] ?? BELAG.trocken;
  if (s.done) return;
  const steer = (c % 3) - 1, brake = c >= 3;
  // Lenken: erst ab etwas Tempo, bei vollem Tempo etwas träger
  const turn = s.v < 8 ? 0 : s.v < 40 ? 4 : s.v < 150 ? 9 : 8;
  s.h = (((s.h + steer * turn) % STEPS) + STEPS) % STEPS;
  // Fahrtrichtung kommt der Lenkung nach (auf trockener Straße sofort)
  if (b.slide >= STEPS) s.m = s.h;
  else {
    const diff = ((s.h - s.m + STEPS + STEPS / 2) % STEPS) - STEPS / 2;
    s.m = (((s.m + Math.max(-b.slide, Math.min(b.slide, diff))) % STEPS) + STEPS) % STEPS;
  }
  const vmax = s.off ? VMAX_OFF : VMAX;
  if (brake) s.v = Math.max(0, s.v - BRAKE * b.brake * DT);
  else s.v += ACC * b.acc * DT;
  s.v -= s.v * DRAG * DT;
  if (s.v > vmax) s.v = Math.max(vmax, s.v - 400 * DT);
  s.x += COS[s.m] * s.v * DT;
  s.y += SIN[s.m] * s.v * DT;
  // Rand der Welt: abprallen und bremsen
  if (s.x < 6 || s.x > TRACK_W - 6 || s.y < 6 || s.y > TRACK_H - 6) {
    s.x = Math.max(6, Math.min(TRACK_W - 6, s.x)); s.y = Math.max(6, Math.min(TRACK_H - 6, s.y));
    s.v *= 0.5;
  }
  const n = nearest(s);
  s.idx = n.i;
  s.off = n.d2 > (ROAD / 2) * (ROAD / 2);
  // Runden zählen: alle Abschnitte der Reihe nach
  const sec = sectorOf(n.i);
  if (sec === (s.sector + 1) % SECTORS) {
    s.sector = sec;
    if (sec === 0) { s.lap++; if (s.lap >= RUNDEN) s.done = tick; }
  }
}

/** Eingaben kurz gepackt: [Code, wie oft] … */
export type Runs = [number, number][];
export function pack(codes: number[]): Runs {
  const out: Runs = [];
  for (const c of codes) { const l = out[out.length - 1]; if (l && l[0] === c) l[1]++; else out.push([c, 1]); }
  return out;
}
/** Eine Fahrt nachrechnen: Zielzeit in Ticks (0 = nicht angekommen). positions = jedes 2. Bild für den Geist. */
export function replay(runs: Runs, positions?: { x: number; y: number; h: number }[], belag: Belag = 'trocken'): number {
  const s = startState();
  let tick = 0;
  for (const [c, n] of runs) {
    if (!Number.isInteger(c) || c < 0 || c > 5 || !Number.isInteger(n) || n < 1) return 0;
    for (let k = 0; k < n; k++) {
      tick++;
      if (tick > MAX_TICKS) return 0;
      step(s, c, tick, belag);
      if (positions && tick % 2 === 0) positions.push({ x: s.x, y: s.y, h: s.h });
      if (s.done) return s.done;
    }
  }
  return 0;
}

// ---------------------------------------------------------------- Der Wirt (Bot)
/** Wie schnell der Wirt höchstens fährt und wie weit er vorausschaut. */
const WIRT: Record<WirtSkill, { vmax: number; look: number; corner: number }> = {
  leicht: { vmax: 150, look: 7, corner: 110 },
  mittel: { vmax: 185, look: 8, corner: 135 },
  schwer: { vmax: 230, look: 9, corner: 165 },
};
const MAXLAG = 12;
export function wirtFahrt(skill: WirtSkill, belag: Belag = 'trocken'): Runs {
  const w = WIRT[skill];
  // Bei Nässe und Glätte fährt auch der Wirt vorsichtiger
  const vorsicht = belag === 'glatt' ? 0.75 : belag === 'nass' ? 0.9 : 1;
  const s = startState();
  const codes: number[] = [];
  for (let tick = 1; tick <= MAX_TICKS && !s.done; tick++) {
    const t = PATH[(s.idx + w.look) % NP];
    const dx = t.x - s.x, dy = t.y - s.y;
    // Kreuzprodukt: liegt das Ziel links oder rechts der Fahrtrichtung?
    const cross = COS[s.m] * dy - SIN[s.m] * dx;
    const dot = COS[s.m] * dx + SIN[s.m] * dy;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    const sin = cross / len;
    let steer: -1 | 0 | 1 = sin > 0.06 ? 1 : sin < -0.06 ? -1 : 0;
    // Beim Rutschen nicht weiter einlenken, als die Fahrtrichtung hinterherkommt
    const lag = ((s.h - s.m + STEPS + STEPS / 2) % STEPS) - STEPS / 2;
    if (steer * lag > MAXLAG) steer = 0;
    // Vor Kurven vom Gas (Bremse), sonst bis zum eigenen Höchsttempo
    const sharp = dot / len < 0.85;
    const brake = s.v > w.vmax * vorsicht || (sharp && s.v > w.corner * vorsicht);
    const c = code(steer, brake);
    codes.push(c);
    step(s, c, tick, belag);
  }
  return pack(codes);
}
export const fmtZeit = (ticks: number) => {
  const s = ticks / TPS;
  return `${Math.floor(s / 60)}:${(s % 60).toFixed(2).padStart(5, '0')}`;
};
