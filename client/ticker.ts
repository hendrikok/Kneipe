// Leiste ganz oben auf jeder Seite: läuft eine Happy Hour, steht ein Kneipen-Turnier an?
// Klein und dauerhaft sichtbar (außer mitten im Leberschuss-Spielfeld). Ein Tipp aufs Turnier öffnet die Turnierseite.
import { HAPPY, HAPPY_TEXT, TURNIER_GAME_NAME, type TickerView } from '../shared/events';
import { api, onAuth } from './auth';
import { listen } from './net';
import { esc, toast } from './ui';

let data: TickerView | null = null;
let bar: HTMLElement | null = null;
/** Happy Hour: nur ein kleines Schild oben in der Ecke. */
let badge: HTMLButtonElement | null = null;
let hidden = false;
const subs = new Set<() => void>();

export const ticker = () => data;
/** Bei jeder Änderung Bescheid sagen (z. B. Startseite zeichnet das Happy-Hour-Schild neu). */
export function onTicker(fn: () => void) { subs.add(fn); return () => subs.delete(fn); }

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
/** „heute 20:00“, „morgen 20:00“ oder „Sa, 14.12. 20:00“. */
export function when(ms: number) {
  const d = new Date(ms), now = new Date();
  const day = (x: Date) => Math.floor((x.getTime() - x.getTimezoneOffset() * 60_000) / 86_400_000);
  const diff = day(d) - day(now);
  const date = diff === 0 ? 'heute' : diff === 1 ? 'morgen' : d.toLocaleDateString('de-DE', { weekday: 'short', day: '2-digit', month: '2-digit' });
  return `${date} ${hhmm(ms)}`;
}
const left = (until: number) => {
  const m = Math.max(1, Math.ceil((until - Date.now()) / 60_000));
  return m >= 60 ? `noch ${Math.floor(m / 60)}:${String(m % 60).padStart(2, '0')} Std` : `noch ${m} Min`;
};

function paint() {
  if (!bar) return;
  const t = data;
  const parts: string[] = [];
  const happy = !!t?.happy.until && t.happy.until > Date.now() && !hidden;
  if (badge) {
    badge.classList.toggle('hidden', !happy);
    if (happy) {
      const h = `🍻 <b>Happy Hour</b> ×${HAPPY.factor} <small>${left(t!.happy.until!).replace('noch ', '')}</small>`;
      if (h !== lastBadge) { lastBadge = h; badge.innerHTML = h; }
      badge.title = `Happy Hour${t!.happy.special ? ' (vom Wirt ausgerufen)' : ''}: doppelte Korken bis ${hhmm(t!.happy.until!)} Uhr`;
    }
  }
  const tu = t?.turnier;
  if (tu) {
    const action = tu.state === 'laeuft'
      ? tu.myMatch ? '<span class="tkbtn hot">▶ Dein Spiel!</span>' : `<span class="tkbtn">${tu.me ? 'Turnierbaum' : 'Zuschauen'}</span>`
      : tu.me === 'spieler' ? '<span class="tkok">✓ angemeldet</span>' : tu.me === 'zuschauer' ? '<span class="tkok">👀 Zuschauer</span>'
      : `<span class="tkbtn">${tu.count < tu.max ? 'Anmelden' : 'Zuschauen'}</span>`;
    const info = tu.state === 'laeuft' ? 'läuft gerade' : `${when(tu.start)} · ${tu.count}/${tu.max}${tu.fee ? ` · ${tu.fee} Korken` : ' · gratis'}`;
    parts.push(`<button class="tk turnier" type="button" data-tk="turnier" title="${esc(tu.name)} · ${TURNIER_GAME_NAME[tu.game]} · ${info}">🏆 <b class="tkname">${esc(tu.name)}</b><span class="tkinfo"><span class="tkg">${TURNIER_GAME_NAME[tu.game]} · </span>${info}</span>${action}</button>`);
  }
  const po = t?.poker;
  if (po) {
    const action = po.state === 'laeuft'
      ? po.myTurn ? '<span class="tkbtn hot">▶ Du bist dran!</span>' : `<span class="tkbtn">${po.me ? 'Zum Tisch' : 'Zuschauen'}</span>`
      : po.me ? '<span class="tkok">✓ dabei</span>' : `<span class="tkbtn">${po.count < po.max ? 'Platz nehmen' : 'Ansehen'}</span>`;
    const info = po.state === 'laeuft' ? 'läuft gerade' : `${when(po.start)} · ${po.count}/${po.max}${po.buyIn ? ` · ${po.buyIn} Korken` : ' · gratis'}`;
    parts.push(`<button class="tk poker blink" type="button" data-tk="poker" title="${esc(po.name)} · Texas Hold'em · ${info}">🃏 <b class="tkname">${esc(po.name)}</b><span class="tkinfo"><span class="tkg">Texas Hold'em · </span>${info}</span>${action}</button>`);
  }
  const show = parts.length > 0 && !hidden;
  bar.classList.toggle('hidden', !show);
  document.body.classList.toggle('has-topbar', show);
  document.body.classList.toggle('has-happy', happy);
  const html = parts.join('');
  if (html !== lastHtml) { lastHtml = html; bar.innerHTML = html; }
}
let lastHtml = '';
let lastBadge = '';

async function refresh() {
  try { data = await api<TickerView>('/api/ticker'); } catch { return; }
  paint();
  subs.forEach((f) => f());
}

/** Leiste anlegen; openTurnier öffnet die Turnierseite. */
export function initTicker(openTurnier: () => void, openPoker: () => void = () => {}) {
  bar = document.createElement('div');
  bar.id = 'topbar';
  bar.className = 'topbar hidden';
  bar.setAttribute('role', 'status');
  document.body.prepend(bar);
  // Echte Höhe der Leiste (Notch, Schriftgröße) als Abstand für die Seite
  new ResizeObserver(() => { if (bar) document.documentElement.style.setProperty('--tbh', `${Math.ceil(bar.getBoundingClientRect().height)}px`); }).observe(bar);
  badge = document.createElement('button');
  badge.type = 'button';
  badge.id = 'happybadge';
  badge.className = 'happybadge hidden';
  document.body.append(badge);
  new ResizeObserver(() => { if (badge) document.documentElement.style.setProperty('--hbw', `${Math.ceil(badge.getBoundingClientRect().width)}px`); }).observe(badge);
  badge.onclick = () => {
    const h = data?.happy;
    if (h?.until) toast(`🍻 Happy Hour${h.special ? ' – vom Wirt ausgerufen' : ''}! Doppelte Korken für Leberschuss, Dart-Bonus, Trinkgeld und Tagesbonus – bis ${hhmm(h.until)} Uhr. (Fest: ${HAPPY_TEXT})`, 'info');
  };
  bar.addEventListener('click', (e) => {
    const t = e.target as HTMLElement;
    if (t.closest('[data-tk="turnier"]')) openTurnier();
    else if (t.closest('[data-tk="poker"]')) openPoker();
  });
  // Mehrere Anstöße kurz hintereinander (Leiste + Turnier-Nachricht) = ein Abruf
  let soon: ReturnType<typeof setTimeout> | null = null;
  const refreshSoon = () => { if (!soon) soon = setTimeout(() => { soon = null; void refresh(); }, 200); };
  listen({ ticker: refreshSoon, turnier: refreshSoon, poker: refreshSoon });
  onAuth(refresh);
  setInterval(() => { if (!document.hidden) paint(); }, 30_000);
  setInterval(() => { if (!document.hidden) void refresh(); }, 5 * 60_000);
  void refresh();
}
/** Mitten im Leberschuss-Spielfeld ausblenden (das braucht den ganzen Bildschirm). */
export function hideTicker(on: boolean) {
  if (hidden === on) return;
  hidden = on;
  paint();
}
export const refreshTicker = refresh;
