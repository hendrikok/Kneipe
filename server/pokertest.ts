// Poker-Abend (Teil von npm test): Handbewertung, Side-Pots, Bedenkzeit und ganze Abende mit Zufallszügen bis zum Sieger.
import * as acct from './accounts';
import * as poker from './poker';
import { POKER, bestHand, eval5, handName, pokerSplit } from '../shared/poker';

let fail = 0;
const check = (name: string, ok: boolean, info?: unknown) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info !== undefined ? ' ' + JSON.stringify(info) : ''}`);
  if (!ok) fail++;
};
const err = (fn: () => unknown) => { try { fn(); return ''; } catch (e) { return (e as Error).message; } };
let nr = 0;
const pass = () => `pw-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
const fresh = async () => (await acct.register(`Poki${++nr}x`, pass())).account;
// Karte aus Text: '10h' = Zehn Herz; Farben s h d c (♠ ♥ ♦ ♣)
const C = (t: string) => { const r = t.slice(0, -1), s = 'shdc'.indexOf(t.slice(-1)); return s * 13 + ['2', '3', '4', '5', '6', '7', '8', '9', '10', 'B', 'D', 'K', 'A'].indexOf(r); };
const H = (s: string) => s.split(' ').map(C);

// ---------- Handbewertung ----------
{
  const name = (s: string) => handName(bestHand(H(s)).value);
  check('Poker: Hände erkannt', name('As Ks Ds Bs 10s 2h 3c') === 'Straight Flush' && name('9h 9s 9d 9c 2h 3c 4d') === 'Vierling' && name('9h 9s 9d 2c 2h 3c 4d') === 'Full House'
    && name('2h 5h 9h Bh Kh 3c 4d') === 'Flush' && name('Ah 2s 3d 4c 5h Kc Kd') === 'Straße' && name('7h 7s 7d 2c 5h Kc Dd') === 'Drilling'
    && name('7h 7s 2d 2c 5h Kc Dd') === 'Zwei Paare' && name('7h 7s 3d 2c 5h Kc Dd') === 'Ein Paar' && name('7h 9s 3d 2c 5h Kc Dd') === 'Höchste Karte');
  check('Poker: Rad (A-2-3-4-5) ist die kleinste Straße, Kicker zählen', eval5(H('Ah 2s 3d 4c 5h')) < eval5(H('2h 3s 4d 5c 6h'))
    && eval5(H('Ah As Kd 4c 3h')) > eval5(H('Ah As Dd 4c 3h')) && eval5(H('Kh Ks Kd 2c 2h')) > eval5(H('Dh Ds Dd Ac Ah')));
  check('Poker: beste 5 aus 7, Board spielt = Split', bestHand(H('2c 3d As Ks Ds Bs 10s')).value === bestHand(H('7c 8d As Ks Ds Bs 10s')).value);
  check('Poker: Preisgeld-Aufteilung', pokerSplit(2).join() === '100' && pokerSplit(5).join() === '70,30' && pokerSplit(8).join() === '60,30,10');
}

// ---------- Planen, anmelden, absagen ----------
poker.resetPoker();
const now0 = Date.now();
{
  const [a, b, c] = [await fresh(), await fresh(), await fresh()];
  check('Poker: nur gültige Abende', /Plätze/.test(err(() => poker.createPoker({ name: 'X', start: now0 + 60_000, max: 9, buyIn: 10 }, now0)))
    && /Buy-in/.test(err(() => poker.createPoker({ name: 'X', start: now0 + 60_000, max: 4, buyIn: 9999 }, now0)))
    && /Zukunft/.test(err(() => poker.createPoker({ name: 'X', start: now0 - 3600_000, max: 4 }, now0))));
  const p = poker.createPoker({ name: 'Testabend', start: now0 + 60_000, max: 2, buyIn: 50, bonus: 100 }, now0);
  poker.joinPoker(a, p.id);
  check('Poker: Buy-in wird abgebucht, Ticker zeigt den Abend', a.korken === 50 && poker.pokerTicker(a)?.me === true && poker.pokerTicker(a)?.state === 'geplant');
  poker.joinPoker(b, p.id);
  check('Poker: voll ist voll', /Plätze/.test(err(() => poker.joinPoker(c, p.id))));
  poker.leavePoker(b, p.id);
  check('Poker: abmelden vor dem Start gibt das Buy-in zurück', b.korken === 100 && p.players.length === 1);
  poker.pokerTick(now0 + 61_000);
  check('Poker: zu wenige Spieler zur Startzeit → abgesagt, Buy-in zurück', p.state === 'abgesagt' && a.korken === 100);
  const q = poker.createPoker({ name: 'Abgesagt', start: now0 + 60_000, max: 4, buyIn: 20 }, now0);
  poker.joinPoker(c, q.id);
  poker.cancelPoker(q.id);
  check('Poker: Betreiber sagt ab → Buy-in zurück', q.state === 'abgesagt' && c.korken === 100);
}

// ---------- Eine Hand Schritt für Schritt (Heads-up) ----------
poker.resetPoker();
{
  const [a, b] = [await fresh(), await fresh()];
  const p = poker.createPoker({ name: 'Heads-up', start: now0 + 60_000, max: 2, buyIn: 0 }, now0);
  poker.joinPoker(a, p.id); poker.joinPoker(b, p.id);
  poker.startPokerNow(p.id, now0);
  const raw = poker.pokerRaw(p.id);
  const h = raw.hand!;
  const sb = raw.seats[h.sb], bb = raw.seats[h.bb];
  const acc = (s: { id: string }) => (s.id === a.id ? a : b);
  check('Poker Heads-up: Dealer ist Small Blind und spricht vor dem Flop zuerst', h.sb === h.dealer && h.turn === h.sb && sb.bet === 10 && bb.bet === 20 && sb.cards.length === 2 && bb.cards.length === 2);
  const va = poker.pokerView(a, p.id, now0), vb = poker.pokerView(b, p.id, now0);
  const mine = (v: typeof va, id: string) => v.seats.find((s) => s.id === id)!;
  check('Poker: eigene Karten sichtbar, fremde verdeckt', mine(va, a.id).cards?.length === 2 && mine(va, b.id).cards === null && mine(vb, b.id).cards?.length === 2);
  check('Poker: nicht am Zug → abgelehnt; Schieben trotz offenem Betrag → abgelehnt', /nicht am Zug/.test(err(() => poker.pokerAct(acc(bb), p.id, 'call', 0, now0)))
    && /Schieben/.test(err(() => poker.pokerAct(acc(sb), p.id, 'check', 0, now0))) && /mindestens 40/.test(err(() => poker.pokerAct(acc(sb), p.id, 'raise', 30, now0))));
  poker.pokerAct(acc(sb), p.id, 'raise', 60, now0);
  check('Poker: Raise auf 60 – Big Blind ist dran, Mindest-Reraise 100', h.turn === h.bb && poker.pokerView(acc(bb), p.id, now0).you?.minRaiseTo === 100 && poker.pokerView(acc(bb), p.id, now0).you?.callAmount === 40);
  poker.pokerAct(acc(bb), p.id, 'call', 0, now0);
  check('Poker: nach dem Call kommt der Flop, Big Blind spricht zuerst', h.street === 'flop' && h.board.length === 3 && h.turn === h.bb && h.toCall === 0);
  poker.pokerAct(acc(bb), p.id, 'check', 0, now0);
  poker.pokerAct(acc(sb), p.id, 'check', 0, now0);
  check('Poker: Check-Check → Turn', h.street === 'turn' && h.board.length === 4);
  // Bedenkzeit: wer nicht reagiert, schiebt bzw. passt
  poker.pokerTick(h.deadline + 1);
  check('Poker: Bedenkzeit abgelaufen → automatisch geschoben', h.street === 'turn' && raw.seats[h.bb].last === 'Check' && h.turn === h.sb);
  poker.pokerAct(acc(sb), p.id, 'raise', 100, now0);
  poker.pokerTick(h.deadline + 1);
  check('Poker: Bedenkzeit bei offenem Betrag → passen, Topf an den anderen', !!h.result && h.result.winners[0].seat === h.sb && raw.seats[h.sb].chips === 1060 && raw.seats[h.bb].chips === 940, h.result);
  const t = h.nextAt;
  poker.pokerTick(t + 1);
  check('Poker: nächste Hand nach der Pause, Dealer wechselt', raw.hand!.no === 2 && raw.hand!.dealer !== h.dealer);
}

// ---------- Side-Pot ----------
poker.resetPoker();
{
  const [a, b, c] = [await fresh(), await fresh(), await fresh()];
  const p = poker.createPoker({ name: 'Sidepot', start: now0 + 60_000, max: 3, buyIn: 0 }, now0);
  for (const x of [a, b, c]) poker.joinPoker(x, p.id);
  poker.startPokerNow(p.id, now0);
  const raw = poker.pokerRaw(p.id);
  const h = raw.hand!;
  const byIdx = (i: number) => [a, b, c].find((x) => x.id === raw.seats[i].id)!;
  // Kurzer Stapel: ein Spieler hat nur 300; Karten so legen, dass der Kurze die beste Hand hat, dann der Zweite
  const short = h.turn; // erster am Zug (Dealer bei 3 Spielern)
  const order = [short, (short + 1) % 3, (short + 2) % 3];
  raw.seats[short].chips = 300;
  raw.seats[order[0]].cards = H('As Ah');
  raw.seats[order[1]].cards = H('Ks Kh');
  raw.seats[order[2]].cards = H('7c 2d');
  // Austeilen nimmt von hinten: Brennkarte, Flop (3), Brennkarte, Turn, Brennkarte, River.
  // Board 4♣ D♥ 9♠ · 8♦ · 3♣ – keine Straße, kein Flush möglich.
  const tail = H('3c 6d 8d 2h 9s Dh 4c 2s');
  const used = [...H('As Ah Ks Kh 7c 2d'), ...tail];
  h.deck = [...Array.from({ length: 52 }, (_, i) => i).filter((x) => !used.includes(x)), ...tail];
  poker.pokerAct(byIdx(order[0]), p.id, 'allin', 0, now0);
  poker.pokerAct(byIdx(order[1]), p.id, 'raise', 800, now0);
  poker.pokerAct(byIdx(order[2]), p.id, 'call', 0, now0);
  // Flop: beide übrigen schieben bis zum Ende
  let guard = 0;
  while (!h.result && guard++ < 20) poker.pokerAct(byIdx(h.turn), p.id, 'check', 0, now0);
  const s = raw.seats;
  check('Poker Side-Pot: Kurzer gewinnt nur den Haupttopf (3 × 300), Zweitbester den Nebentopf (2 × 500)',
    !!h.result && s[order[0]].chips === 900 && s[order[1]].chips === 1000 - 800 + 1000 && s[order[2]].chips === 1000 - 800, { chips: s.map((x) => x.chips), board: h.board, res: h.result });
}

// ---------- Ganze Abende mit Zufallszügen ----------
for (const n of [2, 3, 4, 6, 8, 8]) {
  poker.resetPoker();
  const players = await Promise.all(Array.from({ length: n }, fresh));
  const startK = new Map(players.map((x) => [x.id, x.korken]));
  const p = poker.createPoker({ name: `Zufall ${n}`, start: now0 + 60_000, max: n, buyIn: 20, bonus: 100 }, now0);
  for (const x of players) poker.joinPoker(x, p.id);
  poker.pokerTick(now0 + 60_000);
  const raw = poker.pokerRaw(p.id);
  let now = now0 + 60_000, steps = 0, bad = '';
  const total = () => raw.seats.reduce((s, x) => s + x.chips + (raw.hand?.result ? 0 : x.total), 0);
  while (raw.state === 'laeuft' && steps < 20_000) {
    steps++;
    const h = raw.hand!;
    if (h.result) { now = h.nextAt + 1; poker.pokerTick(now); continue; }
    if (total() !== n * POKER.chips) { bad = `Chips ${total()} statt ${n * POKER.chips} in Hand ${h.no}`; break; }
    const seat = raw.seats[h.turn];
    const acc = players.find((x) => x.id === seat.id)!;
    const v = poker.pokerView(acc, p.id, now).you!;
    const r = Math.random();
    // Ab und zu verstreicht die Bedenkzeit; sonst zufällig passen, mitgehen, erhöhen, all-in
    try {
      if (r < 0.05) { now = h.deadline + 1; poker.pokerTick(now); }
      else if (r < 0.2 && !v.canCheck) poker.pokerAct(acc, p.id, 'fold', 0, now);
      else if (r < 0.7) poker.pokerAct(acc, p.id, v.canCheck ? 'check' : 'call', 0, now);
      else if (r < 0.985 && v.maxRaiseTo > v.minRaiseTo) poker.pokerAct(acc, p.id, 'raise', v.minRaiseTo + Math.floor(Math.random() * (v.maxRaiseTo - v.minRaiseTo) / 12), now);
      else poker.pokerAct(acc, p.id, 'allin', 0, now);
    } catch (e) { bad = `Zug abgelehnt: ${(e as Error).message}`; break; }
    now += 4000;
  }
  const pot = 20 * n + 100;
  const paid = raw.result.reduce((s, x) => s + x.prize, 0);
  const places = raw.result.map((x) => x.place).sort((x, y) => x - y).join();
  check(`Poker ${n} Spieler: Abend läuft bis zum Sieger, Chips bleiben erhalten`, raw.state === 'fertig' && !bad && raw.seats.filter((s) => !s.out).length === 1, { bad, steps, hands: raw.handNo });
  check(`Poker ${n} Spieler: Plätze 1–${n} vergeben, Topf ${pot} ganz ausgezahlt`, places === Array.from({ length: n }, (_, i) => i + 1).join() && paid === pot
    && players.every((x) => x.korken === startK.get(x.id)! - 20 + (raw.result.find((r) => r.id === x.id)?.prize ?? 0)), raw.result);
}
check('Poker: Blinds steigen mit der Zeit', POKER.blinds.every((b, i) => i === 0 || b[1] > POKER.blinds[i - 1][1]));

process.exit(fail ? 1 : 0);
