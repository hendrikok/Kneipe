// Spielansicht: Spielfeld, Team-Leisten, Ansagen und Overlays (Hand raten, Starter, Omern, Trinken, Spielende).
import { inCornerZone } from '../shared/geometry';
import { CHAOS_INFO, Cork, GameState, H, Hand, MATE, SeatStats, MINIGAME_TITLE, REACTIONS, ReactMsg, SEATS, SEAT_LABEL, Seat, TEAMS, Team, W, otherTeam, promilleValue, promilleWobble, seatTeam, sipShare, MiniGameId, sipForecast, bottleLabel } from '../shared/types';
import { RealDrinkPanel, clearProofs, showProof, syncVotes } from './realdrink';
import { Animator } from './anim';
import { Callouts, setVoice, voiceOn, voiceSupported } from './callouts';
import { GameChat } from './chat';
import { setSound, sfx, soundOn } from './sound';
import { CORNER } from '../shared/geometry';
import type { Brew } from '../shared/looks';
import { musicLabel, onMusicChange, toggleMusic } from './music';
import { ShotInput } from './input';
import { DrinkPanel, FAIL_SHORT } from './minigames';
import { AimMsg, call, listen, me, mySeat, mySeats, net, request, socket } from './net';
import { Aim, COLORS, View, draw, dropLayers } from './render';
import { TEAM_NAME, avatarHtml, esc, iconLabel, toast, wettHtml, wireWette } from './ui';

export interface GameActions {
  /** Raum verlassen und zurück ins Menü. */
  leave(): void;
  leaderboard(): void;
  /** Solo: neues Spiel mit anderen Einstellungen. */
  newSolo(): void;
}

export const sipWord = (n: number) => (n === 1 ? 'Schluck' : 'Schlücke');
const openText = (n: number) => (n > 0 ? `${n} ${sipWord(n)} offen` : 'fertig ✓');

function nameOf(s: GameState, seat: Seat) {
  return s.players.find((p) => p.seat === seat)?.name ?? SEAT_LABEL[seat];
}

/** Stand eines Teams nach der Runde: geomert, offen oder fertig – und wer trinkt. */
function owedText(s: GameState, t: Team) {
  if (s.lastRound?.omered[t] !== undefined) return '🛑 geomert';
  if (s.phase !== 'drinking' || s.owed[t] <= 0) return openText(s.owed[t]);
  if (s.planOpen?.includes(t)) return `${openText(s.owed[t])} · wer trinkt?`;
  return `${openText(s.owed[t])} · ${planLine(s, t)}`;
}

/** „Anna 2 · Bernd 1“: wer im Team noch wie viele Schlücke trinkt. */
function planLine(s: GameState, t: Team) {
  return SEATS.filter((x) => seatTeam(x) === t && (s.drinkPlan?.[x] ?? 0) > 0).map((x) => `${nameOf(s, x)} ${s.drinkPlan[x]}`).join(' · ');
}

/** Ergebnis der Runde je Team (Punkte, Leberknaller, Strafe → Schlücke). */
function resultRows(s: GameState) {
  const lr = s.lastRound;
  return TEAMS.map((t) => {
    const lk = lr?.leberknaller[t] ? ` <span class="lk" title="Leberknaller im eigenen Tor">💥×${lr.leberknaller[t]}</span>` : '';
    const ded = lr?.deducted[t] ? ` − ${lr.deducted[t]} Straf` : '';
    return `<div class="result-row"><span class="tn" style="color:${COLORS[t]}">${TEAM_NAME[t]}${lk}</span>
      <span>${lr?.points[t] ?? 0} P.${ded} → <b data-owed="${t}">${owedText(s, t)}</b></span></div>`;
  }).join('');
}

/** Kurz vibrieren (nur Android – iPhones können das im Browser nicht). Stumm = keine Vibration. */
function buzz(pattern: number | number[]) {
  if (soundOn() && 'vibrate' in navigator) try { navigator.vibrate(pattern); } catch { /* egal */ }
}

/** Aus welchem Bier ich gerade trinke (im 1 gegen 1 habe ich zwei). */
function drinkSeat(s: GameState): Seat | null {
  const seats = mySeats();
  return seats.find((x) => (s.drinkPlan?.[x] ?? 0) > 0 && s.beer[x] > 0) ?? seats[0] ?? null;
}
/** Wie viele Schlücke ich insgesamt noch trinke. */
const myLeft = (s: GameState) => mySeats().reduce((a, x) => a + (s.drinkPlan?.[x] ?? 0), 0);

/** Drei Ranglisten am Spielende: Treffer, Abwehr, Trinken – für alle am Tisch. */
function rankings(s: GameState) {
  const people = s.players.filter((p) => p.seat && !p.twinOf);
  const rows = people.map((p) => {
    const seats = [p.seat!, ...s.players.filter((x) => x.twinOf === p.id && x.seat).map((x) => x.seat!)];
    const sum = (k: keyof SeatStats) => seats.reduce((a, x) => a + (s.stats?.[x]?.[k] ?? 0), 0);
    const sips = sum('sips'), drunk = sum('drunk');
    return { name: p.name, avatar: p.avatar, team: seatTeam(p.seat!), points: sum('points'), lk: sum('leberknaller'), defended: sum('defended'), sips, drunk, avg: sips ? drunk / sips : 0 };
  });
  type Row = (typeof rows)[number];
  const medal = ['🥇', '🥈', '🥉', '4.'];
  const list = (title: string, sorted: Row[], val: (r: Row) => string) => `<div class="rank"><h4>${title}</h4><ol>${sorted.map((r, i) =>
    `<li><span class="md">${medal[i] ?? `${i + 1}.`}</span>${avatarHtml(r.name, r.avatar, 'small')}<span class="rn" style="color:${COLORS[r.team]}">${esc(r.name)}</span><b>${val(r)}</b></li>`).join('')}</ol></div>`;
  const by = (f: (a: Row, b: Row) => number) => [...rows].sort(f);
  return `<div class="ranks">${[
    list('🎯 Treffer', by((a, b) => b.points - a.points || b.lk - a.lk), (r) => `${r.points} P.${r.lk ? ` · 💥${r.lk}` : ''}`),
    list('🛡️ Abwehr', by((a, b) => b.defended - a.defended || b.points - a.points), (r) => `${r.defended} P.`),
    list('🍺 Trinken', by((a, b) => b.avg - a.avg || b.drunk - a.drunk), (r) => (r.sips ? `Ø ${Math.round(r.avg * 100)} % · ${r.sips}×` : '–')),
  ].join('')}</div>`;
}

/** Was der Teamkollege in dieser Runde noch trinkt. */
function mateText(s: GameState, mine: Seat) {
  if (s.settings.mode === '1v1') return '';
  const n = s.drinkPlan?.[MATE[mine]] ?? 0;
  return n > 0 ? ` · ${nameOf(s, MATE[mine])} noch ${n}` : '';
}

export class GameScreen {
  private root: HTMLElement;
  private canvas: HTMLCanvasElement;
  private ctx: CanvasRenderingContext2D;
  private hud: HTMLElement;
  private banner: HTMLElement;
  private hudH = 0;
  private banB = 0;
  private log: HTMLElement;
  private hint: HTMLElement;
  private overlay: HTMLElement;
  private overlayKey = '';
  private drink: { destroy(): void; beer: number } | null = null;
  private view: View | null = null;
  private dpr = 1;
  private shown: GameState;
  private pending: GameState | null = null;
  private anim = new Animator();
  private input: ShotInput;
  private remoteAim: AimMsg | null = null;
  private waitingForShot = false;
  private raf = 0;
  private callouts: Callouts;
  private lastAnn = 0;
  private unlisten: () => void;
  private onResize = () => this.resize();
  private unMusic: () => void;
  private chat: GameChat;
  private fcBtn!: HTMLButtonElement;
  private fcBar!: HTMLElement;
  private fcSeat: Seat | null = null;

  constructor(app: HTMLElement, s: GameState, private actions: GameActions) {
    app.innerHTML = `<div id="game"><canvas></canvas><div class="hud top"></div><div class="banner"></div>
      <div class="hud bottom"><div class="log"></div><div class="hint"></div>
        <div class="hbtns"><button class="btn small ghost betbtn hidden" type="button" title="Als Zuschauer wetten">${iconLabel('💰 Wetten')}</button><button class="btn small ghost chatbtn" type="button" title="Chat"></button><button class="btn small ghost fcbtn hidden" type="button" title="Wie viele Schlücke braucht ein Spieler noch, bis sein Bier leer ist?">${iconLabel('🔮 Prognose')}</button><button class="btn small ghost reactbtn" type="button" title="Emoji werfen">${iconLabel('😀 Emojis')}</button><button class="btn small ghost musicbtn" type="button" title="Kurven-Radio (Spotify)"></button><button class="btn small ghost soundbtn" type="button" title="Sound und Ansagen"></button><button class="btn small ghost quit" type="button" title="Verlassen">${iconLabel('✕ Verlassen')}</button></div></div>
      <div class="fcbar hidden"><div class="fctitle">🔮 Wie viele Schlücke noch bis leer?</div><div class="fcseats"></div><div class="fcout">Wähl einen Spieler.</div></div>
      <div class="betbar hidden"></div>
      <div class="reactbar hidden">${REACTIONS.map((e) => `<button type="button" data-emoji="${e}">${e}</button>`).join('')}</div>
      <div class="ovl"></div><div class="callouts"></div><div class="floats"></div></div>`;
    this.root = app.querySelector('#game')!;
    this.canvas = this.root.querySelector('canvas')!;
    this.ctx = this.canvas.getContext('2d')!;
    this.hud = this.root.querySelector('.hud.top')!;
    this.banner = this.root.querySelector('.banner')!;
    this.log = this.root.querySelector('.log')!;
    this.hint = this.root.querySelector('.hint')!;
    this.overlay = this.root.querySelector('.ovl')!;
    this.root.querySelector<HTMLButtonElement>('.quit')!.onclick = () => {
      const st = this.shown;
      const running = st.phase !== 'gameOver';
      if (!running || confirm(st.solo ? 'Solo-Spiel beenden?' : 'Raum verlassen? Das Spiel läuft ohne dich weiter – deine Züge verfallen.')) this.actions.leave();
    };

    this.shown = s;
    this.callouts = new Callouts(this.root.querySelector('.callouts')!);
    this.lastAnn = Math.max(0, ...s.announcements.map((a) => a.id));
    // Ein Knopf für alles, was man hört: Sound → Sound + Ansagen → Stumm
    const sbtn = this.root.querySelector<HTMLButtonElement>('.soundbtn')!;
    const paintSound = () => {
      sbtn.innerHTML = iconLabel(!soundOn() ? '🔇 Stumm' : voiceOn() ? '🔊 Sound + Ansagen' : '🔉 Sound');
      this.anim.sounds = soundOn();
    };
    paintSound();
    sbtn.onclick = () => {
      if (!soundOn()) { setSound(true); setVoice(false); sfx.pop(); }
      else if (!voiceOn() && voiceSupported()) { setVoice(true); this.callouts.push({ text: 'Ansagen an', tone: 'gold', big: true }); }
      else { setSound(false); setVoice(false); }
      paintSound();
    };
    // Emoji-Leiste
    const bar = this.root.querySelector<HTMLElement>('.reactbar')!;
    const rbtn = this.root.querySelector<HTMLButtonElement>('.reactbtn')!;
    rbtn.onclick = () => { bar.classList.toggle('hidden'); rbtn.classList.toggle('on', !bar.classList.contains('hidden')); };
    bar.querySelectorAll<HTMLButtonElement>('[data-emoji]').forEach((b) => (b.onclick = () => {
      socket.emit('react', { emoji: b.dataset.emoji }, () => {});
      b.classList.remove('bump'); void b.offsetWidth; b.classList.add('bump');
    }));
    // Zuschauer-Wette
    const betBtn = this.root.querySelector<HTMLButtonElement>('.betbtn')!;
    betBtn.onclick = () => {
      const bb = this.root.querySelector<HTMLElement>('.betbar')!;
      bb.classList.toggle('hidden');
      betBtn.classList.toggle('on', !bb.classList.contains('hidden'));
      this.paintWette();
    };
    // Echt-Bier: Schluck-Prognose für einen ausgewählten Spieler
    this.fcBtn = this.root.querySelector<HTMLButtonElement>('.fcbtn')!;
    this.fcBar = this.root.querySelector<HTMLElement>('.fcbar')!;
    this.fcBtn.onclick = () => {
      const open = this.fcBar.classList.toggle('hidden') === false;
      this.fcBtn.classList.toggle('on', open);
      if (open) { bar.classList.add('hidden'); rbtn.classList.remove('on'); this.paintForecast(); }
    };
    rbtn.addEventListener('click', () => { if (!bar.classList.contains('hidden')) { this.fcBar.classList.add('hidden'); this.fcBtn.classList.remove('on'); } });
    const mbtn = this.root.querySelector<HTMLButtonElement>('.musicbtn')!;
    const paintMusic = () => (mbtn.innerHTML = iconLabel(musicLabel()));
    paintMusic();
    mbtn.onclick = toggleMusic;
    this.unMusic = onMusicChange(paintMusic);
    this.chat = new GameChat(this.root, this.root.querySelector<HTMLButtonElement>('.chatbtn')!);
    this.anim.onIdle = () => {
      if (!this.pending) return;
      const p = this.pending;
      this.pending = null;
      this.apply(p);
    };
    this.input = new ShotInput(this.canvas, () => this.view, {
      cork: () => this.myTurnCork(),
      canMove: () => !!this.shown.turn?.canMove,
      seat: () => this.shown.turn?.seat ?? 'rot1',
      corks: () => this.shown.corks,
      shoot: (x, y, vx, vy) => {
        this.waitingForShot = true;
        call('shoot', { x, y, vx, vy }).then((r) => { if (!r.ok) this.waitingForShot = false; });
      },
      preview: (p) => socket.emit('aim', p ?? { done: true }),
      hint: (t) => (this.hint.textContent = t),
      wobble: () => {
        const seat = this.shown.turn?.seat;
        return this.shown.settings.promille && seat ? promilleWobble(1 - this.shown.beer[seat]) : 0;
      },
    });
    this.unlisten = listen({
      shot: (a) => {
        this.anim.push(a);
        this.input.reset();
        this.waitingForShot = false;
        this.remoteAim = null;
      },
      aim: (d) => (this.remoteAim = d.done ? null : d),
      react: (m) => this.floatEmoji(m),
      // Wer am Tisch sitzt und nicht selbst getrunken hat, stimmt ab (Karte kommt mit dem nächsten Spielstand)
      proof: (m) => showProof(m, !!m.vote && mySeats().length > 0 && !mySeats().includes(m.seat)),
    });
    window.addEventListener('resize', this.onResize);
    this.resize();
    this.render();
    this.paintWette();
    this.raf = requestAnimationFrame(this.frame);
  }

  destroy() {
    cancelAnimationFrame(this.raf);
    window.removeEventListener('resize', this.onResize);
    this.unlisten();
    this.unMusic();
    this.chat.destroy();
    this.input.destroy();
    this.drink?.destroy();
    this.drink = null;
    dropLayers();
    clearProofs();
    this.callouts.clear();
    if (voiceOn()) speechSynthesis.cancel();
  }

  /** Neuer Zustand vom Server. Während Animationen wird er zurückgehalten. */
  setState(s: GameState) {
    if (this.anim.busy) this.pending = s;
    else this.apply(s);
  }

  private apply(s: GameState) {
    const prev = this.shown;
    this.shown = s;
    // Ansagen erst jetzt zeigen – nach der Schuss-Animation, zu der sie gehören
    const mine = mySeat();
    const myTeam = mine ? seatTeam(mine) : null;
    for (const a of s.announcements) if (a.id > this.lastAnn) {
      this.callouts.push(a);
      // Vibration bei den großen Momenten
      if (/LEBERKNALLER/.test(a.text)) buzz([90, 60, 220]);
      else if (/GEWINNT/.test(a.text)) buzz(a.tone === myTeam ? [80, 50, 80, 50, 300] : 300);
      else if (a.text === '+3 Punkte' && a.tone === myTeam) buzz([60, 40, 60]);
    }
    this.lastAnn = Math.max(this.lastAnn, ...s.announcements.map((a) => a.id));
    const seats = mySeats();
    const myTurn = (x: GameState) => x.phase === 'shooting' && !!x.turn && seats.includes(x.turn.seat);
    const sameTurn = prev.round === s.round && prev.turn?.corkId === s.turn?.corkId && prev.turn?.bonus === s.turn?.bonus;
    if (myTurn(s) && !(myTurn(prev) && sameTurn)) {
      this.callouts.push({
        text: s.turn!.bonus ? '⭐ Bonus – du bist dran!' : '👉 Du bist dran!',
        sub: s.turn!.canMove ? 'Korken auf der Ecke verschieben, dann ziehen & loslassen' : 'Korken wurde berührt – nur noch ziehen & loslassen',
        tone: 'gold',
        big: true,
      });
      sfx.turn();
      buzz(120);
    }
    if (s.turn?.seat !== prev.turn?.seat || s.turn?.corkId !== prev.turn?.corkId) this.input.reset();
    this.render();
    this.paintWette();
  }

  /** Wett-Knopf und -Panel: nur für Zuschauer (ohne Ecke) eines Online-Spiels. */
  private wettKey = '';
  private paintWette() {
    const s = this.shown;
    const w = s.wette;
    const btn = this.root.querySelector<HTMLButtonElement>('.betbtn')!;
    const bar = this.root.querySelector<HTMLElement>('.betbar')!;
    const watcher = mySeats().length === 0;
    const myName = me()?.name ?? '';
    const show = !!w && watcher;
    btn.classList.toggle('hidden', !show);
    if (!show) { bar.classList.add('hidden'); this.wettKey = ''; return; }
    const mine = w!.bets.find((b) => b.name === myName);
    btn.classList.toggle('hot', w!.result === null && !mine && w!.closes > Date.now());
    // Beim ersten Mal (Wette gerade auf) das Panel von selbst öffnen
    const key = `${w!.closes}`;
    if (key !== this.wettKey && w!.result === null && w!.closes > Date.now()) { bar.classList.remove('hidden'); btn.classList.add('on'); }
    this.wettKey = key;
    if (bar.classList.contains('hidden')) return;
    bar.innerHTML = wettHtml(w!, myName, watcher);
    wireWette(bar, (option, amount) => { call('bet', { option, amount }); });
  }

  /** Emoji fliegt von der Ecke des Absenders hoch. */
  private floatEmoji(m: ReactMsg) {
    const layer = this.root.querySelector<HTMLElement>('.floats')!;
    if (layer.childElementCount > 24) return;
    let x = this.root.clientWidth / 2, y = this.root.clientHeight - 90;
    if (m.seat && this.view) {
      const c = CORNER[m.seat];
      const p = this.view.toScreen({ x: c.x === 0 ? 80 : W - 80, y: c.y === 0 ? 70 : H - 70 });
      x = p.x; y = p.y;
    }
    const el = document.createElement('div');
    el.className = 'float';
    el.textContent = m.emoji;
    el.style.left = `${x + (Math.random() * 40 - 20)}px`;
    el.style.top = `${y}px`;
    el.style.setProperty('--dx', `${Math.random() * 60 - 30}px`);
    el.title = m.name;
    layer.append(el);
    sfx.pop();
    setTimeout(() => el.remove(), 2000);
  }

  private resize() {
    this.dpr = window.devicePixelRatio || 1;
    const w = this.root.clientWidth, h = this.root.clientHeight;
    this.canvas.width = w * this.dpr;
    this.canvas.height = h * this.dpr;
    const seat = mySeat();
    this.view = new View(w, h, seat ? seatTeam(seat) : 'rot');
    if (this.hud.childElementCount) this.layoutHud();
  }

  private myTurnCork(): Cork | null {
    const s = this.shown;
    if (s.phase !== 'shooting' || !s.turn || !mySeats().includes(s.turn.seat) || this.anim.busy || this.waitingForShot) return null;
    return s.corks.find((k) => k.id === s.turn!.corkId) ?? null;
  }

  // ------------------------------------------------------------ Echt-Bier-Prognose
  private paintForecast() {
    const s = this.shown;
    const list = SEATS;
    const box = this.fcBar.querySelector<HTMLElement>('.fcseats')!;
    box.innerHTML = list.map((x) => `<button type="button" class="btn small ${x === this.fcSeat ? seatTeam(x) : 'ghost'}" data-seat="${x}">${seatTeam(x) === 'rot' ? '🔴' : '🔵'} ${esc(nameOf(s, x))}</button>`).join('');
    box.querySelectorAll<HTMLButtonElement>('[data-seat]').forEach((b) => (b.onclick = () => { this.fcSeat = b.dataset.seat as Seat; this.paintForecast(); }));
    const out = this.fcBar.querySelector<HTMLElement>('.fcout')!;
    if (!this.fcSeat) { out.textContent = 'Wähl einen Spieler.'; return; }
    const f = sipForecast(this.fcSeat, s.beer, s.stats ?? {}, s.settings.bottle);
    const name = esc(nameOf(s, this.fcSeat));
    if (f.sips === 0) { out.innerHTML = `<b>${name}</b> hat sein Bier schon leer. 🍺✔`; return; }
    const basis = f.basis === 'eigen'
      ? `Ø ${f.perSip} ml pro Schluck aus ${f.samples} eigenen ${f.samples === 1 ? 'Schluck' : 'Schlücken'}`
      : f.basis === 'tisch'
        ? `${name} hat noch nicht getrunken – Tisch-Schnitt Ø ${f.perSip} ml pro Schluck`
        : `noch keiner hat getrunken – Annahme ${f.perSip} ml pro Schluck`;
    out.innerHTML = `<b>${name}</b>: noch ${f.leftMl} ml in der ${bottleLabel(s.settings.bottle)}-Flasche → voraussichtlich <b class="fcnum">${f.sips} ${f.sips === 1 ? 'Schluck' : 'Schlücke'}</b><small>${basis}</small>`;
  }

  // ------------------------------------------------------------ HUD
  private render() {
    const s = this.shown;
    const mine = mySeat();
    const glass = (level: number, name: string) =>
      `<div class="beer"><div class="glass ${level <= 0 ? 'empty' : ''}"><div class="fill" style="height:${Math.round(level * 100)}%"></div></div><span>${esc(name)}</span></div>`;
    this.hud.innerHTML = TEAMS.map((t) => {
      const seats = SEATS.filter((x) => seatTeam(x) === t);
      const inRound = s.phase === 'shooting';
      const pts = inRound ? s.score[t] : s.lastRound?.points[t] ?? 0;
      const lk = inRound ? s.roundLeberknaller[t] : s.lastRound?.leberknaller[t] ?? 0;
      const used = s.omerUsed[t];
      const chips = [
        `<span class="chip" title="Punkte in dieser Runde"><b>${pts}</b> P.</span>`,
        s.penalty[t] ? `<span class="chip pen" title="Strafschlücke – werden sofort mit Punkten verrechnet">Straf <b>${s.penalty[t]}</b></span>` : '',
        lk ? `<span class="chip pen" title="Leberknaller in dieser Runde">💥×${lk}</span>` : '',
        `<span class="chip omer ${used ? 'used' : ''}" title="${used ? 'Omern schon benutzt' : 'Kann einmal im Spiel omern'}">🛑 Omer</span>`,
      ].join('');
      return `<div class="teampanel ${t}"><div class="tinfo"><div class="tname">${TEAM_NAME[t]}${mine && seatTeam(mine) === t ? ' · ihr' : ''}</div>
        <div class="meta">${chips}</div></div>
        <div class="beers">${seats.map((x) => glass(s.beer[x], nameOf(s, x))).join('')}</div></div>`;
    }).join('');
    this.layoutHud();

    this.fcBtn.classList.toggle('hidden', !s.settings.real);
    if (!s.settings.real) { this.fcBar.classList.add('hidden'); this.fcBtn.classList.remove('on'); }
    else if (!this.fcBar.classList.contains('hidden')) this.paintForecast();

    let text = '';
    let sub = '';
    let mineTurn = false;
    if (s.phase === 'shooting' && s.turn) {
      mineTurn = mySeats().includes(s.turn.seat);
      text = mineTurn
        ? s.turn.bonus ? '⭐ Ecken-Bonus – du bist dran!' : '👉 Du bist dran – zieh & lass los!'
        : `${nameOf(s, s.turn.seat)} ist dran${s.turn.bonus ? ' (Ecken-Bonus)' : ''}`;
      sub = this.nextText(s);
      if (mineTurn && s.settings.promille) {
        const pm = promilleValue(1 - s.beer[s.turn.seat]);
        sub = `🥴 ${pm.toFixed(1).replace('.', ',')} ‰${pm > 0.05 ? ' – das Ziel wackelt' : ' – noch nüchtern'} · ${sub}`;
      }
      if (s.chaos) sub = `🎲 ${CHAOS_INFO[s.chaos.id].name} · ${sub}`;
    } else if (s.phase === 'shooting') text = `Runde ${s.round} wird ausgewertet…`;
    else if (s.phase === 'omer') text = '🛑 Omern?';
    else if (s.phase === 'drinking') text = `🍺 Trinkrunde – Runde ${s.round}`;
    else if (s.phase === 'gameOver') text = `🏆 Team ${TEAM_NAME[s.winner!]} gewinnt!`;
    else text = 'Wer fängt an?';
    this.banner.innerHTML = `<div class="b1">${esc(text)}</div>${sub ? `<div class="b2">${esc(sub)}</div>` : ''}`;
    this.banner.className = `banner ${mineTurn ? 'mine' : ''}`;

    this.log.innerHTML = s.log.slice(-3).map((l) => `<div>${esc(l)}</div>`).join('');
    this.hint.innerHTML = mineTurn
      ? s.turn!.canMove
        ? 'Korken auf der Ecke verschieben, dann irgendwo hinziehen &amp; loslassen (wie eine Schleuder).'
        : 'Korken wurde berührt – nicht verschiebbar. Ziehen &amp; loslassen.'
      : `Runde ${s.round}${s.chaos ? ` · ${CHAOS_INFO[s.chaos.id].icon} ${CHAOS_INFO[s.chaos.id].name}` : ''}${s.solo ? ` · Bots: ${s.settings.botLevel}` : ''}`;
    this.renderOverlay();
  }

  /** Ansage-Leiste und Meldungen sitzen direkt unter den Teamtafeln, egal wie hoch die gerade sind. */
  private layoutHud() {
    const hudH = this.hud.offsetHeight;
    if (hudH && hudH !== this.hudH) { this.hudH = hudH; this.root.style.setProperty('--hudh', `${hudH}px`); }
    requestAnimationFrame(() => {
      const b = Math.max(this.hud.offsetHeight, this.banner.offsetTop + this.banner.offsetHeight);
      if (b && b !== this.banB) { this.banB = b; this.root.style.setProperty('--banb', `${b}px`); }
    });
  }

  /** Wer in dieser Runde nach dem aktuellen Schuss noch schnippt. */
  private nextText(s: GameState) {
    const t = s.turn!;
    if (t.bonus) return 'Ecken-Bonus am Rundenende';
    const rest = s.order.slice(s.order.indexOf(t.seat) + 1).filter((seat) => {
      const k = s.corks.find((c) => c.id === seat);
      return !!k && k.onTable && !k.shot && inCornerZone(seat, k);
    });
    return rest.length ? `danach: ${rest.map((x) => nameOf(s, x)).join(' → ')}` : 'letzter Schuss der Runde';
  }

  /** Name an der Ecke: Platz in der Reihenfolge, ✓ = geschnippt, ✗ = weggeschossen. */
  private seatLabel(s: GameState, seat: Seat, name: string) {
    const i = s.order.indexOf(seat);
    if (i < 0 || s.phase === 'lobby' || s.phase === 'gameOver') return name;
    const k = s.corks.find((c) => c.id === seat);
    const mark = s.phase !== 'shooting' || !k ? '' : k.shot ? ' ✓' : k.onTable && inCornerZone(seat, k) ? '' : ' ✗';
    return `${i + 1}. ${name}${mark}`;
  }

  // ------------------------------------------------------------ Overlays
  private renderOverlay() {
    const s = this.shown;
    const mine = mySeat();
    let key: string = s.phase;
    if (s.phase === 'handHide' || s.phase === 'handGuess' || s.phase === 'chooseStarter') key += `-${mine}`;
    if (s.phase === 'omer') key += `-${s.round}-${s.omer?.ask.join()}-${mine}`;
    if (s.phase === 'drinking') key += `-${s.round}-${this.mustPlan(s) ? 'plan' : this.canDrink(s) ? 'active' : 'idle'}`;
    // Echt-Bier: neues Fenster, wenn das nächste Bier (1 gegen 1) oder neue Schlücke dran sind
    if (s.phase === 'drinking' && s.settings.real && this.canDrink(s)) { const d = drinkSeat(s)!; key += `-${d}-${s.drinkPlan?.[d]}`; }
    if (s.phase === 'gameOver') key += `-${s.winner}-${me()?.isHost}`;
    if (s.phase === 'shooting') key = 'none';

    if (key !== this.overlayKey) {
      this.overlayKey = key;
      this.drink?.destroy();
      this.drink = null;
      this.overlay.innerHTML = this.buildOverlay(s);
      this.root.classList.toggle('has-ovl', this.overlay.innerHTML.trim() !== '');
      this.wireOverlay(s);
    }
    this.updateOverlay(s);
  }

  /** Eigene Schluck-Reihenfolge dieser Runde: jeder Schluck ein anderes Minispiel. */
  private drinkSeq = { round: -1, list: [] as MiniGameId[], i: 0 };
  private drinkGameNow(s: GameState): MiniGameId {
    if (this.drinkSeq.round !== s.round) {
      const list = s.drinkGames?.length ? s.drinkGames : [s.drinkGame ?? 'exmeter'];
      this.drinkSeq = { round: s.round, list, i: 0 };
    }
    return this.drinkSeq.list[this.drinkSeq.i % this.drinkSeq.list.length];
  }
  private advanceDrinkGame(): MiniGameId {
    this.drinkSeq.i++;
    return this.drinkSeq.list[this.drinkSeq.i % this.drinkSeq.list.length];
  }

  private canDrink(s: GameState) {
    const mine = drinkSeat(s);
    if (!mine || s.phase !== 'drinking' || s.beer[mine] <= 0) return false;
    const team = seatTeam(mine);
    return s.owed[team] > 0 && !s.planOpen?.includes(team) && (s.drinkPlan?.[mine] ?? 0) > 0;
  }

  /** Muss mein Team gerade festlegen, wer trinkt? */
  private mustPlan(s: GameState) {
    const mine = mySeat();
    return !!mine && s.phase === 'drinking' && !!s.planOpen?.includes(seatTeam(mine));
  }

  /** Knöpfe: Wer trinkt die Schlücke unseres Teams? */
  private planBox(s: GameState, mine: Seat) {
    const team = seatTeam(mine), mate = MATE[mine];
    const n = s.owed[team];
    const mateName = esc(nameOf(s, mate));
    const sug = s.drinkPlan[mine], sugMate = s.drinkPlan[mate];
    const split = n >= 2 ? `<button class="btn" data-plan="split" type="button">🤝 Teilen <small>Ich ${sug} · ${mateName} ${sugMate}</small></button>` : '';
    const own = n >= 3 ? `<div class="planown"><span>Selbst verteilen:</span>
        <span>Ich</span><span class="planstep"><button class="btn small" data-adj="-1" type="button" aria-label="Einer weniger für mich">−</button><b data-mine>${sug}</b><button class="btn small" data-adj="1" type="button" aria-label="Einer mehr für mich">+</button></span>
        <span>· ${mateName} <b data-matecount>${sugMate}</b></span>
        <button class="btn ${team}" data-plan="own" type="button">✔ So trinken wir</button></div>` : '';
    return `<div class="omerbox planbox"><h3>🍺 Wer trinkt eure ${n} ${sipWord(n)}?</h3>
      <div class="planquick">
        <button class="btn ${team}" data-plan="me" type="button">🙋 Ich trinke ${n === 1 ? 'ihn' : 'alle'}</button>
        <button class="btn" data-plan="mate" type="button">👉 ${mateName} trinkt ${n === 1 ? 'ihn' : 'alle'}</button>
        ${split}
        <button class="btn" data-plan="dice" type="button">🎲 Würfeln</button>
      </div>${own}</div>`;
  }

  private buildOverlay(s: GameState): string {
    const mine = mySeat();
    const myTeam = mine ? seatTeam(mine) : null;
    const wrap = (inner: string, cls = '') => `<div class="overlay"><div class="card ${cls}">${inner}</div></div>`;
    const hand = s.hand;
    switch (s.phase) {
      case 'handHide': {
        if (!hand) return '';
        if (mySeats().includes(hand.hiderSeat))
          return wrap(`<h2 class="center">Versteck den Kronkorken!</h2><p class="center muted">Team ${TEAM_NAME[hand.guessingTeam]} muss raten.</p>
            <div class="hands"><button class="btn hand-btn" data-hide="links">🤛<small>Links</small></button><button class="btn hand-btn" data-hide="rechts">🤜<small>Rechts</small></button></div>`);
        return wrap(`<h2 class="center">Wer fängt an?</h2><p class="center">${esc(nameOf(s, hand.hiderSeat))} versteckt einen Kronkorken in einer Hand…</p>`);
      }
      case 'handGuess': {
        if (!hand) return '';
        if (myTeam === hand.guessingTeam)
          return wrap(`<h2 class="center">In welcher Hand?</h2><p class="center muted">${esc(nameOf(s, hand.hiderSeat))} hat den Kronkorken versteckt. Rate für dein Team!</p>
            <div class="hands"><button class="btn hand-btn" data-guess="links">🤛<small>Links</small></button><button class="btn hand-btn" data-guess="rechts">🤜<small>Rechts</small></button></div>`);
        return wrap(`<h2 class="center">Team ${TEAM_NAME[hand.guessingTeam]} rät…</h2><p class="center muted">Links oder rechts?</p>`);
      }
      case 'chooseStarter': {
        const res = hand ? `<p class="center">Geraten: <b>${hand.guess}</b> – der Korken war <b>${hand.actual}</b>. ${hand.correct ? '✅ Richtig!' : '❌ Falsch!'}</p>` : '';
        if (myTeam && myTeam === s.starterChooserTeam)
          return wrap(`<h2 class="center">Ihr bestimmt, wer anfängt</h2>${res}
            <div class="pick">${SEATS.map((x) => `<button class="btn ${seatTeam(x)}" data-start="${x}">${esc(nameOf(s, x))}</button>`).join('')}</div>`);
        return wrap(`<h2 class="center">Wer fängt an?</h2>${res}<p class="center muted">Team ${TEAM_NAME[s.starterChooserTeam!]} wählt den ersten Spieler…</p>`);
      }
      case 'omer': {
        const ask = s.omer?.ask ?? [];
        let body: string;
        if (myTeam && ask.includes(myTeam)) {
          const victim = otherTeam(myTeam);
          body = `<div class="omerbox"><h3>🛑 Omern?</h3>
            <p>Geht nur <b>einmal pro Spiel</b>: Team ${TEAM_NAME[victim]} darf dann diese Runde nicht trinken – ${s.owed[victim]} ${sipWord(s.owed[victim])} verfallen.</p>
            <div class="row"><button class="btn ${myTeam}" data-omer="1" type="button">🛑 Omern!</button><button class="btn" data-omer="0" type="button">Nicht omern</button></div></div>`;
        } else body = `<p class="center muted omerwait">${esc(this.omerWaitText(s))}</p>`;
        return wrap(`<h2 class="center">Runde ${s.round} vorbei</h2>${resultRows(s)}${body}<p class="center muted timer" data-timer></p>`, 'drinkcard');
      }
      case 'drinking': {
        const rows = resultRows(s);
        const head = `<h2 class="center">Runde ${s.round} vorbei</h2>${rows}`;
        const timer = '<p class="center muted timer" data-timer></p>';
        // Zwei Spalten (Ergebnis | Minispiel), wenn der Bildschirm flach ist – siehe .dgrid im CSS
        if (this.mustPlan(s)) return wrap(`${head}${this.planBox(s, mine!)}${timer}`, 'drinkcard');
        if (this.canDrink(s))
          return wrap(`<div class="dgrid"><div class="dleft">${head}<div class="owed-line">Du trinkst noch <b data-owed-big>${myLeft(s)}</b> <span data-owed-word>${sipWord(myLeft(s))}</span><span data-botshare>${esc(mateText(s, mine!))}</span></div>${timer}</div><div id="mgbox"></div></div>`, 'drinkcard');
        return wrap(`${head}<p class="center muted" data-wait>${esc(this.waitingText(s))}</p>${timer}`, 'drinkcard');
      }
      case 'gameOver': {
        clearProofs(); // Beweisfotos verschwinden mit dem Spielende
        const host = me()?.isHost;
        const w = s.winner!;
        const winners = [...new Set(SEATS.filter((x) => seatTeam(x) === w).map((x) => nameOf(s, x)))].map(esc).join(' & ');
        const won = mine && seatTeam(mine) === w;
        const buttons = s.solo
          ? `<button class="btn primary" id="again">🔁 Revanche</button>
             <button class="btn" id="newsolo">Neues Solo-Spiel</button>
             <button class="btn ghost" id="leave2">Zum Menü</button>`
          : `${mine ? '<button class="btn primary" id="again">🔁 Revanche</button><p class="center muted rmnote" style="margin:0;font-size:13px"></p>' : '<p class="center muted">Die Spieler können eine Revanche fordern.</p>'}
             ${host ? '<button class="btn" id="tolobby">Zur Lobby</button>' : ''}
             <button class="btn ghost" id="lbbtn">🏆 Rangliste</button><button class="btn ghost" id="leave2">Raum verlassen</button>`;
        return wrap(`<div class="center"><div class="doppelhalter" style="--c:${COLORS[w]}"><div class="cloth">Team ${TEAM_NAME[w]}<small>Tresenmeister</small></div></div><h2 style="color:${COLORS[w]};font-size:46px;text-shadow:0 0 22px ${COLORS[w]}">${s.solo ? (won ? 'Du hast gewonnen!' : 'Die Bots gewinnen!') : `Team ${TEAM_NAME[w]} gewinnt!`}</h2>
          <p class="muted">${winners} haben zuerst ausgetrunken. Prost! 🍻</p>${s.solo ? '<p class="muted" style="font-size:12px">Solo-Spiele zählen nicht für die Rangliste.</p>' : ''}</div>
          ${rankings(s)}
          <div class="stack" style="margin-top:12px">${buttons}</div>`);
      }
    }
    return '';
  }

  private omerWaitText(s: GameState) {
    const ask = s.omer?.ask ?? [];
    if (!ask.length) return '';
    const mine = mySeat();
    const names = ask.map((t) => `Team ${TEAM_NAME[t]}`).join(' und ');
    const verb = ask.length > 1 ? 'überlegen, ob sie omern' : 'überlegt, ob es omert';
    if (mine && ask.includes(otherTeam(seatTeam(mine)))) return `${names} ${verb} – dann dürft ihr diese Runde nicht trinken.`;
    return `${names} ${verb}…`;
  }

  private waitingText(s: GameState) {
    const mine = mySeat();
    const myTeam = mine ? seatTeam(mine) : null;
    const allDone = TEAMS.every((t) => s.owed[t] <= 0);
    if (myTeam && !allDone && s.lastRound?.omered[myTeam] !== undefined) return '🛑 Ihr wurdet geomert – diese Runde dürft ihr nicht trinken.';
    if (allDone) return 'Alle Schlücke getrunken – gleich geht die nächste Runde los…';
    if (myTeam && s.owed[myTeam] > 0 && mine && s.beer[mine] <= 0) return 'Dein Bier ist leer – dein Teamkollege muss trinken!';
    const choosing = (s.planOpen ?? []).filter((t) => t !== myTeam);
    const choosingText = choosing.length ? ` Team ${choosing.map((t) => TEAM_NAME[t]).join(' und ')} legt noch fest, wer trinkt…` : '';
    const share = myTeam && mine ? s.drinkPlan?.[MATE[mine]] ?? 0 : 0;
    if (myTeam && mine && share > 0 && (s.drinkPlan?.[mine] ?? 0) <= 0) return `Du musst nichts mehr trinken – ${nameOf(s, MATE[mine])} trinkt noch ${share} ${sipWord(share)}.${choosingText}`;
    if (myTeam && s.owed[myTeam] <= 0) return `Ihr seid fertig. Warte auf das andere Team…${choosingText}`;
    return choosingText.trim() || 'Die Teams trinken…';
  }

  private wireOverlay(s: GameState) {
    const o = this.overlay;
    o.querySelectorAll<HTMLButtonElement>('[data-hide]').forEach((b) => (b.onclick = () => call('hide', { hand: b.dataset.hide as Hand })));
    o.querySelectorAll<HTMLButtonElement>('[data-guess]').forEach((b) => (b.onclick = () => call('guess', { hand: b.dataset.guess as Hand })));
    o.querySelectorAll<HTMLButtonElement>('[data-start]').forEach((b) => (b.onclick = () => call('chooseStarter', { seat: b.dataset.start })));
    const omerBtns = o.querySelectorAll<HTMLButtonElement>('[data-omer]');
    omerBtns.forEach((b) => (b.onclick = () => {
      omerBtns.forEach((x) => (x.disabled = true));
      call('omer', { use: b.dataset.omer === '1' });
    }));
    o.querySelector('#again')?.addEventListener('click', () => call('rematch'));
    o.querySelector('#tolobby')?.addEventListener('click', () => call('lobby'));
    o.querySelector('#newsolo')?.addEventListener('click', () => this.actions.newSolo());
    o.querySelector('#leave2')?.addEventListener('click', () => this.actions.leave());
    o.querySelector('#lbbtn')?.addEventListener('click', () => this.actions.leaderboard());
    const mine = mySeat();
    // Wer trinkt? Ein Knopfdruck legt es fürs ganze Team fest.
    const planBtns = o.querySelectorAll<HTMLButtonElement>('[data-plan], [data-adj]');
    if (mine && planBtns.length) {
      const team = seatTeam(mine), mate = MATE[mine];
      const n = s.owed[team];
      let own = s.drinkPlan[mine];
      const showOwn = () => {
        const a = o.querySelector('[data-mine]'), b = o.querySelector('[data-matecount]');
        if (a) a.textContent = String(own);
        if (b) b.textContent = String(n - own);
      };
      const send = async (data: object) => {
        planBtns.forEach((x) => (x.disabled = true));
        sfx.pop();
        const res = await call('assignSips', data);
        if (!res.ok) planBtns.forEach((x) => (x.disabled = false));
      };
      const plan = (m: number) => ({ plan: { [mine]: m, [mate]: n - m } });
      o.querySelectorAll<HTMLButtonElement>('[data-adj]').forEach((b) => (b.onclick = () => {
        own = Math.max(0, Math.min(n, own + Number(b.dataset.adj)));
        showOwn();
      }));
      o.querySelectorAll<HTMLButtonElement>('[data-plan]').forEach((b) => (b.onclick = () => {
        const k = b.dataset.plan;
        if (k === 'dice') send({ dice: true });
        else send(plan(k === 'me' ? n : k === 'mate' ? 0 : k === 'split' ? s.drinkPlan[mine] : own));
      }));
    }
    const box = o.querySelector<HTMLElement>('#mgbox');
    if (box && mine && s.settings.real) {
      // Echt-Bier: kein Minispiel – in echt trinken und die Restmenge eintragen
      const seat = drinkSeat(s) ?? mine;
      const n = s.drinkPlan?.[seat] ?? 0;
      this.drink = new RealDrinkPanel(box, {
        sips: n,
        beer: s.beer[seat],
        bottle: s.settings.bottle,
        submit: async (left, photo, sips, measured) => {
          const res = await request('realDrink', { left, photo, sips, measured });
          if (res.ok) { sfx.gulp(); return null; }
          return res.error || 'Fehler';
        },
      });
    } else if (box && mine) {
      this.drink = new DrinkPanel(box, {
        game: this.drinkGameNow(s),
        maxSip: sipShare(s.settings),
        firstSip: this.drinkSeq.i + 1,
        next: () => this.advanceDrinkGame(),
        difficulty: s.settings.drinkDifficulty,
        beer: s.beer[drinkSeat(s) ?? mine],
        onSip: async (amount, choked, fail) => {
          sfx.gulp();
          if (choked && fail) this.callouts.push({ text: FAIL_SHORT[fail].split('!')[0] + '!', tone: 'bad' });
          else if (amount >= 0.16) this.callouts.push({ text: `🍺 Riesenschluck! ${Math.round(amount * 100)} %`, tone: 'gold' });
          const res = await request('sip', { amount, choked, fail });
          // Teamkollege war schneller: kein Fehler anzeigen
          if (!res.ok && !/keine Schlücke|getrunken/.test(res.error || '')) toast(res.error || 'Fehler', 'error');
        },
      });
    }
  }

  private updateOverlay(s: GameState) {
    syncVotes(s.votes ?? [], net.myId, async (id, ok) => { const r = await request('vote', { id, ok }); return r.ok ? null : r.error || 'Fehler'; });
    const o = this.overlay;
    const mine = mySeat();
    o.querySelectorAll<HTMLElement>('[data-owed]').forEach((el) => (el.textContent = owedText(s, el.dataset.owed as Team)));
    const ow = o.querySelector('.omerwait');
    if (ow) ow.textContent = this.omerWaitText(s);
    if (mine) {
      const left = myLeft(s);
      const big = o.querySelector('[data-owed-big]');
      if (big) big.textContent = String(left);
      const word = o.querySelector('[data-owed-word]');
      if (word) word.textContent = sipWord(left);
      const share = o.querySelector('[data-botshare]');
      if (share) share.textContent = mateText(s, mine);
      const ds = drinkSeat(s);
      if (this.drink && ds) this.drink.beer = s.beer[ds];
    }
    const wait = o.querySelector('[data-wait]');
    if (wait) wait.textContent = this.waitingText(s);
    // Revanche: wer will schon, wer fehlt noch
    const again = o.querySelector<HTMLButtonElement>('#again');
    if (again && s.phase === 'gameOver' && !s.solo) {
      const humans = s.players.filter((p) => p.seat && !p.bot && !p.twinOf && p.connected);
      const voted = humans.filter((p) => s.rematch.includes(p.id));
      const iVoted = s.rematch.includes(net.myId);
      again.textContent = `🔁 Revanche ${voted.length}/${humans.length}`;
      again.disabled = iVoted;
      const note = o.querySelector('.rmnote');
      const missing = humans.filter((p) => !s.rematch.includes(p.id)).map((p) => p.name);
      if (note) note.textContent = voted.length ? (missing.length ? `Warte auf: ${missing.join(', ')}` : 'Los geht’s!') : 'Startet, sobald alle am Tisch wollen.';
    }
  }

  // ------------------------------------------------------------ Zeichnen
  private lastDraw = 0;
  private frame = (now: number) => {
    this.raf = requestAnimationFrame(this.frame);
    if (!this.view) return;
    const s = this.shown;
    // Akku sparen: volle Bildrate nur, wenn sich etwas bewegt (Schuss, eigenes Zielen, Zielen der anderen) – sonst ~12 Bilder/s
    const moving = this.anim.busy || !!this.remoteAim || (s.phase === 'shooting' && !!s.turn && mySeats().includes(s.turn.seat));
    if (!moving && now - this.lastDraw < 80) return;
    this.lastDraw = now;
    const a = this.anim.apply(now, s.corks);
    let corks = a.corks;
    const aims: Aim[] = [];
    const turn = !a.active && s.phase === 'shooting' ? s.turn : null;
    if (turn) {
      const myTurn = mySeats().includes(turn.seat);
      const ra = !myTurn && this.remoteAim && this.remoteAim.seat === turn.seat ? this.remoteAim : null;
      const pos = myTurn ? this.input.localCork : ra && ra.x != null && ra.y != null ? { x: ra.x, y: ra.y } : null;
      if (pos) corks = corks.map((k) => (k.id === turn.corkId ? { ...k, x: pos.x, y: pos.y } : k));
      const tk = corks.find((k) => k.id === turn.corkId);
      if (tk && myTurn && this.input.aim) aims.push({ from: tk, vx: this.input.aim.vx, vy: this.input.aim.vy });
      if (tk && ra && (ra.vx || ra.vy)) aims.push({ from: tk, vx: ra.vx ?? 0, vy: ra.vy ?? 0, ghost: true });
    }
    const names: Partial<Record<Seat, string>> = {};
    const looks: Partial<Record<Seat, { cork: Brew; bottle: Brew }>> = {};
    for (const p of s.players) if (p.seat) {
      names[p.seat] = this.seatLabel(s, p.seat, `${p.wanted ? '🎯 ' : ''}${p.standIn ? `${p.name} 🤖` : p.name}`);
      looks[p.seat] = { cork: p.cork, bottle: p.bottle };
    }
    draw(this.ctx, this.view, this.dpr, { corks, hidden: a.hidden, turn, names, aims, time: now / 1000, looks, theme: s.settings.theme, chaos: s.chaos, replay: this.anim.replayLabel, flips: a.flips, flipWarn: s.settings.flip });

    const t = this.overlay.querySelector('[data-timer]');
    if (t) {
      const secs = (deadline: number) => Math.max(0, Math.ceil((deadline - Date.now()) / 1000));
      const txt = s.phase === 'omer' && s.omer
        ? `Noch ${secs(s.omer.deadline)} s Bedenkzeit`
        : s.phase === 'drinking' && s.planDeadline && s.planOpen?.length
          ? `Noch ${secs(s.planDeadline)} s zum Festlegen – sonst wird geteilt`
        : s.drinkDeadline && TEAMS.some((x) => s.owed[x] > 0)
          ? `Noch ${secs(s.drinkDeadline)} s – danach wird nur noch genippt`
          : '';
      if (t.textContent !== txt) t.textContent = txt;
    }
  };
}
