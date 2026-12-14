// Tests für Korken, Shop, Automaten, Spieltische (Mäxchen, Dart), Stammtisch-Kasse, Tresen und Kneipenquiz (Teil von npm test)
import {
  DAILY_BONUS, DART_CAP_DAY, DART_R, GUESTS, QUIZ_FEE, QUIZ_HOUSE, QUIZ_KORKEN, QUIZ_POINTS, QUIZ_QUESTIONS, SERVE_MIN_MS, SHIFT_ORDERS, SLOT_PAY,
  SLOT_FREE, SLOT_STRIPS, rouPay, slotEval, slotGrid, slotLineWin, UPGRADES, tipFor, dartScore, dartTarget, handValue, isBlackjack, leberschussKorken, maexRank, MAEX_VALUES,
  type SlotSym, weekKey,
} from '../shared/korken';
import * as acct from './accounts';
import { bjDeal, bjDouble, bjHit, bjStand, risiko, roulette, setRng, spin, stake } from './casino';
import { buy, equip, rewardLeberschuss } from './shop';
import { createTable, openTables, resetTables, setSchedule, setTableEmit, tableByCode, tableOf } from './spieltische';
import * as tische from './stammtische';
import { buyGuest, buyUpgrade, collect, pendingAushilfe, serve, startShift } from './tresen';
import { answerQuiz, questionsOf, quizView, resetQuiz, settle, startQuiz } from './quiz';
import { FRAGEN } from './quizfragen';
import * as klau from './klau';
import { FEHDE_POINTS, KLAU, KOPFGELD, WETTE } from '../shared/korken';
import { TISCH_WIN_BONUS } from '../shared/types';
import { BH, BR, BW, HEAD_X, applyShot, canPlace, simulate as billSim, type Balls, type BillardState } from '../shared/billard';
import { FRONT_Y, KEGEL_RUNDEN, KEGEL_WUERFE, simulate as kegelSim } from '../shared/kegeln';
import * as push from './push';
import * as inv from './invites';
import cryptoMod from 'node:crypto';
import * as wetten from './wetten';
import * as happy from './happyhour';
import * as turnier from './turnier';
import * as dms from './dms';

let fail = 0;
const check = (name: string, ok: boolean, info?: unknown) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info !== undefined ? ' ' + JSON.stringify(info) : ''}`);
  if (!ok) fail++;
};
const err = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
let nr = 0;
const pass = () => `pw-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
const fresh = async (name = `Korki${++nr}`) => (await acct.register(name, pass())).account;
const realRng = (n: number) => Math.floor(Math.random() * n);

// Zeitgeber der Spieltische nie von selbst auslösen; Browser-Nachrichten mitschreiben
setSchedule(() => ({ cancel() {} }));
const emitted: { id: string; ev: string }[] = [];
setTableEmit((id, ev) => emitted.push({ id, ev }));
tische.setTischOnline(() => true);
// Happy Hour nie zufällig (je nach Uhrzeit) mitzählen lassen
happy.setHappyOverride(false);

// ---------- Grundlagen ----------
{
  const a = await fresh();
  check('Korken: neues Konto startet mit 100, Tagesbonus bereit', a.korken === 100 && acct.view(a).bonusReady);
  acct.claimBonus(a);
  check('Korken: Tagesbonus einmal am Tag', a.korken === 100 + DAILY_BONUS && /schon abgeholt/.test(err(() => acct.claimBonus(a))) && !acct.view(a).bonusReady);
  check('Korken: Abbuchen ohne Deckung scheitert ohne Änderung', /fehlen dir/.test(err(() => acct.takeKorken(a, 10_000))) && a.korken === 150);
  check('Korken: Leberschuss-Belohnung (online Sieg mit 30 Punkten = 45, solo Sieg = 8)', leberschussKorken(true, true, 30) === 45 && leberschussKorken(false, true, 99) === 8 && leberschussKorken(true, false, -5) === 10);
}

// ---------- Kneipen-Walze ----------
{
  // Auszahlungsquote exakt über alle 33³ Walzenstellungen (pro Linie; Freirunden als geometrische Reihe)
  const L = SLOT_STRIPS.map((x) => x.length);
  let sum = 0, trig = 0, hits = 0;
  for (let i = 0; i < L[0]; i++) for (let j = 0; j < L[1]; j++) for (let k = 0; k < L[2]; k++) {
    const ev = slotEval(slotGrid([i, j, k]), 5);
    sum += ev.pay; if (ev.pay) hits++; if (ev.tickets >= 3) trig++;
  }
  const n = L[0] * L[1] * L[2];
  const rtp = sum / n / 5 / (1 - SLOT_FREE * trig / n);
  check('Walze: Auszahlungsquote (mit Freirunden) zwischen 90 und 97 %', rtp > 0.9 && rtp < 0.97, { rtp: Math.round(rtp * 1000) / 10, freirunden: Math.round((trig / n) * 10000) / 100, treffer5: Math.round((hits / n) * 1000) / 10 });
  check('Walze: höchstens ein Ticket pro Walze sichtbar', SLOT_STRIPS.every((st) => st.every((_, i) => [0, 1, 2].filter((r) => st[(i + r) % st.length] === 'ticket').length <= 1)));
  check('Walze: Joker ersetzt, Ticket nicht', slotLineWin(['leber', 'joker', 'leber'])?.pay === SLOT_PAY.leber && slotLineWin(['joker', 'joker', 'joker'])?.pay === SLOT_PAY.joker && !slotLineWin(['ticket', 'joker', 'ticket']) && !slotLineWin(['bier', 'glocke', 'bier']));
  const q = (xs: number[]) => { const left = [...xs]; setRng((m) => (left.length ? left.shift()! % m : realRng(m))); };
  const at = (r: number, sym: SlotSym) => SLOT_STRIPS[r].indexOf(sym);
  const a = await fresh();
  // Mitte: dreimal 💥
  q([at(0, 'leber') - 1 + 33, at(1, 'leber') - 1 + 33, at(2, 'leber') - 1 + 33]);
  const r = spin(a, 2, 1);
  check('Walze: Server zieht aus, Mittellinie zahlt', r.grid.every((col) => col[1] === 'leber') && r.win === 2 * SLOT_PAY.leber && a.korken === 100 - 2 + 2 * SLOT_PAY.leber && r.risk === r.win, r.win);
  check('Walze: nur erlaubte Einsätze und Linien', /Ungültiger Einsatz/.test(err(() => spin(a, 3, 1))) && /Linienzahl/.test(err(() => spin(a, 1, 2))));
  // Risikoleiter: rot richtig → doppelt, dann falsch → weg
  q([0, 5, 0]);
  const k0 = a.korken;
  const g1 = risiko(a, 'rot');
  check('Walze: Risiko richtig → verdoppelt', g1.won && g1.risk === 2 * r.win && a.korken === k0 + r.win && (g1.card.s === '♥' || g1.card.s === '♦'));
  q([0, 5, 0]);
  const g2 = risiko(a, 'schwarz');
  check('Walze: Risiko falsch → Gewinn weg, Leiter vorbei', !g2.won && g2.risk === 0 && a.korken === k0 - r.win && /keinen Gewinn/.test(err(() => risiko(a, 'rot'))));
  // Freirunden: drei Tickets
  q([at(0, 'ticket'), at(1, 'ticket'), at(2, 'ticket')]);
  const f0 = spin(a, 1, 3);
  const k1 = a.korken;
  setRng(realRng);
  const f1 = spin(a, 25, 5);
  check('Walze: drei Tickets → 7 Freirunden mit gleichem Einsatz, ohne Abbuchung', f0.freeWon === SLOT_FREE && f1.freeSpin && f1.bet === 1 && f1.lines === 3 && f1.free === SLOT_FREE - 1 && a.korken === k1 + f1.win);
  setRng(realRng);
  const b = await fresh();
  b.korken = 10_000;
  stake(b, 5000, '');
  check('Automaten: kein Tageslimit mehr – auch nach 5.000 Einsatz geht es weiter', err(() => spin(b, 10, 1)) === '' && b.eco.staked >= 5010, err(() => spin(b, 10, 1)));
  // Roulette
  const c = await fresh();
  q([17]);
  const ro = roulette(c, [{ k: 'zahl', n: 17, amount: 10 }, { k: 'rot', amount: 10 }, { k: 'kolonne', n: 2, amount: 5 }]);
  setRng(realRng);
  check('Roulette: 17 (schwarz, 2. Kolonne) → Zahl 36×, Kolonne 3×, Rot verloren', ro.number === 17 && ro.win === 360 + 15 && c.korken === 100 - 25 + 375 && ro.last[0] === 17);
  check('Roulette: Null → einfache Chancen verloren', rouPay({ k: 'rot' }, 0) === 0 && rouPay({ k: 'ungerade' }, 0) === 0 && rouPay({ k: 'zahl', n: 0 }, 0) === 36 && rouPay({ k: 'dutzend', n: 3 }, 36) === 3);
  check('Roulette: Grenzen', /Höchstens/.test(err(() => roulette(c, [{ k: 'rot', amount: 400 }, { k: 'schwarz', amount: 200 }]))) && /Ungültige Zahl/.test(err(() => roulette(c, [{ k: 'zahl', n: 37, amount: 1 }]))) && /Erst Chips/.test(err(() => roulette(c, []))));
  let rsum = 0;
  for (let x = 0; x <= 36; x++) rsum += rouPay({ k: 'rot' }, x) + rouPay({ k: 'zahl', n: 7 }, x) + rouPay({ k: 'dutzend', n: 1 }, x);
  check('Roulette: Auszahlungsquote 36/37 für jede Wette', Math.abs(rsum / 37 / 3 - 36 / 37) < 1e-9);
}

// ---------- Blackjack ----------
{
  check('Blackjack: Handwerte (Ass weich/hart, Bildkarten 10)', handValue([{ r: 1, s: '♠' }, { r: 13, s: '♥' }]).total === 21 && isBlackjack([{ r: 1, s: '♠' }, { r: 12, s: '♥' }])
    && handValue([{ r: 1, s: '♠' }, { r: 1, s: '♥' }, { r: 9, s: '♦' }]).total === 21 && handValue([{ r: 10, s: '♠' }, { r: 9, s: '♥' }, { r: 5, s: '♦' }]).total === 24);
  const a = await fresh();
  a.korken = 100_000;
  let ok = true, hands = 0, bad: unknown = null;
  for (let i = 0; i < 300 && ok; i++) {
    a.eco.staked = 0;
    const before = a.korken;
    let h = bjDeal(a, 10);
    const mode = i % 3;
    while (!h.done) h = mode === 0 ? bjStand(a) : mode === 1 && h.canDouble ? bjDouble(a) : handValue(h.player).total < 15 ? bjHit(a) : bjStand(a);
    const bet = h.bet;
    const delta = a.korken - before;
    const p = handValue(h.player).total, d = handValue(h.dealer).total;
    const expect = p > 21 ? -bet : isBlackjack(h.player) && !isBlackjack(h.dealer) ? Math.floor(bet * 1.5)
      : isBlackjack(h.dealer) && !isBlackjack(h.player) ? -bet : d > 21 || p > d ? bet : p === d ? 0 : -bet;
    if (delta !== expect || (!isBlackjack(h.player) && p <= 21 && d < 17)) { ok = false; bad = { h, delta, expect }; }
    hands++;
  }
  check(`Blackjack: ${hands} Hände richtig abgerechnet, Bank zieht bis 17`, ok, bad ?? undefined);
  check('Blackjack: keine zweite Hand, solange eine läuft', (() => { a.eco.staked = 0; bjDeal(a, 5); const e = err(() => bjDeal(a, 5)); try { bjStand(a); } catch { /* schon fertig */ } return /zu Ende/.test(e) || e === ''; })());
}

// ---------- Shop ----------
{
  const a = await fresh();
  check('Shop: zu wenig Korken → nichts gekauft', /fehlen dir/.test(err(() => buy(a, 'cork-gold'))) && !a.items.includes('cork-gold'));
  a.korken = 2000;
  buy(a, 'cork-gold');
  check('Shop: Goldkorken gekauft und gleich angelegt', a.items.includes('cork-gold') && a.cork === 'gold' && a.korken === 2000 - 750 && acct.hasCork(a, 'gold'));
  check('Shop: nicht doppelt kaufen, Wimpel nur über die Kasse', /schon/.test(err(() => buy(a, 'cork-gold'))) && /Kasse/.test(err(() => buy(a, 'wimpel'))));
  check('Shop: Hut nur mit Kauf, Walzen-Design nur mit Kauf', /Korken-Shop/.test(err(() => equip(a, { deko: true }))) && /gehört dir nicht/.test(err(() => equip(a, { slotSkin: 'gold' }))));
  buy(a, 'deko-hut');
  equip(a, { deko: false });
  check('Shop: Hut an- und ablegen', a.items.includes('deko-hut') && !acct.dekoOf(a) && (equip(a, { deko: true }), acct.dekoOf(a)));
  buy(a, 'slots-neon');
  check('Shop: Walzen-Design gekauft und aktiv', a.slotSkin === 'neon' && a.korken === 2000 - 750 - 450 - 550);
}

// ---------- Dart: Scheibe ----------
{
  const t20 = dartTarget(20, 3), d19 = dartTarget(19, 2), s6 = dartTarget(6, 1);
  check('Dart: Bull, T20, D19, große 6, daneben', dartScore(0, 0).score === 50 && dartScore(0, -DART_R.outerBull * 0.9).score === 25
    && dartScore(t20.x, t20.y).score === 60 && dartScore(d19.x, d19.y).label === 'D19' && dartScore(s6.x, s6.y).score === 6 && dartScore(0, -1.1).score === 0,
    [dartScore(t20.x, t20.y), dartScore(d19.x, d19.y), dartScore(s6.x, s6.y)]);
  check('Dart: alle 20 Felder liegen dort, wo sie zielen', [...Array(20)].every((_, i) => { const p = dartTarget(i + 1, 1); return dartScore(p.x, p.y).seg === i + 1; }));
}

// ---------- Mäxchen online ----------
{
  check('Mäxchen: 21 ist das Höchste, dann Päsche, 31 das Kleinste', MAEX_VALUES[0] === 31 && MAEX_VALUES.at(-1) === 21 && maexRank(66) > maexRank(65) && maexRank(11) > maexRank(65));
  const a = await fresh('Würfler'), b = await fresh('Glaubnix');
  const q: number[] = [];
  setRng((n) => (q.length ? q.shift()! % n : 0));
  const t = createTable(a, { game: 'maexchen', stake: 10 });
  t.add(b);
  check('Mäxchen: nur der Gastgeber startet', /Nur wer/.test(err(() => t.start(b.id))));
  q.push(0); // A fängt an
  t.start(a.id);
  check('Mäxchen: Einsatz von beiden in den Topf', a.korken === 90 && b.korken === 90 && t.pot === 20 && t.current()!.id === a.id);
  check('Mäxchen: nicht dran → Fehler', /nicht dran/.test(err(() => t.act(b.id, { type: 'roll' }))));
  q.push(2, 0); // Würfel 3 und 1 → 31
  t.act(a.id, { type: 'roll' });
  check('Mäxchen: nur der Würfelnde sieht seinen Wurf', t.view(a.id).myDice?.join() === '3,1' && t.view(b.id).myDice === null);
  t.act(a.id, { type: 'announce', value: 54 });
  check('Mäxchen: Ansage, dann entscheidet der Nächste', t.current()!.id === b.id && t.view(b.id).step === 'decide' && t.view(b.id).said?.value === 54);
  t.act(b.id, { type: 'decide', reveal: true });
  const pa = t.players.find((p) => p.id === a.id)!, pb = t.players.find((p) => p.id === b.id)!;
  check('Mäxchen: Bluff aufgedeckt → Lügner gibt einen Deckel ab und fängt an', pa.lives === 2 && pb.lives === 3 && t.reveal?.loser === a.id && t.current()!.id === a.id);
  // Ehrliche Ansage, die geglaubt wird: der Nächste würfelt selbst und muss höher ansagen
  q.push(5, 4); // 6 und 5 → 65
  t.act(a.id, { type: 'roll' });
  t.act(a.id, { type: 'announce', value: 65 });
  q.push(0, 0); // B würfelt 1 und 1 → 11er-Pasch
  t.act(b.id, { type: 'decide', reveal: false });
  check('Mäxchen: geglaubt → selbst gewürfelt, Ansage muss höher sein', t.view(b.id).myDice?.join() === '1,1' && /mehr als 65/.test(err(() => t.act(b.id, { type: 'announce', value: 64 }))));
  t.act(b.id, { type: 'announce', value: 11 });
  t.act(a.id, { type: 'decide', reveal: true });
  check('Mäxchen: ehrliche Ansage aufgedeckt → Zweifler verliert', pa.lives === 1 && t.reveal?.loser === a.id);
  q.push(1, 0); // 2 und 1 = Mäxchen
  t.act(a.id, { type: 'roll' });
  t.act(a.id, { type: 'announce', value: 21 });
  t.act(b.id, { type: 'decide', reveal: true });
  check('Mäxchen: echtes Mäxchen angezweifelt → zwei Deckel', pb.lives === 1 && t.reveal?.lost === 2 && t.current()!.id === b.id);
  q.push(0, 2); // 1 und 3 → 31
  t.act(b.id, { type: 'roll' });
  t.act(b.id, { type: 'announce', value: 21 });
  t.act(a.id, { type: 'decide', reveal: false });
  check('Mäxchen: Mäxchen geglaubt → Deckel weg, letzter Deckel = raus, Sieger bekommt den Topf', t.phase === 'over' && t.winner === b.id && b.korken === 110 && a.korken === 90);
  setRng(realRng);
  t.close();
}

// ---------- Dart 301 online ----------
{
  const a = await fresh('Pfeilchen'), b = await fresh('Bullseye');
  setRng((n) => Math.floor(n / 4)); // Streuung genau 0 (cos 90°)
  const t = createTable(a, { game: 'dart', stake: 5, mode: '301' });
  t.add(b);
  t.start(a.id);
  const t20 = dartTarget(20, 3);
  for (let i = 0; i < 3; i++) t.act(a.id, { type: 'throw', x: t20.x, y: t20.y });
  const pa = t.players.find((p) => p.id === a.id)!;
  check('Dart: 180 mit drei Pfeilen, dann ist der Nächste dran', pa.rest === 121 && t.current()!.id === b.id && t.log.some((l) => l.includes('ONE HUNDRED AND EIGHTY')));
  for (let i = 0; i < 3; i++) t.act(b.id, { type: 'throw', x: 0, y: -1.2 }); // daneben
  pa.rest = 40;
  t.turnStart = 40;
  t.act(a.id, { type: 'throw', x: t20.x, y: t20.y });
  check('Dart: überworfen → Rest wie vor der Aufnahme, Gegner dran', pa.rest === 40 && t.current()!.id === b.id && t.lastTurn?.bust === true);
  for (let i = 0; i < 3; i++) t.act(b.id, { type: 'throw', x: 0, y: -1.2 });
  const d20 = dartTarget(20, 2);
  const before = a.korken;
  t.act(a.id, { type: 'throw', x: d20.x, y: d20.y });
  check('Dart: genau auf 0 → Sieg, Topf + Dart-Bonus', t.phase === 'over' && t.winner === a.id && a.korken === before + 10 + 15 && a.eco.dart === 15, { korken: a.korken - before });
  setRng(realRng);
  t.close();
  // Rund um die Uhr allein
  const c = await fresh('Uhrwerk');
  setRng((n) => Math.floor(n / 4));
  const u = createTable(c, { game: 'dart', mode: 'uhr', solo: true });
  const pc = u.players[0];
  for (let s = 1; s <= 20; s++) { const p = dartTarget(s, 1); u.act(c.id, { type: 'throw', x: p.x, y: p.y }); }
  u.act(c.id, { type: 'throw', x: 0, y: 0 });
  check('Dart: Rund um die Uhr in 21 Pfeilen, Bonus 90 − 21 → begrenzt auf 50', u.phase === 'over' && u.winner === c.id && pc.darts === 21 && c.korken === 150);
  c.eco.dart = DART_CAP_DAY - 3;
  const u2 = createTable(c, { game: 'dart', mode: 'uhr', solo: true });
  for (let s = 1; s <= 20; s++) { const p = dartTarget(s, 1); u2.act(c.id, { type: 'throw', x: p.x, y: p.y }); }
  u2.act(c.id, { type: 'throw', x: 0, y: 0 });
  check('Dart: Tageslimit für den Dart-Bonus', c.korken === 153 && c.eco.dart === DART_CAP_DAY);
  setRng(realRng);
  check('Spieltisch: neuer Tisch ersetzt den alten', tableOf(c.id) === u2 && !!emitted.find((e) => e.id === c.id && e.ev === 'st:gone'));
  resetTables();
}

// ---------- Mäxchen gegen Bots (Bots spielen selbst) ----------
{
  const a = await fresh('Botfreund');
  const jobs: (() => void)[] = [];
  setSchedule((fn) => { jobs.push(fn); return { cancel() { const i = jobs.indexOf(fn); if (i >= 0) jobs.splice(i, 1); } }; });
  const t = createTable(a, { game: 'maexchen', solo: true, bots: 3, skill: 'schwer', stake: 5 });
  // Alles laufen lassen: wer nicht zieht, für den zieht der Server
  let steps = 0;
  while (t.phase === 'play' && steps < 2000) { const j = jobs.shift(); if (!j) break; j(); steps++; }
  check('Mäxchen: Partie gegen 3 Bots läuft bis zum Ende', t.phase === 'over' && !!t.winner && t.pot === 20, { steps, phase: t.phase });
  setSchedule(() => ({ cancel() {} }));
  resetTables();
}

// ---------- Stammtisch-Kasse ----------
{
  const w = await fresh('Kassenwart'), m1 = await fresh('Zahler'), m2 = await fresh('Trinker');
  const t = tische.createTisch(w, 'Die Kassierer', '🍻');
  for (const m of [m1, m2]) { tische.requestJoin(m, t.id); tische.answerRequest(w, m.id, true); }
  tische.einzahlen(m1, 80);
  check('Kasse: einzahlen, Kassenbuch, Korken weg', t.kasse === 80 && m1.korken === 20 && t.buch[0].amount === 80 && t.buch[0].name === 'Zahler');
  check('Kasse: mehr einzahlen als man hat → nichts passiert', /fehlen dir/.test(err(() => tische.einzahlen(m1, 50))) && t.kasse === 80);
  check('Kasse: nur der Wirt gibt aus', /nur der Wirt/i.test(err(() => tische.ausgeben(m1, { kind: 'freibier' }))));
  tische.ausgeben(w, { kind: 'runde', each: 5 });
  check('Kasse: Runde für alle Online-Mitglieder', t.kasse === 65 && m2.korken === 105 && w.korken === 105);
  w.korken = 1500; tische.einzahlen(w, 1500);
  const r = tische.ausgeben(w, { kind: 'platz' });
  check('Kasse: ab 500 Abstimmung, Wirt zählt als Ja', r.vote && t.antrag?.yes.length === 1 && t.seats === 30 && t.kasse === 1565);
  check('Kasse: nur eine Abstimmung gleichzeitig', /schon eine Abstimmung/.test(err(() => tische.ausgeben(w, { kind: 'wimpel', color: '#2a8a3a' }))));
  tische.abstimmen(m1, t.antrag!.id, true);
  check('Kasse: Mehrheit → ausgeführt', !t.antrag && t.seats === 40 && t.kasse === 1065);
  check('Kasse: Wimpel zu teuer für die Kasse', /In der Kasse fehlen/.test(err(() => tische.ausgeben(w, { kind: 'wimpel', color: '#2a8a3a' }))));
  tische.ausgeben(w, { kind: 'platz' });
  tische.abstimmen(m1, t.antrag!.id, false);
  check('Kasse: einer dagegen ist noch offen, Mehrheit dagegen → abgelehnt', !!t.antrag && (tische.abstimmen(m2, t.antrag!.id, false), !t.antrag) && t.seats === 40 && t.kasse === 1065);
  tische.ausgeben(w, { kind: 'freibier' });
  const before = m2.korken;
  rewardLeberschuss(m2.id, true, false, 4);
  check('Kasse: Freibier-Stunde verdoppelt Leberschuss-Korken', tische.freibierFor(m2.id) && m2.korken - before === 28 && t.kasse === 765);
  check('Kasse: Wimpel-Zeichen nur mit Wimpel', tische.editTisch(w, 'Die Kassierer', '🦄').icon === '🍻');
}

// ---------- Tresen ----------
{
  const a = await fresh('Zapfer');
  const v = startShift(a);
  check('Tresen: Schicht mit 8 Bestellungen von eigenen Stammgästen', v.shift!.orders.length === SHIFT_ORDERS && v.shift!.orders.every((o) => o.guest === 'erwin' && o.drink === 'pils'));
  const r = serve(a, v.shift!.id, 1, 1);
  check('Tresen: perfektes Pils → volles Trinkgeld', r.tip === GUESTS[0].tip && a.korken === 102);
  check('Tresen: zu schnell servieren geht nicht', /So schnell/.test(err(() => serve(a, v.shift!.id, 2, 1))));
  const prof = GUESTS.find((g) => g.id === 'prof')!;
  check('Tresen: schlechtes Bier → kein Trinkgeld, der Professor ist wählerisch, Gläser bringen mehr', tipFor(GUESTS[0], 0.1, 0) === 0 && tipFor(prof, 0.7, 0) === 0 && tipFor(prof, 1, 0) === 10 && tipFor(prof, 1, 3) === 14);
  check('Tresen: Stammgast zu teuer', /fehlen dir/.test(err(() => buyGuest(a, 'prof'))));
  a.korken = 5000;
  buyGuest(a, 'prof');
  buyUpgrade(a, 'glaeser');
  check('Tresen: Gast und Upgrade gekauft', a.tresen.guests.includes('prof') && a.tresen.up.glaeser === 1 && a.korken === 5000 - 1200 - UPGRADES[1].levels[0].price);
  buyUpgrade(a, 'aushilfe');
  a.tresen.collected = Date.now() - 3 * 3_600_000;
  check('Tresen: Aushilfe zapft pro Stunde', pendingAushilfe(a) === 15);
  a.tresen.collected = Date.now() - 30 * 3_600_000;
  const got = collect(a);
  check('Tresen: Aushilfe höchstens 8 Stunden', got === 40 && pendingAushilfe(a) === 0);
  check('Tresen: Mindestabstand stimmt', SERVE_MIN_MS >= 2000);
}

// ---------- Kneipenquiz ----------
{
  resetQuiz();
  check('Quiz: Fragenkatalog groß genug, keine doppelten Antworten', FRAGEN.length >= 80 && FRAGEN.every((f) => new Set(f.a).size === 4), FRAGEN.length);
  const w = weekKey();
  const qs = questionsOf(w);
  check('Quiz: 10 Fragen pro Woche, für alle gleich', qs.length === QUIZ_QUESTIONS && JSON.stringify(questionsOf(w)) === JSON.stringify(qs) && JSON.stringify(questionsOf('2020-W01')) !== JSON.stringify(qs));
  const wirt = await fresh('Quizwirt'), m = await fresh('Klugscheißer'), solo = await fresh('Einzelgänger');
  const t = tische.createTisch(wirt, 'Die Schlauen', '🦉');
  tische.requestJoin(m, t.id); tische.answerRequest(wirt, m.id, true);
  tische.einzahlen(wirt, 60);
  tische.ausgeben(wirt, { kind: 'quiz' });
  check('Quiz: Anmeldung über die Kasse', t.kasse === 10 && quizView(m).registered && /schon angemeldet/.test(err(() => tische.ausgeben(wirt, { kind: 'quiz' }))));
  const now = Date.now();
  const v = startQuiz(m, now);
  check('Quiz: Start zeigt Frage 1, Lösung nicht im Browser', v.current?.n === 1 && !('right' in (v.current as object)) && /schon mitgespielt/.test(err(() => startQuiz(m, now))));
  const before = m.korken;
  const r1 = answerQuiz(m, 1, qs[0].right, now + 1000);
  check('Quiz: richtig und schnell → 10 + Tempo, Korken', r1.ok && r1.gained === 15 && m.korken === before + QUIZ_KORKEN);
  check('Quiz: dieselbe Frage nicht zweimal', /schon vorbei/.test(err(() => answerQuiz(m, 1, qs[0].right, now + 1500))));
  const r2 = answerQuiz(m, 2, (qs[1].right + 1) % 4, now + 2000);
  const r3 = answerQuiz(m, 3, qs[2].right, now + 60_000);
  check('Quiz: falsch → 0, zu spät → 0', !r2.ok && !r3.ok && r3.late);
  let tt = now + 61_000;
  for (let n = 4; n <= QUIZ_QUESTIONS; n++) { answerQuiz(m, n, qs[n - 1].right, tt); tt += 1000; }
  const mine = quizView(m, tt).mine!;
  check('Quiz: Ergebnis steht, Team-Wertung', mine.correct === 8 && mine.score > 80 && quizView(m, tt).teams[0].score === mine.score);
  startQuiz(solo, tt);
  answerQuiz(solo, 1, qs[0].right, tt + 500);
  check('Quiz: ohne Stammtisch nur für sich', quizView(solo, tt).teams.length === 1 && !quizView(solo, tt).registered);
  // Nächste Woche: abrechnen
  const kasse = t.kasse, points = t.points;
  settle(new Date(now + 8 * 86_400_000));
  const pot = QUIZ_FEE + QUIZ_HOUSE;
  check('Quiz: Abrechnung – Platz 1 bekommt 50 % des Topfs in die Kasse und 30 Punkte', t.kasse === kasse + Math.floor(pot * 0.5) && t.points === points + QUIZ_POINTS[0], { kasse: t.kasse - kasse, punkte: t.points - points });
  settle(new Date(now + 9 * 86_400_000));
  check('Quiz: nur einmal abgerechnet, letzte Woche sichtbar', t.kasse === kasse + Math.floor(pot * 0.5) && quizView(m, now + 8 * 86_400_000).last?.rows[0].id === t.id);
}

// ---------- Leberschuss: Bots passen sich an „Schlücke pro Bier“ an ----------
{
  const { botSipFor } = await import('./ai');
  const sipsFor = (level: 'leicht' | 'mittel' | 'schwer' | 'profi', ref: number) => {
    let seed = 1; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    let n = 0, beers = 0;
    for (let b = 0; b < 200; b++) { let left = 1; while (left > 1e-9) { const s = botSipFor(level, left, ref, r, 1); if (!s.choked) left -= s.amount; n++; } beers++; }
    return n / beers;
  };
  const l = sipsFor('leicht', 8), m = sipsFor('mittel', 8), s = sipsFor('schwer', 8), p = sipsFor('profi', 8);
  check('Bots: bei 8 Schlücken braucht Leicht mehr, Profi weniger als du', l > m && m > s && s > p && m > 8 && p < 8, { leicht: l.toFixed(1), mittel: m.toFixed(1), schwer: s.toFixed(1), profi: p.toFixed(1) });
  check('Bots: wer schneller trinkt, bekommt schnellere Bots', sipsFor('mittel', 4) < sipsFor('mittel', 12));
  const u = await fresh('Schluckzähler');
  acct.setSipsPerBeer(u, 9);
  check('Schlücke pro Bier: speichern, löschen, Unsinn abgelehnt', acct.view(u).sipsPerBeer === 9 && /Zahl von 1 bis 40/.test(err(() => acct.setSipsPerBeer(u, 99))) && (acct.setSipsPerBeer(u, ''), acct.view(u).sipsPerBeer === null));
}

// ---------- Spieltisch-Lobby: offene Tische, privat, Bots wegschicken ----------
{
  resetTables();
  const a = await fresh('Lobbywirt'), b = await fresh('Lobbygast');
  const t = createTable(a, { game: 'dart', mode: '301' });
  const p = createTable(b, { game: 'maexchen', public: false });
  check('Lobby: öffentlicher Tisch steht in der Liste, privater nicht', openTables('dart').some((x) => x.code === t.code) && !openTables('maexchen').some((x) => x.code === p.code));
  t.addBot('leicht'); t.addBot('schwer');
  const bot = t.players.find((x) => x.bot)!;
  check('Lobby: nur der Gastgeber schickt Bots weg', /Nur wer/.test(err(() => t.removeBot(b.id, bot.id))));
  t.removeBot(a.id, bot.id);
  check('Lobby: Bot ist weg, Liste zählt mit', t.players.length === 2 && openTables('dart')[0]?.bots === 1 && openTables('dart')[0]?.players === 2);
  t.setPublic(a.id, false);
  check('Lobby: auf privat gestellt → nicht mehr in der Liste, Code geht weiter', !openTables('dart').length && t.view(a.id).isPublic === false);
  resetTables();
}

// ---------- Eindeutige Namen ----------
{
  await fresh('Namensprobe');
  const dup = async (n: string) => { try { await acct.register(n, pass()); return ''; } catch (e) { return (e as Error).message; } };
  check('Namen: Groß/klein, Akzente, Zeichen zählen nicht als anderer Name', !!(await dup('namensprobe')) && !!(await dup('Namensprobé')) && !!(await dup('Namens-Probe.')) && !(await dup('Namensprobe2')));
}

// ---------- Klauen und Schlägerei ----------
{
  // Jede Antwort 3 s nach der vorigen (Tresor: die Nadel muss Zeit zum Drehen haben)
  let clock = Date.now();
  const later = () => (clock = Math.max(clock, Date.now()) + 3000);
  const friends = (x: acct.Account, y: acct.Account) => { acct.friendRequest(x, y.name); acct.acceptFriend(y, x.id); };
  const solve = (a: acct.Account, id: string) => {
    clock = Date.now();
    let r = klau.answerHeist(a, id, klau._solution(a), later());
    while (r.ok && r.next) r = klau.answerHeist(a, r.next.id, klau._solution(a), later());
    return r;
  };
  const a = await fresh('Langfinger'), b = await fresh('Opferlamm'), c = await fresh('Wildfremd7');
  friends(a, b); friends(c, b);
  check('Klauen: nur Freunde', /nur deine Freunde/.test(err(() => klau.startHeist(a, 'spieler', c.id))));
  const h = klau.startHeist(a, 'spieler', b.id);
  check('Klauen: Kaution wird einbehalten, 5 Stufen', a.korken === 100 - KLAU.spieler.loss && h.of === 5 && h.stage === 0);
  const r = solve(a, h.id);
  check('Klauen: alle 5 geschafft → Beute 12 % (12), Kaution zurück', r.ok && r.amount === 12 && a.korken === 112 && b.korken === 88, { a: a.korken, b: b.korken, r: r.why });
  check('Klauen: Opfer ist danach geschützt, Dieb muss warten', /gerade erst beklaut/.test(err(() => klau.startHeist(c, 'spieler', b.id))) && /nicht blicken/.test(err(() => klau.startHeist(a, 'spieler', b.id))));
  const vb = klau.klauView(b);
  check('Klauen: Beklauter sieht den Diebstahl und kann sich prügeln', vb.open.length === 1 && vb.open[0]!.thief === 'Langfinger' && klau.klauOpen(b) === 1 && acct.view(b).korken === 88);
  check('Klauen: der Dieb selbst kann keine Schlägerei starten', /gibt es nicht/.test(err(() => klau.startBrawl(a, vb.open[0]!.id))));
  const br = klau.startBrawl(b, vb.open[0]!.id);
  const perfect = br.windows.map(([s, w]) => ((s + w / 2) / 100) * br.sweepMs);
  const res = klau.hitBrawl(b, br.id, perfect, Date.now() + 20_000, 0.5);
  check('Schlägerei: 3 Treffer → 85 %, gewonnen, Korken zurück', res.hits === 3 && Math.abs(res.chance - 0.85) < 1e-9 && res.won && b.korken === 100 && a.korken === 100, { hits: res.hits, a: a.korken, b: b.korken });
  check('Schlägerei: nur einmal', /schon gelaufen|nicht/.test(err(() => klau.startBrawl(b, br.id))) && klau.klauOpen(b) === 0);

  // Erwischt: Kaution weg
  const d = await fresh('Pechvogel'), e = await fresh('Glueckspilz');
  friends(d, e);
  const h2 = klau.startHeist(d, 'spieler', e.id);
  const r2 = klau.answerHeist(d, h2.id, 'falsch', later());
  check('Klauen: falsche Antwort → erwischt, Kaution weg, nichts geklaut', !r2.ok && r2.lost === KLAU.spieler.loss && d.korken === 100 - KLAU.spieler.loss && e.korken === 100 && !klau.klauView(d).heist);

  // Stammtisch-Kasse, Schlägerei verloren
  const g = await fresh('Klauwirt'), x = await fresh('Kassendieb');
  const t = tische.createTisch(g, 'Klautisch', '🍺');
  tische.adminKasse(t.id, 500);
  check('Klauen: eigener Stammtisch geht nicht', /eigenen/.test(err(() => klau.startHeist(g, 'tisch', t.id))));
  const h3 = klau.startHeist(x, 'tisch', t.id);
  const r3 = solve(x, h3.id);
  check('Klauen: Stammtisch → 20 % der Kasse (100), Kaution 40 zurück', r3.ok && r3.amount === 100 && t.kasse === 400 && x.korken === 200, { kasse: t.kasse, x: x.korken });
  const ev = klau.klauView(g).open[0]!;
  const br2 = klau.startBrawl(g, ev.id);
  const lost = klau.hitBrawl(g, br2.id, [-1, -1, -1], Date.now() + 20_000, 0.99);
  check('Schlägerei: keine Treffer, Pech → verloren, Kasse bleibt beklaut', !lost.won && lost.hits === 0 && t.kasse === 400 && x.korken === 200 && klau.klauView(g).recent[0]!.brawl === 'lost');
}

// ---------- Kegeln ----------
{
  // Physik: voll in die Gasse räumt im Schnitt mehr ab als voll auf den Vorderkegel, die Rinne bringt nichts
  const avg = (tx: number) => { let n = 0; for (let x0 = -20; x0 <= 20; x0 += 5) n += kegelSim(x0, Math.atan2(tx - x0, FRONT_Y), 0.7).holz; return n / 9; };
  check('Kegeln: in die Gasse bringt mehr Holz als voll auf den Vorderkegel', avg(9) > avg(0) + 2, { gasse: avg(9), voll: avg(0) });
  const pudel = kegelSim(40, 0.14, 0.7);
  check('Kegeln: schräg nach außen → Rinne, Pudel (0 Holz)', pudel.gutter >= 0 && pudel.holz === 0, { holz: pudel.holz });
  const a = await fresh('Kegelbruder');
  const jobs: (() => void)[] = [];
  setSchedule((fn) => { jobs.push(fn); return { cancel() { const i = jobs.indexOf(fn); if (i >= 0) jobs.splice(i, 1); } }; });
  let done = 0, counts = true;
  for (let g = 0; g < 6; g++) {
    const t = createTable(a, { game: 'kegeln', solo: true, bots: 1 + (g % 3), skill: (['leicht', 'mittel', 'schwer'] as const)[g % 3], stake: 0 });
    let steps = 0;
    while (t.phase === 'play' && steps < 400) { const j = jobs.shift(); if (!j) break; j(); steps++; }
    const v = t.view(a.id);
    if (t.phase === 'over' && t.winner) done++;
    // Ohne Stechen hat jeder genau Runden × Kugeln geworfen
    if ((v.kRunde ?? 0) === KEGEL_RUNDEN && v.players.some((p) => (p.kegel?.length ?? 0) !== KEGEL_RUNDEN * KEGEL_WUERFE)) counts = false;
    t.leave(a.id);
  }
  check('Kegeln: 6 Partien gegen 1–3 Bots laufen bis zum Ende', done === 6, { done });
  check('Kegeln: jeder wirft gleich viele Kugeln', counts);
  setSchedule(() => ({ cancel() {} }));
  resetTables();
}

// ---------- Billard ----------
{
  // Genauigkeit: die getroffene Kugel läuft genau entlang der Ziellinie (Geisterkugel), auch bei vollem Stoß
  let worst = 0;
  for (const cut of [0, 20, 40, 60, 75, -50]) for (const power of [0.15, 0.5, 1]) {
    const ox = 150, oy = 63.5, w = (cut * Math.PI) / 180;
    const gx = ox - Math.cos(w) * 2 * BR, gy = oy - Math.sin(w) * 2 * BR;
    const balls: Balls = Array(16).fill(null);
    balls[0] = { x: gx - 80, y: gy + 7 }; balls[5] = { x: ox, y: oy };
    const sim = billSim(balls, Math.atan2(gy - balls[0].y, gx - balls[0].x), power);
    const end = sim.frames.find((f) => Math.hypot(f[10]! / 10 - ox, f[11]! / 10 - oy) > 20) ?? sim.frames[sim.frames.length - 1]!;
    const got = (Math.atan2(end[11]! / 10 - oy, end[10]! / 10 - ox) * 180) / Math.PI;
    // nur wo die Kugel weit genug rollt (sonst misst man die Rundung der Einzelbilder)
    if (Math.hypot(end[10]! / 10 - ox, end[11]! / 10 - oy) > 10) worst = Math.max(worst, Math.abs(got - cut));
  }
  check('Billard: Kugel läuft auf der Ziellinie (Abweichung < 0,5°, auch bei vollem Stoß)', worst < 0.5, { worst });
  // Weiße versenkt, Kopfpunkt belegt → Weiße liegt daneben, nicht auf einer Kugel
  const st: BillardState = { balls: Array(16).fill(null), groups: null, inHand: false, kitchen: false, broken: true };
  st.balls[0] = { x: 10, y: 10 }; st.balls[3] = { x: HEAD_X, y: BH / 2 }; st.balls[9] = { x: 200, y: 60 };
  const sim = billSim(st.balls, Math.atan2(-10, -10), 0.6);
  const before = st.balls.map((b) => (b ? { ...b } : null));
  const o = applyShot(st, before, sim, 'a', 'b');
  const c0 = st.balls[0]!;
  check('Billard: Weiße versenkt → Ball in der Hand, Weiße liegt frei (nicht auf einer Kugel)', !!o.foul && st.inHand && canPlace(st.balls, c0.x, c0.y, false), { foul: o.foul, c0, b3: st.balls[3] });
  // Ganze Partien gegen Bots: laufen bis zum Ende, nie zwei Kugeln ineinander, nie außerhalb des Tischs
  const a = await fresh('Queue');
  const jobs: (() => void)[] = [];
  setSchedule((fn) => { jobs.push(fn); return { cancel() { const i = jobs.indexOf(fn); if (i >= 0) jobs.splice(i, 1); } }; });
  let done = 0, clean = true;
  for (let g = 0; g < 6; g++) {
    const t = createTable(a, { game: 'billard', solo: true, skill: (['leicht', 'mittel', 'schwer'] as const)[g % 3], stake: 0 });
    let steps = 0;
    while (t.phase === 'play' && steps < 400) {
      const j = jobs.shift(); if (!j) break; j(); steps++;
      const bs = t.view(a.id).bBalls ?? [];
      for (let i = 0; i < 16; i++) {
        const p = bs[i]; if (!p) continue;
        if (p.x < 0 || p.x > BW || p.y < 0 || p.y > BH) clean = false;
        for (let k = i + 1; k < 16; k++) { const q = bs[k]; if (q && Math.hypot(p.x - q.x, p.y - q.y) < 2 * BR - 0.05) clean = false; }
      }
    }
    if (t.phase === 'over' && t.winner) done++;
    t.leave(a.id);
  }
  check('Billard: 6 Partien gegen Bots laufen bis zum Ende', done === 6, { done });
  check('Billard: Kugeln liegen nie ineinander oder neben dem Tisch', clean);
  setSchedule(() => ({ cancel() {} }));
  resetTables();
}

// ---------- Mitteilungen aufs Handy (Web-Push) ----------
{
  const a = await fresh('Pushi');
  check('Push: nur echte Push-Dienste (kein beliebiger Server, kein http)', push.validEndpoint('https://fcm.googleapis.com/fcm/send/abc') && push.validEndpoint('https://web.push.apple.com/xyz') && !push.validEndpoint('http://fcm.googleapis.com/x') && !push.validEndpoint('https://evil.example/x') && !push.validEndpoint('https://fcm.googleapis.com.evil.example/x') && !push.validEndpoint('https://localhost:3001/x'));
  check('Push: fremde Adresse wird abgelehnt', /Mitteilungen/.test(err(() => push.subscribe(a, 'https://evil.example/x'))));
  // VAPID-Ausweis: mit dem öffentlichen Schlüssel prüfbar
  const ep = 'https://fcm.googleapis.com/fcm/send/test-geraet';
  const jwt = push.vapidJwt(ep);
  const [h, b, sig] = jwt.split('.');
  const raw = Buffer.from(push.publicKey(), 'base64url');
  const pub = cryptoMod.createPublicKey({ key: { kty: 'EC', crv: 'P-256', x: raw.subarray(1, 33).toString('base64url'), y: raw.subarray(33).toString('base64url') }, format: 'jwk' });
  const okSig = cryptoMod.verify('sha256', Buffer.from(`${h}.${b}`), { key: pub, dsaEncoding: 'ieee-p1363' }, Buffer.from(sig!, 'base64url'));
  const claims = JSON.parse(Buffer.from(b!, 'base64url').toString());
  check('Push: VAPID-Unterschrift stimmt, aud = Push-Dienst, 65-Byte-Schlüssel', okSig && claims.aud === 'https://fcm.googleapis.com' && raw.length === 65 && raw[0] === 4);
  // Anklopfen: gebündelt, ohne Inhalt; die Mitteilungen holt der Service Worker ab
  const sent: { ep: string; headers: Record<string, string> }[] = [];
  let status = 201;
  push.setPushSender(async (e, headers) => { sent.push({ ep: e, headers }); return status; });
  push.subscribe(a, ep);
  push.notify(a.id, 'dm', { title: '✉️ Erna', body: 'Hallo', tag: 'dm-erna', url: '/?go=nachrichten&mit=erna' });
  push.notify(a.id, 'dm', { title: '✉️ Erna', body: 'Bist du da?', tag: 'dm-erna', url: '/?go=nachrichten&mit=erna' });
  push.notify(a.id, 'tisch', { title: '🍻 Tisch', body: 'Bodo: Prost', tag: 'tisch', url: '/?go=tische' });
  await new Promise((r) => setTimeout(r, 900));
  check('Push: drei Nachrichten kurz hintereinander = einmal anklopfen, mit VAPID', sent.length === 1 && sent[0]!.ep === ep && /^vapid t=.+, k=.+/.test(sent[0]!.headers.Authorization ?? '') && sent[0]!.headers['Content-Length'] === '0');
  const box = push.takeInbox(ep);
  check('Push: Service Worker holt ab – je Unterhaltung nur die neueste, danach leer', box.length === 2 && box.find((n) => n.tag === 'dm-erna')?.body === 'Bist du da?' && push.takeInbox(ep).length === 0 && push.takeInbox('https://fcm.googleapis.com/fcm/send/fremd').length === 0);
  push.setPrefs(a, { tisch: false });
  push.notify(a.id, 'tisch', { title: 'x', body: 'y', tag: 'tisch', url: '/' });
  await new Promise((r) => setTimeout(r, 900));
  check('Push: Stammtisch ausgeschaltet → keine Mitteilung', sent.length === 1 && push.takeInbox(ep).length === 0);
  status = 410;
  push.notify(a.id, 'dm', { title: 'x', body: 'y', tag: 'dm-x', url: '/' });
  await new Promise((r) => setTimeout(r, 900));
  check('Push: abgelaufenes Abo (410) wird vergessen', sent.length === 2 && !push.hasPush(a.id));
  const c = await fresh('Pushzwei');
  push.subscribe(a, ep); push.subscribe(c, ep);
  check('Push: ein Gerät gehört nur dem zuletzt angemeldeten Konto', !push.hasPush(a.id) && push.hasPush(c.id, ep));
  push.forgetPush(c.id);
}

// ---------- Kopfgeld ----------
{
  let clock = Date.now();
  const later = () => (clock = Math.max(clock, Date.now()) + 3000);
  const friends = (x: acct.Account, y: acct.Account) => { acct.friendRequest(x, y.name); acct.acceptFriend(y, x.id); };
  const solve = (a: acct.Account, id: string) => {
    clock = Date.now();
    let r = klau.answerHeist(a, id, klau._solution(a), later());
    while (r.ok && r.next) r = klau.answerHeist(a, r.next.id, klau._solution(a), later());
    return r;
  };
  const d = await fresh('Kopfdieb'), v = await fresh('Kopfopfer'), h1 = await fresh('Kopfjaeger'), h2 = await fresh('Spaetzuender');
  friends(d, v);
  solve(d, klau.startHeist(d, 'spieler', v.id).id);
  const ev = klau.klauView(v).open[0]!;
  check('Kopfgeld: Beklauter darf Kopfgeld aussetzen', ev.canBounty && ev.bounty === 0 && d.korken === 112 && v.korken === 88);
  check('Kopfgeld: nur 10 bis 500, nur die Beklauten', /10 bis 500/.test(err(() => klau.setBounty(v, ev.id, 5))) && /gibt es nicht/.test(err(() => klau.setBounty(h1, ev.id, 50))));
  klau.setBounty(v, ev.id, 50);
  check('Kopfgeld: Korken weg, Dieb gesucht, steht bei Meistgesucht', v.korken === 38 && klau.bountyOn(d.id) === 50 && klau.wantedList()[0]?.name === 'Kopfdieb');
  klau.gameEncounter([d.id, h1.id, h2.id]);
  const c1 = klau.klauView(h1).chances[0], c2 = klau.klauView(h2).chances[0];
  check('Kopfgeld: nach dem Spiel haben beide Mitspieler die Chance, der Dieb nicht', !!c1 && !!c2 && c1.pot === 50 && klau.klauView(d).chances.length === 0);
  const fight = klau.startHunt(h1, c1!.id);
  check('Kopfgeld: der Schnellste fordert heraus, der andere ist zu spät', fight.kind === 'kopfgeld' && fight.pot === 50 && /schneller/.test(err(() => klau.startHunt(h2, c2!.id))) && klau.klauView(h2).chances.length === 0);
  const perfect = fight.windows.map(([s, w]) => ((s + w / 2) / 100) * fight.sweepMs);
  const res = klau.hitHunt(h1, fight.id, perfect, Date.now() + 20_000, 0.5);
  // 20 % von 112 = 22, höchstens die Beute (12)
  check('Kopfgeld: gewonnen → Jäger bekommt das Kopfgeld, Beklauter seine Beute zurück (max. Beute)', res.won && res.amount === 50 && res.back === 12 && h1.korken === 150 && v.korken === 50 && d.korken === 100 && klau.bountyOn(d.id) === 0, { h1: h1.korken, v: v.korken, d: d.korken, back: res.back });
  check('Kopfgeld: danach kein neues Kopfgeld für denselben Diebstahl', /kassiert/.test(err(() => klau.setBounty(v, ev.id, 20))));

  // Verfällt nach 48 Stunden: Geld zurück
  const d2 = await fresh('Kopfdieb Zwei'), v2 = await fresh('Kopfopfer Zwei');
  friends(d2, v2);
  solve(d2, klau.startHeist(d2, 'spieler', v2.id).id);
  const ev2 = klau.klauView(v2).open[0]!;
  const t0 = Date.now();
  klau.setBounty(v2, ev2.id, 30, t0);
  check('Kopfgeld: läuft 48 Stunden', klau.bountyOn(d2.id, t0 + KOPFGELD.ms - 60_000) === 30 && klau.bountyOn(d2.id, t0 + KOPFGELD.ms + 1) === 0);
  const before = v2.korken;
  klau.sweep(t0 + KOPFGELD.ms + 60_000);
  check('Kopfgeld: nach 48 Stunden verfallen → Einzahler bekommt es zurück', v2.korken === before + 30 && !klau.wantedList(t0 + KOPFGELD.ms + 60_000).some((w) => w.name === 'Kopfdieb Zwei'));
}

// ---------- Stammtisch-Fehde ----------
{
  const w1 = await fresh('Raufwirt'), w2 = await fresh('Streitwirt');
  const t1 = tische.createTisch(w1, 'Die Raufbolde', '🍺'), t2 = tische.createTisch(w2, 'Die Streithähne', '🍻');
  tische.adminKasse(t1.id, 300); tische.adminKasse(t2.id, 300);
  const k1 = t1.kasse, k2 = t2.kasse, p1 = t1.points;
  const now = Date.now();
  tische.challengeFehde(w1, t2.id, 100, 24, now);
  check('Fehde: Einsatz geht sofort aus der Kasse, nur eine Fehde gleichzeitig', t1.kasse === k1 - 100 && /Fehde/.test(err(() => tische.challengeFehde(w2, t1.id, 100, 24, now))));
  const f = tische.fehdeOf(t2.id)!;
  tische.answerFehde(w2, f.id, true, now);
  check('Fehde: angenommen → läuft, beide Einsätze im Topf', f.state === 'laeuft' && t2.kasse === k2 - 100);
  // Wettbüro: Außenstehende wetten auf die Fehde, Mitglieder nicht
  const fz1 = await fresh('Fehdezocker1'), fz2 = await fresh('Fehdezocker2');
  const fkey = `fehde:${f.id}`;
  check('Wettbüro: Fehde steht zum Wetten bereit, Mitglieder dürfen nicht', wetten.marketView(fkey)?.kind === 'fehde' && /Stammtische/.test(err(() => wetten.placeBet(w1, fkey, t1.id, 10, now))) && wetten.marketView(fkey, w1.id)?.player === true);
  wetten.placeBet(fz1, fkey, t1.id, 50, now); wetten.placeBet(fz2, fkey, t2.id, 50, now);
  const spaet = await fresh('Zuspät');
  check('Wettbüro: Fehde-Wette nach einem Drittel der Zeit geschlossen', /geschlossen/.test(err(() => wetten.placeBet(spaet, fkey, t1.id, 10, now + 9 * 3600_000))));
  tische.creditGame(w1.id, true, 30);
  tische.creditGame(w2.id, false, 10);
  check('Fehde: Punkte aus Online-Spielen zählen', f.pa === 30 + TISCH_WIN_BONUS && f.pb === 10);
  tische.sweepFehden(now + 23 * 3600_000);
  check('Fehde: läuft bis zum Ende', tische.fehdeOf(t1.id) === f);
  tische.sweepFehden(now + 25 * 3600_000);
  check('Wettbüro: Fehde abgerechnet – richtiger Tipp bekommt den Topf (95 von 100)', wetten.marketView(fkey)?.result === t1.id && fz1.korken === 100 - 50 + 95 && fz2.korken === 50, { fz1: fz1.korken, fz2: fz2.korken });
  check('Fehde: Sieger bekommt beide Einsätze und Ranglisten-Punkte', !tische.fehdeOf(t1.id) && t1.kasse === k1 + 100 && t2.kasse === k2 - 100 && t1.points === p1 + 30 + TISCH_WIN_BONUS + FEHDE_POINTS, { k: t1.kasse, p: t1.points - p1 });
  tische.challengeFehde(w2, t1.id, 50, 48, now);
  tische.sweepFehden(now + 25 * 3600_000);
  check('Fehde: nicht angenommen → nach 24 Stunden Einsatz zurück', !tische.fehdeOf(t2.id) && t2.kasse === k2 - 100);
}

// ---------- Wettbüro ----------
{
  const p = await fresh('Wettspieler'), s1 = await fresh('Zocker Eins'), s2 = await fresh('Zocker Zwei'), s3 = await fresh('Zocker Drei'), s4 = await fresh('Zocker Vier');
  const now = Date.now();
  wetten.openMarket('test:1', { kind: 'spiel', title: 'Wer gewinnt?' }, [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }], [p.id], now);
  check('Wetten: Mitspieler wetten nicht', /mitspielt/.test(err(() => wetten.placeBet(p, 'test:1', 'x', 10, now))));
  wetten.placeBet(s1, 'test:1', 'x', 50, now); wetten.placeBet(s2, 'test:1', 'y', 25, now); wetten.placeBet(s3, 'test:1', 'x', 25, now);
  check('Wetten: einmal pro Spiel, nur erlaubte Einsätze, nach 3 Minuten zu', /schon gewettet/.test(err(() => wetten.placeBet(s1, 'test:1', 'y', 10, now))) && /Ungültiger/.test(err(() => wetten.placeBet(s4, 'test:1', 'x', 7, now)))
    && /geschlossen/.test(err(() => wetten.placeBet(s4, 'test:1', 'x', 10, now + WETTE.openMs + 1))));
  const wv = wetten.marketView('test:1')!;
  check('Wetten: Quoten aus dem Topf (95 von 100)', wv.options[0]!.quote === 1.27 && wv.options[1]!.quote === 3.8, wv.options);
  wetten.settleMarket('test:1', 'y');
  check('Wetten: Gewinner teilt sich den Topf, Verlierer sind ihren Einsatz los', s2.korken === 100 - 25 + 95 && s1.korken === 50 && s3.korken === 75, { s1: s1.korken, s2: s2.korken, s3: s3.korken });
  wetten.openMarket('test:2', { kind: 'spiel', title: 'Wer?' }, [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }], [], now);
  wetten.placeBet(s1, 'test:2', 'x', 10, now);
  wetten.settleMarket('test:2', 'x');
  wetten.openMarket('test:3', { kind: 'spiel', title: 'Wer?' }, [{ id: 'x', label: 'X' }, { id: 'y', label: 'Y' }], [], now);
  wetten.placeBet(s3, 'test:3', 'y', 25, now);
  wetten.dropMarket('test:3');
  check('Wetten: ohne Gegenwette oder bei Abbruch gibt es den Einsatz zurück', s1.korken === 50 && s3.korken === 75 && wetten.marketView('test:2')?.result === '');

  // Am Spieltisch: Zuschauer wetten, wer bei Mäxchen gewinnt
  const a = await fresh('Tischzocker'), b = await fresh('Tischgegner'), c = await fresh('Kiebitz'), e = await fresh('Kiebitzin');
  const t = createTable(a, { game: 'maexchen', stake: 0, public: true });
  t.add(b);
  t.start(a.id);
  t.watch(c); t.watch(e);
  check('Wetten: laufender Tisch steht zum Zuschauen in der Liste', openTables('maexchen').some((x) => x.code === t.code && x.running) && t.view(c.id).watching === true && t.view(a.id).watchers === 2);
  wetten.placeBet(c, t.betKey, a.id, 25); wetten.placeBet(e, t.betKey, b.id, 25);
  check('Wetten: Spieler am Tisch dürfen nicht', /mitspielt/.test(err(() => wetten.placeBet(b, t.betKey, a.id, 10))));
  t.leave(a.id);
  check('Wetten: Spiel vorbei → abgerechnet (wer aufgibt, verliert)', wetten.marketView(t.betKey, c.id)?.result === b.id && wetten.marketView(t.betKey, e.id)?.mine?.win === 47 && e.korken === 100 - 25 + 47 && c.korken === 75, { c: c.korken, e: e.korken });
  resetTables();
  // Wettbüro-Liste: offene Wetten oben, Mitspieler sind markiert
  const t3 = createTable(c, { game: 'dart', stake: 0, public: true });
  t3.add(e);
  t3.start(c.id);
  const list = wetten.wettbuero(c.id);
  check('Wettbüro: laufendes Spiel steht in der Liste (offen zuerst), Mitspieler markiert', list[0]?.key === t3.betKey && list[0].kind === 'spiel' && /Dart · Tisch/.test(list[0].title) && list[0].player === true && list.some((x) => x.result === b.id), list.map((x) => x.title));
  wetten.placeBet(a, t3.betKey, c.id, 10);
  wetten.recoverWetten();
  check('Wettbüro: nach einem Neustart gibt es offene Spiel-Wetten zurück', wetten.marketView(t3.betKey)?.result === '' && a.korken >= 0);
  resetTables();
  wetten.resetWetten();
}

// ---------- Happy Hour ----------
{
  check('Happy Hour: Fr 21 Uhr ja, Fr 19 Uhr / Di 21 Uhr nein (Berliner Zeit)', happy.planned(Date.parse('2026-12-11T20:00:00Z')) && !happy.planned(Date.parse('2026-12-11T18:00:00Z')) && !happy.planned(Date.parse('2026-12-08T20:00:00Z')));
  happy.setHappyOverride(true);
  const a = await fresh();
  rewardLeberschuss(a.id, false, true, 10);
  check('Happy Hour: Leberschuss-Korken doppelt', a.korken === 100 + 2 * leberschussKorken(false, true, 10), a.korken);
  happy.setHappyOverride(null);
  const v = happy.callHappy(30, Date.parse('2026-12-08T10:00:00Z'));
  check('Happy Hour: Wirt ruft 30 Minuten aus', v.special && v.until === Date.parse('2026-12-08T10:30:00Z') && happy.happyNow(Date.parse('2026-12-08T10:20:00Z')) && !happy.happyNow(Date.parse('2026-12-08T10:31:00Z')));
  happy.resetHappy();
  happy.setHappyOverride(false);
}

// ---------- Kneipen-Turnier ----------
{
  const pushes: { id: string; data: any }[] = [];
  turnier.setTurnierNotify({ emitTo: (id, _ev, data) => pushes.push({ id, data }), changed: () => {} });
  const jobs: (() => void)[] = [];
  setSchedule((fn) => { jobs.push(fn); return { cancel() { const i = jobs.indexOf(fn); if (i >= 0) jobs.splice(i, 1); } }; });
  const run = () => { let s = 0; while (s < 5000) { const j = jobs.shift(); if (!j) break; j(); s++; } };
  const now = Date.now();
  check('Turnier: Start in der Vergangenheit geht nicht', /Zukunft/.test(err(() => turnier.createTurnier({ name: 'X', game: 'maexchen', start: now - 3_600_000, max: 4 }, now))));
  check('Turnier: ungültige Spielerzahl', /Spielerzahl/.test(err(() => turnier.createTurnier({ name: 'X', game: 'maexchen', start: now + 60_000, max: 5 }, now))));
  const T = turnier.createTurnier({ name: 'Testcup', game: 'maexchen', start: now + 3_600_000, max: 4, fee: 50, bonus: 100, split: '60-30-10', text: 'Hallo' }, now);
  const ps = [await fresh(), await fresh(), await fresh(), await fresh()];
  const late = await fresh();
  for (const p of ps) turnier.joinTurnier(p, T.id);
  check('Turnier: Anmelden kostet Startgeld', ps.every((p) => p.korken === 50) && turnier.turnierTicker(ps[0])?.me === 'spieler' && turnier.turnierTicker(ps[0])?.count === 4);
  check('Turnier: voll → Fehlermeldung, Zuschauen geht', /voll/.test(err(() => turnier.joinTurnier(late, T.id))) && (turnier.watchTurnier(late, T.id), turnier.turnierTicker(late)?.me === 'zuschauer'));
  turnier.leaveTurnier(ps[3], T.id);
  check('Turnier: Abmelden vor dem Start → Startgeld zurück, Platz frei', ps[3].korken === 100 && turnier.turnierTicker(late)?.count === 3);
  turnier.joinTurnier(late, T.id);
  check('Turnier: Zuschauer rückt nach', late.korken === 50 && turnier.turnierTicker(late)?.me === 'spieler');
  const players = [ps[0], ps[1], ps[2], late];
  check('Turnier: vor der Startzeit passiert nichts', !turnier.sweepTurniere(now + 60_000));
  turnier.sweepTurniere(now + 3_600_000);
  const tv = () => turnier.turniereView(players[0]).list.find((x) => x.id === T.id)!;
  check('Turnier: zur Startzeit gelost, 2 Halbfinals bereit', tv().state === 'laeuft' && tv().rounds.length === 2 && tv().rounds[0].every((m) => m.state === 'bereit' && m.code));
  check('Turnier: beide Spieler jedes Halbfinals bekommen Bescheid', players.every((p) => pushes.some((x) => x.id === p.id && x.data.match)));
  const [m0, m1] = tv().rounds[0];
  const t0 = tableByCode(m0.code!)!;
  const outsider = await fresh();
  t0.add(outsider);
  check('Turnier: Fremde setzen sich nicht, sie schauen zu', t0.players.length === 0 && t0.view(outsider.id).watching === true);
  t0.add(acct.byId(m0.a!.id)!);
  check('Turnier: einer allein → wartet', t0.phase === 'lobby');
  t0.add(acct.byId(m0.b!.id)!);
  check('Turnier: beide da → Spiel startet von selbst', t0.phase === 'play' && tv().rounds[0][0].state === 'laeuft');
  run();
  check('Turnier: Halbfinale 1 entschieden', t0.phase === 'over' && tv().rounds[0][0].winner === t0.winner && !!t0.winner);
  // Halbfinale 2: nur einer kommt
  const t1 = tableByCode(m1.code!)!;
  t1.add(acct.byId(m1.a!.id)!);
  turnier.sweepTurniere(now + 3_600_000 + 4 * 60_000);
  check('Turnier: vor Ablauf der 5 Minuten kein Kampflos', tv().rounds[0][1].state === 'bereit');
  turnier.sweepTurniere(now + 3_600_000 + 6 * 60_000);
  check('Turnier: nicht erschienen → kampflos weiter', tv().rounds[0][1].winner === m1.a!.id && /kampflos/.test(tv().rounds[0][1].note ?? '') && !tableByCode(m1.code!));
  const fin = tv().rounds[1][0];
  check('Turnier: Finale steht und ist bereit', fin.state === 'bereit' && fin.a?.id === t0.winner && fin.b?.id === m1.a!.id);
  const before = players.map((p) => p.korken);
  const tf = tableByCode(fin.code!)!;
  tf.add(acct.byId(fin.a!.id)!); tf.add(acct.byId(fin.b!.id)!);
  run();
  const done = tv();
  const gained = players.reduce((s, p, i) => s + p.korken - before[i], 0);
  const champ = done.result.find((r) => r.place === 1)!;
  check('Turnier: fertig, Topf (4×50 + 100) komplett verteilt', done.state === 'fertig' && done.pot === 300 && gained === 300, { gained, result: done.result });
  check('Turnier: 60/30/10 – wer nicht erschien, bekommt nichts', champ.prize === 180 && done.result.find((r) => r.place === 2)!.prize === 90 && done.result.filter((r) => r.place === 3).length === 1 && done.result.find((r) => r.place === 3)!.prize === 30, done.result);
  check('Turnier: Sieger wird allen gemeldet', pushes.some((x) => x.id === late.id && /gewinnt/.test(x.data.text ?? '')));
  // Zu wenige → abgesagt, Startgeld zurück
  const T2 = turnier.createTurnier({ name: 'Leer', game: 'billard', start: now + 60_000, max: 8, fee: 20 }, now);
  const solo = await fresh();
  turnier.joinTurnier(solo, T2.id);
  turnier.sweepTurniere(now + 120_000);
  check('Turnier: unter 2 Anmeldungen → abgesagt, Startgeld zurück', solo.korken === 100 && turnier.turniereView(solo).list.find((x) => x.id === T2.id)?.state === 'abgesagt');
  // Absagen durch den Wirt
  const T3 = turnier.createTurnier({ name: 'Absage', game: 'dart', start: now + 60_000, max: 4, fee: 30 }, now);
  const x1 = await fresh();
  turnier.joinTurnier(x1, T3.id);
  turnier.cancelTurnier(T3.id);
  check('Turnier: Wirt sagt ab → Startgeld zurück', x1.korken === 100 && /vor dem Start/.test(err(() => turnier.joinTurnier(x1, T3.id))));
  // 3 Spieler: Freilos
  const T4 = turnier.createTurnier({ name: 'Drei', game: 'maexchen', start: now + 60_000, max: 4 }, now);
  const three = [await fresh(), await fresh(), await fresh()];
  for (const p of three) turnier.joinTurnier(p, T4.id);
  turnier.startTurnierNow(T4.id, now);
  const v4 = turnier.turniereView(three[0]).list.find((x) => x.id === T4.id)!;
  check('Turnier: 3 Spieler → ein Freilos, ein Halbfinale', v4.rounds[0].filter((m) => m.note === 'Freilos').length === 1 && v4.rounds[0].filter((m) => m.state === 'bereit').length === 1 && !!(v4.rounds[1][0].a || v4.rounds[1][0].b));
  // Tisch verschwindet, bevor gespielt wurde (wie nach einem Server-Neustart) → neu aufmachen statt Los
  const semi = v4.rounds[0].find((m) => m.state === 'bereit')!;
  const oldCode = semi.code!;
  const oldT = tableByCode(oldCode)!;
  oldT.tourney!.fired = true;
  oldT.close();
  turnier.sweepTurniere(now + 1000);
  const semi2 = turnier.turniereView(three[0]).list.find((x) => x.id === T4.id)!.rounds[0][semi.i];
  check('Turnier: Tisch weg vor dem Spiel → neu aufgemacht, kein Los', semi2.state === 'bereit' && !semi2.winner && !!semi2.code && semi2.code !== oldCode && !!tableByCode(semi2.code!), semi2);
  turnier.cancelTurnier(T4.id);
  setSchedule(() => ({ cancel() {} }));
  resetTables();
  turnier.resetTurniere();
}

// ---------- Stammtisch-Ämter ----------
{
  const w = await fresh('Ämterwirt'), e = await fresh('Ersatz1'), k = await fresh('Kasse1'), tu = await fresh('Tuer1'), g = await fresh('Gast1'), neu = await fresh('Neuling1');
  const t = tische.createTisch(w, 'Die Ämter', '👑');
  for (const m of [e, k, tu, g]) { tische.requestJoin(m, t.id); tische.answerRequest(w, m.id, true); }
  check('Ämter: nur der Wirt vergibt', /nur der Wirt/i.test(err(() => tische.setRole(g, e.id, 'ersatz'))));
  tische.setRole(w, e.id, 'ersatz'); tische.setRole(w, k.id, 'kasse'); tische.setRole(w, tu.id, 'tuer');
  const role = (id: string) => tische.roleOf(t, id);
  check('Ämter: vergeben + Hinweis im Chat', role(e.id) === 'ersatz' && role(k.id) === 'kasse' && role(tu.id) === 'tuer' && role(g.id) === 'gast' && role(w.id) === 'wirt' && t.chat.some((m) => m.text.includes('ist jetzt Ersatzwirt')));
  check('Ämter: Seite zeigt Rollen, Wirt zuerst', tische.tischPage(g, () => false).mine!.myRole === 'gast' && tische.tischPage(w, () => false).mine!.members[0].role === 'wirt' && tische.myTisch(k).tisch?.role === 'kasse');
  tische.requestJoin(neu, t.id);
  check('Ämter: Türsteher sieht Anfragen, Stammgast nicht', tische.myTisch(tu).tisch?.requests === 1 && tische.myTisch(g).tisch?.requests === 0 && tische.tischPage(g, () => false).mine!.requests.length === 0);
  check('Ämter: Stammgast und Kassenwart dürfen keine Anfragen beantworten', /Türsteher/.test(err(() => tische.answerRequest(g, neu.id, true))) && /Türsteher/.test(err(() => tische.answerRequest(k, neu.id, true))));
  tische.answerRequest(tu, neu.id, true);
  check('Ämter: Türsteher nimmt auf', tische.tischOf(neu.id) === t);
  check('Ämter: Türsteher darf nicht rausnehmen', /Rausnehmen dürfen nur/.test(err(() => tische.kickMember(tu, neu.id))));
  check('Ämter: Ersatzwirt nimmt keinen Wirt raus', /nur der Wirt/i.test(err(() => tische.kickMember(e, w.id))));
  tische.kickMember(e, neu.id);
  check('Ämter: Ersatzwirt nimmt Stammgast raus', !tische.tischOf(neu.id));
  check('Ämter: Ersatzwirt darf umbenennen, Stammgast nicht', (tische.editTisch(e, 'Die Ämterrunde', '👑'), t.name === 'Die Ämterrunde') && /Umbenennen dürfen nur/.test(err(() => tische.editTisch(g, 'Hallo', '🍻'))));
  k.korken = 500; tische.einzahlen(k, 300);
  tische.ausgeben(k, { kind: 'freibier' });
  check('Ämter: Kassenwart gibt aus, Stammgast nicht', t.freibierUntil > Date.now() && /Aus der Kasse geben nur/.test(err(() => tische.ausgeben(g, { kind: 'freibier' }))));
  check('Ämter: Ersatzwirt löst nicht auf, vergibt keine Ämter', /Nur der Wirt/.test(err(() => tische.dissolveTisch(e))) && /nur der Wirt/i.test(err(() => tische.setRole(e, g.id, 'kasse'))));
  const k2 = await fresh('Kasse2'), k3 = await fresh('Kasse3');
  for (const m of [k2, k3]) { tische.requestJoin(m, t.id); tische.answerRequest(w, m.id, true); }
  tische.setRole(w, k2.id, 'kasse');
  check('Ämter: höchstens 2 Kassenwarte', /schon 2×/.test(err(() => tische.setRole(w, k3.id, 'kasse'))));
  tische.setRole(w, k2.id, 'gast');
  check('Ämter: Amt wegnehmen', role(k2.id) === 'gast' && (tische.setRole(w, k3.id, 'kasse'), role(k3.id) === 'kasse'));
  check('Ämter: eigenes Amt nicht änderbar', /eigenes Amt/.test(err(() => tische.setRole(w, w.id, 'gast'))));
  tische.setRole(w, g.id, 'wirt');
  check('Ämter: Wirt-Amt übergeben → alter Wirt wird Ersatzwirt', t.owner === g.id && role(g.id) === 'wirt' && role(w.id) === 'ersatz' && t.members[0] === g.id && tische.myTisch(g).tisch?.owner === true);
  // Der neue Wirt geht: der erste Ersatzwirt übernimmt (nicht einfach der Nächste in der Liste)
  tische.leaveTisch(g);
  check('Ämter: Wirt geht → erster Ersatzwirt wird Wirt', t.owner === e.id || t.owner === w.id);
  check('Ämter: neuer Wirt hat kein Extra-Amt mehr', !t.roles[t.owner] && tische.roleOf(t, t.owner) === 'wirt');
  tische.kickMember(t.owner === e.id ? e : w, k.id);
  check('Ämter: wer geht/rausfliegt, verliert sein Amt', !t.roles[k.id]);
}

// ---------- Private Nachrichten ----------
{
  dms.resetDms();
  const a = await fresh(), b = await fresh();
  const t0 = Date.now();
  check('DM: an sich selbst / leer / zu lang / unbekannt geht nicht', !!err(() => dms.sendDm(a, a.id, 'hi', t0)) && /leer/.test(err(() => dms.sendDm(a, b.id, '   ', t0)))
    && /Höchstens/.test(err(() => dms.sendDm(a, b.id, 'x'.repeat(501), t0))) && /gibt es hier nicht/.test(err(() => dms.sendDm(a, 'GibtsNichtXYZ', 'hi', t0))));
  dms.sendDm(a, b.name, 'Hallo!', t0);
  check('DM: Bremse gegen Spam', /schnell/.test(err(() => dms.sendDm(a, b.id, 'nochmal', t0 + 100))));
  dms.sendDm(a, b.id, 'Bist du da?', t0 + 1000);
  check('DM: Empfänger hat 2 ungelesene', dms.dmUnread(b) === 2 && dms.dmView(b).threads[0]?.with === a.id && dms.dmUnread(a) === 0);
  const th = dms.dmThread(b, a.id);
  check('DM: Gespräch öffnen → gelesen', th.msgs.length === 2 && th.msgs[1].text === 'Bist du da?' && dms.dmUnread(b) === 0 && dms.dmThread(a, b.id).seen === th.msgs[1].id);
  dms.blockDm(b, a.id, true);
  check('DM: blockiert → kommt nicht an', /keine Nachrichten/.test(err(() => dms.sendDm(a, b.id, 'hallo?', t0 + 5000))) && /blockiert/.test(err(() => dms.sendDm(b, a.id, 'x', t0 + 5000))));
  dms.blockDm(b, a.id, false);
  dms.sendDm(b, a.id, 'Jetzt ja', t0 + 6000);
  check('DM: freigegeben → geht wieder', dms.dmUnread(a) === 1);
  dms.resetDms();
}

// ---------- Wer bin ich? ----------
{
  const [a, b, c] = [await fresh(), await fresh(), await fresh()];
  check('Wer bin ich: ohne Bots, ohne Einsatz', /echten Leuten/.test(err(() => createTable(a, { game: 'werbinich', stake: 0, solo: true }))));
  const t = createTable(a, { game: 'werbinich', stake: 50, public: false });
  t.add(b); t.add(c);
  check('Wer bin ich: Einsatz wird ignoriert, Bots verboten', t.stake === 0 && /echten Leuten/.test(err(() => t.addBot())));
  t.start(a.id);
  const v = (id: string) => t.view(id);
  check('Wer bin ich: jeder denkt sich eine Figur für den Nächsten aus', v(a.id).wStep === 'pick' && v(a.id).wPickFor === b.id && v(b.id).wPickFor === c.id && v(c.id).wPickFor === a.id);
  t.act(a.id, { type: 'pick', name: 'Albert Einstien' });
  check('Wer bin ich: Tippfehler korrigiert, eigene Figur bleibt geheim', v(a.id).wChars?.[b.id] === 'Albert Einstein' && v(b.id).wChars?.[b.id] === null && v(c.id).wChars?.[b.id] === 'Albert Einstein');
  t.act(b.id, { type: 'pick', name: 'Oma Erna', exact: true });
  t.act(c.id, { type: 'pick', name: 'Harry Poter', exact: true });
  check('Wer bin ich: „wie getippt“ bleibt, alle fertig → Fragen', v(a.id).wChars?.[a.id] === null && v(b.id).wChars?.[a.id] === 'Harry Poter' && v(a.id).wStep === 'ask');
  // B ist dran machen
  while (t.view(a.id).turn !== b.id) { const cur = t.view(a.id).turn!; t.act(cur, { type: 'ask', text: 'Bin ich ein Tier?' }); for (const p of [a, b, c]) if (p.id !== cur) t.act(p.id, { type: 'answer', answer: 'nein' }); }
  check('Wer bin ich: nicht dran → Fehler', /nicht dran/.test(err(() => t.act(a.id, { type: 'ask', text: 'Hallo?' }))));
  t.act(b.id, { type: 'ask', text: 'Bin ich ein Mensch?' });
  check('Wer bin ich: Fragesteller antwortet nicht selbst', v(a.id).wStep === 'answer' && /eigene Frage/.test(err(() => t.act(b.id, { type: 'answer', answer: 'ja' }))));
  t.act(a.id, { type: 'answer', answer: 'ja' }); t.act(c.id, { type: 'answer', answer: 'ja' });
  check('Wer bin ich: Mehrheit Ja → darf weiterfragen, Notiz', v(a.id).turn === b.id && v(b.id).wNotes?.at(-1)?.a === 'ja' && v(a.id).wLast?.result === 'ja');
  t.act(b.id, { type: 'ask', text: 'Bin ich etwa einstien?' });
  check('Wer bin ich: „Bin ich …?“ mit Tippfehler → erraten', v(a.id).wDone?.[0] === b.id && v(b.id).wChars?.[b.id] === 'Albert Einstein' && v(a.id).turn !== b.id);
  const next = v(a.id).turn!;
  const other = next === a.id ? c : a;
  t.act(next, { type: 'guess', text: next === a.id ? 'Harry Potter' : 'Erna' });
  check('Wer bin ich: Nachname / gleiche Figur trotz anderer Schreibweise → erraten, Spiel vorbei', t.phase === 'over' && t.winner === b.id && v(a.id).wDone?.length === 2, v(a.id).wLast);
  void other;
  // Abstimmung: Raten nicht erkannt, die anderen lassen es gelten
  const t2 = createTable(a, { game: 'werbinich', stake: 0 });
  t2.add(b);
  t2.start(a.id);
  t2.act(a.id, { type: 'pick', name: 'Arnold Schwarzenegger' });
  t2.act(b.id, { type: 'pick', name: 'Bernd das Brot' });
  const cur = t2.view(a.id).turn!;
  const oth = cur === a.id ? b.id : a.id;
  t2.act(cur, { type: 'guess', text: cur === a.id ? 'Das Brot aus dem KiKA' : 'Terminator' });
  check('Wer bin ich: nicht erkannt → Abstimmung', t2.view(oth).wStep === 'vote');
  t2.act(oth, { type: 'answer', answer: 'ja' });
  check('Wer bin ich: Abstimmung „zählt“ → erraten', t2.phase === 'over' && t2.winner === cur);
  resetTables();
}

// ---------- Einladungen-Ordner ----------
{
  const a = await fresh(), b = await fresh();
  const open = new Set(['ABCD', 'WXYZ']);
  const alive = (code: string) => open.has(code);
  inv.addInvite(b.id, a.id, 'ABCD');
  inv.addInvite(b.id, a.id, 'ABCD', undefined, '🍻 Die Durstigen');
  inv.addInvite(b.id, a.id, 'WXYZ', 'maexchen');
  check('Einladungen: gleiche Einladung ersetzt die alte, neueste zuerst', inv.invitesOf(b.id, alive).map((x) => x.code).join() === 'WXYZ,ABCD' && inv.invitesOf(b.id, alive)[1].via === '🍻 Die Durstigen' && inv.invitesOf(b.id, alive)[0].from === a.name);
  check('Einladungen: an sich selbst geht nicht', inv.addInvite(a.id, a.id, 'ABCD') === null && inv.invitesOf(a.id, alive).length === 0);
  check('Einladungen: 2 neue, nach dem Ansehen 0', inv.invitesUnread(b.id, alive) === 2 && (inv.markInvitesSeen(b.id, Date.now() + 1), inv.invitesUnread(b.id, alive) === 0));
  open.delete('WXYZ');
  check('Einladungen: Tisch zu → Einladung weg', inv.invitesOf(b.id, alive).map((x) => x.code).join() === 'ABCD');
  check('Einladungen: nach 3 Stunden abgelaufen', inv.invitesOf(b.id, alive, Date.now() + 3 * 3600_000 + 1).length === 0);
  inv.addInvite(b.id, a.id, 'ABCD');
  inv.dismissInvite(b.id, undefined, 'abcd');
  check('Einladungen: nach dem Beitreten erledigt', inv.invitesOf(b.id, alive).length === 0);
  inv.addInvite(b.id, a.id, 'ABCD');
  inv.forgetInvites(a.id);
  check('Einladungen: Absender weg → Einladung weg', inv.invitesOf(b.id, alive).length === 0);
  check('Einladungen: eigene Einstellung für Handy-Mitteilungen (Standard an)', push.prefsOf(b.id).invite === true && push.setPrefs(b, { invite: false }).invite === false && push.prefsOf(b.id).dm === true);
}

// ---------- Glücksspiel: Kneipen-Lotto, Rubbellose, Pferderennen ----------
{
  const { LOTTO, RUBBEL, HORSES, rubbelRtp, horseChance, lottoNext } = await import('../shared/korken');
  const lotto = await import('./lotto');
  const { rubbel, horseRace } = await import('./casino');
  lotto.resetLotto();
  const p = await fresh('Lottospieler'), q2 = await fresh('Lottozweit');
  p.korken = 1000; q2.korken = 1000;
  const now = Date.now();
  const j0 = lotto.lottoJackpot();
  lotto.buyLotto(p, [1, 2, 3, 4, 5], now);
  lotto.buyLotto(p, [1, 2, 3, 4, 6], now);
  lotto.buyLotto(q2, 'quick', now);
  check('Lotto: Schein kostet 10, 30 % in den Jackpot', p.korken === 980 && lotto.lottoJackpot() === j0 + 9);
  check('Lotto: nur gültige Tipps, keiner doppelt', /genau 5/.test(err(() => lotto.buyLotto(p, [1, 2, 3, 4], now))) && /genau 5/.test(err(() => lotto.buyLotto(p, [1, 1, 2, 3, 4], now)))
    && /genau 5/.test(err(() => lotto.buyLotto(p, [0, 2, 3, 4, 31], now))) && /schon abgegeben/.test(err(() => lotto.buyLotto(p, [5, 4, 3, 2, 1], now))));
  for (const n of [[7, 8, 9, 10, 11], [7, 8, 9, 10, 12], [7, 8, 9, 10, 13]]) lotto.buyLotto(p, n, now);
  check('Lotto: höchstens 5 Scheine pro Ziehung', /Höchstens 5/.test(err(() => lotto.buyLotto(p, [20, 21, 22, 23, 24], now))));
  const next = lotto.lottoView(p, now).next;
  check('Lotto: Ziehung um 20 Uhr', new Date(next).getHours() === 20 && next > now && next - now <= 24 * 3600_000 && new Date(lottoNext(next)).getHours() === 20 && lottoNext(next) > next);
  check('Lotto: vor der Zeit wird nicht gezogen', lotto.sweepLotto(now) === null);
  const before = p.korken, jack = lotto.lottoJackpot();
  const d = lotto.sweepLotto(next, [1, 2, 3, 4, 5])!;
  check('Lotto: 5 Richtige knacken den Jackpot, 4 Richtige 1500, danach Jackpot neu', !!d && p.korken === before + jack + 1500 && lotto.lottoJackpot() === LOTTO.seed && d.winners[0].hits === 5, { k: p.korken - before, jack, j: lotto.lottoJackpot(), w: d.winners });
  const v = lotto.lottoView(p, next + 1);
  check('Lotto: eigene Scheine der letzten Ziehung mit Treffern sichtbar, nächste Ziehung einen Tag später', v.tickets.length === 5 && v.tickets.some((t) => t.hits === 5 && t.win === jack) && v.next === lottoNext(next + 1) && v.history[0].nums.join() === '1,2,3,4,5');
  lotto.resetLotto();

  check('Rubbellose: vier Lose, jedes mit eigenen Gewinnen, Auszahlung 60–75 %', RUBBEL.length === 4 && new Set(RUBBEL.map((l) => l.top)).size === 4 && RUBBEL.every((l) => rubbelRtp(l) > 0.6 && rubbelRtp(l) < 0.75), RUBBEL.map(rubbelRtp));
  const r = await fresh('Rubbler');
  r.korken = 100000;
  let ok = true, paid = 0, spent = 0;
  for (let i = 0; i < 300; i++) {
    const los = RUBBEL[i % 4];
    const before = r.korken;
    const res = rubbel(r, los.id);
    spent += los.price; paid += res.win;
    const cnt = new Map<number, number>(); res.cells.forEach((c) => cnt.set(c, (cnt.get(c) ?? 0) + 1));
    const triples = [...cnt].filter(([, n]) => n >= 3);
    if (res.cells.length !== 6 || r.korken !== before - los.price + res.win || (res.win ? triples.length !== 1 || triples[0][0] !== res.win || triples[0][1] !== 3 : triples.length) || !res.cells.every((c) => los.prizes.some((p) => p.win === c))) ok = false;
    if (i === 250) r.korken = 100000;
    r.eco.staked = 0;
  }
  check('Rubbellose: 6 Felder, Gewinn genau dann, wenn ein Betrag dreimal da ist', ok);
  check('Rubbellose: unbekanntes Los abgelehnt', /gibt es nicht/.test(err(() => rubbel(r, 'gold'))));

  check('Pferderennen: Chancen summieren sich zu 1, Bank behält rund 16 %', Math.abs(HORSES.reduce((s, _, i) => s + horseChance(i), 0) - 1) < 1e-9 && Math.abs(HORSES.reduce((s, h, i) => s + horseChance(i) * h.quote, 0) / HORSES.length - 0.8367) < 0.01);
  const h = await fresh('Wettreiter');
  let raceOk = true;
  for (let i = 0; i < 40; i++) {
    h.korken = 500; h.eco.staked = 0;
    const res = horseRace(h, i % 6, 10);
    const sorted = [...res.order].every((x, k, o) => k === 0 || res.times[o[k - 1]] < res.times[x]);
    if (new Set(res.order).size !== 6 || !sorted || res.win !== (res.order[0] === i % 6 ? Math.floor(10 * HORSES[i % 6].quote) : 0) || h.korken !== 490 + res.win) raceOk = false;
  }
  check('Pferderennen: Zieleinlauf passt zu den Laufzeiten, Gewinn = Einsatz × Quote', raceOk);
  check('Pferderennen: nur gültige Pferde und Einsätze', /gibt es nicht/.test(err(() => horseRace(h, 6, 10))) && /Ungültiger/.test(err(() => horseRace(h, 0, 7))));
}

// ---------- Hausbrauerei ----------
{
  const { BIERE, BRAU, brauSell, tapBonus } = await import('../shared/korken');
  const brau = await import('./brauerei');
  const a = await fresh('Braumeister');
  a.korken = 2000;
  const now = Date.now();
  const h = BIERE[0];
  check('Brauerei: gesperrte Rezepte und falsche Werte abgelehnt', /erst nach/.test(err(() => brau.brew(a, { bier: 'bock', slot: 0, malz: 3, hopfen: 3, temp: 66 }, now)))
    && /Malz und Hopfen/.test(err(() => brau.brew(a, { bier: 'helles', slot: 0, malz: 9, hopfen: 3, temp: 66 }, now)))
    && /Sudkessel/.test(err(() => brau.brew(a, { bier: 'helles', slot: 1, malz: 3, hopfen: 2, temp: 66 }, now))));
  let v = brau.brew(a, { bier: 'helles', slot: 0, malz: h.malz, hopfen: h.hopfen, temp: h.temp }, now);
  check('Brauerei: Sud braut, Zutaten bezahlt, Ideal-Einstellung = Güte 95–100', a.korken === 2000 - h.cost && v.sude[0].quality >= 95 && v.sude[0].ready === now + h.hours * 3600_000);
  check('Brauerei: Kessel besetzt, vor der Zeit nicht abfüllbar', /schon etwas/.test(err(() => brau.brew(a, { bier: 'helles', slot: 0, malz: 3, hopfen: 2, temp: 66 }, now))) && /noch nicht fertig/.test(err(() => brau.bottle(a, 0, 'verkaufen', now + 1000))));
  const q = v.sude[0].quality, k0 = a.korken;
  const r1 = brau.bottle(a, 0, 'verkaufen', now + h.hours * 3600_000);
  check('Brauerei: verkaufen bringt Korken nach Güte, Sud zählt, Bestwert gemerkt', r1.got === brauSell(h, q) && a.korken === k0 + r1.got && r1.view.brewed === 1 && r1.view.best.helles === q && !r1.view.sude.length);
  v = brau.brew(a, { bier: 'helles', slot: 0, malz: 1, hopfen: 5, temp: 75 }, now);
  check('Brauerei: weit vom Rezept = schlechte Güte (mindestens 40)', v.sude[0].quality <= 50 && v.sude[0].quality >= 40, v.sude[0].quality);
  const r2 = brau.bottle(a, 0, 'zapfen', now + h.hours * 3600_000);
  check('Brauerei: an den Zapfhahn → Hausbier für ' + BRAU.tapServes + ' Gäste', r2.got === 0 && r2.view.tap?.left === BRAU.tapServes);
  const extra = brau.tapExtra(a, 10);
  check('Brauerei: Hausbier gibt Extra-Trinkgeld und zählt Gäste herunter', extra === Math.round(10 * tapBonus(r2.view.tap!.quality)) && brau.brauView(a).tap?.left === BRAU.tapServes - 1 && tapBonus(100) === 0.5 && tapBonus(50) === 0.1);
  for (let i = 0; i < BRAU.tapServes; i++) brau.tapExtra(a, 10);
  check('Brauerei: Fass leer → kein Hausbier mehr', brau.brauView(a).tap === null && brau.tapExtra(a, 10) === 0);
  const k1 = a.korken;
  brau.buyKessel(a); brau.buyKessel(a);
  check('Brauerei: zwei weitere Sudkessel (300 + 800), dann ist Schluss', a.korken === k1 - 1100 && brau.brauView(a).kessel === 3 && /passen nicht/.test(err(() => brau.buyKessel(a))));
  brau.brew(a, { bier: 'helles', slot: 2, malz: 3, hopfen: 2, temp: 66 }, now);
  brau.dump(a, 2);
  check('Brauerei: wegschütten leert den Kessel', !brau.brauView(a).sude.length);
  acct.resetProgress(a);
  check('Brauerei: Konto zurücksetzen setzt auch die Brauerei zurück', brau.brauView(a).kessel === 1 && brau.brauView(a).brewed === 0);
}

// ---------- Bot-Sprüche ----------
{
  const { spruch } = await import('./sprueche');
  const lines = new Set<string>();
  for (let i = 0; i < 200; i++) lines.add(spruch('derb', 'mies', 'Kalle') ?? '');
  check('Sprüche: derb spricht den Menschen mit Namen an, kein Platzhalter bleibt stehen', [...lines].some((l) => l.includes('Kalle')) && ![...lines].some((l) => !l || l.includes('{n}')));
  const noName = new Set<string>();
  for (let i = 0; i < 200; i++) noName.add(spruch('derb', 'mies', null) ?? '');
  check('Sprüche: ohne Mensch nur Sprüche ohne Namen', ![...noName].some((l) => l.includes('{n}')));
  const nett = new Set<string>(); const derb = new Set<string>();
  for (let i = 0; i < 100; i++) { nett.add(spruch('nett', 'konter', 'Kalle') ?? ''); derb.add(spruch('derb', 'konter', 'Kalle') ?? ''); }
  check('Sprüche: nett und derb sind verschieden', ![...derb].some((l) => nett.has(l)));
  // Am Spieltisch: Tonlage kommt an, ein Bot redet (Sprechblase + Verlauf)
  const sp = await fresh('Schimpfopfer');
  sp.korken = 500;
  const t = createTable(sp, { game: 'maexchen', solo: true, bots: 2, ton: 'derb' });
  let said = false;
  for (let i = 0; i < 30 && !said; i++) { t.banter('mies', t.players.find((p) => !p.bot)!, null, 1); said = !!t.talk; }
  check('Spieltisch: Bot-Tonlage derb, Spruch als Sprechblase und im Verlauf', t.ton === 'derb' && !!t.talk && t.log.some((l) => l.startsWith('💬 🤖')) && t.players.some((p) => p.id === t.talk!.by && p.bot), t.talk);
  const t2 = createTable(sp, { game: 'maexchen', solo: true, bots: 1, ton: 'quatsch' });
  check('Spieltisch: unbekannte Tonlage → frech', t2.ton === 'frech');
  const d1 = createTable(sp, { game: 'dart', solo: true, tempo: 'schnell' });
  const d1v = d1.view(sp.id) as { dTempo?: string };
  const d2 = createTable(sp, { game: 'dart', solo: true, tempo: 'irre' });
  check('Dart: Schwierigkeit (Tempo) steht fest am Tisch und geht an alle, Unsinn → mittel', d1.tempo === 'schnell' && d1v.dTempo === 'schnell' && d2.tempo === 'mittel');
}

{
  // Hinterzimmer: Drogen kosten Korken, verlängern sich, im laufenden Turnier gibt es nichts
  const { nimmDroge } = await import('./hinterzimmer');
  const { DROGEN } = await import('../shared/korken');
  const dz = await fresh('Druffi');
  const koks = DROGEN.find((d) => d.id === 'koks')!;
  dz.korken = koks.price * 2 + 5;
  const now = 1_000_000;
  nimmDroge(dz, 'koks', now);
  check('Drogen: Koks kostet Korken und wirkt 10 Minuten', dz.korken === koks.price + 5 && dz.rausch?.koks === now + 10 * 60_000, dz.rausch);
  nimmDroge(dz, 'koks', now + 60_000);
  check('Drogen: nochmal nehmen verlängert', dz.rausch?.koks === now + 20 * 60_000 && dz.korken === 5);
  let err = '';
  try { nimmDroge(dz, 'gras', now); } catch (e) { err = (e as Error).message; }
  check('Drogen: ohne genug Korken gibt es nichts', err.includes('fehlen') && !dz.rausch?.gras, err);
  err = '';
  try { nimmDroge(dz, 'lsd', now); } catch (e) { err = (e as Error).message; }
  check('Drogen: Unbekanntes gibt es nicht', !!err);
  check('Drogen: Ansicht zeigt nur, was noch wirkt (abgelaufen → leer)', Object.keys(acct.view(dz).rausch ?? {}).length === 0);
  nimmDroge((dz.korken = 5000, dz), 'heroin');
  check('Drogen: Ansicht zeigt laufende Wirkung', (acct.view(dz).rausch?.heroin ?? 0) > Date.now());
  const { KATER_MS } = await import('../shared/korken');
  dz.rausch!.gras = Date.now() - KATER_MS / 2;
  check('Drogen: Kater – gerade abgelaufen bleibt noch 1 Minute in der Ansicht', !!acct.view(dz).rausch?.gras);
  dz.rausch!.gras = Date.now() - KATER_MS - 1000;
  check('Drogen: nach dem Kater ist es weg', !acct.view(dz).rausch?.gras);
  const hz = await import('./hinterzimmer');
  hz.nuechtern(dz);
  check('Drogen: nüchtern beendet alles sofort', Object.keys(acct.view(dz).rausch ?? {}).length === 0);
  hz.setDrogenAus(true);
  const vorher = dz.korken;
  let zu = '';
  try { hz.nimmDroge(dz, 'koks'); } catch (e) { zu = (e as Error).message; }
  check('Drogen: vom Betreiber abgeschaltet → nichts zu kaufen, keine Korken weg', /dichtgemacht/.test(zu) && dz.korken === vorher && hz.drogenAus(), zu);
  hz.setDrogenAus(false);
  hz.nimmDroge(dz, 'koks');
  check('Drogen: wieder angeschaltet → geht wieder', (dz.rausch?.koks ?? 0) > Date.now() && !hz.drogenAus());
}


// ---------- Kneipenbörse ----------
{
  const bo = await import('./boerse');
  const { kaufPreis, verkaufErloes } = await import('../shared/boerse');
  bo.resetBoerse();
  bo.setKurs('pils', 20);
  const b = await fresh('Boersianer');
  b.korken = 1000;
  const v1 = bo.kaufen(b, 'pils', 10);
  check('Börse: Kauf kostet Kurs × Stück + 2 % Gebühr', b.korken === 1000 - kaufPreis(20, 10) && v1.depot.pils?.n === 10, { korken: b.korken });
  check('Börse: Kaufen treibt den Kurs hoch', v1.kurse.pils > 20, v1.kurse.pils);
  let err = '';
  try { bo.verkaufen(b, 'pils', 11); } catch (e) { err = (e as Error).message; }
  check('Börse: mehr verkaufen als man hat → Fehler', /nicht/.test(err), err);
  const k = v1.kurse.pils, vor = b.korken;
  const v2 = bo.verkaufen(b, 'pils', 10);
  check('Börse: Verkauf bringt Kurs × Stück − 2 % Gebühr, Depot leer', b.korken === vor + verkaufErloes(k, 10) && !v2.depot.pils, { korken: b.korken });
  check('Börse: sofort kaufen und verkaufen lohnt sich nicht', b.korken < 1000, b.korken);
  let err2 = '';
  try { bo.kaufen(b, 'sekt', 0); } catch (e) { err2 = (e as Error).message; }
  check('Börse: 0 Stück → Fehler', !!err2);
  bo.resetBoerse(Date.now() - 10 * 120_000);
  const v3 = bo.boerseView(b);
  check('Börse: verpasste Kurse werden nachgeholt (10 Takte)', v3.verlauf.pils.length >= 10 && Object.values(v3.kurse).every((x) => x > 0), v3.verlauf.pils.length);
}

// ---------- Keller ----------
{
  const ke = await import('./keller');
  const { KELLER_LAMPE } = await import('../shared/keller');
  const k = await fresh('Kellerkind');
  const v1 = ke.kellerView(k), v1b = ke.kellerView(k);
  check('Keller: derselbe Raum beim Neuladen', JSON.stringify(v1) === JSON.stringify(v1b) && v1.lampe === KELLER_LAMPE);
  const r = ke.leuchten(k, 0);
  check('Keller: Hinleuchten zeigt den Fund und kostet eine Batterie', !!r.view.ecken[0].fund && r.view.lampe === KELLER_LAMPE - 1, r.fund);
  let err = '';
  try { ke.leuchten(k, 0); } catch (e) { err = (e as Error).message; }
  check('Keller: dieselbe Ecke zweimal → Fehler', /schon/.test(err), err);
  ke.leuchten(k, 1); ke.leuchten(k, 2);
  let leer = '';
  try { ke.leuchten(k, 3); } catch (e) { leer = (e as Error).message; }
  check('Keller: nach 3 Batterien ist Schluss für heute', /Batterien/.test(leer), leer);
  // Viele Konten: irgendwo liegt ein Stammgast – gefunden heißt Stammgast am Tresen, kaufen geht nicht
  let gast: string | null = null;
  for (let i = 0; i < 40 && !gast; i++) {
    const x = await fresh();
    const p = ke.kellerView(x);
    for (let j = 0; j < 6 && !gast; j++) {
      try { const f = ke.leuchten(x, j); if (f.fund.art === 'gast') { gast = f.fund.gast!; check('Keller: gefundener Gast sitzt am Tresen', x.tresen.guests.includes(gast) && f.view.found.includes(gast)); } } catch { break; }
    }
    void p;
  }
  check('Keller: in 40 Kellern taucht ein verschollener Stammgast auf', !!gast);
  const { buyGuest } = await import('./tresen');
  let kauf = '';
  try { buyGuest(k, 'braumeister'); } catch (e) { kauf = (e as Error).message; }
  check('Keller: verschollene Stammgäste kann man nicht kaufen', /verschollen/.test(kauf), kauf);
}

// ---------- Rakete und Rennen ----------
{
  const w = await import('./weltraum');
  const { RAKETE_PREIS } = await import('../shared/weltraum');
  const { wirtFahrt, replay, pack, code, MAX_TICKS } = await import('../shared/rennen');
  const r = await fresh('Raumfahrer');
  let ohne = '';
  try { w.fliegen(r, 'mond'); } catch (e) { ohne = (e as Error).message; }
  check('Rakete: ohne Rakete kein Flug', /Rakete/.test(ohne), ohne);
  r.korken = RAKETE_PREIS + 50;
  w.kaufeRakete(r);
  w.fliegen(r, 'mars');
  check('Rakete: kaufen kostet ' + RAKETE_PREIS + ', Flug zum Mars ändert nur den Ort', r.korken === 50 && acct.view(r).ort === 'mars' && acct.view(r).rakete === true);
  // Wirt: leicht langsamer als schwer, alle kommen an
  const tl = w.wirtZeit('leicht'), tm = w.wirtZeit('mittel'), ts = w.wirtZeit('schwer');
  check('Rennen: der Wirt kommt an, schwer ist schneller als mittel, mittel schneller als leicht', ts > 0 && ts < tm && tm < tl, { tl, tm, ts });
  // Mit der Fahrt des schweren Wirts gegen den leichten Wirt: gewonnen (Zeitkontrolle: Start liegt lange zurück)
  r.korken = 100;
  const st = w.rennStart(r, { gegner: 'leicht', stake: 10 }, Date.now() - 120_000);
  check('Rennen: Einsatz wird beim Start abgebucht', r.korken === 90);
  const e = w.rennZiel(r, { id: st.id, runs: wirtFahrt('schwer') });
  check('Rennen: schneller als der Wirt → doppelter Einsatz und Bestzeit', e.won && r.korken === 110 && e.neu && r.rennen?.best === ts, e);
  // Zu schnell abgegeben (vor der echten Fahrzeit) → abgelehnt
  const st2 = w.rennStart(r, { gegner: 'mittel', stake: 0 });
  let schnell = '';
  try { w.rennZiel(r, { id: st2.id, runs: wirtFahrt('schwer') }); } catch (x) { schnell = (x as Error).message; }
  check('Rennen: schneller abgegeben als gefahren werden kann → abgelehnt', /So schnell/.test(schnell), schnell);
  // Nur geradeaus: kommt nie an
  const gerade = pack(Array(MAX_TICKS).fill(code(0, false)));
  check('Rennen: nur geradeaus fahren → nicht angekommen', replay(gerade) === 0);
  const g = w.geist(r, r.id);
  check('Rennen: eigener Geist lässt sich laden', g.ticks === ts && g.runs.length > 0);
}


// ---------- Wetter ----------
{
  const { wetterAm, WETTER_MS, belagVon } = await import('../shared/wetter');
  const t = Date.UTC(2026, 0, 15, 12);
  const w1 = wetterAm(t), w2 = wetterAm(t + 60_000);
  check('Wetter: gleiches Zeitfenster → gleiches Wetter', w1.id === w2.id && w1.temp === w2.temp, w1);
  const ids = new Set<string>();
  for (let i = 0; i < 400; i++) ids.add(wetterAm(Date.UTC(2026, 0, 1) + i * WETTER_MS).id);
  check('Wetter: im Winter gibt es Schnee, aber keine Hitzewelle', ids.has('schnee') && !ids.has('hitze'), [...ids]);
  const sommer = new Set<string>();
  for (let i = 0; i < 400; i++) sommer.add(wetterAm(Date.UTC(2026, 6, 1) + i * WETTER_MS).id);
  check('Wetter: im Sommer kein Schnee', !sommer.has('schnee') && sommer.has('hitze'), [...sommer]);
  check('Wetter: Schnee = glatt, Regen = nass', belagVon('schnee') === 'glatt' && belagVon('regen') === 'nass' && belagVon('sonne') === 'trocken');
}

// ---------- Rennen bei Wetter, U-Boot, Zeitmaschine ----------
{
  const w = await import('./weltraum');
  const { BELAEGE, WIRT_SKILLS, replay, wirtFahrt } = await import('../shared/rennen');
  const { UBOOT_PREIS, ZEITMASCHINE_PREIS } = await import('../shared/weltraum');
  const zeiten = BELAEGE.map((b) => WIRT_SKILLS.map((s) => w.wirtZeit(s, b)));
  check('Rennen: der Wirt kommt bei jedem Wetter an', zeiten.flat().every((t) => t > 0), zeiten);
  check('Rennen: nass und glatt dauert länger als trocken', zeiten[1][1] > zeiten[0][1] && zeiten[2][1] > zeiten[1][1], zeiten);
  check('Rennen: eine Fahrt auf trockener Straße kommt bei Glatteis nicht genauso an', replay(wirtFahrt('schwer'), undefined, 'glatt') !== w.wirtZeit('schwer'));
  const u = await fresh('Taucher');
  u.korken = UBOOT_PREIS + ZEITMASCHINE_PREIS;
  w.kaufeUboot(u);
  w.tauchen(u, true);
  check('U-Boot: abtauchen → Meeresgrund', acct.view(u).ort === 'meer' && u.korken === ZEITMASCHINE_PREIS);
  let err = '';
  try { w.tauchen(u, true); } catch (e) { err = (e as Error).message; }
  check('U-Boot: zweimal abtauchen geht nicht', /schon unten/.test(err), err);
  check('Rennen: unter Wasser gibt es kein Wetter', w.belagFuer(u) === 'trocken');
  w.tauchen(u, false);
  check('U-Boot: auftauchen → Erde', acct.view(u).ort === 'erde');
  let zu = '';
  try { w.zeitreise(u, true); } catch (e) { zu = (e as Error).message; }
  check('Zeitmaschine: ohne Schlüssel bleibt der Schrank zu', /abgeschlossen/.test(zu), zu);
  w.kaufeZeitmaschine(u);
  w.zeitreise(u, true);
  check('Zeitmaschine: ab ins Jahr 1985, alle Korken weg für den Schlüssel', acct.view(u).zeit1985 === true && u.korken === 0);
  // Rennen mit Belag: Start merkt sich die Straße, das Ziel rechnet mit derselben
  const st = w.rennStart(u, { gegner: 'leicht', stake: 0 }, Date.now() - 300_000);
  const e = w.rennZiel(u, { id: st.id, runs: wirtFahrt('schwer', st.belag) });
  check('Rennen: Fahrt wird mit der Straße vom Start nachgerechnet', e.ticks === w.wirtZeit('schwer', st.belag) && u.rennen?.belag === st.belag && u.rennen?.zeit === true, { e, belag: st.belag });
}

// ---------- Kneipenkatze ----------
{
  const k = await import('./katze');
  const c = await fresh('Katzenfreund');
  const vor = c.korken;
  let zufrueh = '';
  const p = k.katzeNaechste(c)!;
  try { k.streicheln(c, p.token); } catch (e) { zufrueh = (e as Error).message; }
  check('Katze: streicheln, bevor sie da ist → geht nicht', /noch gar nicht/.test(zufrueh), zufrueh);
  let falsch = '';
  try { k.streicheln(c, 'quatsch'); } catch (e) { falsch = (e as Error).message; }
  check('Katze: falsches Zeichen → weg', /weg/.test(falsch), falsch);
  const r1 = k.streicheln(c, k.katzeJetzt(c));
  k.streicheln(c, k.katzeJetzt(c));
  const r3 = k.streicheln(c, k.katzeJetzt(c));
  check('Katze: drei Mal am Tag, beim dritten Mal mit Bonus', r1.n === 1 && r3.n === 3 && r3.bonus && c.korken > vor + k.KATZE_BONUS, { korken: c.korken - vor });
  check('Katze: danach heute keine Katze mehr', k.katzeNaechste(c) === null);
  let mehr = '';
  try { k.streicheln(c, k.katzeJetzt(c)); } catch (e) { mehr = (e as Error).message; }
  check('Katze: ein viertes Mal bringt nichts', /schläft/.test(mehr), mehr);
}

// ---------- Eigene Kneipe ----------
{
  const b = await import('./meinekneipe');
  const { BAR_PREIS, BAR_PROST_KORKEN, deko } = await import('../shared/meinekneipe');
  const wirt = await fresh('Zapfwirt7');
  const gast = await fresh('Tresengast7');
  const fremd = await fresh('Barfremdling');
  let arm = '';
  try { b.barEroeffnen(wirt, 'Zum Korken'); } catch (e) { arm = (e as Error).message; }
  check('Eigene Kneipe: ohne genug Korken keine Eröffnung', !!arm && !wirt.bar, arm);
  wirt.korken = BAR_PREIS + 1000;
  let kurz = '';
  try { b.barEroeffnen(wirt, 'X'); } catch (e) { kurz = (e as Error).message; }
  check('Eigene Kneipe: zu kurzer Name → Fehler', /Zeichen/.test(kurz), kurz);
  b.barEroeffnen(wirt, '  Zum   durstigen Korken ');
  check('Eigene Kneipe: eröffnet, Name aufgeräumt, Preis bezahlt', wirt.bar?.name === 'Zum durstigen Korken' && wirt.korken === 1000);
  b.dekoKaufen(wirt, 'dartscheibe');
  check('Eigene Kneipe: gekaufte Deko steht gleich auf Platz 1', wirt.bar!.plaetze[0] === 'dartscheibe' && wirt.korken === 1000 - deko('dartscheibe')!.preis);
  b.barAendern(wirt, { platz: 5, deko: 'dartscheibe', wand: 'hafen', musik: '20vN6VpKFfZzmeA0iDHCK3' });
  check('Eigene Kneipe: umstellen, Wandfarbe und Musik', wirt.bar!.plaetze[0] === null && wirt.bar!.plaetze[5] === 'dartscheibe' && wirt.bar!.wand === 'hafen' && wirt.bar!.musik === '20vN6VpKFfZzmeA0iDHCK3');
  let nicht = '';
  try { b.barAendern(wirt, { platz: 1, deko: 'flipper' }); } catch (e) { nicht = (e as Error).message; }
  check('Eigene Kneipe: nicht gekaufte Deko kann man nicht hinstellen', /noch nicht gekauft/.test(nicht), nicht);
  let tuer = '';
  try { b.barBesuch(fremd, wirt.id); } catch (e) { tuer = (e as Error).message; }
  check('Eigene Kneipe: nur Freunde dürfen rein', /Freunde/.test(tuer), tuer);
  acct.friendRequest(gast, wirt.name);
  acct.acceptFriend(wirt, gast.id);
  check('Eigene Kneipe: Freund sieht die Kneipe in der Liste', b.barListe(gast, () => false).freunde.some((f) => f.id === wirt.id));
  const vor = wirt.korken;
  const v = b.prost(gast, wirt.id, 0);
  check('Eigene Kneipe: Prost bringt dem Wirt Korken und steht im Gästebuch', wirt.korken === vor + BAR_PROST_KORKEN && v.prost[0].name === gast.name && v.prostHeute);
  let zweimal = '';
  try { b.prost(gast, wirt.id, 1); } catch (e) { zweimal = (e as Error).message; }
  check('Eigene Kneipe: nur einmal am Tag anstoßen', /heute schon/.test(zweimal), zweimal);
  let selbst = '';
  try { b.prost(wirt, wirt.id, 0); } catch (e) { selbst = (e as Error).message; }
  check('Eigene Kneipe: sich selbst zuprosten geht nicht', /selbst/.test(selbst), selbst);
}


// ---------- Wetter vom Betreiber ----------
{
  const wt = await import('./wetter');
  const now = Date.now();
  wt.setWetter('schnee', 3, now);
  check('Wetter: Betreiber stellt Schnee ein → gilt für alle', wt.wetterJetzt(now + 60_000).id === 'schnee' && wt.wetterJetzt(now).gemacht && !!wt.wetterWahl(now));
  const w = await import('./weltraum');
  const s1 = await fresh('Schneefahrer');
  check('Wetter: eingestellter Schnee macht den Parkplatz glatt', w.belagFuer(s1, now + 1000) === 'glatt');
  check('Wetter: nach Ablauf wieder automatisch', !wt.wetterJetzt(now + 3 * 3600_000 + 1000).gemacht && !wt.wetterWahl(now + 3 * 3600_000 + 1000));
  let err = '';
  try { wt.setWetter('hagel', 3); } catch (e) { err = (e as Error).message; }
  check('Wetter: unbekanntes Wetter → Fehler', /gibt es nicht/.test(err), err);
  wt.setWetter(null, 0);
  check('Wetter: zurück auf automatisch', !wt.wetterWahl());
}

resetTables();
process.exit(fail ? 1 : 0);
