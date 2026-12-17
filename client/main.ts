// Einstieg: Menü, Online-Lobby, Solo-Lobby, Rangliste, Regeln – und Wechsel zwischen den Bildschirmen.
// Pixelschriften werden mit dem Spiel ausgeliefert (kein Laden von fremden Servern).
import './storage'; // zuerst: alte Browser-Speicher-Namen umziehen
import '@fontsource/vt323/latin-400.css';
import '@fontsource/pixelify-sans/latin-400.css';
import '@fontsource/pixelify-sans/latin-600.css';
import {
  BOT_LEVELS, BOT_TONS, BOT_TON_LABEL, BotLevel, BotTon, DEFAULT_SETTINGS, DRINK_DIFFICULTIES, GameState, LEVEL_LABEL, MINIGAMES, MINIGAME_TITLE, PENALTY_MAX,
  PENALTY_MIN, PlayerStats, SIP_PCT_MAX, SIP_PCT_MIN, RoomSettings, SEATS, SEAT_LABEL, Seat, cleanSettings, seatTeam,
  MATE, THEMES, THEME_LABEL, CHAOS_IDS, CHAOS_INFO, type AccountView, type FriendsView, type RoomInfo,
  BOTTLE_SIZES, bottleLabel, type BottleMl, type TischRow, SIPS_PER_BEER_MIN, SIPS_PER_BEER_MAX,
} from '../shared/types';
import { activeTitle } from '../shared/looks';
import { currentAccount, loadFriends, loggedIn, onAuth, patchAccount, reloadAccount, restore, saveSipsPerBeer } from './auth';
import { friendRow, renderAccount, renderFriends, renderLogin } from './account';
import { loadUnread, renderSupport } from './support';
import { KNEIPE_LOGO, paintPokerSpot, renderKneipe, renderSoon } from './kneipe';
import { LobbyTischChat, TISCH_POINTS_TEXT, renderTische, unreadTisch } from './tische';
import { claimBonus, renderShop } from './shop';
import { renderAutomaten, renderBlackjack, renderPferde, renderRoulette, renderSlots } from './automaten';
import { renderTableGame } from './spieltisch';
import { renderTresen } from './tresen';
import { renderBoerse } from './boerse';
import { renderKeller } from './keller';
import { renderHafen, renderRakete } from './weltraum';
import { renderMeineKneipe } from './meinekneipe';
import { initWetter } from './wetter';
import { initKatze } from './katze';
import { renderParkplatz } from './rennen';
import { renderQuiz } from './quiz';
import { renderWettbuero } from './wettbuero';
import { renderLotto, renderRubbel } from './gluecksspiel';
import { renderPoker } from './poker';
import { renderDrogen } from './rausch';
import { renderBrauerei } from './brauerei';
import { renderAdmin } from './admin';
import { renderKlau } from './klau';
import { hideTicker, initTicker, onTicker } from './ticker';
import { renderTurnier } from './turnier';
import { renderDms } from './dms';
import { paintInviteBadge, renderInvites } from './einladungen';
import type { TableGame } from '../shared/korken';
import { qrSvg } from './qr';
import type { GameScreen } from './game';
import { HOW_TO } from './howto';
import { call, enteredRoom, leaveRoom, listen, me, mySeat, net, reportWhere, request, watchRooms } from './net';
import { ChatBox } from './chat';
import { initMusic } from './music';
import { soundOn } from './sound';
import { resyncPush } from './push';
import { CAP_SVG, KK, LOGO, PATCH, WALL, avatarHtml, esc, huntBox, inviteBox, turnierBox, keepScroll, wantedChip, ownDeko, scarf, segmented, slider, stepper, tischChip, toast, wireControls, wireSliders } from './ui';

const activeTitleText = (a: AccountView) => { const t = activeTitle(a.all, a.title); return `${t.icon} ${t.name}`; };

const app = document.getElementById('app')!;

type Route = 'kneipe' | 'soon' | 'menu' | 'online' | 'solo' | 'practice' | 'drinks' | 'leaderboard' | 'rules' | 'room' | 'profile' | 'login' | 'account' | 'friends' | 'support' | 'tische'
  | 'shop' | 'automaten' | 'slots' | 'blackjack' | 'roulette' | 'pferde' | 'maexchen' | 'dart' | 'billard' | 'kegeln' | 'werbinich' | 'tresen' | 'quiz' | 'admin' | 'klau' | 'turnier' | 'nachrichten' | 'einladungen' | 'wettbuero' | 'lotto' | 'rubbel' | 'poker' | 'brauerei' | 'drogen' | 'boerse' | 'keller' | 'rakete' | 'parkplatz' | 'hafen' | 'meinekneipe';
/** Private Nachrichten: dieses Gespräch gleich öffnen. */
let dmWith = '';
/** Tisch-Code aus einer Mäxchen- oder Dart-Einladung (beim nächsten Öffnen der Seite beitreten). */
let tableJoin = '';
/** Kopfgeld-Gelegenheit, die beim Öffnen der Klau-Seite gleich als Schlägerei startet. */
let pendingHunt = '';
/** Wohin es nach dem Anmelden weitergeht. */
let afterLogin: Route = 'kneipe';
/** Welcher „bald verfügbar“-Bereich gerade offen ist (nur Betreiber). */
let soonId = '';
/** Aufräumen der aktuellen Seite (z. B. Freundesliste hört auf Änderungen). */
let pageCleanup: (() => void) | null = null;
let route: Route = 'kneipe';
let backTo: Route = 'menu';
let errorMsg = '';
/** Bildschirm mit eigener Zeichenschleife (Spiel, Übungen). */
let active: { destroy(): void } | null = null;
let game: GameScreen | null = null;

// Spielfeld, Minispiele und Übungen kommen als eigenes Paket – erst das Menü, dann der Rest im Hintergrund
type Heavy = typeof import('./heavy');
let heavy: Heavy | null = null;
let heavyLoading: Promise<Heavy> | null = null;
function loadHeavy(): Promise<Heavy> {
  heavyLoading ??= import('./heavy').then((m) => (heavy = m)).catch((e) => {
    heavyLoading = null; // beim nächsten Versuch nochmal laden
    throw e;
  });
  return heavyLoading;
}
/** Noch nicht geladen: kurz „Lade…“ zeigen und die Seite danach nochmal aufbauen, falls man noch dort ist. */
function needHeavy(r: Route, again: () => void): Heavy | null {
  if (heavy) return heavy;
  app.innerHTML = `<div class="screen">${WALL}<div class="logo">${CAP_SVG}${LOGO}</div><div class="card center muted">Lade…</div></div>`;
  loadHeavy().then(() => { if (route === r) again(); }, () => {
    if (route !== r) return;
    toast('Laden fehlgeschlagen – Verbindung prüfen.', 'error');
    show('menu');
  });
  return null;
}

const SOLO_KEY = 'kneipe-leberschuss-solo';
const ONLINE_KEY = 'kneipe-leberschuss-online';

interface SoloConfig extends RoomSettings { seat: Seat }
function loadSolo(): SoloConfig {
  let raw: Partial<SoloConfig> = {};
  try { raw = JSON.parse(localStorage.getItem(SOLO_KEY) || '{}'); } catch { /* ignorieren */ }
  return { ...cleanSettings(raw), seat: raw.seat && SEATS.includes(raw.seat) ? raw.seat : 'rot1' };
}
function loadOnline(): RoomSettings {
  try { return cleanSettings(JSON.parse(localStorage.getItem(ONLINE_KEY) || '{}')); } catch { return { ...DEFAULT_SETTINGS }; }
}

function clearActive() {
  active?.destroy();
  active = null;
  game = null;
}

function show(r: Route): void {
  route = r;
  reportWhere(r);
  hideTicker(false);
  clearActive();
  pageCleanup?.();
  pageCleanup = null;
  lobbyChat?.destroy();
  lobbyChat = null;
  lobbyTisch?.destroy();
  lobbyTisch = null;
  switch (r) {
    case 'kneipe': return showKneipe();
    case 'soon': return renderSoon(app, soonId, () => show('kneipe'));
    case 'menu': return renderMenu();
    case 'online': return renderOnline();
    case 'solo': return renderSolo();
    case 'practice': { const h = needHeavy(r, () => show(r)); if (h) active = new h.PracticeScreen(app, () => show('menu')); return; }
    case 'drinks': { const h = needHeavy(r, () => show(r)); if (h) active = new h.DrinkPractice(app, () => show('menu')); return; }
    case 'leaderboard': void renderLeaderboard(); return;
    case 'rules': return renderRules();
    case 'room': return renderRoom();
    case 'profile': { const h = needHeavy(r, () => show(r)); if (h) h.renderProfil(app, () => show('menu')); return; }
    case 'login': renderLogin(app, () => { const to = afterLogin; afterLogin = 'kneipe'; show(to); }, () => { afterLogin = 'kneipe'; show('kneipe'); },
      afterLogin !== 'kneipe' ? 'Dafür brauchst du ein Konto – eins für die ganze Kneipe.' : ''); return;
    case 'account': renderAccount(app, () => show('kneipe'), () => show('kneipe')); return;
    case 'friends': pageCleanup = renderFriends(app, () => show('kneipe'), (id) => { dmWith = id; go('nachrichten'); }); return;
    case 'einladungen': pageCleanup = renderInvites(app, () => show('kneipe'), (code, game) => joinAny(code, game)); return;
    case 'nachrichten': { const w = dmWith; dmWith = ''; pageCleanup = renderDms(app, () => show('kneipe'), w || undefined); return; }
    case 'support': pageCleanup = renderSupport(app, () => show('kneipe')); return;
    case 'tische': pageCleanup = renderTische(app, { back: () => show('kneipe'), join: joinAny }); return;
    case 'shop': pageCleanup = renderShop(app, () => show('kneipe')); return;
    case 'automaten': return renderAutomaten(app, { back: () => show('kneipe'), go: (to) => go(to) });
    case 'slots': pageCleanup = renderSlots(app, () => show('automaten')); return;
    case 'blackjack': pageCleanup = renderBlackjack(app, () => show('automaten')); return;
    case 'roulette': pageCleanup = renderRoulette(app, () => show('automaten')); return;
    case 'pferde': pageCleanup = renderPferde(app, () => show('automaten')); return;
    case 'maexchen':
    case 'billard':
    case 'kegeln':
    case 'werbinich':
    case 'dart': {
      const join = tableJoin;
      tableJoin = '';
      pageCleanup = renderTableGame(app, r, { back: () => show('kneipe'), join: join || undefined, turnier: () => go('turnier') });
      return;
    }
    case 'tresen': pageCleanup = renderTresen(app, () => show('kneipe')); return;
    case 'boerse': pageCleanup = renderBoerse(app, () => show('kneipe')); return;
    case 'keller': pageCleanup = renderKeller(app, () => show('kneipe'), () => go('tresen')); return;
    case 'rakete': pageCleanup = renderRakete(app, () => show('kneipe')); return;
    case 'parkplatz': pageCleanup = renderParkplatz(app, () => show('kneipe')); return;
    case 'hafen': pageCleanup = renderHafen(app, () => show('kneipe')); return;
    case 'meinekneipe': pageCleanup = renderMeineKneipe(app, () => show('kneipe')); return;
    case 'admin': pageCleanup = renderAdmin(app, () => show('kneipe')); return;
    case 'turnier': pageCleanup = renderTurnier(app, { back: () => show('kneipe'), join: joinAny }); return;
    case 'klau': { const h = pendingHunt; pendingHunt = ''; pageCleanup = renderKlau(app, () => show('kneipe'), h || undefined); return; }
    case 'wettbuero': pageCleanup = renderWettbuero(app, { back: () => show('kneipe'), watch: (code, game) => joinAny(code, game) }); return;
    case 'brauerei': pageCleanup = renderBrauerei(app, () => show('kneipe')); return;
    case 'poker': pageCleanup = renderPoker(app, () => show('kneipe')); return;
    case 'lotto': pageCleanup = renderLotto(app, () => show('kneipe')); return;
    case 'drogen': pageCleanup = renderDrogen(app, () => show('kneipe')); return;
    case 'rubbel': pageCleanup = renderRubbel(app, () => show('kneipe')); return;
    case 'quiz': pageCleanup = renderQuiz(app, () => show('kneipe'), () => go('tische')); return;
  }
}

function leave() {
  leaveRoom();
  show('menu');
}

/** Einladung zu Leberschuss (Raum) oder zu einem Spieltisch (Mäxchen, Dart) annehmen. */
function joinAny(code: string, game?: TableGame | 'leberschuss') {
  if (!game || game === 'leberschuss') return joinCode(code);
  if (route === 'room' && net.state && net.state.phase !== 'lobby' && net.state.phase !== 'gameOver' && !confirm('Du bist gerade in einem Spiel. Trotzdem wechseln?')) return;
  if (route === 'room') leaveRoom();
  tableJoin = code;
  go(game);
}

/** Einladung annehmen (Freund oder Stammtisch-Chat): in den Raum wechseln. */
async function joinCode(code: string) {
  if (route === 'room' && net.state?.code === code) return toast('Du bist schon an diesem Tisch.', 'info');
  if (route === 'room' && net.state && net.state.phase !== 'lobby' && net.state.phase !== 'gameOver' && !confirm('Du bist gerade in einem Spiel. Trotzdem wechseln?')) return;
  const res = await request('joinRoom', { code });
  if (!res.ok) return toast(res.error || 'Fehler', 'error');
  enteredRoom(res);
  show('room');
}

// ---------------------------------------------------------------- Netzwerk → Bildschirm
listen({
  state: () => {
    if (route === 'room') renderRoom();
  },
  lost: (reason) => {
    if (route !== 'room') return;
    errorMsg = reason;
    show('menu');
  },
  // Ein Freund (oder jemand vom Stammtisch) lädt ein: Beitreten wechselt in seinen Raum
  // Liegt außerdem im Einladungen-Ordner (Zahl am 📨-Knopf)
  invited: (m) => {
    if (route !== 'einladungen') inviteBox(m.from, m.avatar, m.code, () => joinAny(m.code, m.game), m.via, m.game);
    buzz();
    const a = currentAccount();
    if (a && route !== 'einladungen') { patchAccount({ invUnread: (a.invUnread ?? 0) + 1 }); paintInviteBadge((a.invUnread ?? 0) + 1); }
  },
  // Eigener Stammtisch: neue Nachricht → Zahl am Knopf (ohne Anfrage), sonst Konto neu laden
  tisch: (m) => {
    const a = currentAccount();
    if (m.chat && a?.tisch) {
      if (m.chat.id > a.tisch.last) patchAccount({ tisch: { ...a.tisch, last: m.chat.id } });
      // Hinweis überall außer auf der Stammtisch-Seite selbst und mitten im Leberschuss-Spiel
      if (m.chat.kind === 'text' && m.chat.from !== a.id && route !== 'tische' && !(route === 'room' && net.state?.phase !== 'lobby')) { toast(`${a.tisch.icon} ${m.chat.name}: ${m.chat.text.slice(0, 80)}`, 'info'); buzz(); }
      return;
    }
    reloadAccount().catch(() => {});
  },
  // Private Nachricht: außerhalb des Postfachs kurzer Hinweis und Zahl am ✉️-Knopf
  dm: (m) => {
    const a = currentAccount();
    if (!a || m.msg.from === a.id || route === 'nachrichten') return;
    patchAccount({ dmUnread: (a.dmUnread ?? 0) + 1 });
    toast(`✉️ ${m.name}: ${m.msg.text.slice(0, 80)}`, 'info');
    buzz();
    const el = app.querySelector('.dmbadge');
    if (el) el.textContent = ` ${Math.min(99, (a.dmUnread ?? 0) + 1)}`;
  },
  // Kneipen-Turnier: dein Spiel ist bereit → Fenster „Jetzt spielen“, sonst nur ein Hinweis
  turnier: (m) => {
    if (m.match && m.game) { const code = m.match, game = m.game; return turnierBox(m.text ?? '🏆 Dein Turnierspiel ist bereit!', () => joinAny(code, game)); }
    if (m.text) toast(m.text, 'info');
  },
  friends: () => { if (route === 'room' && net.state?.phase === 'lobby') refreshLobbyFriends(); },
  notice: (m) => { toast(m.text, 'big'); buzz(); },
  supportReply: () => {
    const a = currentAccount();
    if (!a || route === 'support') return;
    patchAccount({ supportNew: (a.supportNew ?? 0) + 1 });
    const el = app.querySelector('.snewbadge');
    if (el) el.textContent = ` ${Math.min(99, (a.supportNew ?? 0) + 1)}`;
  },
  // Klauen: Hinweis zeigen, Konto neu laden (Startseite zeigt „Du wurdest beklaut“)
  klau: (m) => {
    // Kopfgeld nach dem Spiel: Fenster „Herausfordern“ – der Schnellste bekommt ihn
    if (m.chance) {
      const c = m.chance;
      huntBox(c.wanted, c.avatar, c.pot, c.id, () => { pendingHunt = c.id; go('klau'); });
    } else if (m.gone) {
      document.querySelector(`.invitebox[data-hunt="${m.gone}"]`)?.remove();
      toast(m.text, 'info');
    } else toast(m.text, m.text.startsWith('🚨') || m.text.startsWith('🎯 Auf dich') ? 'big' : 'info');
    reloadAccount().catch(() => {});
  },
  // Nur beim Betreiber: neue Support-Nachricht → Zahl am Knopf, kurzer Hinweis
  support: (m) => {
    if (m.unread > lastUnread && route !== 'support') toast('📥 Neue Nachricht im Postfach', 'info');
    lastUnread = m.unread;
    paintSupportBadge();
  },
});
let lastUnread = 0;
function paintSupportBadge() {
  const el = app.querySelector('.sbadge');
  if (el) el.textContent = lastUnread ? ` ${lastUnread}` : '';
}

function renderRoom() {
  const s = net.state;
  if (!s) {
    app.innerHTML = `<div class="screen">${WALL}<div class="logo">${CAP_SVG}${LOGO}</div><div class="card center muted">Verbinde…</div></div>`;
    return;
  }
  if (s.phase !== 'lobby') { lobbyTisch?.destroy(); lobbyTisch = null; }
  if (s.phase === 'lobby') {
    if (game) clearActive();
    hideTicker(false);
    renderLobby(s);
    return;
  }
  hideTicker(true);
  if (!game) {
    const h = needHeavy('room', renderRoom);
    if (!h) return;
    game = new h.GameScreen(app, s, {
      leave,
      leaderboard: () => { backTo = 'room'; show('leaderboard'); },
      newSolo: () => { leaveRoom(); show('solo'); },
    });
    active = game;
  } else game.setState(s);
}

// ---------------------------------------------------------------- Kneipe (Startbildschirm)
onTicker(() => { if (route === 'kneipe') paintPokerSpot(app); });
function showKneipe() {
  const a = currentAccount();
  renderKneipe(app, a, {
    go: (to) => (to === 'menu' ? show('menu') : go(to)),
    bonus: async () => { await claimBonus(); if (route === 'kneipe') showKneipe(); },
    soon: (id) => { soonId = id; show('soon'); },
    subtitle: activeTitleText,
    unread: unreadTisch,
  });
  // Betreiber: ungelesene Support-Nachrichten als Zahl am Knopf
  if (a?.admin) loadUnread().then((n) => { lastUnread = n; paintSupportBadge(); }).catch(() => {});
  // Offene Freundschaftsanfragen als Zahl am Knopf
  if (a) loadFriends().then((f) => {
    const el = app.querySelector('.fbadge');
    if (el && f.incoming.length) el.textContent = ` ${f.incoming.length}`;
  }).catch(() => {});
}

// ---------------------------------------------------------------- Leberschuss-Menü
function renderMenu() {
  const a = currentAccount();
  // Neu zeichnen (z. B. nach dem Speichern der Schlücke) soll nicht nach oben springen
  keepScroll(app, 'menu');
  app.innerHTML = `
  <div class="screen">${WALL}
    <div class="logo">${CAP_SVG}${LOGO}${scarf('★ Die Kronkorken-Kneipe ★')}<p class="tagline">Schnippen, treffen, trinken · 2 gegen 2</p></div>
    <div class="card stack">${PATCH}
      <button class="btn primary big" data-go="online"><span class="badge"><span class="live"></span>2 gegen 2 · live</span>🍻 Online spielen<small>Mit Freunden – jeder am eigenen Handy oder PC</small></button>
      <button class="btn big" data-go="solo"><span class="badge cyan">Training</span>🤖 Solo gegen Bots<small>Üben mit einstellbarer Bot-Stärke</small></button>
      <div class="row">
        <button class="btn" data-go="practice">🎯 Schnippen üben</button>
        <button class="btn" data-go="drinks">🍺 Trinkspiele üben</button>
      </div>
      <div class="err">${esc(errorMsg)}</div>
    </div>
    ${a ? `<form class="card stack sipcard" id="sipform"><h3>Deine Schlücke pro Bier</h3>
      <p class="muted small-note" style="margin:0">Wie viele Schlücke brauchst du normalerweise für ein Bier (0,33 l)? Dann passen sich die Bots an: <b>Leicht</b> trinkt langsamer als du, <b>Mittel</b> etwa wie du, <b>Schwer</b> und <b>Profi</b> schneller. Online zählt der Schnitt aller am Tisch, die etwas angegeben haben. Leer lassen = Bots trinken wie bisher.</p>
      <div class="cform sipsrow"><label class="sipsin"><input id="sips" class="text" type="number" inputmode="numeric" min="${SIPS_PER_BEER_MIN}" max="${SIPS_PER_BEER_MAX}" step="1" placeholder="z. B. 8" value="${a.sipsPerBeer ?? ''}" aria-label="Schlücke pro Bier"><span>Schlücke</span></label><button class="btn primary joinbtn" type="submit">Speichern</button></div>
      <p class="muted small-note" style="margin:0">Hat nichts mit der Schluck-Prognose im Spiel zu tun – die rechnet weiter mit deinen echten Schlücken.</p></form>` : ''}
    <div class="card stack">
      ${a ? '<button class="btn" data-go="profile">👤 Mein Profil<span class="tag" style="margin-left:8px">Titel & Designs</span></button>' : ''}
      <div class="row">
        <button class="btn ghost" data-go="leaderboard">🏆 Rangliste</button>
        <button class="btn ghost" data-go="rules">📜 Regeln</button>
      </div>
      <button class="btn ghost" data-go="kneipe">← Zur Kneipe</button>
    </div>
    <p class="footnote">Alles hier wird nur virtuell getrunken. Im echten Leben: Wasser zwischendurch und Prost mit Verstand. 🍺</p>
  </div>`;
  errorMsg = '';
  const sf = app.querySelector<HTMLFormElement>('#sipform');
  if (sf) sf.onsubmit = async (e) => {
    e.preventDefault();
    const raw = sf.querySelector<HTMLInputElement>('#sips')!.value.trim();
    try {
      const acc = await saveSipsPerBeer(raw ? Number(raw) : null);
      toast(acc?.sipsPerBeer ? `Gespeichert: ${acc.sipsPerBeer} Schlücke pro Bier 🍺` : 'Gelöscht – Bots trinken wie bisher', 'info');
    } catch (err) { toast((err as Error).message, 'error'); }
  };
  app.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => {
    b.onclick = () => {
      const to = b.dataset.go as Route;
      if (to === 'leaderboard' || to === 'rules') backTo = 'menu';
      go(to);
    };
  });
}

/** Seiten, für die man ein Konto braucht. */
const NEEDS_ACCOUNT: Route[] = ['online', 'solo', 'profile', 'account', 'friends', 'room', 'support', 'tische', 'shop', 'automaten', 'slots', 'blackjack', 'roulette', 'pferde', 'maexchen', 'dart', 'billard', 'kegeln', 'werbinich', 'tresen', 'quiz', 'admin', 'klau', 'turnier', 'nachrichten', 'einladungen', 'wettbuero', 'lotto', 'rubbel', 'poker', 'brauerei', 'drogen', 'boerse', 'keller', 'rakete', 'parkplatz', 'hafen', 'meinekneipe'];
/** Zu einer Seite wechseln; ohne Konto erst anmelden. */
function go(to: Route): void {
  if (NEEDS_ACCOUNT.includes(to) && !loggedIn()) {
    afterLogin = to;
    return show('login');
  }
  show(to);
}

// ---------------------------------------------------------------- Online: offene Lobbys, Raum erstellen / beitreten
function renderOnline() {
  const code = new URLSearchParams(location.search).get('raum') || '';
  const a = currentAccount()!;
  app.innerHTML = `
  <div class="screen">${WALL}
    <div class="logo small">${LOGO}</div>
    <div class="card stack">
      <h2>Online spielen</h2>
      <div class="acctbar">${avatarHtml(a.name, a.avatar, 'small', ownDeko(a))}<div class="who"><b>${esc(a.name)}</b></div></div>
      <button class="btn primary" id="create" type="button">➕ Neuen Raum erstellen</button>
      <div class="divider">offene Lobbys</div>
      <ul class="rooms" id="rooms"><li class="muted">Suche Tische…</li></ul>
      <div class="divider">oder mit Code beitreten</div>
      <div class="cform"><input id="code" class="text code" maxlength="4" placeholder="CODE" value="${esc(code)}" autocapitalize="characters" autocomplete="off">
      <button class="btn primary joinbtn" id="join" type="button">Beitreten</button></div>
      <div class="err">${esc(errorMsg)}</div>
      <button class="btn ghost" id="back" type="button">← Zurück</button>
    </div>
  </div>`;
  errorMsg = '';
  const codeEl = app.querySelector<HTMLInputElement>('#code')!;
  const err = app.querySelector('.err')!;
  app.querySelector<HTMLButtonElement>('#create')!.onclick = async () => {
    const res = await request('createRoom', { settings: loadOnline() });
    if (!res.ok) { err.textContent = res.error || 'Fehler'; return; }
    enteredRoom(res);
    show('room');
  };
  const join = async (c = codeEl.value) => {
    if (!c.trim()) { err.textContent = 'Bitte gib den Code ein.'; codeEl.focus(); return; }
    const res = await request('joinRoom', { code: c });
    if (!res.ok) { err.textContent = res.error || 'Fehler'; return; }
    enteredRoom(res);
    show('room');
  };
  app.querySelector<HTMLButtonElement>('#join')!.onclick = () => join();
  codeEl.onkeydown = (e) => { if (e.key === 'Enter') join(); };
  app.querySelector<HTMLButtonElement>('#back')!.onclick = () => {
    history.replaceState(null, '', location.pathname);
    show('menu');
  };
  // Liste der offenen Lobbys: der Server schickt sie, sobald sich etwas ändert
  const list = app.querySelector<HTMLElement>('#rooms')!;
  const paint = (rooms: RoomInfo[]) => {
    if (route !== 'online' || !list.isConnected) return;
    list.innerHTML = rooms.length
        ? rooms.map((r) => `<li><span class="rc">${esc(r.code)}</span>${avatarHtml(r.host, r.hostAvatar, 'small')}
            <span class="ri"><b>${esc(r.host)}s Tisch</b><small>${r.seats}/4 Plätze · ${r.mode === '1v1' ? '1 gegen 1' : '2 gegen 2'}${r.chaos ? ' · 🎲 Chaos' : ''}</small></span>
            <button class="btn small primary joinbtn" data-room="${esc(r.code)}" type="button" ${r.seats >= 4 ? 'title="Voll – du kannst zuschauen"' : ''}>${r.seats >= 4 ? 'Zuschauen' : 'Beitreten'}</button></li>`).join('')
        : '<li class="muted">Gerade ist kein öffentlicher Tisch offen. Mach einfach selbst einen auf!</li>';
    list.querySelectorAll<HTMLButtonElement>('[data-room]').forEach((b) => (b.onclick = () => join(b.dataset.room)));
  };
  const off = listen({ rooms: paint });
  watchRooms(true);
  pageCleanup = () => { off(); watchRooms(false); };
  if (code) codeEl.focus();
}

// ---------------------------------------------------------------- Online-Lobby
/** Echt-Bier an/aus (Online-Lobby und Solo). */
function realSetting(s: RoomSettings, disabled = false) {
  return `<div class="setting"><div><b>Echt-Bier 🍺</b><small>${s.real
    ? `Geschnippt wird im Spiel, getrunken in echt aus einer ${bottleLabel(s.bottle)}-Flasche – ohne Minispiel. Jeder Schluck so groß, wie du willst; danach trägst du ein, wie viel du getrunken hast. Foto als Beweis optional. Bots trinken virtuell.`
    : 'Kein Brett zur Hand? Dann schnippt im Spiel und trinkt echtes Bier aus der Flasche.'}</small></div>
      ${segmented('real', [{ value: 'aus', label: 'Virtuell' }, { value: 'an', label: '🍺 Echt' }], s.real ? 'an' : 'aus', disabled)}</div>
    ${s.real ? `<div class="setting"><div><b>Flaschengröße 🍾</b><small>Mit welchen Flaschen spielt ihr? Alle am Tisch trinken aus derselben Größe.</small></div>
      ${segmented('bottle', BOTTLE_SIZES.map((ml) => ({ value: String(ml), label: `${bottleLabel(ml)} l` })), String(s.bottle ?? 330), disabled)}</div>` : ''}`;
}
/** Im Echt-Modus ausgeblendet: dort ist ein Schluck so groß, wie man ihn nimmt. */
function sipNote(_s: RoomSettings) {
  return 'Größter Schluck in Prozent eines Biers (20–35 %)';
}

function settingsCard(s: RoomSettings, editable: boolean) {
  return `<div class="card">
    <h3>Einstellungen ${editable ? '' : '<span class="tag">legt der Host fest</span>'}</h3>
    ${realSetting(s, !editable)}
    ${s.real ? '' : `<div class="setting"><div><b>Trink-Minispiele</b><small>Wie schwer die Geschicklichkeitsspiele beim Trinken sind</small></div>
      ${segmented('drinkDifficulty', DRINK_DIFFICULTIES.map((d) => ({ value: d, label: LEVEL_LABEL[d] })), s.drinkDifficulty, !editable)}</div>`}
    <div class="setting"><div><b>Strafschlücke pro Leberknaller</b><small>Werden sofort mit den Punkten verrechnet – auch in derselben Runde</small></div>
      ${stepper('penalty', s.penalty, PENALTY_MIN, PENALTY_MAX, !editable)}</div>
    ${s.real ? '' : `<div class="setting"><div><b>Schluckgröße 🍺</b><small>${sipNote(s)}</small></div>
      ${slider('sipMax', s.sipMax, SIP_PCT_MIN, SIP_PCT_MAX, ' %', !editable)}</div>`}
    <div class="setting"><div><b>Promille-Modus 🥴</b><small>Je leerer dein Bier, desto mehr wackelt das Zielen</small></div>
      ${segmented('promille', [{ value: 'aus', label: 'Aus' }, { value: 'an', label: 'An 🥴' }], s.promille ? 'an' : 'aus', !editable)}</div>
    <div class="setting"><div><b>Sichtbarkeit</b><small>${s.public ? 'Öffentlich: steht unter „Online spielen“ in der Liste der offenen Lobbys' : 'Privat: nur mit Code, Link, QR-Code oder Einladung'}</small></div>
      ${segmented('public', [{ value: 'an', label: '🌍 Öffentlich' }, { value: 'aus', label: '🔒 Privat' }], s.public ? 'an' : 'aus', !editable)}</div>
    ${extraSettings(s, !editable)}
  </div>`;
}

const CHAOS_LIST = CHAOS_IDS.map((c) => `${CHAOS_INFO[c].icon} ${CHAOS_INFO[c].name}`).join(' · ');

/** Modus, Zeitlupe, Chaos-Runden und Flip-Korken (Online-Lobby und Solo). */
const BOT_TON_HINT: Record<BotTon, string> = {
  nett: 'Die Bots sind lieb und sagen Prost.',
  frech: 'Die Bots sticheln und lästern ein bisschen.',
  derb: 'Ab 18: Die Bots beleidigen dich mit Namen, fluchen und kontern jede Chat-Nachricht.',
};
function extraSettings(s: RoomSettings, disabled = false, withMode = true) {
  return `${withMode ? `<div class="setting"><div><b>Modus</b><small>${s.mode === '1v1' ? 'Jeder spielt beide Ecken seines Teams und hat zwei Biere' : 'Zwei Teams mit je zwei Spielern'}</small></div>
      ${segmented('mode', [{ value: '2v2', label: '2 gegen 2' }, { value: '1v1', label: '1 gegen 1' }], s.mode, disabled)}</div>` : ''}
    <div class="setting"><div><b>Zeitlupe 🎬</b><small>Große Momente danach nochmal langsam: nur Leberknaller oder auch Dreier und Abwehr</small></div>
      ${segmented('slowmo', [{ value: 'aus', label: 'Aus' }, { value: 'leberknaller', label: '💥 Leberknaller' }, { value: 'highlights', label: '🎬 Highlights' }], s.slowmo, disabled)}</div>
    <div class="setting"><div><b>Chaos-Runden 🎲</b><small>Jede Runde eine zufällige Sonderregel: ${CHAOS_LIST}</small></div>
      ${segmented('chaos', [{ value: 'aus', label: 'Aus' }, { value: 'an', label: 'An 🎲' }], s.chaos ? 'an' : 'aus', disabled)}</div>
    <div class="setting"><div><b>Flip-Korken 🙃</b><small>Wie in echt: Mit 1/25 Chance klappt der Korken beim Schnippen um und schlingert außer Kontrolle – bei 100 % Stärke immer</small></div>
      ${segmented('flip', [{ value: 'aus', label: 'Aus' }, { value: 'an', label: 'An 🙃' }], s.flip ?? true ? 'an' : 'aus', disabled)}</div>
    <div class="setting"><div><b>Bot-Sprüche 💬</b><small>${BOT_TON_HINT[s.botTon ?? 'frech']}</small></div>
      ${segmented('botTon', BOT_TONS.map((t) => ({ value: t, label: BOT_TON_LABEL[t] })), s.botTon ?? 'frech', disabled)}</div>`;
}

/** Tisch-Look: darf jeder am Tisch wechseln. */
function themeCard(s: RoomSettings, canChange: boolean) {
  return `<div class="setting"><div><b>Tisch-Look</b><small>${canChange ? 'Gilt für alle am Tisch – jeder am Tisch darf wechseln' : 'Setz dich hin, um den Look zu wechseln'}</small></div>
    ${segmented('theme', THEMES.filter((t) => t !== 'neon' || s.theme === 'neon' || currentAccount()?.items.includes('theme-neon')).map((t) => ({ value: t, label: THEME_LABEL[t] })), s.theme, !canChange)}</div>`;
}

/** Lobby-Chat bleibt über Neuzeichnungen hinweg dasselbe Element (Eingabe und Fokus bleiben). */
let lobbyChat: ChatBox | null = null;
/** Stammtisch-Chat in der Lobby (ebenso). */
let lobbyTisch: LobbyTischChat | null = null;
/** QR-Code in der Lobby aufgeklappt (bleibt beim Neuzeichnen offen). */
let qrOpen = false;

function renderLobby(s: GameState) {
  const mine = mySeat();
  // Turnierspiel: Plätze und Regeln stehen fest, es startet von selbst
  const tour = s.tourney ?? null;
  const amHost = !!me()?.isHost && !tour;
  const v1 = s.settings.mode === '1v1';
  const full = SEATS.every((seat) => s.players.some((p) => p.seat === seat));
  const botFree = SEATS.some((seat) => !s.players.some((p) => p.seat === seat) && (!v1 || !s.players.some((p) => p.seat === MATE[seat])));
  const seatBtn = (seat: Seat) => {
    const p = s.players.find((x) => x.seat === seat);
    const meHere = !!p && (p.id === net.myId || p.twinOf === net.myId);
    return `<button class="seat ${seat} ${seatTeam(seat)} ${p ? 'taken' : ''} ${meHere ? 'me' : ''}" data-seat="${seat}" type="button">
      ${p ? esc(p.name) : 'Frei'}<small>${p?.twinOf ? '2. Ecke' : SEAT_LABEL[seat]}</small></button>`;
  };
  const invite = `${location.origin}${location.pathname}?raum=${s.code}`;
  let qr = '';
  try { qr = qrSvg(invite, `QR-Code für Raum ${s.code}`); } catch { /* zu lang – dann eben ohne */ }
  keepScroll(app, `lobby:${s.code}`);
  app.innerHTML = `
  <div class="screen">${WALL}
    <div class="card">
      <label class="field center">Raum-Code</label>
      <div class="roomcode">${s.code}</div>
      <div class="minifield"><div class="half l"></div><div class="half r"></div>${SEATS.map(seatBtn).join('')}</div>
      <p class="muted center" style="margin:0 0 8px;font-size:13px">${v1 ? '1 gegen 1: Tippe auf eine Seite – du spielst beide Ecken deines Teams.' : 'Tippe auf eine Ecke, um dich hinzustellen.'} Rot spielt links, Blau rechts.</p>
      ${themeCard(s.settings, !!mine)}
      <ul class="players">${s.players.filter((p) => !p.twinOf).map((p) => `
        <li class="${p.connected ? '' : 'off'}"><span class="dot ${p.seat ? seatTeam(p.seat) : ''}"></span>${p.bot ? '' : avatarHtml(p.name, p.avatar, 'small', p.deko)}<span>${esc(p.name)}${tischChip(p.tisch)}${wantedChip(p.wanted)}${p.title ? `<small class="ptitle">${esc(p.title)}</small>` : ''}</span>
        ${p.isHost ? '<span class="tag">Host</span>' : ''}${p.id === net.myId ? '<span class="tag">Du</span>' : ''}
        <span class="muted" style="margin-left:auto;font-size:12px">${p.seat ? SEAT_LABEL[p.seat] : 'schaut zu'}</span>${p.bot && amHost ? `<button class="btn small ghost unbot" data-unbot="${esc(p.id)}" type="button" title="Bot wegschicken" aria-label="${esc(p.name)} wegschicken">✕</button>` : ''}</li>`).join('')}</ul>
      ${amHost ? `<div class="botadd"><label class="field">🤖 Bot dazuholen${botFree ? '' : ' <small class="muted">– alles besetzt</small>'}</label>${segmented('addbot', BOT_LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] })), '', !botFree)}
        <p class="muted small-note" style="margin:0">Setzt sich auf die nächste freie ${v1 ? 'Seite' : 'Ecke'}. Mit Bots am Tisch zählt das Spiel wie ein Solo-Spiel (nicht für Rangliste und Stammtisch).</p></div>` : s.players.some((p) => p.bot && p.seat) ? '<p class="muted small-note" style="margin:0">🤖 Mit Bots am Tisch zählt das Spiel nicht für Rangliste und Stammtisch.</p>' : ''}
    </div>
    ${tour ? `<div class="card stack center"><h2 style="margin:0">${esc(tour)}</h2><p style="margin:0">${mine ? 'Du sitzt. Sobald dein Gegner da ist, geht es von selbst los.' : 'Du schaust zu. Das Spiel beginnt, sobald beide Gegner da sind.'}</p><p class="muted small-note" style="margin:0">Wer nach 5 Minuten nicht da ist, verliert kampflos.</p></div>` : ''}
    <div class="card stack ${tour ? 'hidden' : ''}" id="invitecard"><h3>Leute an den Tisch holen</h3>
      <label class="field">👥 Freunde</label><ul class="flist" id="lobbyfriends"><li class="muted">Lade…</li></ul>
      <label class="field">🍻 Stammtisch-Chat</label><div id="tischslot"></div>
      <div class="divider">oder per Link</div>
      <div class="row"><button class="btn small" id="share" type="button">🔗 Link teilen</button><button class="btn small ghost" id="qrbtn" type="button">📱 QR-Code</button></div>
      ${qr ? `<div class="qrwrap ${qrOpen ? '' : 'hidden'}" id="qr">${qr}<small>Mit der Handy-Kamera scannen</small></div>` : ''}
    </div>
    ${settingsCard(s.settings, amHost)}
    <div id="chatslot"></div>
    <div class="card stack">
      ${amHost ? `<button class="btn primary" id="start" type="button" ${full ? '' : 'disabled'}>${full ? 'Spiel starten' : v1 ? 'Warte auf 2 Spieler…' : 'Warte auf 4 Spieler…'}</button>` : `<p class="center muted" style="margin:0">Warte, bis der Host startet…</p>`}
      ${mine && !tour ? '<button class="btn ghost" id="unseat" type="button">Zuschauen</button>' : ''}
      <button class="btn ghost" id="leave" type="button">Raum verlassen</button>
    </div>
  </div>`;
  if (!lobbyChat) lobbyChat = new ChatBox('card');
  lobbyChat.mount(app.querySelector('#chatslot')!);
  if (!lobbyTisch) lobbyTisch = new LobbyTischChat(joinAny);
  lobbyTisch.mount(app.querySelector('#tischslot')!);
  app.querySelectorAll<HTMLButtonElement>('.seat').forEach((b) => (b.onclick = () => call('takeSeat', { seat: b.dataset.seat })));
  app.querySelector('#start')?.addEventListener('click', () => call('start'));
  app.querySelectorAll<HTMLButtonElement>('[data-unbot]').forEach((b) => (b.onclick = () => call('removeBot', { id: b.dataset.unbot })));
  app.querySelector('#unseat')?.addEventListener('click', () => call('takeSeat', { seat: null }));
  app.querySelector<HTMLButtonElement>('#leave')!.onclick = leave;
  refreshLobbyFriends();
  app.querySelector<HTMLButtonElement>('#qrbtn')!.onclick = () => { qrOpen = !qrOpen; app.querySelector('#qr')?.classList.toggle('hidden', !qrOpen); };
  // Tisch-Look: jeder am Tisch
  app.querySelectorAll<HTMLButtonElement>('[data-seg="theme"]').forEach((b) => (b.onclick = () => call('theme', { theme: b.dataset.val })));
  if (amHost) {
    const change = (patch: Partial<RoomSettings>) => {
      const next = cleanSettings(patch, s.settings);
      localStorage.setItem(ONLINE_KEY, JSON.stringify(next));
      call('settings', next);
    };
    wireControls(app, (name, val) => {
      if (name === 'drinkDifficulty') change({ drinkDifficulty: val as RoomSettings['drinkDifficulty'] });
      if (name === 'promille') change({ promille: val === 'an' });
      if (name === 'theme') call('theme', { theme: val });
      if (name === 'slowmo') change({ slowmo: val as RoomSettings['slowmo'] });
      if (name === 'chaos') change({ chaos: val === 'an' });
      if (name === 'flip') change({ flip: val === 'an' });
      if (name === 'botTon') change({ botTon: val as BotTon });
      if (name === 'real') change({ real: val === 'an' });
      if (name === 'bottle') change({ bottle: Number(val) as BottleMl });
      if (name === 'public') change({ public: val === 'an' });
      if (name === 'addbot') call('addBot', { level: val });
      if (name === 'mode' && val !== s.settings.mode && (!s.players.some((p) => p.seat) || confirm('Modus wechseln? Alle müssen sich neu hinsetzen.'))) change({ mode: val as RoomSettings['mode'] });
    }, (name, delta) => {
      if (name === 'penalty') change({ penalty: s.settings.penalty + delta });
    });
    wireSliders(app, (name, v) => { if (name === 'sipMax') change({ sipMax: v }); }, ' %');
  }
  app.querySelector<HTMLButtonElement>('#share')!.onclick = async () => {
    const url = invite;
    if (navigator.share) {
      try { await navigator.share({ title: 'Leberschuss in der Kneipe', text: `Komm in meinen Leberschuss-Raum ${s.code}!`, url }); } catch { /* abgebrochen */ }
    } else {
      await navigator.clipboard?.writeText(url);
      toast('Link kopiert', 'info');
    }
  };
}

/** Freunde in der Lobby: wer online ist, kann direkt eingeladen werden. */
let lobbyFriends: FriendsView | null = null;
async function refreshLobbyFriends() {
  try { lobbyFriends = await loadFriends(); } catch { /* egal */ }
  paintLobbyFriends();
}
function paintLobbyFriends() {
  const el = app.querySelector<HTMLElement>('#lobbyfriends');
  const s = net.state;
  if (!el || !s || !lobbyFriends) return;
  const here = new Set(s.players.map((p) => p.name));
  const fs = lobbyFriends.friends;
  el.innerHTML = fs.length
    ? fs.map((f) => friendRow(f, here.has(f.name) ? '<span class="tag">am Tisch</span>'
      : `<button class="btn small ${f.online ? 'primary' : 'ghost'}" data-invite="${f.id}" data-name="${esc(f.name)}" type="button" title="${f.online ? 'Einladung schicken' : 'Offline – die Einladung wartet im Einladungen-Ordner'}">Einladen</button>`)).join('')
    : '<li class="muted">Noch keine Freunde – unter 👥 in der Kneipe kannst du welche anfragen.</li>';
  el.querySelectorAll<HTMLButtonElement>('[data-invite]').forEach((b) => (b.onclick = async () => {
    b.disabled = true;
    const r = await call('invite', { id: b.dataset.invite });
    if (r.ok) { b.textContent = 'Eingeladen ✓'; toast(r.online ? 'Einladung verschickt' : `${b.dataset.name} ist offline – die Einladung wartet im Einladungen-Ordner 📨`, 'info'); } else b.disabled = false;
  }));
}

// ---------------------------------------------------------------- Solo-Lobby
const BOT_HINT: Record<BotLevel, string> = {
  leicht: 'Schnippt ziemlich wild – gut zum Reinkommen.',
  mittel: 'Trifft ordentlich, wehrt aber nicht ab.',
  schwer: 'Zielt auf die 3, wehrt ab und schießt Korken von den Ecken.',
  profi: 'Fast fehlerfrei. Viel Glück!',
};

function renderSolo() {
  const cfg = loadSolo();
  const save = () => localStorage.setItem(SOLO_KEY, JSON.stringify(cfg));
  const draw = () => {
    const seatBtn = (seat: Seat) => {
      const v1 = cfg.mode === '1v1';
      const meHere = seat === cfg.seat || (v1 && seat === MATE[cfg.seat]);
      const mate = seatTeam(seat) === seatTeam(cfg.seat);
      return `<button class="seat ${seat} ${seatTeam(seat)} taken ${meHere ? 'me' : ''}" data-seat="${seat}" type="button">
        ${meHere ? esc(currentAccount()?.name || 'Du') : mate ? '🤖 Mitspieler' : '🤖 Gegner'}<small>${v1 && seat !== cfg.seat && meHere ? '2. Ecke' : SEAT_LABEL[seat]}</small></button>`;
    };
    keepScroll(app, 'solo');
    app.innerHTML = `
    <div class="screen">${WALL}
      <div class="card stack">
        <h2>Solo gegen Bots</h2>
        <p class="muted" style="margin:0;font-size:14px">${cfg.mode === '1v1' ? 'Du gegen einen Bot – jeder spielt beide Ecken seines Teams.' : 'Du und ein Bot gegen zwei Bots.'} Solo-Spiele zählen nicht für die Rangliste.</p>
        <div class="setting"><div><b>Modus</b></div>${segmented('mode', [{ value: '2v2', label: '2 gegen 2' }, { value: '1v1', label: '1 gegen 1' }], cfg.mode)}</div>
        <div><label class="field">Deine Ecke – tippen zum Wechseln</label>
          <div class="minifield">${'<div class="half l"></div><div class="half r"></div>'}${SEATS.map(seatBtn).join('')}</div></div>
        <div><label class="field">Stärke der Bots</label>${segmented('botLevel', BOT_LEVELS.map((l) => ({ value: l, label: LEVEL_LABEL[l] })), cfg.botLevel)}
          <p class="muted small-note">${BOT_HINT[cfg.botLevel]}</p></div>
        ${realSetting(cfg)}
        ${cfg.real ? '' : `<div><label class="field">Trink-Minispiele</label>${segmented('drinkDifficulty', DRINK_DIFFICULTIES.map((d) => ({ value: d, label: LEVEL_LABEL[d] })), cfg.drinkDifficulty)}</div>`}
        <div class="setting"><div><b>Strafschlücke pro Leberknaller</b><small>Zählen sofort – auch in derselben Runde</small></div>${stepper('penalty', cfg.penalty, PENALTY_MIN, PENALTY_MAX)}</div>
        ${cfg.real ? '' : `<div class="setting"><div><b>Schluckgröße 🍺</b><small>${sipNote(cfg)}</small></div>${slider('sipMax', cfg.sipMax, SIP_PCT_MIN, SIP_PCT_MAX, ' %')}</div>`}
        <div class="setting"><div><b>Promille-Modus 🥴</b><small>Je leerer dein Bier, desto mehr wackelt das Zielen – auch bei den Bots</small></div>${segmented('promille', [{ value: 'aus', label: 'Aus' }, { value: 'an', label: 'An 🥴' }], cfg.promille ? 'an' : 'aus')}</div>
        ${extraSettings(cfg, false, false)}
        ${themeCard(cfg, true)}
        <button class="btn primary" id="go" type="button">Spiel starten</button>
        <div class="err"></div>
        <button class="btn ghost" id="back" type="button">← Zurück</button>
      </div>
    </div>`;
    app.querySelectorAll<HTMLButtonElement>('.seat').forEach((b) => (b.onclick = () => { cfg.seat = b.dataset.seat as Seat; save(); draw(); }));
    wireControls(app, (name, val) => {
      if (name === 'botLevel') cfg.botLevel = val as BotLevel;
      if (name === 'drinkDifficulty') cfg.drinkDifficulty = val as RoomSettings['drinkDifficulty'];
      if (name === 'promille') cfg.promille = val === 'an';
      if (name === 'mode') cfg.mode = val as RoomSettings['mode'];
      if (name === 'slowmo') cfg.slowmo = val as RoomSettings['slowmo'];
      if (name === 'chaos') cfg.chaos = val === 'an';
      if (name === 'flip') cfg.flip = val === 'an';
      if (name === 'botTon') cfg.botTon = val as BotTon;
      if (name === 'real') cfg.real = val === 'an';
      if (name === 'bottle') cfg.bottle = Number(val) as BottleMl;
      if (name === 'theme') cfg.theme = val as RoomSettings['theme'];
      save();
      draw();
    }, (name, delta) => {
      if (name === 'penalty') cfg.penalty = Math.max(PENALTY_MIN, Math.min(PENALTY_MAX, cfg.penalty + delta));
      save();
      draw();
    });
    wireSliders(app, (name, v) => { if (name === 'sipMax') { cfg.sipMax = v; save(); } }, ' %');
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => show('menu');
    app.querySelector<HTMLButtonElement>('#go')!.onclick = async (e) => {
      (e.currentTarget as HTMLButtonElement).disabled = true;
      const { seat, ...settings } = cfg;
      const res = await request('createSolo', { seat, settings });
      if (!res.ok) {
        app.querySelector('.err')!.textContent = res.error || 'Fehler';
        (e.currentTarget as HTMLButtonElement | null)?.removeAttribute('disabled');
        return;
      }
      enteredRoom(res, true);
      show('room');
    };
  };
  draw();
}

// ---------------------------------------------------------------- Rangliste
/** Welche Rangliste offen ist (Spieler oder Stammtische). */
let lbTab: 'spieler' | 'tische' = 'spieler';
async function renderLeaderboard() {
  const mine = currentAccount()?.tisch?.id;
  app.innerHTML = `<div class="screen">${WALL}<div class="card"><h2>Rangliste</h2>
    <div class="tabs" style="margin-bottom:12px"><button class="btn small ${lbTab === 'spieler' ? 'primary' : 'ghost'}" data-lb="spieler" type="button">🍺 Spieler</button>
      <button class="btn small ${lbTab === 'tische' ? 'primary' : 'ghost'}" data-lb="tische" type="button">🍻 Stammtische</button></div>
    <div id="lbbody" class="muted">Lade…</div>
    <p class="muted" style="font-size:12px;margin:10px 0 0">${lbTab === 'spieler' ? 'Nur Online-Spiele zählen. Solo-Spiele gegen Bots werden nicht gewertet.' : esc(TISCH_POINTS_TEXT) + ' Solo-Spiele zählen nicht.'}</p>
    <button class="btn" id="back" type="button" style="margin-top:14px">Zurück</button></div></div>`;
  app.querySelector<HTMLButtonElement>('#back')!.onclick = () => show(backTo);
  app.querySelectorAll<HTMLButtonElement>('[data-lb]').forEach((b) => (b.onclick = () => { lbTab = b.dataset.lb as typeof lbTab; renderLeaderboard(); }));
  const tab = lbTab;
  try {
    const el = () => { const x = document.getElementById('lbbody'); return x && route === 'leaderboard' && lbTab === tab ? x : null; };
    if (tab === 'tische') {
      const rows: TischRow[] = await (await fetch('/api/tische/rangliste')).json();
      const body = el();
      if (!body) return;
      body.classList.remove('muted');
      body.innerHTML = rows.length
        ? `<table class="lb"><thead><tr><th>#</th><th>Stammtisch</th><th class="num">Punkte</th><th class="num">Siege</th><th class="num">Spiele</th><th class="num" title="Mitglieder">👥</th></tr></thead><tbody>
          ${rows.map((r, i) => `<tr class="${r.id === mine ? 'me' : ''}"><td class="num">${i + 1}</td><td>${r.icon} ${esc(r.name)}${r.id === mine ? ' <span class="tag">Deiner</span>' : ''}</td><td class="num">${r.points}</td><td class="num">${r.wins}</td><td class="num">${r.games}</td><td class="num">${r.members}</td></tr>`).join('')}</tbody></table>`
        : '<p class="muted">Noch keine Stammtische. In der Kneipe unter „🍻 Stammtische“ kannst du den ersten gründen.</p>';
      return;
    }
    const rows: (PlayerStats & { winRate: number; title?: string; avatar?: string | null; tisch?: import('../shared/types').TischTag | null; deko?: boolean })[] = await (await fetch('/api/leaderboard')).json();
    const body = el();
    if (!body) return;
    body.classList.remove('muted');
    body.innerHTML = rows.length
      ? `<table class="lb"><thead><tr><th>Spieler</th><th class="num">Siege</th><th class="num">Spiele</th><th class="num">Punkte</th><th class="num" title="Leberknaller beim Gegner">💥</th><th class="num" title="Größter Schluck">Max 🍺</th></tr></thead><tbody>
        ${rows.map((r) => `<tr><td><span style="display:inline-flex;align-items:center;gap:6px;flex-wrap:wrap">${avatarHtml(r.name, r.avatar, 'small', !!r.deko)}${esc(r.name)}${tischChip(r.tisch)}</span>${r.title ? `<small class="lbtitle">${esc(r.title)}</small>` : ''}</td><td class="num">${r.wins}</td><td class="num">${r.games}</td><td class="num">${r.points}</td><td class="num">${r.leberknaller}</td><td class="num">${Math.round(r.bestSip * 100)} %</td></tr>`).join('')}</tbody></table>`
      : '<p class="muted">Noch keine Spiele gespielt.</p>';
  } catch {
    const el = document.getElementById('lbbody');
    if (el) el.textContent = 'Konnte die Rangliste nicht laden.';
  }
}

// ---------------------------------------------------------------- Regeln
function renderRules() {
  app.innerHTML = `<div class="screen">${WALL}<div class="card rules">
  <h2>Regeln</h2>
  <h3>Aufbau</h3>
  <ul><li>Zwei Teams (Rot links, Blau rechts) mit je zwei Spielern an den Ecken.</li>
  <li>Vor jedem Tor („Leberknaller“, zwei Flaschen) liegen drei Felder: 1, 2 und 3 Punkte – die 3 ist am nächsten am Tor.</li></ul>
  <h3>Wer fängt an?</h3>
  <ul><li>Ein Spieler versteckt einen Kronkorken in einer Hand, das andere Team rät.</li>
  <li>Wer richtig liegt, bestimmt, welcher Spieler anfängt.</li>
  <li>Danach: der diagonal Gegenüber, dann der Teamkollege des Starters, zuletzt der Übrige.</li>
  <li>Jede neue Runde fängt der Nächste in derselben Reihenfolge an: schräg gegenüber, dann der Teamkollege, dann wieder schräg gegenüber (Rot 1 → Blau 2 → Rot 2 → Blau 1 …).</li></ul>
  <h3>Schnippen</h3>
  <ul><li>Jeder hat seinen Kronkorken auf seiner abgerundeten Ecke und darf ihn dort verschieben.</li>
  <li>Ziel: das Feld des anderen Teams. Berührt der Korken ein Feld nur mit einer Ecke, zählt es. Es zählt immer das höhere Feld.</li>
  <li>Gegnerische Korken im eigenen Feld darf man wegschießen (abwehren).</li>
  <li>Jeder Korken in einem Feld zählt für das Team, das auf dieses Feld spielt – egal wem er gehört. Bleibt dein Korken in deinem eigenen Feld liegen, bekommen die Gegner die Punkte.</li>
  <li>Keine Bande, an keiner Kante – auch nicht hinter den Flaschen: Wer über die Tischkante schnippt, dessen Korken ist weg und zählt nicht. Für einen Leberknaller muss der Korken auf dem roten Feld liegen bleiben – fliegt er hinten runter, zählt er nicht.</li>
  <li>Promille-Modus (wenn eingeschaltet): Je leerer dein Bier, desto mehr wackelt das Zielen.</li>
  <li>Wird ein Korken auf seiner Ecke weggeschossen, darf sein Spieler nicht mehr schnippen. Wird er nur berührt, darf er nicht mehr verschoben werden.</li>
  <li>Landet ein Korken auf der Ecke des anderen Teams, darf der Spieler dieser Ecke ihn am Ende der Runde nochmal schnippen – die Punkte zählen dann für sein Team.</li></ul>
  <h3>Leberknaller</h3>
  <ul><li>Bleibt ein Korken <b>auf dem roten Feld</b> hinter den Flaschen liegen, bekommt das Team dieses Tores Strafschlücke – egal ob er zwischen den Flaschen durch oder seitlich vorbei gekommen ist. Berühren reicht (einstellbar, Standard 5). Zwei oder mehr Leberknaller in einer Runde zählen jeder voll.</li>
  <li>Bleibt er nicht auf dem roten Feld liegen (daneben oder hinten vom Tisch), ist es kein Leberknaller. Ein Korken, der schon auf Rot lag, zählt nicht nochmal.</li>
  <li><b>Wegschnippen:</b> Schnippt das Team, dessen Tor es ist, den Korken danach wieder vom roten Feld, verfällt der Leberknaller (keine Strafschlücke). Das andere Team kann ihn nicht mehr retten – schießt es ihn weg, zählt er trotzdem.</li>
  <li>Strafschlücke sind imaginär: Die Punkte des Teams werden sofort damit verrechnet – auch die aus derselben Runde – und nicht getrunken.</li>
  <li>Beispiel: Ein Team trifft 4 Punkte, hat aber 5 Strafschlücke → es darf nicht trinken, 1 Strafschluck bleibt übrig.</li></ul>
  <h3>Omern</h3>
  <ul><li>Jedes Team darf einmal pro Spiel omern: Dann darf das andere Team in dieser Runde nicht trinken – seine Schlücke verfallen.</li>
  <li>Nach jeder Runde gibt es dafür 12 Sekunden Bedenkzeit, bevor getrunken wird.</li></ul>
  <h3>Trinken</h3>
  <ul><li>Nach jeder Runde trinkt jedes Team so viele Schlücke, wie es Punkte hat. Per Knopfdruck legt das Team fest, wer trinkt: „Ich trinke alle“, „Partner trinkt alle“, teilen, würfeln oder selbst verteilen (30 Sekunden, sonst wird nach Füllstand geteilt).</li>
  <li>Jeder Schluck ist ein anderes Geschicklichkeitsspiel – wer es gut macht, nimmt einen großen Schluck (bis zu 25 %, in der Lobby 20–35 % einstellbar):</li></ul>
  <ul class="games">${MINIGAMES.map((g) => `<li><b>${MINIGAME_TITLE[g]}:</b> ${HOW_TO[g]}</li>`).join('')}</ul>
  <ul><li>Wer zuerst als Team beide Biere leer hat, gewinnt.</li></ul>
  <h3>Extras</h3>
  <ul><li><b>1 gegen 1:</b> Jeder spielt beide Ecken seines Teams und hat zwei Biere. Gewonnen hat, wer beide leer hat.</li>
  <li><b>Chaos-Runden</b> (einstellbar): Jede Runde eine zufällige Sonderregel – ${CHAOS_LIST}.</li>
  <li>🙃 <b>Flip-Korken</b> (einstellbar, Standard an): Wie in echt klappt der Korken beim Schnippen manchmal um – mit 1/25 Chance, bei <b>100 % Stärke immer</b> (am Pfeil steht dann „flippt!“). Er rutscht schief los, schlingert, überschlägt sich und bremst stärker. Auch beim Schnippen-Üben.</li>
  <li><b>Zeitlupe</b> (einstellbar): Leberknaller – auf Wunsch auch Dreier und Abwehr – werden danach nochmal langsam gezeigt.</li>
  <li><b>Ersatz-Bot:</b> Wer länger als 20 Sekunden offline ist, wird von einem Bot vertreten, bis er zurück ist.</li>
  <li><b>Tisch-Look:</b> Kneipe, Biergarten oder Wiesn – jeder am Tisch darf in der Lobby wechseln.</li>
  <li>Am Spielende gibt es drei Ranglisten: beste Treffer, beste Abwehr und bester Trinker (größter Schluck im Schnitt).</li></ul>
  <h3>Echt-Bier</h3>
  <ul><li>Kein Brett zur Hand? In der Lobby oder beim Solo-Spiel <b>Echt-Bier</b> einschalten: Geschnippt wird im Spiel, getrunken wird <b>echtes Bier aus der Flasche</b> – ohne Minispiel. Die Gruppe wählt vorher die Flaschengröße: <b>0,2, 0,33 oder 0,5 l</b>.</li>
  <li>Du nimmst so viele echte Schlücke, wie du im Spiel trinken müsstest – <b>jeder so groß, wie du willst</b>, es gibt keine Grenze (die Schluckgröße-Einstellung gilt dann nur für Bots).</li>
  <li>Danach trägst du ein, <b>wie viel du getrunken hast</b> (ml eintippen oder Regler). Ist die Flasche leer geworden, sagst du, nach wie vielen Schlücken – den Rest trinkt dein Partner.</li>
  <li>📷 <b>Beweisfoto (optional)</b> für die anderen am Tisch: Foto machen und den Pegel markieren (Boden, Schulter, Pegel antippen). Weicht deine Angabe deutlich vom Foto ab, fragt das Spiel nach („Der Schluck sieht kleiner aus als angegeben – sicher?“) – entscheiden musst du selbst.</li>
  <li>🗳️ <b>Abstimmung:</b> Mit Foto stimmen alle anderen Menschen am Tisch 30 Sekunden lang ab, ob die Angabe stimmt (wer nicht abstimmt, zählt als 👍). Sagt die Mehrheit 👎, bekommt dein Team <b>1 Strafschluck</b>, der nächste Runde mit den Punkten verrechnet wird.</li>
  <li>Das Foto wird nirgends gespeichert und ist spätestens mit dem Spielende weg.</li>
  <li>🔮 <b>Prognose:</b> Über den Knopf unten wählst du einen Spieler und siehst, wie viele Schlücke er voraussichtlich noch bis zur leeren Flasche braucht – gerechnet aus seinem Restbier und seinem Schluck-Schnitt in diesem Spiel.</li>
  <li>Für Trinken und Eintragen hast du 5 Minuten. Bots trinken virtuell.</li></ul>
  <h3>Konto, Lobbys & Freunde</h3>
  <ul><li>Online und Solo spielst du mit deinem <b>Konto</b> (Benutzername + Passwort). Name, Passwort und Profilbild änderst du unter ⚙️ – für ein neues Passwort brauchst du das aktuelle.</li>
  <li>Im Online-Menü siehst du alle <b>offenen Lobbys</b>. Als Host stellst du ein, ob deine Lobby <b>öffentlich</b> (in der Liste) oder <b>privat</b> (nur per Code, QR oder Einladung) ist.</li>
  <li>Über 👥 in der Kneipe fügst du <b>Freunde</b> hinzu und lädst sie aus der Lobby direkt ein.</li></ul>
  <h3>Stammtische</h3>
  <ul><li>In der Kneipe gründest du einen <b>Stammtisch</b> (du bist dann der Wirt) oder fragst bei einem an – der Wirt bestätigt, wer dazukommt. Jeder sitzt an höchstens einem.</li>
  <li>Der Stammtisch hat einen eigenen <b>Chat</b>. In der Lobby lädst du mit einem Tipp den ganzen Stammtisch ein – die Einladung steht im Chat, wer online ist, bekommt sie direkt.</li>
  <li>${esc(TISCH_POINTS_TEXT)} Es gibt eine eigene <b>Stammtisch-Rangliste</b>.</li>
  <li>Dein Stammtisch steht an deinem Namen: in der Lobby, in Freundeslisten, in der Rangliste und in deinem Profil.</li>
  <li>💰 <b>Stammtisch-Kasse:</b> Jedes Mitglied kann Korken einzahlen (zurückholen geht nicht), das Kassenbuch sehen alle. Der Wirt gibt aus – ab 500 Korken stimmt der Stammtisch ab: eine Runde für alle, die online sind, eine Freibier-Stunde (doppelte Korken in Leberschuss), den Wimpel, mehr Plätze oder das Startgeld fürs Kneipenquiz. Punkte und Korken bleiben getrennt.</li></ul>
  <h3>${KK} Korken</h3>
  <ul><li>Kronkorken sind das Spielgeld der Kneipe. Du bekommst sie für Leberschuss-Spiele (online mehr als solo), beim Dart, am Tresen, im Kneipenquiz, an den Automaten und einmal am Tag als Tagesbonus.</li>
  <li>Ausgeben kannst du sie im <b>Korken-Shop</b> (Goldkorken, Sektflaschen, Neon-Tisch, Rahmen + Hut, Walzen-Designs), für Stammgäste und Upgrades am Tresen und in der Stammtisch-Kasse.</li>
  <li>Korken kann man <b>nicht kaufen</b> und <b>nicht auszahlen</b>.</li></ul>
  <h3>Üben</h3>
  <ul><li><b>Solo gegen Bots:</b> Du und ein Bot gegen zwei Bots, Stärke von Leicht bis Profi.</li>
  <li><b>Schnippen üben</b> und <b>Trinkspiele üben</b> laufen ohne Mitspieler.</li></ul>
  <button class="btn" id="back" type="button" style="margin-top:14px">Zurück</button></div></div>`;
  app.querySelector<HTMLButtonElement>('#back')!.onclick = () => show(backTo);
}

// ---------------------------------------------------------------- Start
initMusic();
initWetter();
initKatze();
// Beim Runterscrollen rutscht der Musik-Knopf weg (verdeckt dann nichts), beim Hochscrollen kommt er wieder
let lastScrollY = 0;
document.addEventListener('scroll', (e) => {
  const t = e.target as HTMLElement;
  if (!t.classList?.contains('screen')) return;
  const y = t.scrollTop;
  if (Math.abs(y - lastScrollY) < 6) return;
  document.body.classList.toggle('scroll-down', y > 60 && y > lastScrollY);
  lastScrollY = y;
}, { capture: true, passive: true });
initTicker(() => go('turnier'), () => go('poker'));
// Abgemeldet (auch auf einem anderen Gerät, z. B. nach Passwortänderung): zurück ins Menü
// (erst nach dem Start – beim Start baut restore() die erste Seite ohnehin auf, sonst zweimal)
let started = false;
onAuth(() => {
  if (!started) return;
  if (!loggedIn() && NEEDS_ACCOUNT.includes(route) && route !== 'room') show('kneipe');
  else if (route === 'kneipe') showKneipe();
  else if (route === 'menu') renderMenu();
});
app.innerHTML = `<div class="screen">${WALL}<div class="logo">${KNEIPE_LOGO}</div><div class="card center muted">Lade…</div></div>`;
/** Kurzes Summen bei neuer Nachricht (wenn der Ton an ist). */
const buzz = () => { if (soundOn() && 'vibrate' in navigator) try { navigator.vibrate(40); } catch { /* egal */ } };
/** Link aus einer Handy-Mitteilung (?go=nachrichten&mit=…, ?go=tische, ?go=einladungen) öffnen. */
function openFromLink(search: string) {
  const q = new URLSearchParams(search);
  const to = q.get('go');
  if (!loggedIn() || (to !== 'nachrichten' && to !== 'tische' && to !== 'einladungen')) return false;
  history.replaceState(null, '', location.pathname);
  if (to === 'nachrichten') dmWith = q.get('mit') ?? '';
  if (route === 'room' && net.session) return true; // mitten im Spiel nicht rausreißen
  go(to);
  return true;
}
// Nie zoomen. iOS-Safari ignoriert user-scalable=no beim Zwei-Finger-Zoom (Gesten-Ereignisse abfangen);
// am PC: Strg/⌘ + Mausrad bzw. Trackpad-Zoom und Strg/⌘ + Plus/Minus/0.
for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
document.addEventListener('touchmove', (e) => { if (e.touches.length > 1) e.preventDefault(); }, { passive: false });
window.addEventListener('wheel', (e) => { if (e.ctrlKey || e.metaKey) e.preventDefault(); }, { passive: false });
window.addEventListener('keydown', (e) => { if ((e.ctrlKey || e.metaKey) && ['+', '-', '=', '0', '_'].includes(e.key)) e.preventDefault(); });
// Tipp auf eine Mitteilung, während die Kneipe schon offen ist: der Service Worker schickt den Link
if ('serviceWorker' in navigator) navigator.serviceWorker.addEventListener('message', (e) => { const u = (e.data as { go?: string })?.go; if (u) openFromLink(new URL(u, location.origin).search); });
restore().finally(() => {
  started = true;
  const q = new URLSearchParams(location.search);
  const tischCode = q.get('tisch'), tischSpiel = q.get('spiel');
  void resyncPush();
  if (net.session && loggedIn()) show('room');
  else if (openFromLink(location.search)) { /* aus einer Mitteilung */ }
  else if (new URLSearchParams(location.search).get('raum')) go('online');
  else if (tischCode && (tischSpiel === 'dart' || tischSpiel === 'maexchen' || tischSpiel === 'billard' || tischSpiel === 'kegeln' || tischSpiel === 'werbinich') && loggedIn()) joinAny(tischCode.toUpperCase().slice(0, 5), tischSpiel);
  else show('kneipe');
  // Spielpaket vorladen, sobald der Browser Luft hat – dann wartet später niemand
  const idle = (window as Window & { requestIdleCallback?: (f: () => void, o?: { timeout: number }) => void }).requestIdleCallback;
  const pre = () => { loadHeavy().catch(() => { /* später nochmal */ }); };
  if (idle) idle(pre, { timeout: 2500 }); else setTimeout(pre, 1200);
});
