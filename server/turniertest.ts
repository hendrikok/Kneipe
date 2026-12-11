// Turnier-Simulation (Teil von npm test): Für jedes Turnierspiel läuft ein komplettes Turnier mit 4 Spielern –
// Anmelden mit Startgeld, Losen, alle Spiele wirklich gespielt (Spieltische: Automatik-Züge, Leberschuss: Ersatz-Bots),
// Sieger kommen weiter, Preise werden ausgezahlt.
import * as acct from './accounts';
import { Room, STANDIN_MS } from './game';
import { cleanSettings } from '../shared/types';
import { setSchedule, setTableEmit, tableByCode } from './spieltische';
import * as turnier from './turnier';
import { TURNIER_GAMES, TURNIER_GAME_NAME, type TurnierGame } from '../shared/events';
import * as happy from './happyhour';

let fail = 0;
const check = (name: string, ok: boolean, info?: unknown) => {
  console.log(`${ok ? 'OK  ' : 'FAIL'} ${name}${info !== undefined ? ' ' + JSON.stringify(info) : ''}`);
  if (!ok) fail++;
};
let nr = 0;
const pass = () => `pw-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
const fresh = async () => (await acct.register(`Turni${++nr}x`, pass())).account;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// Spieltische: Zeitgeber sammeln und selbst abarbeiten (so laufen auch die automatischen Züge)
const jobs: (() => void)[] = [];
setSchedule((fn) => { jobs.push(fn); return { cancel() { const i = jobs.indexOf(fn); if (i >= 0) jobs.splice(i, 1); } }; });
setTableEmit(() => {});
happy.setHappyOverride(false);
turnier.setTurnierNotify({ emitTo: () => {}, changed: () => {} });

// Leberschuss-Turnierräume wie im Server, nur mit schnellen Bots
const rooms = new Map<string, Room>();
let roomNr = 0;
const roomMatch = (r: Room) => ({
  code: r.code,
  present: () => r.players.filter((p) => p.seat && !p.bot && !p.twinOf && p.connected && p.accountId).map((p) => p.accountId!),
  walkover: () => { r.walkover(); r.dispose(); rooms.delete(r.code); },
});
turnier.setLeberschussTourney({
  make: (name, ids, done, started) => {
    const r = new Room(`T${++roomNr}`, () => {}, { fastBots: true });
    r.settings = cleanSettings({ mode: '1v1', public: false });
    r.tourney = { name, allowed: ids, done, started };
    rooms.set(r.code, r);
    return roomMatch(r);
  },
  get: (code) => { const r = rooms.get(code); return r?.tourney ? roomMatch(r) : null; },
});

/** Ein Leberschuss-Turnierspiel: beide kommen, gehen offline, Ersatz-Bots spielen es bis zum Ende. */
async function playRoom(code: string) {
  const r = rooms.get(code)!;
  const [a, b] = r.tourney!.allowed;
  const pa = r.join(acct.byId(a)!.name, undefined, 'sa', a);
  const pb = r.join(acct.byId(b)!.name, undefined, 'sb', b);
  const seatsOk = pa.seat === 'rot1' && pb.seat === 'blau1';
  await sleep(2700); // Start nach kurzer Ansage
  const started = r.phase !== 'lobby';
  r.disconnect(pa, 'sa');
  r.disconnect(pb, 'sb');
  r.tick(Date.now() + STANDIN_MS + 1000);
  const t0 = Date.now();
  while (r.phase !== 'gameOver' && Date.now() - t0 < 90_000) await sleep(20);
  return { seatsOk, started, over: r.phase === 'gameOver' };
}

/** Ein Spieltisch-Turnierspiel: beide setzen sich, dann Automatik-Züge, bis einer gewonnen hat. */
function playTable(code: string) {
  const t = tableByCode(code)!;
  const [a, b] = t.tourney!.allowed;
  t.add(acct.byId(a)!);
  t.add(acct.byId(b)!);
  const started = t.phase === 'play';
  let steps = 0;
  while (t.phase === 'play' && steps < 20_000) {
    const job = jobs.shift();
    if (!job) break;
    job();
    steps++;
  }
  return { started, over: t.phase === 'over', steps };
}

async function simulate(game: TurnierGame) {
  const name = TURNIER_GAME_NAME[game];
  const players = await Promise.all([1, 2, 3, 4].map(() => fresh()));
  const before = new Map(players.map((p) => [p.id, p.korken]));
  const t = turnier.createTurnier({ name: `Test ${game}`, game, start: Date.now() + 60_000, max: 4, fee: 10, bonus: 100, split: '60-30-10' });
  for (const p of players) turnier.joinTurnier(p, t.id);
  check(`${name}: 4 angemeldet, Startgeld bezahlt`, t.players.length === 4 && players.every((p) => p.korken === before.get(p.id)! - 10));
  turnier.startTurnierNow(t.id);
  if (game === TURNIER_GAMES[0]) {
    const { nimmDroge } = await import('./hinterzimmer');
    players[0].korken += 5000;
    let e = '';
    try { nimmDroge(players[0], 'gras'); } catch (x) { e = (x as Error).message; }
    check('Turnier: wer im laufenden Turnier spielt, kriegt keine Drogen', /Turnier/.test(e) && !players[0].rausch?.gras, e);
    players[0].korken -= 5000;
  }
  check(`${name}: gelost – 2 Halbfinals bereit`, t.state === 'laeuft' && t.rounds.length === 2 && t.rounds[0].every((m) => m.state === 'bereit' && m.code));
  const played: string[] = [];
  for (let round = 0; round < 2; round++) {
    for (const m of t.rounds[round]) {
      if (m.state !== 'bereit' || !m.code) { check(`${name}: ${turnier.roundName(t, round)} ${m.i + 1} bereit`, false, m); continue; }
      const res = game === 'leberschuss' ? await playRoom(m.code) : playTable(m.code);
      played.push(`${turnier.roundName(t, round)}: ${m.a?.name} – ${m.b?.name} → ${m.winner ? acct.byId(m.winner)?.name : '?'}`);
      check(`${name}: ${turnier.roundName(t, round)}${t.rounds[round].length > 1 ? ` ${m.i + 1}` : ''} gespielt und entschieden`,
        res.started && res.over && (m.state as string) === 'fertig' && !!m.winner && !m.note && (m.winner === m.a?.id || m.winner === m.b?.id), { ...res, note: m.note });
    }
  }
  const final = t.rounds[1][0];
  const pot = 4 * 10 + 100;
  const paid = t.result.reduce((s, x) => s + x.prize, 0);
  check(`${name}: Turnier fertig, Sieger = Finalsieger`, t.state === 'fertig' && t.result[0]?.id === final.winner, played);
  check(`${name}: Preise 60/30/10 (Halbfinal-Verlierer teilen), Topf ${pot} ganz ausgezahlt`,
    paid === pot && t.result.length === 4 && t.result[0].prize === 84 && t.result[1].prize === 42 && t.result.filter((x) => x.place === 3).every((x) => x.prize === 7), t.result);
  const winner = acct.byId(final.winner!)!;
  check(`${name}: Sieger hat die Korken bekommen`, winner.korken >= before.get(winner.id)! - 10 + 84);
}

for (const g of TURNIER_GAMES) await simulate(g);
check('Alle Turnierspiele simuliert (Leberschuss, Billard, Dart, Mäxchen)', TURNIER_GAMES.length === 4 && TURNIER_GAMES.includes('leberschuss'));
for (const r of rooms.values()) r.dispose();
process.exit(fail ? 1 : 0);
