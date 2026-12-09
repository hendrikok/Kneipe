// Kleiner Selbsttest der Physik und Geometrie (Teil von npm test)
import { ZONES, centroid, circleTouchesPoly, corkPoints, defaultCorkPos, onRedField } from '../shared/geometry';
import { simulate } from '../shared/physics';
import { Cork, DECEL, GOAL_X, SEATS, seatTeam } from '../shared/types';

const corks = (): Cork[] =>
  SEATS.map((s) => ({ id: s, ...defaultCorkPos(s), owner: s, team: seatTeam(s), shooter: s, shot: false, touched: false, onTable: true }));

function shootAt(tx: number, ty: number, extra = 1) {
  const ks = corks();
  const k = ks[0];
  const dx = tx - k.x, dy = ty - k.y;
  const d = Math.hypot(dx, dy);
  const v = Math.sqrt(2 * DECEL * d) * extra;
  const r = simulate(ks, k.id, (dx / d) * v, (dy / d) * v);
  const f = r.final[k.id];
  const pts = corkPoints({ ...k, ...f, shot: true });
  return { target: [Math.round(tx), Math.round(ty)], final: [Math.round(f.x), Math.round(f.y)], onTable: f.onTable, pts, goals: r.goals, frames: r.frames.length };
}

let fail = 0;
const check = (name: string, ok: boolean, info: unknown) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}`, JSON.stringify(info));
  if (!ok) fail++;
};

const [z3, z2, z1] = ZONES.blau.map((z) => centroid(z.poly));
const s3 = shootAt(z3.x, z3.y);
check('Zone 3 getroffen', s3.pts === 3, s3);
const s2 = shootAt(z2.x, z2.y);
check('Zone 2 getroffen', s2.pts === 2, s2);
const s1 = shootAt(z1.x, z1.y);
check('Zone 1 getroffen', s1.pts === 1, s1);
const mid = shootAt(500, 250);
check('Mitte = 0 Punkte', mid.pts === 0, mid);
const goal = shootAt(GOAL_X.blau, 250, 1.02);
check('Leberknaller', goal.goals.length === 1 && goal.goals[0].team === 'blau', goal);
check('Langsamer Leberknaller: Korken bleibt hinter den Flaschen liegen', goal.onTable && goal.final[0] > GOAL_X.blau && goal.pts === 0, goal);
for (const y of [248, 250, 252]) {
  const full = shootAt(GOAL_X.blau, y, 50); // volle Schnipskraft
  check(`Volle Kraft in den Leberknaller (y ${y}): Korken fliegt hinten vom Tisch – kein Leberknaller`, full.goals.length === 0 && !full.onTable && full.pts === 0, full);
}
{
  const ev = (tx: number, ty: number, f = 1) => {
    const k = { id: 'k', owner: 'rot1', team: 'rot', x: 60, y: 250, onTable: true } as any;
    const dx = tx - k.x, dy = ty - k.y, d = Math.hypot(dx, dy), v = Math.sqrt(2 * DECEL * d) * f;
    return simulate([k], 'k', (dx / d) * v, (dy / d) * v).events.map((e) => e.type);
  };
  check('Geräusch-Ereignisse: Leberknaller und vom Tisch', ev(GOAL_X.blau, 250, 1.02).includes('goal') && ev(1100, 100, 50).includes('off') && !ev(GOAL_X.blau, 250, 1.1).includes('goal'), [ev(GOAL_X.blau, 250, 1.02), ev(1100, 100, 50), ev(GOAL_X.blau, 250, 1.1)]);
}
check("Rotes Feld: hinter den Flaschen ja, daneben und davor nein",
  onRedField("blau", { x: 985, y: 250 }) && onRedField("rot", { x: 15, y: 300 }) && onRedField("blau", { x: 940, y: 250 }) &&
  !onRedField("blau", { x: 985, y: 360 }) && !onRedField("blau", { x: 880, y: 250 }) && !onRedField("rot", { x: 985, y: 250 }), null);
{
  // Rot reicht: auch seitlich an den Flaschen vorbei aufs rote Feld ist ein Leberknaller
  const mk = (id: string, x: number, y: number) => ({ id, owner: "rot1", team: "rot", x, y, onTable: true } as any);
  const shot = (ks: any[], id: string, tx: number, ty: number, f = 1) => {
    const k = ks.find((c) => c.id === id); const dx = tx - k.x, dy = ty - k.y, d = Math.hypot(dx, dy), v = Math.sqrt(2 * DECEL * d) * f;
    return simulate(ks, id, (dx / d) * v, (dy / d) * v);
  };
  const side = shot([mk("a", 980, 40)], "a", 980, 190);
  check("Seitlich aufs rote Feld gerutscht: Leberknaller", side.goals.length === 1 && side.goals[0].team === "blau" && side.events.some((e) => e.type === "goal"), side.goals);
  const push = shot([mk("a", 60, 250), mk("b", 985, 250)], "a", GOAL_X.blau, 250, 1.02);
  check("Korken lag schon auf Rot: zählt nicht nochmal, nur der neue", push.goals.length === 1 && push.goals[0].id === "a", push.goals);
}
for (const [tx, ty] of [[600, -40], [1100, 100], [1100, 480], [300, 600], [-100, 250]]) {
  const off = shootAt(tx, ty, 50);
  const [x, y] = off.final;
  check(`Keine Bande: volle Kraft Richtung (${tx},${ty}) fliegt vom Tisch`, !off.onTable && off.pts === 0, { x, y, onTable: off.onTable });
}

// Feld 1 und 2 sind größer als vorher (Fläche grob über ein Raster gezählt)
const area = (poly: { x: number; y: number }[]) => {
  let n = 0;
  for (let x = 400; x <= 1000; x += 4) for (let y = 0; y <= 500; y += 4) if (circleTouchesPoly({ x, y }, 0.01, poly)) n++;
  return n * 16;
};
const a1 = area(ZONES.blau[2].poly), a2 = area(ZONES.blau[1].poly), a3 = area(ZONES.blau[0].poly);
check('Feld 1 > Feld 2 > Feld 3 (Fläche)', a1 > a2 && a2 > a3, { a1, a2, a3 });
// Zonen überlappen sich nicht (schmale Trennlinien wie auf dem Brett)
const touches = (i: number, j: number) => {
  for (let x = 400; x <= 1000; x += 2) for (let y = 0; y <= 500; y += 2) {
    const p = { x, y };
    if (circleTouchesPoly(p, 0.01, ZONES.blau[i].poly) && circleTouchesPoly(p, 0.01, ZONES.blau[j].poly)) return true;
  }
  return false;
};
check('Zonen überlappen nicht', !touches(0, 1) && !touches(1, 2), {});

process.exit(fail ? 1 : 0);
