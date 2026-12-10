// Regeltests direkt an der Spiellogik (Teil von npm test)
import { ZONES, centroid, corkGift, corkPoints, defaultCorkPos, inCornerZone, onRedField as onRedFieldT, roundScore } from '../shared/geometry';
import { FLIP_CHANCE, rollFlip, simulate } from '../shared/physics';
import { BotLevel, CLOCKWISE, Cork, cleanSettings, DECEL, DEFAULT_SETTINGS, GOAL_X, MAX_SPEED, SEATS, Seat, seatTeam, sipForecast, emptySeatStats } from '../shared/types';
// Flip-Korken ist zufällig: in den Tests aus, außer wo er gezielt geprüft wird
DEFAULT_SETTINGS.flip = false;
import { botOmer, chooseShot } from './ai';
import { Room, TIMING, drawChaos } from './game';
import { BOTTLE_UNLOCK, CORK_UNLOCK, emptyStats, reached } from '../shared/looks';
import { chaosPhysics } from '../shared/physics';
import * as acct from './accounts';
import * as support from './support';
import * as tische from './stammtische';
import { lookOf, recordGame, setLook } from './accounts';

// Regeltests laufen ohne Pausen: Rundenende wird sofort ausgewertet
TIMING.roundEndPause = 0;

/** Nächste Runde starten, aber mit demselben Anfänger (für Tests, die eine feste Reihenfolge brauchen). */
function sameStarterRound(room: Room) {
  const ccw = (Object.keys(CLOCKWISE) as Seat[]).find((k) => CLOCKWISE[k] === room.order[0])!;
  room.firstStarter = ccw;
  room.round = 0;
  (room as any).startRound();
}

let fail = 0;
const check = (name: string, ok: boolean, info?: unknown) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info !== undefined ? ' ' + JSON.stringify(info) : ''}`);
  if (!ok) fail++;
};

function setup(starter: Seat = 'rot1', penalty?: number) {
  const room = new Room('TEST', () => {});
  const players = (['rot1', 'rot2', 'blau1', 'blau2'] as Seat[]).map((seat) => {
    const p = room.join(`P-${seat}`, undefined);
    room.takeSeat(p, seat);
    return p;
  });
  const by = (s: Seat) => players.find((p) => p.seat === s)!;
  if (penalty !== undefined) room.setSettings(players[0], { penalty });
  room.start(players[0]);
  const hider = room.hand!.hiderSeat;
  room.hide(by(hider), 'links');
  const guesser = players.find((p) => p.seat && room.hand!.guessingTeam === seatTeam(p.seat))!;
  room.guess(guesser, 'links'); // richtig → ratendes Team wählt
  const chooser = players.find((p) => seatTeam(p.seat!) === room.starterChooserTeam)!;
  room.chooseStarter(chooser, starter);
  return { room, by, players };
}

function shootTo(room: Room, by: (s: Seat) => any, tx: number, ty: number, factor = 1) {
  const t = room.turn!;
  const k = room.corks.find((c) => c.id === t.corkId)!;
  const dx = tx - k.x, dy = ty - k.y;
  const d = Math.hypot(dx, dy);
  const v = Math.sqrt(2 * DECEL * d) * factor;
  room.shoot(by(t.seat), k.x, k.y, (dx / d) * v, (dy / d) * v);
}
const cork = (room: Room, id: string) => room.corks.find((c) => c.id === id)!;
const center = (team: 'rot' | 'blau', i: number) => centroid(ZONES[team][i].poly);

// ---------- Reihenfolge ----------
{
  const { room } = setup('rot2');
  check('Reihenfolge: Starter, Diagonale, Kollege, Rest', room.order.join() === 'rot2,blau1,rot1,blau2', room.order);
  room.dispose();
}
{
  const { room } = setup('rot1');
  const starters: Seat[] = [room.order[0]];
  for (let i = 0; i < 4; i++) {
    room.owed = { rot: 0, blau: 0 };
    (room as any).startRound();
    starters.push(room.order[0]);
  }
  check('Anfang wandert jede Runde im Uhrzeigersinn', starters.join() === 'rot1,blau1,blau2,rot2,rot1', starters);
  check('Auch rotiert: Starter, Diagonale, Kollege, Rest', orderOk(room), room.order);
  room.dispose();
}
function orderOk(room: Room) {
  const [a, b, c, d] = room.order;
  return seatTeam(a) !== seatTeam(b) && seatTeam(a) === seatTeam(c) && seatTeam(b) === seatTeam(d) && new Set(room.order).size === 4;
}

// ---------- Chat ----------
{
  const sent: { ev: string; m: any }[] = [];
  const room = new Room('CHAT', (ev, m) => sent.push({ ev, m }));
  const a = room.join('Anna', undefined);
  room.takeSeat(a, 'blau1');
  room.sendChat(a, '  Prost\n  zusammen!  ');
  const m = room.chat.at(-1)!;
  check('Chat: Nachricht wird gesäubert und sofort verschickt', m.text === 'Prost zusammen!' && m.seat === 'blau1' && sent.some((x) => x.ev === 'chat' && x.m.id === m.id), m);
  let err = '';
  try { room.sendChat(a, 'nochmal'); } catch (e) { err = (e as Error).message; }
  check('Chat: Spam-Bremse', /schnell/.test(err), err);
  const b = room.join('Ben', undefined);
  err = '';
  try { room.sendChat(b, '   '); } catch (e) { err = (e as Error).message; }
  check('Chat: leere Nachricht abgelehnt', /Leer/.test(err), err);
  room.sendChat(b, 'x'.repeat(500));
  check('Chat: lange Nachricht gekürzt, im Zustand enthalten', room.chat.at(-1)!.text.length === 200 && room.publicState(true).chat?.length === 2 && room.publicState().chat === undefined);
  room.dispose();
}

const said = (room: Room, text: string) => room.publicState().announcements.some((a) => a.text.includes(text));

// ---------- Ecken-Bonus ----------
{
  const { room, by } = setup('blau1'); // Reihenfolge: blau1, rot2, blau2, rot1
  shootTo(room, by, 500, 460); // blau1 kurz (in kein Feld) – seine Ecke ist jetzt frei
  shootTo(room, by, 985, 15); // rot2 → auf die Ecke von Blau 1
  check('Korken liegt auf der (kleinen) Ecke von Blau 1', inCornerZone('blau1', cork(room, 'rot2')) && said(room, 'Ecken-Bonus'), cork(room, 'rot2'));
  shootTo(room, by, 850, 400); // blau2 kurz
  shootTo(room, by, 150, 110); // rot1 kurz
  const t = room.turn;
  check('Bonus-Schuss für Blau 1 mit dem roten Korken', !!t && t.bonus && t.seat === 'blau1' && t.corkId === 'rot2' && t.canMove, t);
  const c3 = center('rot', 0);
  shootTo(room, by, c3.x, c3.y);
  const k = cork(room, 'rot2');
  check('Bonus-Punkte zählen für Blau', k.team === 'blau' && corkPoints(k) === 3 && said(room, '+3 Punkte'), { team: k.team, pts: corkPoints(k) });
  check('Runde vorbei → Rot darf omern', room.phase === 'omer' && room.omer?.ask.join() === 'rot' && room.owed.blau === 3, { phase: room.phase, omer: room.omer, owed: room.owed });
  room.omerDecide(by('rot1'), false);
  check('Rot omert nicht → Trinken, Blau 3 Schlücke', room.phase === 'drinking' && room.owed.blau === 3 && !room.omerUsed.rot, { phase: room.phase, owed: room.owed });
  check('Trink-Minispiel für die Runde gewählt', !!room.drinkGame, room.drinkGame);
  const order = room.publicState().drinkGames;
  check('Jeder Schluck ein anderes Minispiel: die ersten 5 alle verschieden, nie zweimal hintereinander',
    order[0] === room.drinkGame && new Set(order.slice(0, 5)).size === 5 && order.every((g, i) => i === 0 || g !== order[i - 1]), order);
  check('Zwei Menschen: Team Blau legt erst fest, wer trinkt', room.planOpen.join() === 'blau', room.planOpen);
  room.assignSips(by('blau2'), { blau1: 1, blau2: 2 });
  check('Blau2 hat festgelegt: Blau1 1, Blau2 2', room.planOpen.length === 0 && room.drinkPlan.blau1 === 1 && room.drinkPlan.blau2 === 2, room.drinkPlan);
  room.sip(by('blau1'), 0.15, true, 'verschuettet');
  check('Fehlversuch: nur genippt, passender Text im Log', room.owed.blau === 2 && Math.abs(room.beer.blau1 - 0.98) < 1e-9 && room.log.some((l) => l.includes('verschüttet')), { owed: room.owed, beer: room.beer.blau1 });
  room.sip(by('blau2'), 0.5, false);
  check('Schluck wird auf den größten Schluck begrenzt (Standard 25 %)', Math.abs(room.beer.blau2 - 0.75) < 1e-9, room.beer.blau2);
  room.dispose();
}

// ---------- Weggeschossen ----------
{
  const { room, by } = setup('rot1');
  const target = cork(room, 'blau1');
  shootTo(room, by, target.x, target.y + 14, 1.6); // volle Wucht, etwas unterhalb: drückt ihn an der Bande entlang von der Ecke
  const k = cork(room, 'blau1');
  check('Blau-1-Korken ist von der Ecke weg', !k.onTable || !inCornerZone('blau1', k), k);
  shootTo(room, by, 850, 400); // blau2
  shootTo(room, by, 150, 400); // rot2
  const regular = room.turn && !room.turn.bonus && room.turn.seat === 'blau1';
  check('Blau 1 darf nicht mehr schnippen', !regular && room.log.some((l) => l.includes('darf nicht mehr schnippen')) && said(room, 'Weggeschossen'), room.turn);
  room.dispose();
}

// ---------- Wertung nach Feldern ----------
{
  const z = (team: 'rot' | 'blau', i: number) => center(team, i);
  const mk = (id: string, team: 'rot' | 'blau', p: { x: number; y: number }) => ({ id, owner: (team + '1') as Seat, team, shooter: (team + '1') as Seat, x: p.x, y: p.y, onTable: true, shot: true, touched: false }) as Cork;
  // Blau wehrt ab: der rote Korken ist weg, aber der blaue bleibt im eigenen Feld auf der 2 liegen
  const sc = roundScore([mk('b', 'blau', z('blau', 1))]);
  check('Eigener Korken im eigenen Feld zählt für die Gegner', sc.rot === 2 && sc.blau === 0, sc);
  const sc2 = roundScore([mk('r', 'rot', z('blau', 0)), mk('b', 'blau', z('blau', 2)), mk('r2', 'rot', z('rot', 2))]);
  check('Jedes Feld zählt für das Team, das darauf spielt – egal wessen Korken', sc2.rot === 3 + 1 && sc2.blau === 1, sc2);
}
{
  // Wie im Spiel: Rot trifft die 2 bei Blau, Blau schießt ihn raus und bleibt selbst im Feld liegen
  const { room, by } = setup('rot1'); // rot1, blau2, rot2, blau1
  const z2 = center('blau', 1);
  shootTo(room, by, z2.x, z2.y); // rot1 → 2 bei Blau
  const r = cork(room, 'rot1');
  shootTo(room, by, r.x, r.y, 1.0); // blau2 trifft ihn sanft und bleibt etwa dort liegen
  const b = cork(room, 'blau2');
  const s = room.publicState().score;
  check('Abwehren ins eigene Feld: Rot bekommt die Punkte des blauen Korkens', corkGift(b) > 0 && s.rot >= corkGift(b) && said(room, 'Eigenes Feld'), { blau2: { x: Math.round(b.x), y: Math.round(b.y), gift: corkGift(b) }, score: s });
  room.dispose();
}

// ---------- Abwehren ----------
{
  const { room, by } = setup('rot1'); // rot1, blau2, rot2, blau1
  const z3b = center('blau', 0);
  shootTo(room, by, z3b.x, z3b.y); // rot1 → 3 bei Blau
  const k = cork(room, 'rot1');
  shootTo(room, by, k.x, k.y, 1.5); // blau2 schießt ihn aus dem eigenen Feld
  check('Abgewehrt: Rot verliert die 3 Punkte, mit Ansage', corkPoints(cork(room, 'rot1')) < 3 && said(room, 'Abgewehrt'), cork(room, 'rot1'));
  room.dispose();
}

// ---------- Berührt: nicht mehr verschieben ----------
{
  const { room, by } = setup('rot1');
  const t = cork(room, 'blau1');
  shootTo(room, by, t.x - 21, t.y, 1.0); // kommt sanft an und stupst ihn an
  const k = cork(room, 'blau1');
  check('Blau-1-Korken noch auf der Ecke, aber berührt', inCornerZone('blau1', k) && k.touched, k);
  shootTo(room, by, 850, 400); // blau2
  shootTo(room, by, 150, 400); // rot2
  check('Blau 1 darf schnippen, aber nicht verschieben', room.turn?.seat === 'blau1' && room.turn.canMove === false, room.turn);
  let rejected = false;
  try { room.shoot(by('blau1'), k.x - 5, k.y + 5, -300, 50); } catch { rejected = true; }
  check('Verschieben wird ignoriert (Position bleibt)', !rejected, { rejected });
  room.dispose();
}

// ---------- Leberknaller: zählt sofort, auch zweimal ----------
{
  const { room, by } = setup('rot1'); // rot1, blau2, rot2, blau1
  shootTo(room, by, GOAL_X.blau, 250, 1.02); // rot1 → durch den blauen Leberknaller
  check('Leberknaller: 5 Strafschlücke für Blau, sofort', room.penalty.blau === 5 && room.roundLeberknaller.blau === 1 && said(room, 'LEBERKNALLER'), { pen: room.penalty });
  const z3 = center('rot', 0);
  shootTo(room, by, z3.x, z3.y + 30); // blau2 → 3 in derselben Runde
  shootTo(room, by, GOAL_X.blau, 250, 1.02); // rot2 → noch ein Leberknaller
  check('Zweiter Leberknaller: 10 Strafschlücke', room.penalty.blau === 10 && room.roundLeberknaller.blau === 2 && said(room, '2. LEBERKNALLER'), { pen: room.penalty, lk: room.roundLeberknaller });
  shootTo(room, by, 850, 110); // blau1 kurz
  const lr = room.lastRound!;
  check('Gleiche Runde: Blaus 3 Punkte gehen gegen die Strafe, kein Trinken', lr.points.blau === 3 && lr.deducted.blau === 3 && room.owed.blau === 0 && room.penalty.blau === 7 && lr.leberknaller.blau === 2, { lr, owed: room.owed, pen: room.penalty });
  check('Keiner muss trinken → kein Omern', room.phase === 'drinking' && room.omer === null, { phase: room.phase });
  room.owed = { rot: 0, blau: 0 };
  sameStarterRound(room);
  // Runde 2: rot1, blau2, rot2, blau1 – Blau trifft die 3 und die 2
  shootTo(room, by, 150, 110); // rot1 kurz
  const z2 = center('rot', 1);
  shootTo(room, by, z3.x, z3.y + 30); // blau2 → 3
  shootTo(room, by, 150, 400); // rot2 kurz
  shootTo(room, by, z2.x, z2.y - 60); // blau1 → 2
  const lr2 = room.lastRound!;
  check('Runde 2: Blau 5 Punkte, mit dem Rest der Strafe verrechnet', lr2.points.blau === 5 && lr2.deducted.blau === 5 && room.owed.blau === 0 && room.penalty.blau === 2, { lr2, owed: room.owed, pen: room.penalty });
  room.dispose();
}

// ---------- Omern ----------
{
  const { room, by } = setup('rot1'); // rot1, blau2, rot2, blau1
  const z3b = center('blau', 0), z3r = center('rot', 0);
  const round = () => {
    shootTo(room, by, z3b.x, z3b.y); // rot1 → 3
    shootTo(room, by, z3r.x, z3r.y); // blau2 → 3
    shootTo(room, by, 150, 400); // rot2 kurz
    shootTo(room, by, 850, 110); // blau1 kurz
  };
  round();
  check('Beide Teams haben Schlücke → beide dürfen omern', room.phase === 'omer' && room.omer?.ask.join() === 'rot,blau', room.omer);
  room.omerDecide(by('rot2'), true);
  check('Rot omert: Blau darf nicht trinken', room.owed.blau === 0 && room.omerUsed.rot && room.lastRound!.omered.blau === 3 && room.phase === 'omer' && said(room, 'OMERT'), { owed: room.owed, lr: room.lastRound });
  let twice = '';
  try { room.omerDecide(by('rot1'), true); } catch (e) { twice = (e as Error).message; }
  check('Ein Team entscheidet nur einmal', /schon/.test(twice), twice);
  room.omerDecide(by('blau1'), false);
  check('Blau omert nicht → Rot trinkt seine 3', room.phase === 'drinking' && room.owed.rot === 3 && !room.omerUsed.blau, { phase: room.phase, owed: room.owed });
  room.owed = { rot: 0, blau: 0 };
  sameStarterRound(room);
  round();
  check('Omern geht nur einmal pro Spiel', room.phase === 'omer' && room.omer?.ask.join() === 'blau', room.omer);
  (room as any).closeOmer();
  check('Bedenkzeit vorbei → keiner omert, beide trinken', room.phase === 'drinking' && room.owed.rot === 3 && room.owed.blau === 3 && !room.omerUsed.blau, { phase: room.phase, owed: room.owed });
  room.dispose();
  check('Bot omert, wenn der Gegner sonst austrinken könnte – sonst spart er es auf',
    botOmer('profi', 4, 0.5, () => 0.5) && !botOmer('profi', 2, 1.8, () => 0.5) && !botOmer('mittel', 0, 0.1, () => 0));
}

// ---------- Einstellungen ----------
{
  const { room, by } = setup('rot1', 8);
  shootTo(room, by, GOAL_X.blau, 250, 1.02);
  check('Einstellung: 8 Strafschlücke pro Leberknaller', room.penalty.blau === 8, room.penalty);
  let rejected = false;
  try { room.setSettings(by('blau1'), { penalty: 2 }); } catch { rejected = true; }
  check('Nur der Host darf Einstellungen ändern (und nur vor dem Spiel)', rejected);
  room.dispose();
  const r2 = new Room('SET', () => {});
  const host = r2.join('Host', undefined);
  r2.setSettings(host, { penalty: 99, drinkDifficulty: 'schwer', botLevel: 'quatsch' as BotLevel });
  check('Einstellungen werden begrenzt und geprüft', r2.settings.penalty === 15 && r2.settings.drinkDifficulty === 'schwer' && r2.settings.botLevel === 'mittel', r2.settings);
  r2.dispose();
}

// ---------- Spieler offline: Zug verfällt ----------
{
  const { room, by } = setup('rot1');
  room.disconnect(by('rot1'));
  room.tick(Date.now() + 5_000);
  check('Kurz offline: Zug bleibt', room.turn?.seat === 'rot1', room.turn);
  room.tick(Date.now() + 21_000);
  const pub = room.publicState().players.find((p) => p.seat === 'rot1')!;
  check('20 s offline: Ersatz-Bot springt ein (Zug verfällt nicht)', !!by('rot1').standIn && pub.standIn && room.turn?.seat === 'rot1' && room.log.some((l) => l.includes('ein Bot spielt')), room.turn);
  room.tick(Date.now() + 40_000);
  check('Mit Ersatz-Bot verfällt kein Schuss', room.turn?.seat === 'rot1' && !room.log.some((l) => l.includes('Schuss verfällt')));
  room.join('P-rot1', by('rot1').token, 'neu');
  check('Zurück: Ersatz-Bot hört auf', !by('rot1').standIn && room.log.some((l) => l.includes('ist zurück')));
  room.disconnect(by('rot1'), 'alt');
  check('Alte Verbindung setzt Spieler nicht offline', by('rot1').connected === true);
  room.dispose();
}

// ---------- Bot-Stärken ----------
{
  // Fester Zufall, damit der Test stabil ist
  let seed = 12345;
  const rng = () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const fresh = (): Cork[] => SEATS.map((s) => ({ id: s, ...defaultCorkPos(s), owner: s, team: seatTeam(s), shooter: s, shot: false, touched: false, onTable: true }));
  const avg = (level: BotLevel) => {
    let sum = 0;
    const n = 24;
    for (let i = 0; i < n; i++) {
      const ks = fresh();
      const s = chooseShot(ks, 'rot1', 'rot1', level, 5, rng);
      const sim = simulate(ks, 'rot1', s.vx, s.vy);
      const f = sim.final.rot1;
      sum += corkPoints({ ...ks[0], ...f, shot: true });
    }
    return sum / n;
  };
  const leicht = avg('leicht'), profi = avg('profi');
  check('Profi-Bot trifft besser als Leicht-Bot', profi > leicht + 0.4 && profi >= 2, { leicht, profi });
}

// ---------- Wer trinkt? Per Knopfdruck festlegen ----------
{
  const room = new Room('SOLO', () => {}, { solo: true });
  const human = room.join('Mensch', undefined);
  human.seat = 'rot1';
  for (const s of ['rot2', 'blau1', 'blau2'] as Seat[]) room.addBot(s, 'mittel');
  room.start(human);
  const r = room as any;
  const drinkPhase = (rot: number, beer = { rot1: 1, rot2: 1 }, blau = 0) => {
    r.clearTimers();
    room.beer = { ...room.beer, ...beer };
    room.owed = { rot, blau };
    room.lastRound = { round: 1, points: { rot, blau }, deducted: { rot: 0, blau: 0 }, leberknaller: { rot: 0, blau: 0 }, omered: {} };
    r.startDrinking();
  };
  const err = (fn: () => void) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };

  drinkPhase(3);
  check('Trinken: Team mit Mensch muss erst wählen, Vorschlag 2:1', room.planOpen.join() === 'rot' && room.drinkPlan.rot1 === 2 && room.drinkPlan.rot2 === 1 && !!room.planDeadline && r.botPlan() === null, { open: room.planOpen, plan: room.drinkPlan });
  check('Vor dem Festlegen darf keiner trinken', /erst fest/.test(err(() => room.sip(human, 0.15, false))), room.owed);
  check('Verteilung muss aufgehen', /genau 3/.test(err(() => room.assignSips(human, { rot1: 1, rot2: 1 }))) && room.planOpen.includes('rot'), room.planOpen);
  room.assignSips(human, { rot1: 3, rot2: 0 });
  check('„Ich trinke alle“: Mensch hat 3, Bot 0', room.planOpen.length === 0 && room.drinkPlan.rot1 === 3 && room.drinkPlan.rot2 === 0 && said(room, 'Steht fest') && r.botPlan() === null, { plan: room.drinkPlan });
  room.sip(human, 0.15, false);
  check('Schluck zählt beim Plan runter', room.drinkPlan.rot1 === 2 && room.owed.rot === 2, room.drinkPlan);

  drinkPhase(3);
  room.assignSips(human, { rot1: 0, rot2: 3 });
  check('„Partner trinkt alle“: Mensch darf nicht', /getrunken/.test(err(() => room.sip(human, 0.15, false))) && room.owed.rot === 3, room.drinkPlan);
  const plan = r.botPlan();
  const botBefore = room.beer.rot2;
  plan?.run();
  check('Bot trinkt seine zugeteilten Schlücke', plan && plan.delay < 5_000 && room.owed.rot === 2 && room.drinkPlan.rot2 === 2 && room.beer.rot2 < botBefore, { delay: plan?.delay, plan: room.drinkPlan });

  drinkPhase(6);
  room.assignSips(human, null, true);
  check('Würfeln verteilt alle Schlücke', room.drinkPlan.rot1 + room.drinkPlan.rot2 === 6 && said(room, 'Gewürfelt'), room.drinkPlan);

  // Keine Wahl: Bot-Team legt sofort los, leeres Bier → alles beim anderen
  drinkPhase(2, { rot1: 1, rot2: 1 }, 3);
  check('Reines Bot-Team wählt nicht, teilt nach Vorschlag', !room.planOpen.includes('blau') && room.drinkPlan.blau1 + room.drinkPlan.blau2 === 3, room.drinkPlan);
  drinkPhase(2, { rot1: 0, rot2: 1 });
  check('Bier des Menschen leer: keine Wahl, Bot trinkt alles', room.planOpen.length === 0 && room.drinkPlan.rot2 === 2 && (r.botPlan()?.delay ?? 1e9) < 5_000, room.drinkPlan);

  // Vorschlag richtet sich nach den Füllständen
  const shares = [1, 2, 3, 4].map((n) => { drinkPhase(n); return room.drinkPlan.rot2; });
  drinkPhase(4, { rot1: 0.3, rot2: 1 });
  const fuller = room.drinkPlan.rot2;
  drinkPhase(4, { rot1: 1, rot2: 0.2 });
  const emptier = room.drinkPlan.rot2;
  check('Vorschlag richtet sich nach den Füllständen', shares.join() === '0,1,1,2' && fuller === 3 && emptier === 1, { shares, fuller, emptier });

  // Keiner wählt: nach der Bedenkzeit gilt der Vorschlag
  drinkPhase(3);
  r.planTimeout();
  check('Bedenkzeit vorbei: Vorschlag gilt', room.planOpen.length === 0 && room.drinkPlan.rot1 === 2 && room.drinkPlan.rot2 === 1 && said(room, 'Aufgeteilt'), room.drinkPlan);

  // Bier leer mitten im Trinken: Rest geht an den Teamkollegen
  drinkPhase(3, { rot1: 0.1, rot2: 1 });
  room.assignSips(human, { rot1: 3, rot2: 0 });
  room.sip(human, 0.15, false);
  check('Bier leer: Restschlücke gehen an den Kollegen', room.beer.rot1 === 0 && room.drinkPlan.rot1 === 0 && room.drinkPlan.rot2 === 2 && room.owed.rot === 2, { plan: room.drinkPlan, beer: room.beer });
  room.dispose();
}

// ---------- Revanche ----------
{
  const { room, by } = setup('rot1');
  (room as any).finish('rot');
  let err = '';
  try { room.rematch(room.join('Zuschauer', undefined)); } catch (e) { err = (e as Error).message; }
  check('Revanche: Zuschauer dürfen nicht', /Zuschauer/.test(err), err);
  room.rematch(by('rot1'));
  room.rematch(by('blau1'));
  room.rematch(by('rot2'));
  check('Revanche: 3 von 4 wollen → wartet noch', room.phase === 'gameOver' && room.publicState().rematch.length === 3, room.publicState().rematch);
  room.rematch(by('blau2'));
  check('Revanche: alle wollen → neues Spiel, gleiche Plätze', room.phase === 'handHide' && room.round === 0 && room.rematchVotes.length === 0 && SEATS.every((x) => room.beer[x] === 1) && said(room, 'REVANCHE'), room.phase);
  room.dispose();
}

// ---------- Emoji-Reaktionen ----------
{
  const sent: { ev: string; m: any }[] = [];
  const room = new Room('EMO', (ev, m) => sent.push({ ev, m }));
  const a = room.join('Anna', undefined);
  room.takeSeat(a, 'rot2');
  room.react(a, '🔥');
  room.react(a, '🔥'); // zu schnell: still ignoriert
  let err = '';
  try { room.react(a, '<b>'); } catch (e) { err = (e as Error).message; }
  check('Emoji: wird an alle geschickt, Spam gedrosselt, nur erlaubte', sent.filter((x) => x.ev === 'react').length === 1 && sent[sent.length - 1].m.seat === 'rot2' && /Unbekannt/.test(err), sent.map((x) => x.ev));
  room.dispose();
}

// ---------- Profile, Titel, Designs ----------
{
  const { account: p } = await acct.register('Tester', 'geheim123');
  check('Profil: neu = Frischling, nur Pils frei', lookOf(p).title === '🐣 Frischling' && lookOf(p).cork === 'pils');
  setLook(p, { cork: 'alt', bottle: 'radler' });
  check('Profil: gesperrte Designs lassen sich nicht wählen', p.cork === 'pils' && p.bottle === 'pils');
  const id = p.id;
  for (let i = 0; i < 3; i++) recordGame(id, true, { points: 9, leberknaller: 1, ownGoals: 0, sips: 12, drunk: 0.9, bestSip: 0.2, chokes: 0, defended: 0 }, false);
  setLook(p, { cork: 'alt', bottle: 'radler' });
  check('Profil: nach 3 Siegen Alt-Korken, nach 2 Leberknallern Radler-Flasche', p.cork === 'alt' && p.bottle === 'radler' && lookOf(p).cork === 'alt', { cork: p.cork, bottle: p.bottle });
  check('Profil: Solo-Spiele zählen für Titel, nicht für die Rangliste', p.all.games === 3 && p.online.games === 0);
  const room = new Room('PROF', () => {});
  const pl = room.join('Tester', undefined, '', p.id);
  room.takeSeat(pl, 'blau1');
  const pub = room.publicState().players[0];
  check('Profil: Design und Titel kommen am Tisch an', pub.cork === 'alt' && pub.bottle === 'radler' && !!pub.title, pub);
  room.dispose();
  check('Schluckgröße: Regler 20–35 %', cleanSettings({ sipMax: 50 }).sipMax === 35 && cleanSettings({ sipMax: 10 }).sipMax === 20 && cleanSettings({ sipMax: 30 }).sipMax === 30 && cleanSettings({}).sipMax === 25);
  {
    const { room, by } = setup('rot1');
    room.settings.sipMax = 35;
    room.phase = 'drinking';
    room.owed = { rot: 2, blau: 0 };
    room.drinkPlan.rot1 = 2;
    room.sip(by('rot1'), 0.9, false);
    check('Schluckgröße 35 %: großer Schluck wird auf 35 % begrenzt', Math.abs(room.beer.rot1 - 0.65) < 1e-9, room.beer.rot1);
    room.dispose();
  }
  // ---------- Echt-Bier ----------
  {
    const full = { rot1: 1, rot2: 1, blau1: 1, blau2: 1 };
    const st = (sips: number, ml: number) => ({ ...emptySeatStats(), sips, drunk: ml / 330 });
    const a = sipForecast('rot1', full, {});
    check('Prognose: ohne Daten Annahme 30 ml → 11 Schlücke', a.basis === 'annahme' && a.perSip === 30 && a.sips === 11 && a.leftMl === 330);
    const b = sipForecast('rot1', { ...full, rot1: 0.5 }, { rot1: st(3, 165) });
    check('Prognose: eigener Schnitt 55 ml, 165 ml übrig → 3 Schlücke', b.basis === 'eigen' && b.perSip === 55 && b.sips === 3 && b.leftMl === 165 && b.samples === 3);
    const c = sipForecast('blau1', full, { rot1: st(2, 100), rot2: st(2, 60) });
    check('Prognose: noch nicht getrunken → Tisch-Schnitt 40 ml', c.basis === 'tisch' && c.perSip === 40 && c.sips === 8 && c.samples === 4);
    const d = sipForecast('rot1', { ...full, rot1: 0 }, { rot1: st(4, 330) });
    check('Prognose: leere Flasche → 0 Schlücke', d.sips === 0 && d.leftMl === 0);
    const e = sipForecast('rot1', { ...full, rot1: 10 / 330 }, { rot1: st(1, 70) });
    check('Prognose: Rest kleiner als ein Schluck → 1 Schluck', e.sips === 1);
  }
  const err = (fn: () => void) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
  check('Echt-Bier-Einstellung wird übernommen (Standard aus)', cleanSettings({ real: true }).real === true && cleanSettings({}).real === false);
  check('Flaschengröße: 0,2 / 0,33 / 0,5, Standard 0,33, Unsinn wird ignoriert', cleanSettings({}).bottle === 330 && cleanSettings({ bottle: 500 }).bottle === 500 && cleanSettings({ bottle: 200 }).bottle === 200 && cleanSettings({ bottle: 440 as never }).bottle === 330 && cleanSettings({ bottle: '500' as never }).bottle === 500);
  {
    const { room, by } = setup('rot1');
    room.settings.real = true;
    room.settings.bottle = 500;
    room.phase = 'drinking';
    room.owed = { rot: 2, blau: 0 };
    room.drinkPlan.rot1 = 2;
    check('0,5er: mehr als 500 ml Rest geht nicht', /500 ml/.test(err(() => room.realDrink(by('rot1'), 520))));
    room.realDrink(by('rot1'), 400);
    check('0,5er: 100 ml getrunken → 80 % übrig, Prognose rechnet mit 500 ml', Math.abs(room.beer.rot1 - 0.8) < 1e-9 && room.log.some((l) => l.includes('in echt 100 ml')) && sipForecast('rot1', room.beer, room.publicState().stats, 500).sips === 8, { beer: room.beer.rot1 });
    room.dispose();
  }
  {
    const { room, by } = setup('rot1');
    room.settings.real = true;
    room.settings.bottle = 200;
    room.phase = 'drinking';
    room.owed = { rot: 1, blau: 0 };
    room.drinkPlan.rot1 = 1;
    check('0,2er: 250 ml Rest geht nicht', /200 ml/.test(err(() => room.realDrink(by('rot1'), 250))));
    room.realDrink(by('rot1'), 150);
    check('0,2er: 50 ml getrunken → 75 % übrig', Math.abs(room.beer.rot1 - 0.75) < 1e-9, { beer: room.beer.rot1 });
    room.dispose();
  }
  {
    const { room, by } = setup('rot1');
    room.settings.real = true; // 25 % = 82,5 ml pro Schluck
    room.phase = 'drinking';
    room.owed = { rot: 2, blau: 0 };
    room.drinkPlan.rot1 = 2;
    check('Echt-Bier: virtueller Schluck geht nicht', /Restmenge/.test(err(() => room.sip(by('rot1'), 0.2, false))));
    check('Echt-Bier: nichts getrunken geht nicht', /wie viel du getrunken/.test(err(() => room.realDrink(by('rot1'), 330))) && room.owed.rot === 2 && room.beer.rot1 === 1);
    check('Echt-Bier: Angabe muss zur 0,33-Flasche passen', /getrunken/.test(err(() => room.realDrink(by('rot1'), -5))) && /getrunken/.test(err(() => room.realDrink(by('rot1'), 'x'))));
    check('Echt-Bier: Foto muss ein Bild sein', /Foto/.test(err(() => room.realDrink(by('rot1'), 160, 'data:text/html;base64,AAAA'))));
    const proofs: unknown[] = [];
    (room as unknown as { emit: (ev: string, p: unknown) => void }).emit = (ev, p) => { if (ev === 'proof') proofs.push(p); };
    room.realDrink(by('rot1'), 160, 'data:image/jpeg;base64,/9j/AAAA');
    check('Echt-Bier: 170 ml für 2 Schlücke → verbucht, Beweisfoto nur weitergereicht', room.owed.rot === 0 && room.drinkPlan.rot1 === 0 && Math.abs(room.beer.rot1 - 160 / 330) < 1e-9 && proofs.length === 1 && room.log.some((l) => l.includes('in echt 170 ml')), { owed: room.owed, beer: room.beer.rot1, proofs: proofs.length });
    room.dispose();
  }
  {
    const { room, by } = setup('rot1');
    room.settings.real = true;
    room.phase = 'drinking';
    room.beer.rot1 = 100 / 330;
    room.owed = { rot: 3, blau: 0 };
    room.drinkPlan.rot1 = 3;
    room.realDrink(by('rot1'), 0, undefined, 2);
    check('Echt-Bier: Flasche nach 2 von 3 Schlücken leer → 1 Schluck trinkt der Partner', room.beer.rot1 === 0 && room.owed.rot === 1 && room.drinkPlan.rot2 === 1 && room.phase === 'drinking', { owed: room.owed, plan: room.drinkPlan });
    room.dispose();
  }
  {
    const { room, by } = setup('rot1');
    room.settings.real = true;
    room.settings.sipMax = 20; // gilt im Echt-Modus nicht
    room.phase = 'drinking';
    room.owed = { rot: 1, blau: 0 };
    room.drinkPlan.rot1 = 1;
    room.realDrink(by('rot1'), 100);
    check('Echt-Bier: kein Limit – ein Schluck von 230 ml (70 %) zählt voll', room.owed.rot === 0 && Math.abs(room.beer.rot1 - 100 / 330) < 1e-9 && Math.abs((room as unknown as { gameStats: Record<string, { bestSip: number }> }).gameStats.rot1.bestSip - 230 / 330) < 1e-9, { beer: room.beer.rot1, st: (room as unknown as { gameStats: unknown }).gameStats });
    room.dispose();
  }
  {
    const { room, by } = setup('rot1');
    room.settings.real = true;
    room.phase = 'drinking';
    room.owed = { rot: 2, blau: 0 };
    room.drinkPlan.rot1 = 2;
    room.realDrink(by('rot1'), 320);
    check('Echt-Bier: auch kleine Schlücke (10 ml) werden angenommen', room.owed.rot === 0 && Math.abs(room.beer.rot1 - 320 / 330) < 1e-9);
    room.dispose();
  }
  {
    // Abstimmung über ein Beweisfoto
    const { room, by } = setup('rot1');
    room.settings.real = true;
    room.phase = 'drinking';
    room.owed = { rot: 2, blau: 0 };
    room.drinkPlan.rot1 = 2;
    const proofs: { vote: string | null; measured: number | null }[] = [];
    (room as unknown as { emit: (ev: string, p: unknown) => void }).emit = (ev, p) => { if (ev === 'proof') proofs.push(p as never); };
    room.realDrink(by('rot1'), 150, 'data:image/jpeg;base64,/9j/AAAA', undefined, 120);
    const v = room.publicState().votes[0];
    check('Abstimmung: Beweisfoto startet Abstimmung, alle anderen 3 Menschen stimmen ab', !!v && v.voters.length === 3 && !v.voters.includes(by('rot1').id) && proofs[0]?.vote === v.id && v.drank === 180 && v.measured === 120, { v, proof: proofs[0] });
    check('Abstimmung: der Trinker selbst darf nicht', /stimmst hier nicht/.test(err(() => room.vote(by('rot1'), v.id, true))));
    room.vote(by('blau1'), v.id, false);
    check('Abstimmung: jeder nur einmal', /schon abgestimmt/.test(err(() => room.vote(by('blau1'), v.id, true))) && room.publicState().votes[0].voted.length === 1);
    room.vote(by('blau2'), v.id, false);
    room.vote(by('rot2'), v.id, true);
    check('Abstimmung: 2× stimmt nicht gegen 1× stimmt → 1 Strafschluck für Rot, Abstimmung vorbei', room.penalty.rot === 1 && room.publicState().votes.length === 0 && room.log.some((l) => l.includes('glaubt P-rot1 die 180 ml nicht')), { pen: room.penalty });
    room.dispose();
  }
  {
    const { room, by } = setup('rot1');
    room.settings.real = true;
    room.phase = 'drinking';
    room.owed = { rot: 1, blau: 0 };
    room.drinkPlan.rot1 = 1;
    room.realDrink(by('rot1'), 250, 'data:image/jpeg;base64,/9j/AAAA');
    const v = room.publicState().votes[0];
    room.vote(by('blau1'), v.id, false);
    room.vote(by('blau2'), v.id, true);
    room.vote(by('rot2'), v.id, true);
    check('Abstimmung: Mehrheit stimmt → kein Strafschluck', room.penalty.rot === 0 && room.publicState().votes.length === 0);
    room.dispose();
  }
  {
    const { room, by } = setup('rot1');
    room.settings.real = true;
    room.phase = 'drinking';
    room.owed = { rot: 1, blau: 0 };
    room.drinkPlan.rot1 = 1;
    room.realDrink(by('rot1'), 250);
    check('Abstimmung: ohne Foto keine Abstimmung', room.publicState().votes.length === 0);
    room.dispose();
  }
  {
    const room = new Room('SOLOV', () => {}, { solo: true, fastBots: true });
    const me = room.join('Ich', undefined);
    room.takeSeat(me, 'rot1');
    for (const s of ['rot2', 'blau1', 'blau2'] as Seat[]) room.addBot(s, 'mittel');
    room.settings.real = true;
    room.phase = 'drinking';
    room.owed = { rot: 1, blau: 0 };
    room.drinkPlan.rot1 = 1;
    room.realDrink(me, 250, 'data:image/jpeg;base64,/9j/AAAA');
    check('Abstimmung: Solo (nur Bots) → keine Abstimmung', room.publicState().votes.length === 0 && room.owed.rot === 0);
    room.dispose();
  }
  check('Promille-Einstellung wird übernommen', cleanSettings({ promille: true }).promille === true && cleanSettings({}).promille === false);
}

// ---------- Ersatz-Bot schießt wirklich ----------
{
  const room = new Room('STAND', () => {}, { fastBots: true });
  const ps = SEATS.map((s) => { const p = room.join(`P-${s}`, undefined); room.takeSeat(p, s); return p; });
  room.start(ps[0]);
  const hider = ps.find((p) => p.seat === room.hand!.hiderSeat)!;
  room.hide(hider, 'links');
  room.guess(ps.find((p) => seatTeam(p.seat!) === room.hand!.guessingTeam)!, 'links');
  room.chooseStarter(ps.find((p) => seatTeam(p.seat!) === room.starterChooserTeam)!, 'rot1');
  room.disconnect(ps[0]);
  room.tick(Date.now() + 25_000);
  await new Promise((r) => setTimeout(r, 50));
  check('Ersatz-Bot schnippt für den Offline-Spieler', room.corks.find((k) => k.id === 'rot1')!.shot, room.turn);
  room.dispose();
}

// ---------- 1 gegen 1 ----------
{
  const room = new Room('ONE', () => {});
  const a = room.join('Anna', undefined), b = room.join('Ben', undefined);
  room.setSettings(a, { mode: '1v1' });
  room.takeSeat(a, 'rot1');
  let err = '';
  try { room.takeSeat(b, 'rot2'); } catch (e) { err = (e as Error).message; }
  room.takeSeat(b, 'blau2');
  const st = room.publicState();
  check('1v1: Jeder bekommt beide Ecken seines Teams', st.players.find((p) => p.seat === 'rot2')?.twinOf === a.id && st.players.find((p) => p.seat === 'blau1')?.twinOf === b.id && /besetzt/.test(err), st.players.map((p) => [p.name, p.seat, p.twinOf]));
  room.takeSeat(a, 'rot2');
  check('1v1: Seite wechseln nimmt die zweite Ecke mit', room.publicState().players.filter((p) => p.seat?.startsWith('rot')).length === 2 && room.players.filter((p) => p.twinOf === a.id).length === 1);
  room.start(a);
  const hiderSeat = room.hand!.hiderSeat;
  const hiderOwner = seatTeam(hiderSeat) === 'rot' ? a : b;
  room.hide(hiderOwner, 'links');
  room.guess(seatTeam(hiderSeat) === 'rot' ? b : a, 'rechts');
  room.chooseStarter(room.starterChooserTeam === 'rot' ? a : b, 'rot2');
  check('1v1: Spieler darf für seine zweite Ecke schnippen', room.turn?.seat === 'rot2');
  const k = room.corks.find((c) => c.id === 'rot2')!;
  room.shoot(a, k.x, k.y, 300, 0);
  check('1v1: Nach dem Schuss ist der Gegner dran', room.turn?.seat === 'blau1', room.turn);
  room.phase = 'drinking';
  room.owed = { rot: 2, blau: 0 };
  room.drinkPlan.rot1 = 0; room.drinkPlan.rot2 = 2;
  room.sip(a, 0.2, false);
  check('1v1: Getrunken wird aus dem Bier, das dran ist', Math.abs(room.beer.rot2 - 0.8) < 1e-9 && room.beer.rot1 === 1, room.beer);
  room.dispose();
  // Modus wechseln: alle stehen auf
  const r2 = new Room('ONE2', () => {});
  const h = r2.join('Host', undefined);
  r2.takeSeat(h, 'rot1');
  r2.setSettings(h, { mode: '1v1' });
  check('Moduswechsel: alle stehen auf', h.seat === null);
  r2.dispose();
}

// ---------- Chaos-Runden, Abwehr-Statistik, Tisch-Look ----------
{
  const kinds = new Set<string>();
  let prev: any = null, twice = false;
  for (let i = 0; i < 200; i++) { const c = drawChaos(prev); if (c.id === prev) twice = true; kinds.add(c.id); prev = c.id; }
  check('Chaos: alle Karten kommen vor, nie zweimal hintereinander', kinds.size === 5 && !twice, [...kinds]);
  const base = [{ id: 'rot1', x: 300, y: 250, owner: 'rot1', team: 'rot', shooter: 'rot1', shot: false, touched: false, onTable: true } as Cork];
  const dist = (o: object) => simulate(base, 'rot1', 400, 0, o).final.rot1.x - 300;
  const normal = dist({}), slick = dist(chaosPhysics({ id: 'glatt' })), sticky = dist(chaosPhysics({ id: 'bierlache', puddle: { x: 360, y: 250, r: 60 } }));
  const windy = simulate(base, 'rot1', 400, 0, chaosPhysics({ id: 'wind', wind: { x: 0, y: 110 } })).final.rot1.y;
  check('Chaos-Physik: glatt weiter, Bierlache kürzer, Wind lenkt ab', slick > normal * 1.5 && sticky < normal * 0.7 && windy > 260, { normal, slick, sticky, windy });

  const { room, by } = setup('rot1');
  room.settings.chaos = true;
  (room as any).startRound();
  check('Chaos an: jede Runde eine Karte mit Ansage', !!room.chaos && room.publicState().chaos === room.chaos && room.log.some((l) => l.includes('Chaos-Runde')), room.chaos);
  room.chaos = { id: 'dreifach' };
  room.settings.penalty = 5;
  sameStarterRound(room);
  room.chaos = { id: 'dreifach' };
  shootTo(room, by, GOAL_X.blau, 250, 1.02);
  check('Chaos Leberknaller ×3: 15 Strafschlücke', room.penalty.blau === 15, room.penalty);
  room.dispose();

  const s2 = setup('rot1');
  shootTo(s2.room, s2.by, center('blau', 0).x, center('blau', 0).y);
  // Blau 2 wehrt ab: direkt auf den roten Korken
  const target = cork(s2.room, 'rot1');
  s2.room.turn = { seat: 'blau2', corkId: 'blau2', canMove: false, bonus: false };
  const kb = cork(s2.room, 'blau2');
  const dx = target.x - kb.x, dy = target.y - kb.y, d = Math.hypot(dx, dy);
  s2.room.shoot(s2.by('blau2'), kb.x, kb.y, (dx / d) * 1100, (dy / d) * 1100);
  const stats = s2.room.publicState().stats;
  check('Statistik: Treffer und Abwehr pro Spieler', (stats.rot1?.points ?? 0) === 0 && (stats.blau2?.defended ?? 0) > 0, stats);
  s2.room.setTheme(s2.by('blau1'), 'wiesn');
  check('Tisch-Look: jeder am Tisch darf wechseln, auch im Spiel', s2.room.settings.theme === 'wiesn');
  let e2 = '';
  const watcher = s2.room.join('Zuschauer', undefined);
  try { s2.room.setTheme(watcher, 'kneipe'); } catch (e) { e2 = (e as Error).message; }
  check('Tisch-Look: Zuschauer dürfen nicht', s2.room.settings.theme === 'wiesn' && /am Tisch/.test(e2));
  s2.room.dispose();
  check('Einstellungen: Zeitlupe, Theme, Chaos, Modus werden geprüft', cleanSettings({ slowmo: 'quatsch' as any, theme: 'xx' as any, mode: '3v3' as any }).slowmo === 'leberknaller' && cleanSettings({ theme: 'biergarten', chaos: true, mode: '1v1' }).mode === '1v1');
}

// ---------- Saison-Designs ----------
{
  const s = emptyStats();
  check('Saison: ohne Saisonspiel gesperrt', !reached(CORK_UNLOCK.wiesn, s) && !reached(BOTTLE_UNLOCK.gluehwein, s));
  check('Saison: ein Spiel im Dezember schaltet Glühwein frei', reached(CORK_UNLOCK.gluehwein, { ...s, winter: 1 }) && reached(BOTTLE_UNLOCK.gluehwein, { ...s, winter: 1 }) && !reached(CORK_UNLOCK.wiesn, { ...s, winter: 1 }));
  check('Saison: außerhalb mit viel Einsatz (150 Punkte → Wiesn)', reached(CORK_UNLOCK.wiesn, { ...s, points: 150 }));
  const { account: pr } = await acct.register('Saison', 'geheim123');
  recordGame(pr.id, false, undefined, false, new Date(2026, 9, 1));
  check('Saison: Spiel im Oktober zählt als Wiesn-Spiel', pr.all.wiesn === 1 && pr.all.winter === 0, pr.all);
}

// ---------- Ganzes 1-gegen-1 mit Chaos und Zeitlupe (Bots) ----------
{
  const room = new Room('ONEB', () => {}, { solo: true, fastBots: true });
  room.settings = cleanSettings({ mode: '1v1', chaos: true, slowmo: 'highlights' });
  const a = room.addBot('rot1', 'schwer');
  room.addBot('blau1', 'mittel');
  room.hostId = a.id;
  room.start(a);
  const t0 = Date.now();
  await new Promise<void>((resolve) => {
    const iv = setInterval(() => { if (room.phase === 'gameOver' || Date.now() - t0 > 60_000) { clearInterval(iv); resolve(); } }, 20);
  });
  check('1v1-Bots mit Chaos spielen bis zum Sieg', room.phase === 'gameOver' && room.players.length === 4, { phase: room.phase, runden: room.round });
  room.dispose();
}

// ---------- Konten ----------
{
  const err = async (f: () => Promise<unknown> | unknown) => { try { await f(); return ''; } catch (e) { return (e as Error).message; } };
  const { token, account: a } = await acct.register('Hendrik', 'bier1234');
  check('Konto: Name schon vergeben (auch anders geschrieben)', /gibt es schon/.test(await err(() => acct.register('hendrik', 'xyz12345'))));
  check('Konto: zu kurzes Passwort / ungültiger Name', /mindestens/.test(await err(() => acct.register('Neu', '123'))) && /Erlaubt/.test(await err(() => acct.register('<b>x</b>', 'abcdef'))));
  check('Konto: Anmelde-Schlüssel führt zum Konto, falscher nicht', acct.byToken(token) === a && acct.byToken('x'.repeat(40)) === null);
  check('Konto: falsches Passwort wird abgelehnt', /stimmt nicht/.test(await err(() => acct.login('Hendrik', 'falsch99'))));
  const second = await acct.login('HENDRIK', 'bier1234');
  check('Konto: Anmelden unabhängig von Groß-/Kleinschreibung', second.account === a);
  check('Passwort ändern: nur mit dem aktuellen Passwort', /aktuelle Passwort/.test(await err(() => acct.changePassword(a, token, 'falsch', 'neuesBier'))) && acct.byToken(second.token) === a);
  await acct.changePassword(a, token, 'bier1234', 'neuesBier');
  check('Passwort ändern: altes geht nicht mehr, andere Geräte abgemeldet, dieses bleibt', /stimmt nicht/.test(await err(() => acct.login('Hendrik', 'bier1234'))) && acct.byToken(second.token) === null && acct.byToken(token) === a);
  acct.rename(a, 'Henne');
  const ben = (await acct.register('Ben', 'abcdef1')).account;
  check('Name ändern: neuer Name zum Anmelden, schon vergebener geht nicht', !!(await acct.login('Henne', 'neuesBier')) && /gibt es schon/.test(await err(() => acct.rename(ben, 'henne'))));
  const b = (await acct.login('Ben', 'abcdef1')).account;
  acct.friendRequest(a, 'Ben');
  check('Freunde: Anfrage landet beim anderen', b.incoming.includes(a.id) && a.outgoing.includes(b.id) && !acct.areFriends(a, b));
  acct.acceptFriend(b, a.id);
  check('Freunde: angenommen = beide befreundet', acct.areFriends(a, b) && acct.areFriends(b, a) && !b.incoming.length && !a.outgoing.length);
  const fv = acct.friendsView(a, (id) => id === b.id);
  check('Freunde: Liste zeigt online', fv.friends[0]?.name === 'Ben' && fv.friends[0].online);
  acct.removeFriend(b, a.id);
  check('Freunde: entfernen auf beiden Seiten', !acct.areFriends(a, b) && !acct.areFriends(b, a));
  check('Profilbild: nur echte Bilder', /kein gültiges Bild/.test(await err(() => acct.setAvatar(a, 'data:image/png;base64,' + Buffer.from('hallo').toString('base64')))));
  acct.setAvatar(a, 'data:image/jpeg;base64,' + Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3]).toString('base64'));
  check('Profilbild: gespeichert mit Version', !!acct.avatarUrl(a)?.startsWith(`/api/avatar/${a.id}?v=`));
  // Raum: gleiches Konto von einem anderen Gerät = derselbe Spieler
  const room = new Room('ACC', () => {});
  const p1 = room.join('Henne', undefined, 's1', a.id);
  const p2 = room.join('Henne', undefined, 's2', a.id);
  check('Raum: gleiches Konto wird wiedererkannt', p1 === p2 && room.players.length === 1 && p1.socketId === 's2');
  room.setSettings(p1, { public: false });
  check('Raum: privat einstellbar', room.settings.public === false && cleanSettings({}).public === true);
  room.dispose();
}

// ---------- Support: Hilfe und Vorschläge ----------
{
  const err = (f: () => unknown) => { try { f(); return ''; } catch (e) { return (e as Error).message; } };
  const gast = (await acct.register('Gast', 'gast1234')).account;
  check('Support: normales Konto ist kein Betreiber', !support.isAdmin(gast));
  support.sendSupport(gast, 'hilfe', '  Mein Korken hängt fest.  ');
  support.sendSupport(gast, 'vorschlag', 'Mehr Bierdeckel!');
  check('Support: normales Konto sieht das Postfach nicht', /nur der Betreiber/.test(err(() => support.inbox(gast))) && /nur der Betreiber/.test(err(() => support.unread(gast))) && /nur der Betreiber/.test(err(() => support.deleteSupport(gast, 1))));
  const chef = (await acct.register('Hendrik', 'chef12345')).account;
  const box = support.inbox(chef);
  check('Support: Hendrik sieht beide Nachrichten, neueste zuerst', support.isAdmin(chef) && box.unread === 2 && box.msgs[0].kind === 'vorschlag' && box.msgs[1].text === 'Mein Korken hängt fest.' && box.msgs[1].from.name === 'Gast', box);
  check('Support: zu kurz, zu lang, falsche Art', /paar Worte/.test(err(() => support.sendSupport(gast, 'hilfe', 'a'))) && /1000/.test(err(() => support.sendSupport(gast, 'hilfe', 'x'.repeat(1001)))) && /Hilfe/.test(err(() => support.sendSupport(gast, 'spam', 'hallo du'))));
  support.sendSupport(gast, 'hilfe', 'drei'); support.sendSupport(gast, 'hilfe', 'vier'); support.sendSupport(gast, 'hilfe', 'fünf');
  check('Support: höchstens 5 Nachrichten in 10 Minuten', /warte ein paar Minuten/.test(err(() => support.sendSupport(gast, 'hilfe', 'sechs'))));
  support.markRead(chef, box.msgs[0].id);
  check('Support: als gelesen markieren', support.unread(chef).unread === 4);
  support.markRead(chef, 'alle');
  support.deleteSupport(chef, box.msgs[1].id);
  check('Support: alle gelesen, löschen', support.unread(chef).unread === 0 && support.inbox(chef).msgs.length === 4);
  const fr = support.inbox(chef).msgs[0];
  check('Support: nur der Betreiber darf antworten', /nur der Betreiber/.test(err(() => support.replySupport(gast, fr.id, 'hi'))) && /Antwort/.test(err(() => support.replySupport(chef, fr.id, '   '))));
  const rr = support.replySupport(chef, fr.id, 'Ist erledigt, Prost!');
  check('Support: Antwort geht an den Absender, zählt als neu', rr.to === gast.id && support.supportNew(gast.id) === 1 && support.inbox(chef).msgs[0].reply?.text === 'Ist erledigt, Prost!');
  const mine = support.mySupport(gast);
  check('Support: Absender sieht seine Nachrichten mit Antwort, danach gilt sie als gesehen', mine.msgs.some((m) => m.reply?.text === 'Ist erledigt, Prost!' && m.fresh) && support.supportNew(gast.id) === 0 && !support.mySupport(gast).msgs.some((m) => m.fresh));
  acct.rename(chef, 'Wirt');
  const squat = (await acct.register('hendrik', 'fremd1234')).account;
  check('Support: nach Umbenennen bleibt der Betreiber, wer den Namen nimmt, bekommt das Postfach nicht', support.isAdmin(chef) && !support.isAdmin(squat) && /nur der Betreiber/.test(err(() => support.inbox(squat))));
}

// ---------- Stammtische ----------
{
  const err = (f: () => unknown) => { try { f(); return ''; } catch (e) { return (e as Error).message; } };
  const wirt = (await acct.register('Wirtin', 'wirt1234')).account;
  const gast = (await acct.register('Durst', 'durst1234')).account;
  const dritte = (await acct.register('Dritte', 'dritte1234')).account;
  const t = tische.createTisch(wirt, '  Die   Durstigen ', '🦊');
  check('Stammtisch: gründen, Name aufgeräumt, Wirt sitzt dran', t.name === 'Die Durstigen' && t.icon === '🦊' && tische.tischOf(wirt.id) === t && tische.myTisch(wirt).tisch?.owner === true);
  check('Stammtisch: Name doppelt, zu kurz, zweiter Stammtisch', /gibt es schon/.test(err(() => tische.createTisch(gast, 'die durstigen', '🍺'))) && /mindestens/.test(err(() => tische.createTisch(gast, 'ab', '🍺'))) && /schon an einem/.test(err(() => tische.createTisch(wirt, 'Noch einer', '🍺'))));
  tische.requestJoin(gast, t.id);
  check('Stammtisch: Anfrage liegt beim Wirt, noch kein Mitglied', !tische.tischOf(gast.id) && tische.myTisch(gast).tischPending?.id === t.id && tische.myTisch(wirt).tisch?.requests === 1 && tische.tischPage(wirt, () => false).mine!.requests[0].name === 'Durst');
  check('Stammtisch: nur der Wirt bestätigt, Mitglieder sehen keine Anfragen', /keinem Stammtisch|Wirt/.test(err(() => tische.answerRequest(gast, gast.id, true))) && tische.tischPage(gast, () => false).mine === null);
  tische.answerRequest(wirt, gast.id, true);
  acct.friendRequest(wirt, 'Durst'); acct.acceptFriend(gast, wirt.id);
  check('Stammtisch: angenommen – Mitglied, Stammtisch steht am Namen (auch in der Freundesliste)', tische.tischOf(gast.id) === t && tische.tischLabelOf(gast.id)?.name === 'Die Durstigen' && acct.friendsView(wirt, () => false).friends[0].tisch?.icon === '🦊');
  tische.requestJoin(dritte, t.id);
  tische.answerRequest(wirt, dritte.id, false);
  check('Stammtisch: abgelehnt – kein Mitglied, Anfrage weg', !tische.tischOf(dritte.id) && !tische.myTisch(dritte).tischPending && t.requests.length === 0);
  tische.sendTischChat(gast, '  Prost   zusammen! ');
  const page = tische.tischPage(gast, (id) => id === wirt.id);
  check('Stammtisch: Chat nur für Mitglieder, Nachricht kommt an', page.mine!.chat.at(-1)!.text === 'Prost zusammen!' && page.mine!.chat.at(-1)!.name === 'Durst' && /an keinem Stammtisch/.test(err(() => tische.sendTischChat(dritte, 'hallo'))) && page.mine!.members.find((m) => m.owner)!.online);
  const lastBefore = page.mine!.chat.at(-1)!.id;
  const invT = tische.inviteTisch(gast);
  check('Stammtisch: Spieleinladung geht an den Stammtisch, nicht in den Chat, nicht zweimal sofort', invT === t && tische.tischPage(gast, () => false).mine!.chat.at(-1)!.id === lastBefore && /warte kurz/.test(err(() => tische.inviteTisch(gast))) && tische.inviteGameName('maexchen') === 'Mäxchen' && tische.inviteGameName() === 'Leberschuss');
  tische.creditGame(gast.id, true, 7);
  tische.creditGame(wirt.id, false, 3);
  check('Stammtisch: Online-Spiele bringen Punkte (Sieg +5)', t.points === 15 && t.games === 2 && t.wins === 1 && tische.tischBoard()[0].id === t.id);
  const room = new Room('TISCH', () => {});
  const before = t.points;
  const p = room.join('Wirtin', undefined, 's1', wirt.id);
  check('Stammtisch: steht im Raum am Namen', room.publicState().players.find((x) => x.id === p.id)!.tisch?.name === 'Die Durstigen');
  room.dispose();
  tische.leaveTisch(wirt);
  check('Stammtisch: Wirt geht – das nächste Mitglied übernimmt', t.owner === gast.id && !tische.tischOf(wirt.id) && t.chat.some((m) => m.text.includes('ist jetzt der Wirt')) && t.points === before);
  const t2 = tische.createTisch(wirt, 'Ecktisch', '🎯');
  tische.requestJoin(dritte, t.id);
  tische.requestJoin(dritte, t2.id);
  check('Stammtisch: neue Anfrage ersetzt die alte', !t.requests.includes(dritte.id) && t2.requests.includes(dritte.id) && /schon beim Wirt/.test(err(() => tische.requestJoin(dritte, t2.id))));
  tische.answerRequest(wirt, dritte.id, true);
  tische.kickMember(wirt, dritte.id);
  check('Stammtisch: Wirt kann Leute rausnehmen, aber nicht sich selbst', !tische.tischOf(dritte.id) && /nicht selbst/.test(err(() => tische.kickMember(wirt, wirt.id))));
  tische.dissolveTisch(wirt);
  check('Stammtisch: auflösen – keiner sitzt mehr dran, Name wieder frei', !tische.tischOf(wirt.id) && !tische.tischBoard().some((x) => x.id === t2.id) && !!tische.createTisch(dritte, 'Ecktisch', '🎲'));
}

// ---------- Leberknaller wegschnippen ----------
{
  const { room, by } = setup('rot1');
  shootTo(room, by, GOAL_X.blau, 250, 1.02); // Rot 1: Leberknaller bei Blau
  check('Wegschnippen: Leberknaller zählt erst mal', room.penalty.blau === 5 && room.roundLeberknaller.blau === 1, room.penalty);
  const lk = cork(room, 'rot1');
  const hit = (seat: Seat) => {
    room.turn = { seat, corkId: seat, canMove: false, bonus: false };
    const k = cork(room, seat);
    k.x = lk.x; k.y = lk.y + 40; // direkt daneben, damit der Stoß sicher trifft
    const dx = lk.x - k.x, dy = lk.y - k.y, d = Math.hypot(dx, dy);
    room.shoot(by(seat), k.x, k.y, (dx / d) * 1250, (dy / d) * 1250);
  };
  // Rot 2 schießt ihn weg: zählt trotzdem
  const keep = JSON.parse(JSON.stringify(room.corks));
  hit('rot2');
  const gone1 = !cork(room, 'rot1').onTable || !onRedFieldT('blau', cork(room, 'rot1'));
  check('Wegschnippen: Rot kann ihn nicht wegschießen – Strafe bleibt', gone1 && room.penalty.blau === 5, { pen: room.penalty, k: cork(room, 'rot1') });
  // Neu aufbauen: Blau schießt ihn weg → verfällt
  room.dispose();
  const s2 = setup('rot1');
  shootTo(s2.room, s2.by, GOAL_X.blau, 250, 1.02);
  const lk2 = cork(s2.room, 'rot1');
  s2.room.turn = { seat: 'blau2', corkId: 'blau2', canMove: false, bonus: false };
  const kb = cork(s2.room, 'blau2');
  kb.x = lk2.x; kb.y = lk2.y + 40;
  const dx = lk2.x - kb.x, dy = lk2.y - kb.y, d = Math.hypot(dx, dy);
  s2.room.shoot(s2.by('blau2'), kb.x, kb.y, (dx / d) * 1250, (dy / d) * 1250);
  const off = !cork(s2.room, 'rot1').onTable || !onRedFieldT('blau', cork(s2.room, 'rot1'));
  const newLk = s2.room.roundLeberknaller.blau;
  check('Wegschnippen: Blau schnippt ihn vom eigenen roten Feld – Strafe verfällt', off && s2.room.penalty.blau === 5 * newLk && s2.room.log.some((l) => l.includes('schnippt den Leberknaller weg')), { pen: s2.room.penalty, lk: newLk, k: cork(s2.room, 'rot1') });
  s2.room.dispose();
  void keep;
}

// ---------- Flip-Korken ----------
{
  const never = () => 0.99, always = () => 0.01;
  check('Flip: Einstellung an/aus wird übernommen', cleanSettings({ flip: true }).flip === true && cleanSettings({ flip: false }).flip === false);
  check('Flip: Chance 1/25', Math.abs(FLIP_CHANCE - 1 / 25) < 1e-12);
  check('Flip: bei 50 % und Glück kein Flip', rollFlip(MAX_SPEED * 0.5, 0, never) === null);
  check('Flip: bei 50 % und Pech Flip', rollFlip(MAX_SPEED * 0.5, 0, always) !== null);
  const full = rollFlip(MAX_SPEED, 0, never);
  check('Flip: bei 100 % immer – auch mit Glück (und auch über 100 %)', full !== null && rollFlip(MAX_SPEED * 1.4, 0, never) !== null);
  const ang = full ? Math.abs(Math.atan2(full.vy, full.vx)) * 180 / Math.PI : 0;
  const sp = full ? Math.hypot(full.vx, full.vy) / MAX_SPEED : 0;
  check('Flip: verrutscht 10–36° und 60–105 % Kraft', ang >= 9.5 && ang <= 36.5 && sp >= 0.59 && sp <= 1.06, { ang, sp });
  // Physik: gleicher Schuss mit Flip landet woanders, ist aber reproduzierbar
  const one = (): Cork[] => [{ id: 'k', owner: 'rot1', x: 300, y: 250, onTable: true, shot: false, team: 'rot', shooter: 'rot1', touched: false } as Cork];
  const f = rollFlip(700, 0, always)!;
  const a = simulate(one(), 'k', f.vx, f.vy).final.k, b = simulate(one(), 'k', f.vx, f.vy, { flip: f.flip }).final.k, c = simulate(one(), 'k', f.vx, f.vy, { flip: f.flip }).final.k;
  check('Flip: Schlingern ändert die Bahn, gleich gewürfelt = gleiche Bahn', Math.hypot(a.x - b.x, a.y - b.y) > 5 && b.x === c.x && b.y === c.y, { a, b });
  // Im Raum: Ansage, Verlauf, Animation
  const { room, by } = setup('rot1');
  room.settings.flip = true;
  room.rand = always;
  const shots: any[] = [];
  (room as unknown as { emit: (ev: string, p: unknown) => void }).emit = (ev, p) => { if (ev === 'shot') shots.push(p); };
  const seat = room.turn!.seat;
  shootTo(room, by, 600, 250, 0.8);
  check('Flip: im Spiel mit Ansage, Verlauf und Überschlag-Animation', room.log.some((l) => l.includes('klappt beim Schnippen um')) && room.publicState().announcements.some((x) => x.text.includes('Geflippt')) && shots[0]?.flip?.id === seat && shots[0].flip.frames >= 30, { log: room.log.slice(-2), flip: shots[0]?.flip });
  room.settings.flip = false;
  const n = room.log.length;
  if (room.turn) shootTo(room, by, 600, 250, 0.8);
  check('Flip: ausgeschaltet flippt nichts, auch mit Pech', !room.log.slice(n).some((l) => l.includes('klappt')));
  room.dispose();
}

// ---------- Ganzes Solo-Spiel mit 4 Bots ----------
{
  const room = new Room('BOTS', () => {}, { solo: true, fastBots: true });
  const levels: BotLevel[] = ['leicht', 'mittel', 'schwer', 'profi'];
  const bots = SEATS.map((s, i) => room.addBot(s, levels[i]));
  room.hostId = bots[0].id;
  room.start(bots[0]);
  const t0 = Date.now();
  await new Promise<void>((resolve) => {
    const iv = setInterval(() => {
      if (room.phase === 'gameOver' || Date.now() - t0 > 60_000) { clearInterval(iv); resolve(); }
    }, 20);
  });
  const w = room.winner;
  check('Bots spielen ein ganzes Spiel bis zum Sieg', room.phase === 'gameOver' && !!w && SEATS.filter((s) => seatTeam(s) === w).every((s) => room.beer[s] === 0), { phase: room.phase, winner: w, runden: room.round, ms: Date.now() - t0 });
  room.dispose();
}


// ---------- Lobby: der Host holt einzelne Bots dazu ----------
{
  const err = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
  const at = (r: Room, s: Seat) => r.players.find((p) => p.seat === s);
  const room = new Room('BOTS', () => {});
  const host = room.join('Hosti', undefined), gast = room.join('Gasti', undefined);
  room.takeSeat(host, 'rot1');
  check('Lobby-Bot: nur der Host darf', /Host/.test(err(() => room.addLobbyBot(gast, null, 'mittel'))));
  room.addLobbyBot(host, null, 'leicht');
  room.addLobbyBot(host, 'blau2', 'profi');
  const bots = room.players.filter((p) => p.bot);
  check('Lobby-Bot: setzt sich auf freie Ecken (erste freie bzw. gewünschte)', bots.length === 2 && bots[0]!.seat === 'rot2' && bots[1]!.seat === 'blau2' && bots[1]!.bot === 'profi', bots.map((b) => [b.seat, b.bot]));
  room.addLobbyBot(host, 'rot1', 'mittel'); // rot1 ist besetzt → nächste freie: blau1
  check('Lobby-Bot: besetzte Ecke → nächste freie, dann alles voll', at(room, 'blau1')?.bot === 'mittel' && /besetzt/.test(err(() => room.addLobbyBot(host, null, 'mittel'))));
  check('Lobby-Bot: zählt nicht für die Rangliste', room.ranked === false);
  room.removeLobbyBot(host, bots[0]!.id);
  check('Lobby-Bot: Host schickt einen weg', !at(room, 'rot2') && room.players.filter((p) => p.bot).length === 2);
  // 1 gegen 1: Bot nimmt ein ganzes Team
  const r1 = new Room('BOT1', () => {});
  const h1 = r1.join('Solo', undefined);
  r1.setSettings(h1, { mode: '1v1' });
  r1.takeSeat(h1, 'rot1');
  r1.addLobbyBot(h1, null, 'schwer');
  check('Lobby-Bot 1 gegen 1: Bot spielt beide Ecken von Blau, Spiel kann starten', !!at(r1, 'blau1')?.bot && !!at(r1, 'blau2')?.bot && SEATS.every((s) => at(r1, s)));
  check('Lobby-Bot 1 gegen 1: dann ist alles voll', /besetzt/.test(err(() => r1.addLobbyBot(h1, null, 'mittel'))));
  room.dispose(); r1.dispose();
}
process.exit(fail ? 1 : 0);
