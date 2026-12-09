// Test-Bots für Leberschuss (in der Kneipe).
//   npm run bots              → 4 Bots spielen ein ganzes Spiel gegeneinander (Selbsttest)
//   npm run bots -- ABCD      → 3 Bots treten Raum ABCD bei und spielen mit dir
//   npm run bots -- ABCD 2    → 2 Bots treten bei
import { randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { io, Socket } from 'socket.io-client';
import { DATA_DIR } from './datadir';
import { ZONES, validCornerPos } from '../shared/geometry';
import { DECEL, GameState, SEATS, Seat, otherTeam, seatTeam } from '../shared/types';

const URL = process.env.SERVER_URL || 'http://localhost:3001';
const [codeArg, countArg] = process.argv.slice(2);
const selfTest = !codeArg;
const count = selfTest ? 4 : Math.max(1, Math.min(3, Number(countArg) || 3));
const NAMES = ['Bot Bernd', 'Bot Biene', 'Bot Bruno', 'Bot Berta'];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const rand = (a: number, b: number) => a + Math.random() * (b - a);

class Bot {
  socket: Socket;
  id = '';
  state: GameState | null = null;
  busy = false;
  lastAction = '';
  code = '';
  token = '';
  constructor(public name: string) {
    this.socket = io(URL, { transports: ['websocket'] });
    this.socket.on('state', (s: GameState) => {
      this.state = s;
      this.react();
    });
    this.socket.on('disconnect', (reason) => console.log(`[${this.name}] Verbindung weg: ${reason}`));
    // Nach einem Verbindungsabbruch automatisch wieder in den Raum
    this.socket.io.on('reconnect', async () => {
      if (!this.code) return;
      await this.signIn();
      const res = await this.call('joinRoom', { code: this.code, token: this.token });
      console.log(`[${this.name}] wieder verbunden: ${res.ok ? 'ok' : res.error}`);
    });
  }
  /** Test-Bots brauchen ein Konto: anmelden, sonst neu anlegen (Passwort liegt lokal neben den Konten). */
  async signIn() {
    const dir = DATA_DIR;
    const file = path.join(dir, 'bots.secret');
    if (!fs.existsSync(file)) { fs.mkdirSync(dir, { recursive: true }); fs.writeFileSync(file, randomBytes(18).toString('base64url'), { mode: 0o600 }); }
    const password = fs.readFileSync(file, 'utf8').trim();
    const post = (u: string) => fetch(URL + u, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: this.name, password }) }).then((r) => r.json());
    let r = await post('/api/login');
    if (!r.token) r = await post('/api/register');
    if (!r.token) throw new Error(`[${this.name}] Anmelden ging nicht: ${r.error}`);
    await this.call('auth', { token: r.token });
  }
  async join(code: string) {
    const res = await this.call('joinRoom', { code });
    if (res.ok) { this.code = res.code; this.token = res.token; this.id = res.playerId; }
    return res;
  }
  call(ev: string, data: object = {}): Promise<any> {
    return new Promise((r) => this.socket.emit(ev, data, r));
  }
  get seat(): Seat | null {
    return this.state?.players.find((p) => p.id === this.id)?.seat ?? null;
  }
  private async react() {
    const s = this.state;
    const seat = this.seat;
    if (!s || !seat || this.busy) return;
    const team = seatTeam(seat);
    // Jede Situation nur einmal behandeln
    const key = `${s.phase}-${s.round}-${s.turn?.seat}-${s.turn?.corkId}-${s.turn?.bonus}-${s.owed[team]}-${s.log.length}`;
    if (key === this.lastAction) return;

    if (s.phase === 'handHide' && s.hand?.hiderSeat === seat && !s.hand.hidden) {
      this.lastAction = key;
      await this.act(600, () => this.call('hide', { hand: Math.random() < 0.5 ? 'links' : 'rechts' }));
    } else if (s.phase === 'handGuess' && s.hand?.guessingTeam === team && SEATS.find((x) => seatTeam(x) === team && s.players.some((p) => p.seat === x)) === seat) {
      this.lastAction = key;
      await this.act(800, () => this.call('guess', { hand: Math.random() < 0.5 ? 'links' : 'rechts' }));
    } else if (s.phase === 'chooseStarter' && s.starterChooserTeam === team && SEATS.find((x) => seatTeam(x) === team) === seat) {
      this.lastAction = key;
      await this.act(800, () => this.call('chooseStarter', { seat }));
    } else if (s.phase === 'shooting' && s.turn?.seat === seat) {
      this.lastAction = key;
      await this.act(selfTest ? 150 : 1400, () => this.shoot(s, seat));
    } else if (s.phase === 'drinking' && s.owed[team] > 0 && s.beer[seat] > 0) {
      this.lastAction = key;
      await this.act(selfTest ? 60 : 1500, async () => {
        const choked = Math.random() < 0.15;
        await this.call('sip', { amount: rand(0.08, 0.28), choked });
      });
    }
  }
  private async act(delay: number, fn: () => Promise<unknown>) {
    this.busy = true;
    await sleep(delay);
    try { await fn(); } finally { this.busy = false; }
    this.react();
  }
  private async shoot(s: GameState, seat: Seat) {
    const cork = s.corks.find((k) => k.id === s.turn!.corkId)!;
    let { x, y } = cork;
    // etwas auf der Ecke verschieben, wenn erlaubt
    if (s.turn!.canMove) {
      const nx = x + rand(-8, 8), ny = y + rand(-8, 8);
      if (validCornerPos(seat, { x: nx, y: ny }, s.corks, cork.id)) { x = nx; y = ny; }
    }
    const zones = ZONES[otherTeam(seatTeam(seat))];
    const z = zones[Math.random() < 0.55 ? 0 : Math.random() < 0.6 ? 1 : 2];
    const tx = z.poly.reduce((a, p) => a + p.x, 0) / z.poly.length + rand(-15, 15);
    const ty = z.poly.reduce((a, p) => a + p.y, 0) / z.poly.length + rand(-40, 40);
    const dx = tx - x, dy = ty - y;
    const d = Math.hypot(dx, dy);
    const ang = Math.atan2(dy, dx) + rand(-0.03, 0.03);
    const v = Math.sqrt(2 * DECEL * d) * rand(0.94, 1.06);
    const res = await this.call('shoot', { x, y, vx: Math.cos(ang) * v, vy: Math.sin(ang) * v });
    if (!res.ok) console.log(`[${this.name}] Schuss abgelehnt: ${res.error}`);
  }
}

async function main() {
  const bots = NAMES.slice(0, count).map((n) => new Bot(n));
  await Promise.all(bots.map((b) => new Promise((r) => b.socket.on('connect', () => r(null)))));
  for (const b of bots) await b.signIn();
  let code = codeArg?.toUpperCase();
  if (selfTest) {
    const res = await bots[0].call('createRoom', {});
    code = res.code;
    Object.assign(bots[0], { id: res.playerId, code: res.code, token: res.token });
  }
  for (const b of bots) {
    if (b.id) continue;
    const res = await b.join(code!);
    if (!res.ok) { console.error(`Beitritt fehlgeschlagen: ${res.error}`); process.exit(1); }
  }
  // Freie Plätze nehmen
  for (const b of bots) {
    await sleep(100);
    const s = b.state!;
    const free = SEATS.filter((x) => !s.players.some((p) => p.seat === x));
    if (!free.length) break;
    await b.call('takeSeat', { seat: free[0] });
  }
  console.log(`${count} Bot(s) im Raum ${code}.`);

  if (!selfTest) {
    console.log('Die Bots spielen mit, bis du Strg+C drückst.');
    return;
  }

  const host = bots[0];
  const start = await host.call('start');
  if (!start.ok) { console.error(start.error); process.exit(1); }
  const t0 = Date.now();
  while (host.state?.phase !== 'gameOver') {
    if (Date.now() - t0 > 240_000) { console.error('FAIL: Spiel nicht in 4 Minuten fertig.'); dump(host.state); process.exit(1); }
    await sleep(200);
  }
  dump(host.state);
  const s = host.state!;
  const ok = !!s.winner && SEATS.filter((x) => seatTeam(x) === s.winner).every((x) => s.beer[x] === 0);
  console.log(ok ? `OK: Team ${s.winner} gewinnt nach ${s.round} Runden.` : 'FAIL: Gewinner unplausibel.');
  process.exit(ok ? 0 : 1);
}

function dump(s: GameState | null) {
  if (!s) return;
  console.log(s.log.join('\n'));
  console.log('Biere:', JSON.stringify(s.beer), 'Straf:', JSON.stringify(s.penalty));
}

main();
