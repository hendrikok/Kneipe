// Übungsmodi: Schnippen alleine (läuft komplett im Browser) und Trinkspiele üben.
import { CORNER, Pt, corkGift, corkPoints, defaultCorkPos, validCornerPos } from '../shared/geometry';
import { rollFlip, simulate } from '../shared/physics';
import {
  CHOKE_SIP, CORNER_R, Cork, DRINK_DIFFICULTIES, DrinkDifficulty, LEVEL_LABEL, MINIGAMES, MINIGAME_TITLE, MiniGameId, SEATS, Seat,
  seatTeam,
} from '../shared/types';
import { Animator } from './anim';
import type { Brew } from '../shared/looks';
import { currentAccount } from './auth';
import { ShotInput } from './input';
import { zielhilfe } from './rausch';
import { DrinkPanel } from './minigames';
import { Aim, View, draw, dropLayers } from './render';
import { keepScroll, segmented, toast, wireControls } from './ui';

const SHORT: Record<Seat, string> = { rot1: 'Rot 1', rot2: 'Rot 2', blau1: 'Blau 1', blau2: 'Blau 2' };
const PRACTICE_KEY = 'kneipe-leberschuss-practice';
const DRINKS_KEY = 'kneipe-leberschuss-drinks';

function load<T extends object>(key: string): Partial<T> {
  try { return JSON.parse(localStorage.getItem(key) || '{}'); } catch { return {}; }
}

/** Freien Platz auf der Ecke suchen, möglichst nah an der Startposition. */
function freeSpot(seat: Seat, corks: Cork[], id: string): Pt | null {
  const c = CORNER[seat];
  const sx = c.x === 0 ? 1 : -1, sy = c.y === 0 ? 1 : -1;
  const def = defaultCorkPos(seat);
  let best: Pt | null = null, bd = Infinity;
  for (let u = 8; u < CORNER_R; u += 5) {
    for (let v = 8; v < CORNER_R; v += 5) {
      const p = { x: c.x + sx * u, y: c.y + sy * v };
      if (!validCornerPos(seat, p, corks, id)) continue;
      const d = Math.hypot(p.x - def.x, p.y - def.y);
      if (d < bd) { bd = d; best = p; }
    }
  }
  return best;
}

// ---------------------------------------------------------------- Schnippen üben
export class PracticeScreen {
  private root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private tools: HTMLElement;
  private stats: HTMLElement;
  private hint: HTMLElement;
  private view: View | null = null;
  private dpr = 1;
  private seat: Seat;
  private keep: boolean;
  private corks: Cork[] = [];
  private activeId: string | null = null;
  private n = 0;
  private anim = new Animator();
  private input: ShotInput;
  private afterShot: (() => void) | null = null;
  private st = { shots: 0, points: 0, best: 0, knaller: 0, last: '' };
  private raf = 0;
  private onResize = () => this.resize();
  /** Eigene Designs (aus dem Profil). */
  private look: { cork: Brew; bottle: Brew } = { cork: currentAccount()?.cork ?? 'pils', bottle: currentAccount()?.bottle ?? 'pils' };

  constructor(app: HTMLElement, private exit: () => void) {
    const saved = load<{ seat: Seat; keep: boolean }>(PRACTICE_KEY);
    this.seat = saved.seat && SEATS.includes(saved.seat) ? saved.seat : 'rot1';
    this.keep = !!saved.keep;
    app.innerHTML = `<div id="game" class="practice"><canvas></canvas>
      <div class="hud top ptop"><div class="ptools"></div><div class="pstats"></div></div>
      <div class="hud bottom"><div class="log"></div><div class="hint"></div></div></div>`;
    this.root = app.querySelector('#game')!;
    this.canvas = this.root.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.tools = this.root.querySelector('.ptools')!;
    this.stats = this.root.querySelector('.pstats')!;
    this.hint = this.root.querySelector('.hint')!;
    this.root.querySelector('.log')!.innerHTML = '<div>Ziel: das Feld vor dem anderen Tor. Die 3 liegt direkt vor dem Leberknaller.</div>';
    this.anim.onIdle = () => {
      const f = this.afterShot;
      this.afterShot = null;
      f?.();
    };
    this.input = new ShotInput(this.canvas, () => this.view, {
      cork: () => (this.anim.busy ? null : this.active()),
      canMove: () => true,
      seat: () => this.seat,
      corks: () => this.corks,
      shoot: (x, y, vx, vy) => this.shoot(x, y, vx, vy),
      hint: (t) => (this.hint.textContent = t),
    });
    window.addEventListener('resize', this.onResize);
    this.resize();
    this.spawn();
    this.renderHud();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    this.input.destroy();
    dropLayers();
  }

  private save() {
    localStorage.setItem(PRACTICE_KEY, JSON.stringify({ seat: this.seat, keep: this.keep }));
  }

  private active(): Cork | null {
    return this.corks.find((k) => k.id === this.activeId) ?? null;
  }

  private resize() {
    this.dpr = window.devicePixelRatio || 1;
    const w = this.root.clientWidth, h = this.root.clientHeight;
    this.canvas.width = w * this.dpr;
    this.canvas.height = h * this.dpr;
    const portrait = h > w * 1.05;
    this.view = new View(w, h, seatTeam(this.seat), { top: portrait ? 128 : 92, bottom: portrait ? 64 : 48 });
  }

  private spawn() {
    if (!this.keep) this.corks = [];
    this.corks = this.corks.filter((k) => k.onTable && k.shot);
    const id = `p${++this.n}`;
    let pos: Pt | null = defaultCorkPos(this.seat);
    if (!validCornerPos(this.seat, pos, this.corks, id)) pos = freeSpot(this.seat, this.corks, id);
    if (!pos) {
      // Ecke ist zugeparkt: Feld leeren
      this.corks = [];
      pos = defaultCorkPos(this.seat);
      toast('Ecke voll – Feld geleert', 'info');
    }
    const team = seatTeam(this.seat);
    this.corks.push({ id, x: pos.x, y: pos.y, owner: this.seat, team, shooter: this.seat, shot: false, touched: false, onTable: true });
    this.activeId = id;
    this.input.reset();
  }

  private shoot(x: number, y: number, vx: number, vy: number) {
    const k = this.active();
    if (!k || this.anim.busy) return;
    k.x = x;
    k.y = y;
    // Flip-Korken wie im Spiel: 1/25, bei 100 % immer
    const fl = rollFlip(vx, vy);
    if (fl) { vx = fl.vx; vy = fl.vy; toast('🙃 Geflippt – der Korken ist umgeklappt!'); }
    const sim = simulate(this.corks, k.id, vx, vy, { flip: fl?.flip });
    this.anim.push({ ids: sim.ids, frames: sim.frames, shooter: this.seat, events: sim.events, flip: fl ? { id: k.id, frames: Math.ceil(fl.flip.tumble * 60) } : undefined });
    for (const c of this.corks) {
      const f = sim.final[c.id];
      if (f) { c.x = f.x; c.y = f.y; c.onTable = f.onTable; }
    }
    k.shot = true;
    this.activeId = null;
    this.input.reset();
    const goal = sim.goals.find((g) => g.id === k.id);
    const off = sim.offTable.includes(k.id);
    this.afterShot = () => {
      const pts = k.onTable ? corkPoints(k) : 0;
      this.st.shots++;
      this.st.points += pts;
      this.st.best = Math.max(this.st.best, pts);
      if (goal) {
        this.st.knaller++;
        const own = goal.team === seatTeam(this.seat);
        toast(own ? '💥 Eigener Leberknaller!' : '💥 LEBERKNALLER!');
        this.st.last = own ? 'Eigener Leberknaller – das gäbe Strafschlücke für dein Team.' : 'Leberknaller – das gäbe Strafschlücke für das andere Team.';
      } else if (off) {
        toast('Vom Tisch!', 'info');
        this.st.last = 'Vom Tisch geflogen.';
      } else if (k.onTable && corkGift(k)) {
        const g = corkGift(k);
        toast(`🎁 Eigenes Feld – ${g} für die Gegner`, 'info');
        this.st.last = `Im eigenen Feld gelandet: ${g} ${g === 1 ? 'Punkt' : 'Punkte'} für die Gegner.`;
      } else {
        toast(pts ? `${pts} ${pts === 1 ? 'Punkt' : 'Punkte'}!` : 'Kein Feld', pts ? 'big' : 'info');
        this.st.last = pts ? `Letzter Schuss: ${pts} ${pts === 1 ? 'Punkt' : 'Punkte'}.` : 'Letzter Schuss: kein Feld.';
      }
      this.spawn();
      this.renderHud();
    };
  }

  private renderHud() {
    const seatSeg = segmented('seat', SEATS.map((s) => ({ value: s, label: SHORT[s] })), this.seat);
    this.tools.innerHTML = `<button class="btn small" type="button" data-act="exit">← Menü</button>${seatSeg}
      <button class="btn small ${this.keep ? 'on' : ''}" type="button" data-act="keep">${this.keep ? '☑' : '☐'} Korken liegen lassen</button>
      <button class="btn small" type="button" data-act="clear">Feld leeren</button>`;
    wireControls(this.tools, (_name, val) => this.setSeat(val as Seat), () => {});
    this.tools.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => {
      b.onclick = () => {
        const act = b.dataset.act;
        if (act === 'exit') this.exit();
        if (act === 'keep') { this.keep = !this.keep; this.save(); this.renderHud(); }
        if (act === 'clear' && !this.anim.busy) { this.corks = []; this.spawn(); this.renderHud(); }
      };
    });
    const avg = this.st.shots ? (this.st.points / this.st.shots).toFixed(1).replace('.', ',') : '–';
    this.stats.innerHTML = `<span>Schüsse <b>${this.st.shots}</b></span><span>Punkte <b>${this.st.points}</b></span><span>Ø <b>${avg}</b></span><span>Bester <b>${this.st.best || '–'}</b></span><span>💥 <b>${this.st.knaller}</b></span>`;
    this.hint.textContent = this.st.last || 'Korken auf der Ecke verschieben, dann ziehen & loslassen.';
  }

  private setSeat(seat: Seat) {
    if (this.anim.busy || seat === this.seat) return;
    this.corks = this.corks.filter((k) => k.id !== this.activeId);
    this.seat = seat;
    this.save();
    this.resize();
    this.spawn();
    this.renderHud();
  }

  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    if (!this.view) return;
    const a = this.anim.apply(now, this.corks);
    let corks = a.corks;
    const k = a.active ? null : this.active();
    const aims: Aim[] = [];
    if (k) {
      const lp = this.input.localCork;
      if (lp) corks = corks.map((c) => (c.id === k.id ? { ...c, x: lp.x, y: lp.y } : c));
      if (this.input.aim) aims.push({ from: lp ?? k, vx: this.input.aim.vx, vy: this.input.aim.vy, help: zielhilfe(corks, k.id, this.input.aim.vx, this.input.aim.vy) });
    }
    draw(this.ctx, this.view, this.dpr, {
      corks, hidden: a.hidden, turn: k ? { seat: this.seat, corkId: k.id } : null, names: { [this.seat]: 'Du' }, aims, time: now / 1000,
      looks: Object.fromEntries(SEATS.map((s) => [s, this.look])), flips: a.flips, flipWarn: true,
    });
  };
}

// ---------------------------------------------------------------- Trinkspiele üben
export class DrinkPractice {
  private panel: DrinkPanel | null = null;
  private game: MiniGameId;
  private diff: DrinkDifficulty;
  private beer = 1;
  private glassSips = 0;
  private st = { sips: 0, fails: 0, best: 0, glasses: 0 };
  private refill = 0;

  constructor(private app: HTMLElement, private exit: () => void) {
    const saved = load<{ game: MiniGameId; diff: DrinkDifficulty }>(DRINKS_KEY);
    this.game = saved.game && MINIGAMES.includes(saved.game) ? saved.game : 'exmeter';
    this.diff = saved.diff && DRINK_DIFFICULTIES.includes(saved.diff) ? saved.diff : 'mittel';
    this.render();
  }

  destroy() {
    this.panel?.destroy();
    this.panel = null;
    clearTimeout(this.refill);
  }

  private render() {
    this.panel?.destroy();
    keepScroll(this.app, 'drinkpractice');
    this.app.innerHTML = `<div class="screen"><div class="card stack drinkcard">
      <h2>🍺 Trinkspiele üben</h2>
      <div><label class="field">Minispiel</label>${segmented('game', MINIGAMES.map((g) => ({ value: g, label: MINIGAME_TITLE[g] })), this.game)}</div>
      <div><label class="field">Schwierigkeit</label>${segmented('diff', DRINK_DIFFICULTIES.map((d) => ({ value: d, label: LEVEL_LABEL[d] })), this.diff)}</div>
      <div id="mgbox"></div>
      <p class="muted center pstats-line"></p>
      <button class="btn ghost" id="back" type="button">← Zurück zum Menü</button>
    </div></div>`;
    wireControls(this.app, (name, val) => {
      if (name === 'game') this.game = val as MiniGameId;
      if (name === 'diff') this.diff = val as DrinkDifficulty;
      localStorage.setItem(DRINKS_KEY, JSON.stringify({ game: this.game, diff: this.diff }));
      this.render();
    }, () => {});
    this.app.querySelector<HTMLButtonElement>('#back')!.onclick = () => this.exit();
    this.panel = new DrinkPanel(this.app.querySelector('#mgbox')!, {
      game: this.game,
      difficulty: this.diff,
      beer: this.beer,
      onSip: (amount, choked) => this.sip(amount, choked),
    });
    this.renderStats();
  }

  private sip(amount: number, choked: boolean) {
    const drunk = choked ? Math.min(this.beer, CHOKE_SIP) : Math.min(this.beer, amount);
    this.beer = Math.max(0, this.beer - drunk);
    if (this.beer < 0.004) this.beer = 0;
    this.glassSips++;
    this.st.sips++;
    if (choked) this.st.fails++;
    this.st.best = Math.max(this.st.best, drunk);
    if (this.panel) this.panel.beer = this.beer;
    if (this.beer <= 0) {
      this.st.glasses++;
      toast(`🍺 Ex nach ${this.glassSips} Schlücken!`);
      this.refill = window.setTimeout(() => {
        this.beer = 1;
        this.glassSips = 0;
        if (this.panel) this.panel.beer = 1;
        toast('Nachgeschenkt!', 'info');
        this.renderStats();
      }, 1500);
    }
    this.renderStats();
  }

  private renderStats() {
    const el = this.app.querySelector('.pstats-line');
    if (!el) return;
    el.textContent = `Schlücke: ${this.st.sips} · Größter: ${Math.round(this.st.best * 100)} % · Daneben: ${this.st.fails} · Gläser leer: ${this.st.glasses}`;
  }
}
