// Spieltische im Browser: Mäxchen (Würfel-Bluff), Dart, Billard, Kegeln und Wer bin ich?.
// Allein gegen Bots oder online mit Freunden und Leuten vom Stammtisch. Würfel und Würfe rechnet der Server;
// hier wird nur angezeigt, gezielt und angesagt.
import {
  DART_R, DART_SEGMENTS, MAEX_VALUES, TABLE_STAKES, UHR_TARGETS, fmtKorken, maexName, maexRank, maexValue,
  DART_TEMPOS, type BotSkill, type DartMode, type DartTempo, type DartThrow, type TableGame, type TableInfo, type TableView,
} from '../shared/korken';
import { currentAccount, loadFriends } from './auth';
import { friendRow } from './account';
import { BOT_TONS, BOT_TON_LABEL, type BotTon, type FriendInfo } from '../shared/types';
import { call, listen, request, watchTables } from './net';
import { qrSvg } from './qr';
import { korkenPill } from './shop';
import { setTurnierSperre, wirkt } from './rausch';
import { BillardBoard } from './billard';
import { groupOf } from '../shared/billard';
import { KegelBoard } from './kegeln';
import { KEGEL_RUNDEN, KEGEL_WUERFE } from '../shared/kegeln';
import { werChip, werDraft, werHtml, wireWer } from './werbinich';
import { WALL, avatarHtml, esc, keepScroll, scarf, segmented, stepper, toast, wantedChip, wireControls } from './ui';

const GAME_TITLE: Record<TableGame, string> = { maexchen: '🎲 Mäxchen', dart: '🎯 Dart', billard: '🎱 Billard', werbinich: '🤔 Wer bin ich?', kegeln: '🎳 Kegeln' };
/** Aussehen und Texte des Menüs je Spiel (aufgebaut wie das Leberschuss-Menü). */
interface Meta { logo: [string, string]; scarf: string; tag: string; live: string; solo: string; online: string; pot: string; patch: string; rules: string }
const patch = (icon: string, name: string, sub: string) => `<div class="patch" aria-hidden="true"><span class="patch-ico">${icon}</span><span><b>${name}</b><small>${sub}</small></span></div>`;
const POT_ALL = 'Jeder zahlt in den Topf, der Sieger bekommt alles. Für Bots legt die Bank dazu.';
const META: Record<Exclude<TableGame, 'werbinich'>, Meta> & Partial<Record<'werbinich', Meta>> = {
  maexchen: {
    logo: ['MÄX', 'CHEN'], scarf: '★ Lügen, bis der Becher bricht ★', tag: 'Würfeln, ansagen, bluffen · bis 6 am Tisch', live: 'bis 6 · live',
    solo: 'Gegen 1 bis 5 Bots – leicht, mittel oder Profi.', online: 'bis 6 am Tisch, Bots dazu möglich', pot: POT_ALL, patch: patch('🎲', 'Mäxchen', 'Bluff-Liga'),
    rules: `<h3>Ablauf</h3><ul><li>Jeder hat 3 Bierdeckel. Reihum wird verdeckt mit zwei Würfeln gewürfelt – nur du siehst deinen Wurf.</li>
      <li>Dann sagst du einen Wert an. Er muss <b>höher</b> sein als die letzte Ansage – lügen ist erlaubt.</li>
      <li>Der Nächste glaubt dir (und würfelt selbst) oder deckt auf.</li></ul>
      <h3>Werte (aufsteigend)</h3><ul><li>31, 32, 41, 42, 43, 51 … 65 (höhere Zahl zuerst)</li><li>Päsche: 11, 22 … 66</li><li><b>Mäxchen</b> (21) schlägt alles.</li></ul>
      <h3>Aufdecken</h3><ul><li>Stimmt die Ansage (oder ist der Wurf sogar höher), verliert der Zweifler einen Deckel – sonst der Lügner.</li>
      <li>Beim Mäxchen sind es zwei Deckel. Ein Mäxchen glauben kostet auch einen Deckel.</li><li>Wer keine Deckel mehr hat, ist raus. Der Letzte gewinnt den Topf.</li></ul>`,
  },
  dart: {
    logo: ['KNEIPEN', 'DART'], scarf: '★ Triple 20 oder Tresen ★', tag: '301 · Rund um die Uhr · bis 4 am Tisch', live: 'bis 4 · live',
    solo: '301 gegen einen Bot – leicht, mittel oder Profi. Ein Sieg bringt einen Dart-Bonus.', online: '301, bis 4 am Tisch, Bots dazu möglich', pot: POT_ALL + ' Dazu gibt es einen Dart-Bonus.',
    patch: patch('🎯', 'Dart', 'Steeldart-Stübchen'),
    rules: `<h3>Werfen</h3><ul><li>Zielen, kurz ruhig halten, loslassen. Das Fadenkreuz wackelt ein bisschen – wie nach dem dritten Bier.</li>
      <li>Am Handy sitzt das Fadenkreuz etwas über dem Finger. Drei Pfeile pro Aufnahme.</li></ul>
      <h3>301</h3><ul><li>Alle starten bei 301 und werfen sich auf <b>genau 0</b> herunter.</li><li>Wer überwirft (unter 0), fällt auf den Stand vor der Aufnahme zurück.</li>
      <li>Doppel- und Dreifachringe zählen doppelt bzw. dreifach, Bull 25, Bullseye 50.</li></ul>
      <h3>Rund um die Uhr</h3><ul><li>Allein: 1 bis 20 der Reihe nach treffen, dann das Bull. Je weniger Pfeile, desto mehr Korken.</li></ul>`,
  },
  billard: {
    logo: ['BILL', 'ARD'], scarf: '★ Die Acht zum Schluss ★', tag: '8-Ball · 1 gegen 1 · online oder gegen Bots', live: '1 gegen 1 · live',
    solo: 'Du gegen einen Bot – leicht, mittel oder Profi.', online: '1 gegen 1', pot: POT_ALL, patch: patch('🎱', 'Billard', '8-Ball-Kneipe'),
    rules: `<h3>Stoßen</h3><ul><li>Auf den Tisch tippen (oder ziehen), wohin die Weiße laufen soll. Mit ‹ › um 0,1° bzw. 1° fein nachdrehen (gedrückt halten = weiterdrehen).</li>
      <li>Stärke am Regler wählen, dann <b>🎱 Stoßen</b>. Am Computer: ← → drehen (Umschalt = 1°), ↑ ↓ Stärke, Enter stößt.</li>
      <li>Die Linie zeigt den Weg der Weißen, die Geisterkugel den Treffpunkt, gelb den Weg der getroffenen Kugel bis zur Bande und gestrichelt, wohin die Weiße abprallt.</li></ul>
      <h3>8-Ball</h3><ul><li>Einer spielt die <b>Vollen</b> (1–7), der andere die <b>Halben</b> (9–15). Wer nach dem Anstoß als Erster eine Kugel versenkt, bekommt diese Farbe.</li>
      <li>Wer eine eigene Kugel versenkt (ohne Foul), bleibt dran.</li>
      <li>Wer alle eigenen Kugeln versenkt hat, spielt auf die <b>8</b>. Wer die 8 versenkt, gewinnt.</li></ul>
      <h3>Fouls</h3><ul><li>Weiße versenkt, keine Kugel getroffen oder zuerst eine fremde Kugel (bzw. die 8 zu früh) getroffen.</li>
      <li>Nach einem Foul hat der Gegner <b>Ball in der Hand</b>: Er legt die Weiße hin, wo er will.</li>
      <li>Die 8 zu früh oder mit Foul versenkt: verloren. Landet die 8 beim Anstoß, kommt sie zurück auf den Fußpunkt.</li></ul>`,
  },
  kegeln: {
    logo: ['KEGEL', 'BAHN'], scarf: '★ Alle Neune! ★', tag: 'In die Vollen · bis 4 auf der Bahn · online oder gegen Bots', live: 'bis 4 · live',
    solo: 'Gegen 1 bis 3 Bots – leicht, mittel oder Profi.', online: 'bis 4 auf der Bahn, Bots dazu möglich', pot: POT_ALL, patch: patch('🎳', 'Kegeln', 'Kegelbahn im Keller'),
    rules: `<h3>Schieben</h3><ul><li>Drei Tipps pro Kugel (wie beim Dart): <b>1.</b> Startstelle stoppen, <b>2.</b> Richtung stoppen, <b>3.</b> Kraft stoppen.</li>
      <li>Tippen auf die Bahn, auf den Knopf oder mit Leertaste/Enter. Im grünen Feld läuft die Kugel sauber – zu fest geschoben eiert sie.</li>
      <li>Wer nicht ins Feld rollt, landet in der Rinne: ein <b>Pudel</b> – 0 Holz.</li></ul>
      <h3>In die Vollen</h3><ul><li>Neun Kegel in der Raute, nach jeder Kugel stehen wieder alle.</li>
      <li>${KEGEL_RUNDEN} Runden, jede Runde ${KEGEL_WUERFE} Kugeln pro Spieler. Jeder umgefallene Kegel ist ein Holz.</li>
      <li><b>Alle Neune</b> = 9 Holz. Der <b>Kranz</b> (alle außer dem König in der Mitte) zählt sogar <b>12</b>.</li>
      <li>Tipp: Voll auf den Vorderkegel bringt wenig – besser knapp daneben „in die Gasse“.</li>
      <li>Wer am Ende die meisten Punkte hat, gewinnt den Topf. Bei Gleichstand gibt es ein Stechen.</li></ul>`,
  },
};
META.werbinich = {
  logo: ['WER BIN', 'ICH?'], scarf: '★ Zettel an die Stirn ★', tag: 'Figur für den Nachbarn ausdenken · Ja/Nein-Fragen · 2 bis 8', live: '2 bis 8 · live',
  solo: '', online: '2 bis 8 Leute, ohne Bots', pot: 'Ohne Einsatz – nur für den Spaß.', patch: patch('🤔', 'Wer bin ich?', 'Zettel-Runde'),
  rules: `<h3>Ausdenken</h3><ul><li>Jeder denkt sich eine Figur für seinen <b>Nachbarn</b> aus – echt oder erfunden, tot oder lebendig: Albert Einstein, Pumuckl, Darth Vader, die Queen …</li>
    <li>Du siehst die Figuren aller anderen, nur deine eigene nicht (wie ein Zettel an der Stirn).</li>
    <li>Bekannte Figuren mit kleinen Tippfehlern werden korrigiert („Albert Einstien“ → Albert Einstein).</li></ul>
    <h3>Fragen</h3><ul><li>Wer dran ist, stellt eine <b>Ja/Nein-Frage</b> über sich: „Bin ich ein Mensch?“, „Lebe ich noch?“</li>
    <li>Die anderen antworten mit Ja, Nein oder Weiß nicht – die Mehrheit zählt.</li>
    <li>Bei <b>Ja</b> darfst du weiterfragen, sonst ist der Nächste dran.</li></ul>
    <h3>Raten</h3><ul><li>„Bin ich Albert Einstein?“ oder einfach den Namen eintippen und „Raten“ drücken.</li>
    <li>Tippfehler, Nachname oder Spitzname reichen („Einstien“, „Einstein“, „Arnie“). Erkennt die Kneipe es nicht, stimmen die anderen ab, ob es zählt.</li>
    <li>Wer es zuerst errät, gewinnt. Gespielt wird, bis nur noch einer übrig ist.</li></ul>`,
};
const SKILLS: { value: BotSkill; label: string }[] = [{ value: 'leicht', label: 'Leicht' }, { value: 'mittel', label: 'Mittel' }, { value: 'schwer', label: 'Profi' }];
const DICE = ['', '⚀', '⚁', '⚂', '⚃', '⚄', '⚅'];
const COLORS = ['#ffb02e', '#3fc6ff', '#ff4f5e', '#7be07b', '#d38cff', '#ffe066'];

// Dart-Schwierigkeit = Tempo von Linien und Kraftbalken (Sekunden für einmal hin und zurück). Wird beim Erstellen
// des Tisches gewählt und gilt für alle am Tisch bis zum Ende – im Spiel lässt es sich nicht mehr ändern.
const DART_TEMPO: { value: DartTempo; label: string; name: string; s: number; hint: string }[] = [
  { value: 'langsam', label: '🐢 Leicht', name: 'Leicht', s: 3.0, hint: 'Linien und Kraftbalken laufen langsam.' },
  { value: 'mittel', label: '🎯 Mittel', name: 'Mittel', s: 2.0, hint: 'Linien und Kraftbalken laufen in normalem Tempo.' },
  { value: 'schnell', label: '🔥 Schwer', name: 'Schwer', s: 1.2, hint: 'Linien und Kraftbalken rasen – nur für ruhige Hände.' },
];
const STEP_TEXT = ['1/3 · Tippen, wenn die Linie links-rechts richtig steht', '2/3 · Tippen, wenn die Linie oben-unten richtig steht', '3/3 · Kraft: tippen, wenn der Balken im grünen Feld ist'];
/** Wie weit die Linien laufen (etwas über den Doppelring hinaus). */
const SWEEP = 1.1;
/** Kraft: im grünen Bereich (0,5 ± 0,08) fliegt der Pfeil genau, sonst zu hoch (zu fest) oder zu tief (zu schwach). */
const POWER_ZONE = 0.08;
/** Dreieck-Welle: läuft gleichmäßig von -1 nach 1 und zurück. */
const tri = (sec: number, period: number, ph: number) => { const p = ((sec / period + ph) % 1 + 1) % 1; return 1 - 4 * Math.abs(p - 0.5); };

interface Setup { stake: number; skill: BotSkill; bots: number; pub: boolean; ton: BotTon; tempo: DartTempo }
const setupKey = (g: TableGame) => `kneipe-tisch-${g}`;
function loadSetup(g: TableGame): Setup {
  let s: Partial<Setup> = {};
  try { s = JSON.parse(localStorage.getItem(setupKey(g)) || '{}'); } catch { /* egal */ }
  return {
    stake: TABLE_STAKES.includes(Number(s.stake)) ? Number(s.stake) : 0,
    skill: SKILLS.some((x) => x.value === s.skill) ? s.skill! : 'mittel',
    bots: Math.max(1, Math.min(5, Number(s.bots) || 2)),
    pub: s.pub !== false,
    ton: BOT_TONS.includes(s.ton as BotTon) ? s.ton! : 'frech',
    tempo: DART_TEMPOS.includes(s.tempo as DartTempo) ? s.tempo! : 'mittel',
  };
}

export interface TableActions {
  back: () => void;
  /** Tisch-Code aus einer Einladung: gleich beitreten. */
  join?: string;
  /** Zur Turnierseite (nach einem Turnierspiel). */
  turnier?: () => void;
}

/** Mäxchen- bzw. Dart-Seite: erst Auswahl (allein / online / Code), dann der Tisch. */
export function renderTableGame(app: HTMLElement, game: TableGame, act: TableActions): () => void {
  let v: TableView | null = null;
  let alive = true;
  let lastOpts: Record<string, unknown> | null = null;
  /** Alle Freunde (auch offline: deren Einladung wartet im Einladungen-Ordner). */
  let friends: FriendInfo[] = [];
  const setup = loadSetup(game);
  const maxBots = game === 'kegeln' ? 3 : 5;
  const save = () => localStorage.setItem(setupKey(game), JSON.stringify(setup));
  const me = () => currentAccount()?.id ?? '';
  // Dart: Werfen in drei Tipps – 1. senkrechte Linie (links/rechts) stoppen, 2. waagrechte Linie (oben/unten), 3. Kraft
  const dart = { stage: 0 as 0 | 1 | 2, x: 0, y: 0, t0: performance.now(), ph: Math.random(), key: '' };
  let raf = 0;
  let clock = 0;
  let open: TableInfo[] = [];
  let qrOpen = false;
  // Billard: der Tisch bleibt beim Neuzeichnen derselbe (die Kugeln rollen weiter)
  let board: BillardBoard | null = null;
  // Kegeln: die Bahn bleibt beim Neuzeichnen dieselbe
  let kboard: KegelBoard | null = null;
  // Wer bin ich?: Getipptes überlebt das Neuzeichnen
  const wd = werDraft();

  // ---------------------------------------------------------------- Menü (wie bei Leberschuss: Online, Solo, Regeln)
  let view: 'menu' | 'online' | 'solo' | 'rules' = act.join ? 'online' : 'menu';
  const M = META[game]!;
  const logo = (small = false) => `<div class="logo ${small ? 'small' : ''}"><div class="brand"><span class="leber">${M.logo[0]}</span><span class="schuss">${M.logo[1]}</span></div>${small ? '' : `${scarf(M.scarf)}<p class="tagline">${esc(M.tag)}</p>`}</div>`;
  const tonSeg = () => `<div class="setting"><div><b>Bot-Sprüche 💬</b><small>${setup.ton === 'derb' ? 'Ab 18: Die Bots beleidigen dich mit Namen und fluchen.' : setup.ton === 'frech' ? 'Die Bots sticheln und lästern.' : 'Die Bots sind lieb.'}</small></div>${segmented('ton', BOT_TONS.map((t) => ({ value: t, label: BOT_TON_LABEL[t] })), setup.ton)}</div>`;
  // Sprechblase des letzten Bot-Spruchs: 8 Sekunden lang (nach eigener Uhr, ab dem ersten Sehen)
  let talkN = 0, talkAt = 0;
  const talkHtml = () => {
    const k = v?.talk;
    if (!k) return '';
    if (k.n !== talkN) { talkN = k.n; talkAt = Date.now(); }
    if (Date.now() - talkAt > 8000) return '';
    return `<div class="botsay" role="status"><b>${esc(nameOf(k.by))}</b><span>${esc(k.text)}</span></div>`;
  };
  const tempoSeg = () => game !== 'dart' && game !== 'kegeln' ? '' : `<div class="setting"><div><b>Schwierigkeit ${game === 'kegeln' ? '🎳' : '🎯'}</b><small>${DART_TEMPO.find((x) => x.value === setup.tempo)!.hint} Gilt für das ganze Spiel.</small></div>${segmented('tempo', DART_TEMPO.map((x) => ({ value: x.value, label: x.label })), setup.tempo)}</div>`;
  const stakeSeg = () => segmented('stake', TABLE_STAKES.map((s) => ({ value: String(s), label: s ? String(s) : 'ohne' })), String(setup.stake));
  const drawSetup = () => {
    const a = currentAccount();
    keepScroll(app, `setup-${game}-${view}`);
    let body = '';
    if (view === 'menu') {
      body = `${logo()}
      <div class="card stack">${M.patch}
        <button class="btn primary big" data-view="online" type="button"><span class="badge"><span class="live"></span>${esc(M.live)}</span>🍻 Online spielen<small>Mit Freunden und dem Stammtisch – jeder am eigenen Handy oder PC</small></button>
        ${M.solo ? `<button class="btn big" data-view="solo" type="button"><span class="badge cyan">Training</span>🤖 Solo gegen Bots<small>${esc(M.solo)}</small></button>` : ''}
        ${tempoSeg()}
        ${game === 'dart' ? '<button class="btn" data-new="uhr" type="button">🕐 Rund um die Uhr üben<small>Allein: 1 bis 20, dann Bull – je weniger Pfeile, desto mehr Korken</small></button>' : ''}
      </div>
      <div class="card stack">
        <div class="hrow"><span class="muted">Deine Korken</span>${korkenPill(a)}</div>
        <div class="row"><button class="btn ghost" data-view="rules" type="button">📜 Regeln</button><button class="btn ghost" id="back" type="button">← Kneipe</button></div>
      </div>
      <p class="footnote">Gespielt wird um Korken – Spielgeld ohne echten Wert. Prost mit Verstand. 🍺</p>`;
    } else if (view === 'online') {
      body = `${logo(true)}
      <div class="card stack"><h2>🍻 Online spielen</h2>
        ${a ? `<div class="acctbar">${avatarHtml(a.name, a.avatar, 'small')}<div class="who"><b>${esc(a.name)}</b></div>${korkenPill(a)}</div>` : ''}
        <p class="muted small-note" style="margin:0">Tisch aufmachen und Freunde oder den Stammtisch einladen – per Code, Link oder QR-Code (${esc(M.online)}). Läuft ein Spiel schon, kannst du zuschauen und wetten.</p>
        ${game === 'werbinich' ? '' : `<div class="setting"><span>Einsatz (Korken)</span>${stakeSeg()}</div>`}
        <div class="setting"><span>Sichtbar</span>${segmented('pub', [{ value: 'an', label: 'Öffentlich' }, { value: 'aus', label: 'Privat' }], setup.pub ? 'an' : 'aus')}</div>
        ${tempoSeg()}
        ${game === 'werbinich' ? '' : tonSeg()}
        <button class="btn primary" data-new="online" type="button">➕ Neuen Tisch erstellen</button>
        <div class="divider">offene Tische</div>
        <ul class="rooms" id="opentables"><li class="muted">Suche Tische…</li></ul>
        <div class="divider">oder mit Code beitreten</div>
        <form class="cform" id="joinform"><input id="tcode" class="text code" maxlength="5" placeholder="CODE" value="${esc(act.join ?? '')}" autocapitalize="characters" autocomplete="off"><button class="btn primary joinbtn" type="submit">Beitreten</button></form>
        <button class="btn ghost" data-view="menu" type="button">← Zurück</button></div>`;
    } else if (view === 'solo') {
      const many = game === 'maexchen' || game === 'kegeln';
      body = `<div class="card stack"><h2>🤖 Solo gegen Bots</h2>
        <p class="muted" style="margin:0;font-size:14px">${esc(M.solo)}</p>
        ${many ? `<div class="setting"><div><b>Bots</b><small>Wie viele sitzen mit am Tisch</small></div>${stepper('bots', Math.min(setup.bots, maxBots), 1, maxBots)}</div>` : ''}
        <div><label class="field">Stärke der Bots</label>${segmented('skill', SKILLS, setup.skill)}</div>
        ${tempoSeg()}
        ${tonSeg()}
        <div class="setting"><div><b>Einsatz (Korken)</b><small>${esc(M.pot)}</small></div>${stakeSeg()}</div>
        <button class="btn primary" data-new="${game === 'dart' ? 'bot' : 'solo'}" type="button">Spiel starten</button>
        <button class="btn ghost" data-view="menu" type="button">← Zurück</button></div>`;
    } else {
      body = `<div class="card rules"><h2>📜 Regeln: ${GAME_TITLE[game]}</h2>${M.rules}
        <button class="btn ghost" data-view="menu" type="button" style="margin-top:14px">← Zurück</button></div>`;
    }
    app.innerHTML = `<div class="screen">${WALL}${body}</div>`;
    app.querySelector<HTMLButtonElement>('#back')?.addEventListener('click', () => { stop(); act.back(); });
    app.querySelectorAll<HTMLButtonElement>('[data-view]').forEach((b) => (b.onclick = () => {
      view = b.dataset.view as typeof view;
      watchTables(view === 'online' ? game : null);
      drawSetup();
      app.querySelector('.screen')?.scrollTo(0, 0);
    }));
    wireControls(app, (name, val) => {
      if (name === 'stake') setup.stake = Number(val);
      if (name === 'skill') setup.skill = val as BotSkill;
      if (name === 'pub') setup.pub = val === 'an';
      if (name === 'ton') setup.ton = val as BotTon;
      if (name === 'tempo') setup.tempo = val as DartTempo;
      save(); drawSetup();
    }, (name, d) => { if (name === 'bots') setup.bots = Math.max(1, Math.min(maxBots, setup.bots + d)); save(); drawSetup(); });
    app.querySelectorAll<HTMLButtonElement>('[data-new]').forEach((b) => (b.onclick = () => {
      const kind = b.dataset.new!;
      const opts: Record<string, unknown> = { game, stake: setup.stake, skill: setup.skill, bots: setup.bots, solo: kind !== 'online', public: setup.pub, ton: setup.ton, tempo: setup.tempo, mode: kind === 'uhr' ? 'uhr' : '301' };
      if (kind === 'uhr') opts.stake = 0;
      create(opts);
    }));
    const jf = app.querySelector<HTMLFormElement>('#joinform');
    if (jf) jf.onsubmit = (e) => { e.preventDefault(); join(jf.querySelector<HTMLInputElement>('#tcode')!.value); };
    if (view === 'online') { paintOpen(); watchTables(game); }
  };

  function paintOpen() {
    const list = app.querySelector<HTMLElement>('#opentables');
    if (!list) return;
    list.innerHTML = open.length
      ? open.map((r) => `<li><span class="rc">${esc(r.code)}</span>${avatarHtml(r.host, r.hostAvatar, 'small')}
          <span class="ri"><b>${esc(r.host)}s Tisch</b><small>${r.running ? 'läuft · ' : ''}${r.players}/${r.max} am Tisch${r.bots ? ` · ${r.bots} ${r.bots === 1 ? 'Bot' : 'Bots'}` : ''}${r.stake ? ` · Einsatz ${fmtKorken(r.stake)}` : ' · ohne Einsatz'}</small></span>
          ${r.running ? `<button class="btn small joinbtn" data-watch="${esc(r.code)}" type="button">👀 Zuschauen</button>` : `<button class="btn small primary joinbtn" data-open="${esc(r.code)}" type="button">Beitreten</button>`}</li>`).join('')
      : '<li class="muted">Gerade ist kein öffentlicher Tisch offen. Mach einfach selbst einen auf!</li>';
    list.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) => (b.onclick = () => join(b.dataset.open!)));
    list.querySelectorAll<HTMLButtonElement>('[data-watch]').forEach((b) => (b.onclick = () => call('st:watch', { code: b.dataset.watch })));
  }

  async function create(opts: Record<string, unknown>) {
    const stakeTxt = Number(opts.stake) ? ` Einsatz: ${fmtKorken(Number(opts.stake))}.` : '';
    if (opts.solo && Number(opts.stake) && !confirm(`Losspielen?${stakeTxt}`)) return;
    lastOpts = opts;
    const r = await call('st:create', opts);
    if (!r.ok) return;
  }
  async function join(code: string) {
    const c = code.trim().toUpperCase();
    if (!c) return;
    await call('st:join', { code: c });
  }

  // ---------------------------------------------------------------- Tisch
  const nameOf = (id: string | null) => v?.players.find((p) => p.id === id)?.name ?? '?';
  const myTurn = () => !!v && v.phase === 'play' && v.turn === me();
  const secsLeft = () => (v?.deadline ? Math.max(0, Math.ceil((v.deadline - Date.now()) / 1000)) : null);

  const playersHtml = () => `<ul class="tplayers">${v!.players.map((p, i) => {
    const turn = v!.phase === 'play' && v!.turn === p.id;
    const bg = v!.bGroups?.[p.id];
    const status = v!.game === 'werbinich'
      ? werChip(v!, p.id, me())
      : v!.game === 'billard'
      ? (v!.phase === 'lobby' ? '' : bg ? `<span class="bchip">${bg === 'voll' ? '● Volle' : '◐ Halbe'} · ${(v!.bBalls ?? []).filter((b, n) => b && groupOf(n) === bg).length}</span>` : '<span class="bchip muted">offen</span>')
      : v!.game === 'kegeln'
      ? (v!.phase === 'lobby' ? '' : `<b class="rest">${(p.kegel ?? []).reduce((a, b) => a + b, 0)}</b>`)
      : v!.game === 'maexchen'
      ? (v!.phase === 'lobby' ? '' : `<span class="lives">${'🟤'.repeat(p.lives ?? 0)}${'⚪'.repeat(Math.max(0, 3 - (p.lives ?? 0)))}</span>`)
      : (v!.phase === 'lobby' ? '' : v!.mode === '301' ? `<b class="rest">${p.rest}</b>` : `<b class="rest">→ ${UHR_TARGETS[p.rest ?? 0] === 25 ? 'Bull' : UHR_TARGETS[p.rest ?? 0] ?? '✓'}</b>`);
    return `<li class="${turn ? 'turn' : ''} ${p.connected ? '' : 'off'} ${v!.game === 'maexchen' && v!.phase !== 'lobby' && !p.lives ? 'out' : ''}">
      <span class="pdot" style="background:${COLORS[i % COLORS.length]}"></span>${p.bot ? '<span class="ava small botava">🤖</span>' : avatarHtml(p.name, p.avatar, 'small')}
      <span class="pname">${esc(p.name)}${wantedChip(p.wanted)}${p.id === me() ? ' <small>(du)</small>' : ''}${p.id === v!.host && !v!.solo ? ' <small>👑</small>' : ''}${v!.game === 'dart' && v!.phase !== 'lobby' ? `<small>${p.darts ?? 0} ${p.darts === 1 ? 'Pfeil' : 'Pfeile'}</small>` : ''}</span>${status}${p.bot && v!.phase === 'lobby' && v!.host === me() ? `<button class="btn small ghost unbot" data-unbot="${esc(p.id)}" type="button" title="Bot wegschicken" aria-label="${esc(p.name)} wegschicken">✕</button>` : ''}</li>`;
  }).join('')}</ul>`;

  /** Ergebnis des letzten Aufdeckens: stimmte die Ansage oder war es ein Bluff? */
  const revealHtml = (r: NonNullable<TableView['reveal']>) => {
    const actual = maexValue(r.dice[0], r.dice[1]);
    const truth = maexRank(actual) >= maexRank(r.said);
    const teller = esc(nameOf(r.by));
    const loser = `<b>${esc(nameOf(r.loser))}</b> verliert ${r.lost === 2 ? 'zwei Deckel' : 'einen Deckel'}`;
    const text = truth
      ? actual === r.said
        ? `Aufgedeckt: wirklich <b>${maexName(actual)}</b> – ${teller} hat nicht gelogen. ${loser}.`
        : `Aufgedeckt: sogar <b>${maexName(actual)}</b> (angesagt: ${maexName(r.said)}) – ${teller} hat nicht gelogen. ${loser}.`
      : `Aufgedeckt: nur <b>${maexName(actual)}</b>, angesagt war ${maexName(r.said)} – ${teller} hat geblufft! ${loser}.`;
    return `<div class="reveal ${truth ? 'truth' : 'bluff'}">${DICE[r.dice[0]]}${DICE[r.dice[1]]} <span>${text}</span></div>`;
  };

  const maexHtml = () => {
    const t = v!;
    const said = t.said ? `<div class="said">Ansage von <b>${esc(nameOf(t.said.by))}</b>: <span class="big">${maexName(t.said.value)}</span></div>` : '';
    const rv = t.reveal ? revealHtml(t.reveal) : '';
    let actions = '';
    if (myTurn()) {
      if (t.step === 'roll') actions = `<button class="btn primary big" data-a="roll" type="button">🎲 Würfeln</button>`;
      else if (t.step === 'announce' && t.myDice) {
        const actual = maexValue(t.myDice[0], t.myDice[1]);
        const min = t.said ? maexRank(t.said.value) : 0;
        actions = `<div class="mydice">${DICE[t.myDice[0]]}${DICE[t.myDice[1]]}<small>Dein Wurf: <b>${maexName(actual)}</b> – nur du siehst ihn.</small></div>
          <label class="field">Was sagst du an?${t.said ? ` (mehr als ${maexName(t.said.value)})` : ''}</label>
          <div class="maexgrid">${MAEX_VALUES.map((x) => `<button class="btn small ${x === actual ? 'primary' : ''}" data-say="${x}" type="button" ${maexRank(x) <= min ? 'disabled' : ''}>${maexName(x)}</button>`).join('')}</div>`;
      } else if (t.step === 'decide' && t.said) {
        actions = `<div class="row"><button class="btn" data-a="believe" type="button">👍 Glauben${t.said.value === 21 ? '<small>Deckel abgeben</small>' : '<small>und selbst würfeln</small>'}</button>
          <button class="btn primary" data-a="reveal" type="button">🔍 Aufdecken!<small>Gelogen?</small></button></div>`;
      }
    } else if (t.phase === 'play') actions = `<p class="center muted" style="margin:0">${esc(nameOf(t.turn))} ${t.step === 'announce' ? 'überlegt die Ansage …' : t.step === 'decide' ? 'überlegt: glauben oder aufdecken?' : 'würfelt …'}</p>`;
    return `${rv}${said}${actions}`;
  };

  /** Billard: Farben, Tisch (Platzhalter für den Canvas), Hinweis, letzter Stoß. */
  const billHtml = () => {
    const t = v!;
    const g = t.bGroups;
    const groups = g
      ? t.players.map((p) => `<span class="${p.id === me() ? 'mine' : ''}">${esc(p.id === me() ? 'Du' : p.name)}: ${g[p.id] === 'voll' ? '● Volle (1–7)' : '◐ Halbe (9–15)'}</span>`).join('')
      : '<span class="muted">Offener Tisch – wer zuerst eine Kugel versenkt, bekommt ihre Farbe.</span>';
    const turn = t.phase === 'play' && !myTurn() ? `<p class="center muted" style="margin:0">${esc(nameOf(t.turn))} ist dran${t.bInHand ? ' (Ball in der Hand)' : ''} …</p>` : '';
    return `<div class="bgroups">${groups}</div><div class="billwrap" id="bboard"></div><p class="billhint" id="bhint"></p>${turn}${t.bLast ? `<p class="blast">🎱 ${esc(t.bLast)}</p>` : ''}`;
  };

  /** Kegeln: Bahn (Platzhalter für den Canvas) und Tafel mit allen Kugeln. */
  const kegelHtml = () => {
    const t = v!;
    const runden = Math.max(KEGEL_RUNDEN, t.kRunde ?? 1);
    const cell = (xs: number[], r: number) => {
      const part = xs.slice(r * KEGEL_WUERFE, (r + 1) * KEGEL_WUERFE);
      return `<td>${part.map((n) => `<span class="${n >= 9 ? 'k9' : n === 0 ? 'k0' : ''}">${n}</span>`).join('') || '<span class="muted">–</span>'}</td>`;
    };
    const tafel = `<table class="kegeltafel"><thead><tr><th></th>${Array.from({ length: runden }, (_, r) => `<th>${r < KEGEL_RUNDEN ? `R${r + 1}` : 'Stechen'}</th>`).join('')}<th>Σ</th></tr></thead>
      <tbody>${t.players.map((p) => { const xs = p.kegel ?? []; return `<tr class="${t.turn === p.id ? 'turn' : ''}"><th>${esc(p.id === me() ? 'Du' : p.name)}</th>${Array.from({ length: runden }, (_, r) => cell(xs, r)).join('')}<td><b>${xs.reduce((a, b) => a + b, 0)}</b></td></tr>`; }).join('')}</tbody></table>`;
    const meP = t.players.find((p) => p.id === me());
    const n = meP ? (meP.kegel?.length ?? 0) - ((t.kRunde ?? 1) - 1) * KEGEL_WUERFE + 1 : 0;
    const head = t.phase !== 'play' ? ''
      : myTurn() ? `<p class="center" style="margin:0"><b>Du bist dran</b> – Kugel ${Math.min(Math.max(1, n), KEGEL_WUERFE)}/${KEGEL_WUERFE} · ${(t.kRunde ?? 1) > KEGEL_RUNDEN ? 'Stechen' : `Runde ${t.kRunde}/${KEGEL_RUNDEN}`}</p>`
      : `<p class="center muted" style="margin:0">${esc(nameOf(t.turn))} schiebt … · ${(t.kRunde ?? 1) > KEGEL_RUNDEN ? 'Stechen' : `Runde ${t.kRunde}/${KEGEL_RUNDEN}`}</p>`;
    return `${head}<div class="kegelwrap" id="kboard"></div>${tafel}`;
  };

  const dartHtml = () => {
    const t = v!;
    const meP = t.players.find((p) => p.id === me());
    const n = (t.throws?.length ?? 0) + 1;
    const target = t.mode === 'uhr' && meP ? UHR_TARGETS[meP.rest ?? 0] : null;
    const last = t.lastTurn ? `<small class="muted">Letzte Aufnahme ${esc(nameOf(t.lastTurn.by))}: ${t.lastTurn.throws.map((x) => x.hit.label).join(' · ')}${t.lastTurn.bust ? ' – überworfen!' : ''}</small>` : '';
    const cur = t.throws?.length ? `<div class="throws">${t.throws.map((x) => `<span>${x.hit.label}</span>`).join('')}</div>` : '';
    const hint = myTurn() ? `<p class="center" style="margin:0"><b>Du bist dran</b> – Pfeil ${Math.min(n, 3)}/3${target ? ` · Ziel: <b>${target === 25 ? 'Bull' : target}</b>` : meP && t.mode === '301' ? ` · Rest <b>${meP.rest}</b>` : ''}</p>
      <p class="center dstep" id="dstep" style="margin:0">${STEP_TEXT[dart.stage]}</p>
      <div class="dpow" id="dpow" aria-hidden="true"><div class="dzone"></div><div class="dmark" id="dmark"></div></div>
      <button class="btn primary dhold" id="dhold" type="button">🎯 Tippen</button>`
      : t.phase === 'play' ? `<p class="center muted" style="margin:0">${esc(nameOf(t.turn))} wirft…</p>` : '';
    return `<div class="dartwrap"><canvas id="board" class="dartboard"></canvas></div>${hint}${cur}${last}`;
  };

  const inviteLink = (code: string) => `${location.origin}${location.pathname}?tisch=${code}&spiel=${game}`;
  const tableQr = (code: string) => {
    let svg = '';
    try { svg = qrSvg(inviteLink(code), `QR-Code für Tisch ${code}`); } catch { return ''; }
    return `<div class="qrwrap ${qrOpen ? '' : 'hidden'}" id="tqr">${svg}<small>Mit der Handy-Kamera scannen</small></div>`;
  };

  const drawTable = () => {
    const t = v!;
    const a = currentAccount();
    const host = t.host === me();
    const winner = t.winner ? t.players.find((p) => p.id === t.winner) : null;
    const playing = t.players.some((p) => p.id === me());
    keepScroll(app, `table-${t.code}`);
    const left = secsLeft();
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">${GAME_TITLE[t.game]}${t.game === 'dart' ? ` · ${t.mode === 'uhr' ? 'Rund um die Uhr' : '301'}` : ''}</h2>${korkenPill(a)}</div>
        <div class="ttags">${t.solo ? `<span class="tag">${t.players.some((p) => p.bot) ? 'gegen Bots' : 'allein'}</span>` : `<span class="tag">Tisch ${esc(t.code)}</span>`}${(t.game === 'dart' || t.game === 'kegeln') && t.dTempo ? `<span class="tag">${DART_TEMPO.find((x) => x.value === t.dTempo)!.label}</span>` : ''}${t.stake ? `<span class="tag">Einsatz ${fmtKorken(t.stake)}</span>` : ''}${t.pot ? `<span class="tag">Topf ${fmtKorken(t.pot)}</span>` : ''}${t.watching ? '<span class="tag">👀 Du schaust zu</span>' : ''}${t.watchers ? `<span class="tag" title="Zuschauer">👀 ${t.watchers}</span>` : ''}
          ${t.phase === 'play' && left !== null ? `<span class="tag tclock" id="clock">⏱ ${left} s</span>` : ''}</div>
        ${playersHtml()}</div>
      ${t.phase === 'lobby' && t.tourney ? `<div class="card stack center"><h2 style="margin:0">🏆 ${esc(t.tourney)}</h2>
          <p style="margin:0">${t.watching ? 'Du schaust zu. Das Spiel beginnt, sobald beide Spieler da sind.' : t.players.length < 2 ? 'Du bist da – jetzt fehlt nur noch dein Gegner. Sobald er sich hinsetzt, geht es los.' : 'Gleich geht es los …'}</p>
          <p class="muted small-note" style="margin:0">Wer nach 5 Minuten nicht da ist, verliert kampflos.</p></div>`
      : t.phase === 'lobby' ? `<div class="card stack"><label class="field center">Tisch-Code</label><div class="roomcode tcode">${esc(t.code)}</div>
          <p class="muted small-note center" style="margin:0">${t.players.length}/${t.max} am Tisch · ${t.isPublic ? 'öffentlich: steht in der Liste der offenen Tische' : 'privat: nur mit Code, Link, QR-Code oder Einladung'}${t.stake ? ` · Beim Start zahlt jeder ${fmtKorken(t.stake)} in den Topf.` : ''}</p>
          <div class="row"><button class="btn small" id="tshare" type="button">🔗 Link teilen</button><button class="btn small ghost" id="tqrbtn" type="button">📱 QR-Code</button></div>
          ${tableQr(t.code)}
          ${host ? `<div class="setting"><span>Sichtbar</span>${segmented('tpub', [{ value: 'an', label: 'Öffentlich' }, { value: 'aus', label: 'Privat' }], t.isPublic ? 'an' : 'aus')}</div>` : ''}</div>
        <div class="card stack"><h3>📣 Leute an den Tisch holen</h3>
          <button class="btn" id="invtisch" type="button" ${a?.tisch ? '' : 'disabled'}>📣 Ganzen Stammtisch einladen${a?.tisch ? '' : '<small>Du sitzt an keinem Stammtisch</small>'}</button>
          <h3 style="margin:4px 0 0">👥 Freunde einladen</h3>
          <div id="friendinv">${friends.length ? `<ul class="flist">${friends.map((f) => friendRow(f, t.players.some((p) => p.id === f.id) ? '<span class="tag">am Tisch</span>'
            : `<button class="btn small ${f.online ? 'primary' : 'ghost'}" data-inv="${f.id}" data-name="${esc(f.name)}" data-on="${f.online ? 1 : 0}" type="button" title="${f.online ? 'Einladung schicken' : 'Offline – die Einladung wartet im Einladungen-Ordner'}">Einladen</button>`)).join('')}</ul>
            <p class="muted small-note" style="margin:0">Auch wer offline ist, findet die Einladung später unter 📨 Einladungen (und bekommt eine Mitteilung aufs Handy, wenn eingeschaltet).</p>` : '<p class="muted small-note" style="margin:0">Noch keine Freunde – unter 👥 in der Kneipe kannst du welche anfragen.</p>'}</div>
          ${host ? `${game === 'werbinich' ? '<p class="muted small-note center" style="margin:0">Ohne Bots – holt Leute an den Tisch (2 bis 8).</p>' : `<div class="setting"><span>Bot dazu</span>${segmented('addbot', SKILLS, '')}</div>`}
            <button class="btn primary" id="start" type="button" ${t.players.length < 2 ? 'disabled' : ''}>▶️ Starten</button>` : `<p class="center muted" style="margin:0">${esc(nameOf(t.host))} startet das Spiel.</p>`}</div>`
        : t.phase === 'over' ? `<div class="card stack center">${talkHtml()}<h2 style="margin:0">${winner ? `🏆 ${esc(winner.name)} gewinnt!` : 'Spiel vorbei'}</h2>
          ${winner?.id === me() && t.pot ? `<p style="margin:0">Der Topf gehört dir: <b>+${fmtKorken(t.pot)}</b></p>` : ''}
          ${t.game === 'dart' && t.mode === 'uhr' ? `<p style="margin:0">${t.players[0]?.darts ?? 0} Pfeile</p>` : ''}
          ${t.game === 'dart' ? dartHtml() : ''}
          ${t.game === 'billard' ? billHtml() : ''}
          ${t.game === 'kegeln' ? kegelHtml() : ''}
          ${t.game === 'werbinich' ? werHtml(t, me(), nameOf, wd) : ''}
          ${t.solo && lastOpts ? '<button class="btn primary" id="again" type="button">🔁 Nochmal</button>' : ''}
          ${t.tourney && act.turnier ? '<button class="btn primary" id="toturnier" type="button">🏆 Zum Turnierbaum</button>' : ''}</div>`
          : `<div class="card stack">${talkHtml()}${t.game === 'maexchen' ? maexHtml() : t.game === 'billard' ? billHtml() : t.game === 'kegeln' ? kegelHtml() : t.game === 'werbinich' ? werHtml(t, me(), nameOf, wd) : dartHtml()}</div>`}
      <div class="card stack"><h3>📜 Verlauf</h3><ul class="tlog">${t.log.slice().reverse().map((l) => `<li>${esc(l)}</li>`).join('')}</ul>
        <button class="btn ghost" id="leave" type="button">${t.watching ? '👀 Zuschauen beenden' : t.phase === 'play' && !t.players.find((p) => p.id === me())?.lives && t.game === 'maexchen' ?'🚪 Tisch verlassen' : t.phase === 'play' ? '🏳️ Aufgeben und gehen' : '🚪 Tisch verlassen'}</button></div></div>`;
    wireTable();
    if (t.game === 'dart') paintBoard();
    if (t.game === 'werbinich') wireWer(app, t, wd, (x) => call('st:act', x), drawTable);
    if (t.game === 'billard' && t.phase !== 'lobby') {
      board ??= new BillardBoard(
        async (angle, power, place) => {
          const r = await call('st:act', { type: 'shoot', angle, power, ...(place ? { x: place.x, y: place.y } : {}) });
          if (!r.ok) board?.unlock();
        },
        (text) => { const el = app.querySelector('#bhint'); if (el) el.textContent = text; },
      );
      board.mount(app.querySelector<HTMLElement>('#bboard'));
      board.update(t, me());
    }
    if (t.game === 'kegeln' && t.phase !== 'lobby') {
      kboard ??= new KegelBoard(
        async (x, angle, power) => {
          const r = await call('st:act', { type: 'bowl', x, angle, power });
          if (!r.ok) kboard?.unlock();
        },
        period,
      );
      kboard.mount(app.querySelector<HTMLElement>('#kboard'));
      kboard.update(t, me());
    }
  };

  function wireTable() {
    const t = v!;
    app.querySelector<HTMLButtonElement>('#leave')!.onclick = async () => {
      const meP = t.players.find((p) => p.id === me());
      const done = t.game === 'maexchen' && !meP?.lives;
      if (t.phase === 'play' && !done && !t.watching && !confirm(t.stake ? 'Aufgeben? Dein Einsatz bleibt im Topf.' : 'Aufgeben und gehen?')) return;
      await request('st:leave');
      v = null;
      setTurnierSperre(false);
      drawSetup();
    };
    app.querySelector<HTMLButtonElement>('#again')?.addEventListener('click', () => create(lastOpts!));
    app.querySelector<HTMLButtonElement>('#start')?.addEventListener('click', () => call('st:start'));
    app.querySelector<HTMLButtonElement>('#toturnier')?.addEventListener('click', () => { void call('st:leave'); stop(); act.turnier?.(); });
    app.querySelectorAll<HTMLButtonElement>('[data-seg="addbot"]').forEach((b) => (b.onclick = () => call('st:bot', { skill: b.dataset.val })));
    app.querySelectorAll<HTMLButtonElement>('[data-unbot]').forEach((b) => (b.onclick = () => call('st:unbot', { id: b.dataset.unbot })));
    app.querySelectorAll<HTMLButtonElement>('[data-seg="tpub"]').forEach((b) => (b.onclick = () => call('st:public', { on: b.dataset.val === 'an' })));
    app.querySelector<HTMLButtonElement>('#tqrbtn')?.addEventListener('click', () => { qrOpen = !qrOpen; app.querySelector('#tqr')?.classList.toggle('hidden', !qrOpen); });
    app.querySelector<HTMLButtonElement>('#tshare')?.addEventListener('click', async () => {
      const url = inviteLink(t.code);
      const text = `Komm an meinen ${GAME_TITLE[game].replace(/^\S+\s/, '').replace('?', '')}-Tisch – Code ${t.code}`;
      try {
        if (navigator.share) await navigator.share({ title: 'Kneipe', text, url });
        else { await navigator.clipboard.writeText(url); toast('Link kopiert 📋', 'info'); }
      } catch { /* abgebrochen */ }
    });
    app.querySelector<HTMLButtonElement>('#invtisch')?.addEventListener('click', async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      const r = await call('st:inviteTisch');
      if (r.ok) toast(r.sent ? `Einladung an den Stammtisch – liegt bei ${r.sent} im Einladungen-Ordner${r.reached ? `, ${r.reached} gerade online` : ''} 🍻` : 'Außer dir ist gerade keiner vom Stammtisch frei.', 'info');
      setTimeout(() => { if (b.isConnected) b.disabled = false; }, 30_000);
    });
    app.querySelectorAll<HTMLButtonElement>('[data-inv]').forEach((b) => (b.onclick = async () => {
      b.disabled = true;
      const r = await call('st:invite', { id: b.dataset.inv });
      if (r.ok) { b.textContent = 'Eingeladen ✓'; toast(r.online ? 'Einladung verschickt' : `${b.dataset.name} ist offline – die Einladung wartet im Einladungen-Ordner 📨`, 'info'); } else b.disabled = false;
    }));
    // Mäxchen
    app.querySelector<HTMLButtonElement>('[data-a="roll"]')?.addEventListener('click', () => move({ type: 'roll' }));
    app.querySelector<HTMLButtonElement>('[data-a="believe"]')?.addEventListener('click', () => move({ type: 'decide', reveal: false }));
    app.querySelector<HTMLButtonElement>('[data-a="reveal"]')?.addEventListener('click', () => move({ type: 'decide', reveal: true }));
    app.querySelectorAll<HTMLButtonElement>('[data-say]').forEach((b) => (b.onclick = () => move({ type: 'announce', value: Number(b.dataset.say) })));
    // Dart
    const c = app.querySelector<HTMLCanvasElement>('#board');
    if (c && t.phase === 'play') {
      // Tippen auf die Scheibe oder den Knopf (oder Leertaste) stoppt den nächsten Schritt
      c.onpointerdown = (e) => { e.preventDefault(); tap(); };
      const hold = app.querySelector<HTMLButtonElement>('#dhold');
      if (hold) hold.onpointerdown = (e) => { e.preventDefault(); tap(); };
    }
  }

  let moving = false;
  async function move(d: object) {
    if (moving) return;
    moving = true;
    await call('st:act', d);
    moving = false;
  }

  // ---------------------------------------------------------------- Dartscheibe
  const boardScale = (size: number) => size / 2 / (DART_R.board * 1.02);
  /** 🌿 Marihuana: ganz entspannt – Linien und Kraftbalken laufen deutlich langsamer. */
  const period = () => (DART_TEMPO.find((x) => x.value === v?.dTempo) ?? DART_TEMPO[1]).s * (wirkt('gras') ? 1.8 : 1);
  /** Wo die laufende Linie / der Kraftbalken gerade steht. */
  const sweep = () => tri((performance.now() - dart.t0) / 1000, dart.stage === 2 ? period() * 0.8 : period(), dart.ph) * (dart.stage === 2 ? 1 : SWEEP);
  /** Neuer Wurf / neuer Spieler: wieder bei Schritt 1 anfangen. */
  const syncDart = () => {
    const key = v ? `${v.turn}|${v.throws?.length ?? 0}|${v.lastTurn?.throws.length ?? 0}` : '';
    if (key !== dart.key) { dart.key = key; dart.stage = 0; dart.t0 = performance.now(); dart.ph = Math.random(); }
  };
  /** Kraft 0…1: in der Mitte genau, sonst fliegt der Pfeil zu hoch (zu fest) oder zu tief (zu schwach). */
  const powerOff = (val: number) => {
    const err = (val + 1) / 2 - 0.5;
    return Math.abs(err) > POWER_ZONE ? Math.sign(err) * (Math.abs(err) - POWER_ZONE) * 1.1 : 0;
  };
  const tap = () => {
    if (!myTurn() || moving) return;
    const val = sweep();
    if (dart.stage === 0) { dart.x = val; dart.stage = 1; }
    else if (dart.stage === 1) { dart.y = val; dart.stage = 2; }
    else {
      const x = dart.x, y = dart.y - powerOff(val);
      dart.stage = 0;
      move({ type: 'throw', x, y });
    }
    dart.t0 = performance.now(); dart.ph = Math.random();
    const st = app.querySelector('#dstep');
    if (st) st.textContent = STEP_TEXT[dart.stage];
    if (navigator.vibrate) try { navigator.vibrate(12); } catch { /* egal */ }
  };
  function paintBoard() {
    const c = app.querySelector<HTMLCanvasElement>('#board');
    if (!c || !v) return;
    const dpr = Math.min(3, window.devicePixelRatio || 1);
    const size = c.clientWidth || 320;
    if (c.width !== Math.round(size * dpr)) { c.width = Math.round(size * dpr); c.height = Math.round(size * dpr); }
    const g = c.getContext('2d')!;
    const k = boardScale(size) * dpr;
    g.setTransform(k, 0, 0, k, (size * dpr) / 2, (size * dpr) / 2);
    g.clearRect(-2, -2, 4, 4);
    // Scheibe
    g.fillStyle = '#141414';
    g.beginPath(); g.arc(0, 0, DART_R.board, 0, Math.PI * 2); g.fill();
    const wedge = (r0: number, r1: number, i: number, col: string) => {
      const a0 = ((-90 + i * 18 - 9) * Math.PI) / 180, a1 = ((-90 + i * 18 + 9) * Math.PI) / 180;
      g.fillStyle = col;
      g.beginPath(); g.arc(0, 0, r1, a0, a1); g.arc(0, 0, r0, a1, a0, true); g.closePath(); g.fill();
    };
    for (let i = 0; i < 20; i++) {
      const dark = i % 2 === 0;
      const single = dark ? '#1d1d1d' : '#efe2bf', ring = dark ? '#d2312b' : '#1e8a43';
      wedge(DART_R.outerBull, DART_R.doubleOut, i, ring);
      wedge(DART_R.outerBull, DART_R.doubleIn, i, single);
      wedge(DART_R.tripleIn, DART_R.tripleOut, i, ring);
    }
    g.fillStyle = '#1e8a43'; g.beginPath(); g.arc(0, 0, DART_R.outerBull, 0, Math.PI * 2); g.fill();
    g.fillStyle = '#d2312b'; g.beginPath(); g.arc(0, 0, DART_R.bull, 0, Math.PI * 2); g.fill();
    // Drähte
    g.strokeStyle = 'rgba(200,200,200,.35)'; g.lineWidth = 0.006;
    for (const r of [DART_R.outerBull, DART_R.tripleIn, DART_R.tripleOut, DART_R.doubleIn, DART_R.doubleOut]) { g.beginPath(); g.arc(0, 0, r, 0, Math.PI * 2); g.stroke(); }
    // Zahlen
    g.fillStyle = '#fff'; g.font = '600 0.13px "Pixelify Sans", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle';
    DART_SEGMENTS.forEach((n, i) => {
      const a = (i * 18 * Math.PI) / 180;
      g.fillText(String(n), Math.sin(a) * 1.15, -Math.cos(a) * 1.15);
    });
    // Zielfelder deutlich zeigen: Rest der Scheibe abdunkeln, Ziel leuchtend umranden
    const meP = v.players.find((p) => p.id === me());
    if (meP && v.phase === 'play' && myTurn()) {
      const zones = targetZones(meP.rest ?? 0);
      if (zones.length) {
        const t = (performance.now() % 1200) / 1200;
        const pulse = 0.55 + 0.45 * Math.sin(t * Math.PI * 2);
        g.fillStyle = 'rgba(0,0,0,0.55)';
        g.beginPath(); g.arc(0, 0, DART_R.doubleOut, 0, Math.PI * 2); g.fill();
        for (const z of zones) {
          const path = () => {
            g.beginPath();
            if (z.seg === 25) { g.arc(0, 0, z.r1, 0, Math.PI * 2); if (z.r0) g.arc(0, 0, z.r0, 0, Math.PI * 2, true); }
            else { const i = DART_SEGMENTS.indexOf(z.seg); const a0 = ((-90 + i * 18 - 9) * Math.PI) / 180, a1 = ((-90 + i * 18 + 9) * Math.PI) / 180; g.arc(0, 0, z.r1, a0, a1); g.arc(0, 0, z.r0, a1, a0, true); g.closePath(); }
          };
          g.fillStyle = `rgba(255, 224, 102, ${0.35 + 0.25 * pulse})`; path(); g.fill('evenodd');
          g.strokeStyle = '#ffe066'; g.lineWidth = 0.018; path(); g.stroke();
        }
        // Zahl des Ziels markieren
        for (const n of new Set(zones.map((z) => z.seg))) {
          if (n === 25) continue;
          const a = (DART_SEGMENTS.indexOf(n) * 18 * Math.PI) / 180;
          const x = Math.sin(a) * 1.15, y = -Math.cos(a) * 1.15;
          g.fillStyle = '#ffe066'; g.beginPath(); g.arc(x, y, 0.1, 0, Math.PI * 2); g.fill();
          g.fillStyle = '#1a1206'; g.fillText(String(n), x, y);
        }
      }
    }
    // Pfeile
    const idx = (id: string) => v!.players.findIndex((p) => p.id === id);
    const pin = (t: DartThrow, alpha: number) => {
      g.globalAlpha = alpha;
      g.fillStyle = COLORS[idx(t.by) % COLORS.length];
      g.strokeStyle = '#000'; g.lineWidth = 0.012;
      g.beginPath(); g.arc(t.x, t.y, 0.035, 0, Math.PI * 2); g.fill(); g.stroke();
      g.globalAlpha = 1;
    };
    const cur = v.throws ?? [];
    if (v.lastTurn && (!cur.length || v.lastTurn.throws !== cur)) for (const t of v.lastTurn.throws) if (!cur.includes(t)) pin(t, 0.35);
    for (const t of cur) pin(t, 1);
    // Fadenkreuz
    if (myTurn()) {
      syncDart();
      const L = DART_R.board;
      const line = (x0: number, y0: number, x1: number, y1: number, col: string, w: number) => { g.strokeStyle = col; g.lineWidth = w; g.beginPath(); g.moveTo(x0, y0); g.lineTo(x1, y1); g.stroke(); };
      const cur = sweep();
      if (dart.stage === 0) line(cur, -L, cur, L, '#3df2ff', 0.014);
      else {
        line(dart.x, -L, dart.x, L, 'rgba(255,224,102,.85)', 0.01);
        if (dart.stage === 1) line(-L, cur, L, cur, '#3df2ff', 0.014);
        else {
          g.strokeStyle = '#3df2ff'; g.lineWidth = 0.014;
          g.beginPath(); g.arc(dart.x, dart.y, 0.06, 0, Math.PI * 2); g.moveTo(dart.x - 0.1, dart.y); g.lineTo(dart.x + 0.1, dart.y); g.moveTo(dart.x, dart.y - 0.1); g.lineTo(dart.x, dart.y + 0.1); g.stroke();
          line(-L, dart.y, L, dart.y, 'rgba(255,224,102,.85)', 0.01);
          // 🌿 Zielhilfe: hier landet der Pfeil, wenn du jetzt drückst
          if (wirkt('gras')) {
            const hy = dart.y - powerOff(cur);
            g.strokeStyle = '#7dff8a'; g.fillStyle = 'rgba(125,255,138,.35)'; g.lineWidth = 0.012;
            g.beginPath(); g.arc(dart.x, hy, 0.045, 0, Math.PI * 2); g.fill(); g.stroke();
            g.setLineDash([0.02, 0.025]); g.beginPath(); g.moveTo(dart.x, dart.y); g.lineTo(dart.x, hy); g.stroke(); g.setLineDash([]);
          }
        }
      }
      // Kraftbalken unter der Scheibe
      const mark = app.querySelector<HTMLElement>('#dmark');
      const pow = app.querySelector<HTMLElement>('#dpow');
      if (mark && pow) { pow.classList.toggle('live', dart.stage === 2); mark.style.left = `${dart.stage === 2 ? ((cur + 1) / 2) * 100 : 50}%`; }
    }
  }
  /** Welche Felder jetzt zählen: bei „Rund um die Uhr“ die nächste Zahl, bei 301 die Felder, die genau ausmachen. */
  function targetZones(rest: number): { seg: number; r0: number; r1: number }[] {
    if (!v) return [];
    if (v.mode === 'uhr') {
      const tgt = UHR_TARGETS[rest];
      if (!tgt) return [];
      return tgt === 25 ? [{ seg: 25, r0: 0, r1: DART_R.outerBull }] : [{ seg: tgt, r0: DART_R.outerBull, r1: DART_R.doubleOut }];
    }
    if (rest > 60) return [];
    const out: { seg: number; r0: number; r1: number }[] = [];
    for (let n = 1; n <= 20; n++) {
      if (n === rest) out.push({ seg: n, r0: DART_R.outerBull, r1: DART_R.tripleIn }, { seg: n, r0: DART_R.tripleOut, r1: DART_R.doubleIn });
      if (n * 2 === rest) out.push({ seg: n, r0: DART_R.doubleIn, r1: DART_R.doubleOut });
      if (n * 3 === rest) out.push({ seg: n, r0: DART_R.tripleIn, r1: DART_R.tripleOut });
    }
    if (rest === 25) out.push({ seg: 25, r0: DART_R.bull, r1: DART_R.outerBull });
    if (rest === 50) out.push({ seg: 25, r0: 0, r1: DART_R.bull });
    return out;
  }

  // Bild nur neu malen, solange ich werfe und die Seite sichtbar ist (spart Akku)
  const loop = () => {
    raf = 0;
    if (!alive || document.hidden || v?.game !== 'dart' || v.phase !== 'play' || !myTurn()) return;
    paintBoard();
    raf = requestAnimationFrame(loop);
  };
  const ensureLoop = () => { if (!raf) raf = requestAnimationFrame(loop); };
  const onVis = () => { if (!document.hidden) ensureLoop(); };
  document.addEventListener('visibilitychange', onVis);

  // ---------------------------------------------------------------- Daten
  const set = (next: TableView | null) => {
    if (!alive) return;
    const wasLobby = v?.phase === 'lobby';
    v = next && next.game === game ? next : null;
    setTurnierSperre(!!v?.tourney);
    if (!v) return drawSetup();
    watchTables(null);
    if (v.phase === 'lobby' && !wasLobby) refreshFriends();
    drawTable();
    ensureLoop();
  };
  async function refreshFriends() {
    try {
      const f = await loadFriends();
      // Online zuerst, dann wer zuletzt da war
      friends = [...f.friends].sort((x, y) => Number(y.online) - Number(x.online) || (y.seen ?? 0) - (x.seen ?? 0));
      if (alive && v?.phase === 'lobby') drawTable();
    } catch { /* egal */ }
  }
  const unlisten = listen({
    st: (next) => {
      if (next.game !== game) { toast(`Du sitzt jetzt am ${GAME_TITLE[next.game]}-Tisch.`, 'info'); return; }
      set(next);
    },
    stGone: (m) => { if (v?.code === m.code) { v = null; if (alive) drawSetup(); } },
    friends: () => { if (v?.phase === 'lobby') refreshFriends(); },
    tables: (m) => { if (m.game !== game) return; open = m.list; if (!v) paintOpen(); },
  });
  clock = window.setInterval(() => {
    if (document.hidden) return;
    const el = app.querySelector('#clock');
    const s = secsLeft();
    if (el && s !== null) { el.textContent = `⏱ ${s} s`; el.classList.toggle('hurry', s <= 10); }
  }, 500);
  const stop = () => { setTurnierSperre(false); board?.destroy(); kboard?.destroy(); alive = false; watchTables(null); unlisten(); cancelAnimationFrame(raf); clearInterval(clock); document.removeEventListener('visibilitychange', onVis); };

  // Sitze ich schon an einem Tisch (z. B. nach Neuladen)? Sonst Auswahl – oder direkt beitreten.
  app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`;
  (async () => {
    if (act.join) {
      if (new URLSearchParams(location.search).has('tisch')) history.replaceState(null, '', location.pathname);
      const r = await call('st:join', { code: act.join });
      if (r.ok) return;
    }
    await request('st:mine');
    // Der Stand kommt (falls vorhanden) vor der Antwort an
    if (alive && !v) drawSetup();
  })();
  return stop;
}
