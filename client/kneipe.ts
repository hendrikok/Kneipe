// Die Kneipe: Startbildschirm mit Konto, Korken, drei Kategorien und Support.
// Leberschuss ist das Hauptspiel. Neue Bereiche mit status 'bald' sind „bald verfügbar“ – nur der Betreiber
// (Hendrik) kann sie schon anklicken und sieht dann, wie weit sie sind.
//
// Neue Spiele oder Bereiche: einfach unten in KATEGORIEN eintragen.
import { TISCH_ROLES, type AccountView } from '../shared/types';
import { DAILY_BONUS, fmtKorken, numKorken, type Wanted } from '../shared/korken';
import { KK, WALL, avatarHtml, esc, keepScroll, ownDeko, scarf, tischChip, toast } from './ui';

export interface Spot {
  id: string;
  icon: string;
  name: string;
  text: string;
  /** live = spielbar, bald = „bald verfügbar“ (nur der Betreiber kommt rein). */
  status: 'live' | 'bald';
  /** Fortschritt 0–100 für die Betreiber-Ansicht. */
  progress?: number;
  /** Stand und Ideen für die Betreiber-Ansicht. */
  notes?: string[];
}
export interface Kategorie {
  id: string;
  icon: string;
  /** null = noch unbenannt. */
  name: string | null;
  spots: Spot[];
}

export const KATEGORIEN: Kategorie[] = [
  {
    id: 'spiele', icon: '🎲', name: 'Spiele',
    spots: [
      { id: 'leberschuss', icon: '🍺', name: 'Leberschuss', text: 'Kronkorken schnippen · 2 gegen 2 · online, solo und üben', status: 'live' },
      { id: 'dart', icon: '🎯', name: 'Dart', text: '301 gegen Freunde oder Bots · Rund um die Uhr allein', status: 'live' },
      { id: 'billard', icon: '🎱', name: 'Billard', text: '8-Ball · 1 gegen 1 · online oder gegen Bots', status: 'live' },
      { id: 'maexchen', icon: '🎲', name: 'Mäxchen', text: 'Würfeln, ansagen, bluffen · bis 6 am Tisch · online oder gegen Bots', status: 'live' },
      { id: 'werbinich', icon: '🤔', name: 'Wer bin ich?', text: 'Jeder denkt sich eine Figur für den Nachbarn aus · Ja/Nein-Fragen · 2 bis 8', status: 'live' },
      { id: 'automaten', icon: '🎰', name: 'Glücksspielautomaten', text: 'Kneipen-Walze, Blackjack und Roulette – um Korken', status: 'live' },
    ],
  },
  {
    id: 'tresen', icon: '🍻', name: 'Tresen',
    spots: [
      { id: 'tresen', icon: '🍺', name: 'Zapfmeister', text: 'Zapf für deine Stammgäste · Trinkgeld, neue Gäste und Upgrades', status: 'live' },
    ],
  },
  {
    id: 'hinterzimmer', icon: '🚪', name: 'Hinterzimmer',
    spots: [
      { id: 'quiz', icon: '🧠', name: 'Kneipenquiz', text: 'Jede Woche · Stammtische gegeneinander · Topf für die besten 3', status: 'live' },
      { id: 'turnier', icon: '🏆', name: 'Kneipen-Turnier', text: 'Vom Wirt geplant · K.-o., 1 gegen 1 · Preisgeld für die Besten', status: 'live' },
    ],
  },
];
const katName = (k: Kategorie, i: number) => k.name ?? `Kategorie ${i + 1}`;

/** Logo der Kneipe im Stil des Leberschuss-Logos. */
export const KNEIPE_LOGO = `<div class="brand"><span class="leber">KNEIPE</span></div>`;

export interface KneipeActions {
  /** Zu einer Seite der App (login, account, friends, support, tische = Stammtische, menu = Leberschuss). */
  go: (to: 'login' | 'account' | 'friends' | 'support' | 'tische' | 'menu' | 'shop' | 'dart' | 'billard' | 'automaten' | 'tresen' | 'quiz' | 'admin' | 'klau' | 'turnier' | 'maexchen' | 'werbinich' | 'nachrichten') => void;
  /** Tagesbonus abholen. */
  bonus: () => void;
  /** „Bald verfügbar“ anklicken (nur Betreiber). */
  soon: (id: string) => void;
  /** Zeile unter dem Namen (z. B. Titel). */
  subtitle: (a: AccountView) => string;
  /** Ungelesene Nachrichten im Stammtisch-Chat. */
  unread: (a: AccountView) => number;
}

export function renderKneipe(app: HTMLElement, a: AccountView | null, act: KneipeActions) {
  const admin = !!a?.admin;
  const t = a?.tisch;
  const news = a ? act.unread(a) + (t?.requests ?? 0) : 0;
  const tischBtn = !a ? '' : t
    ? `<button class="btn tischbtn" data-go="tische" type="button"><span class="sname">${t.icon} ${esc(t.name)}${news ? ` <span class="nbadge">${news > 9 ? '9+' : news}</span>` : ''}</span>
        <small>Dein Stammtisch${t.role && t.role !== 'gast' ? ` · ${TISCH_ROLES[t.role].icon} du bist ${TISCH_ROLES[t.role].name}` : ''} · Chat & Leute${t.requests ? ` · ${t.requests} ${t.requests === 1 ? 'Anfrage' : 'Anfragen'}` : ''}</small></button>`
    : `<button class="btn tischbtn" data-go="tische" type="button">🍻 Stammtische<small>${a.tischPending ? `Anfrage an ${a.tischPending.icon} ${esc(a.tischPending.name)} läuft…` : 'Gründe einen oder setz dich zu einem dazu'}</small></button>`;
  const acct = a
    ? `<div class="acctbar">${avatarHtml(a.name, a.avatar, '', ownDeko(a))}<div class="who"><b>${esc(a.name)}${tischChip(t)}</b><small>${esc(act.subtitle(a))}</small></div>
        <span class="acctbtns"><button class="btn small ghost" data-go="nachrichten" type="button" title="Nachrichten">✉️<span class="dmbadge">${a.dmUnread ? ` ${Math.min(99, a.dmUnread)}` : ''}</span></button><button class="btn small ghost" data-go="einladungen" type="button" title="Einladungen">📨<span class="invbadge">${a.invUnread ? ` ${Math.min(99, a.invUnread)}` : ''}</span></button><button class="btn small ghost" data-go="friends" type="button" title="Freunde">👥<span class="fbadge"></span></button><button class="btn small ghost" data-go="account" type="button" title="Konto-Einstellungen">⚙️</button></span></div>
        ${a.klauOpen ? `<button class="btn klaualarm" data-go="klau" type="button">🚨 Du wurdest beklaut!<small>${a.klauOpen === 1 ? 'Ein Dieb' : `${a.klauOpen} Diebe`} – Schlägerei? Musst du nicht, geht aber 24 Stunden lang.</small></button>` : ''}
        <div class="korkbar"><span class="kpill" title="Deine Korken">${KK}<span data-korken>${numKorken(a.korken)}</span></span>${a.bonusReady ? `<button class="btn small primary" id="bonus" type="button">🎁 +${DAILY_BONUS} Tagesbonus</button>` : ''}<button class="btn small" data-go="shop" type="button">🛒 Korken-Shop</button><button class="btn small" data-go="klau" type="button">🦝 Klauen</button></div>${tischBtn}`
    : `<button class="btn" data-go="login" type="button">🔑 Anmelden / Konto erstellen<small>Ein Konto für die ganze Kneipe: Spiele, Freunde, Stammtische und Statistik</small></button>`;
  const spot = (s: Spot) => s.status === 'live'
    ? `<button class="btn primary big spot" data-spot="${s.id}" type="button">${s.icon} ${esc(s.name)}<small>${esc(s.text)}</small></button>`
    : `<button class="btn spot soon ${admin ? 'open' : ''}" data-spot="${s.id}" type="button" ${admin ? '' : 'aria-disabled="true"'}>
        <span class="sname">${s.icon} ${esc(s.name)}</span><span class="tag">${admin ? `🔧 ${s.progress ?? 0} %` : 'Bald verfügbar'}</span><small>${esc(s.text)}</small></button>`;
  keepScroll(app, 'kneipe');
  app.innerHTML = `
  <div class="screen">${WALL}
    <div class="logo">${KNEIPE_LOGO}${scarf('★ Komm rein, setz dich ★')}<p class="tagline">Spiele, Freunde und ein Bier – alles an einem Tresen</p></div>
    <div class="card stack">${acct}</div>
    <div class="card stack wantedcard hidden" id="wanted"></div>
    ${KATEGORIEN.map((k, i) => `<div class="card stack kat">
      <h3>${k.icon} ${esc(katName(k, i))}${k.name ? '' : ' <span class="tag">Name folgt</span>'}</h3>
      ${k.spots.map(spot).join('')}
    </div>`).join('')}
    <div class="card stack">
      ${a ? `<button class="btn ghost" data-go="support" type="button">${admin ? '📥 Postfach<span class="sbadge"></span>' : '💬 Hilfe & Vorschläge'}</button>`
        : '<button class="btn ghost" data-go="support" type="button">💬 Hilfe & Vorschläge<small>Mit Konto</small></button>'}
      ${admin ? '<button class="btn ghost" data-go="admin" type="button">🛠️ Betreiber<small>Korken an Konten und Stammtische verschenken</small></button>' : ''}
    </div>
    <p class="footnote">Hier wird nur virtuell getrunken. Im echten Leben: Wasser zwischendurch und Prost mit Verstand. 🍺</p>
  </div>`;
  app.querySelectorAll<HTMLButtonElement>('[data-go]').forEach((b) => (b.onclick = () => act.go(b.dataset.go as Parameters<KneipeActions['go']>[0])));
  app.querySelector<HTMLButtonElement>('#bonus')?.addEventListener('click', act.bonus);
  void paintWanted(app);
  app.querySelectorAll<HTMLButtonElement>('[data-spot]').forEach((b) => (b.onclick = () => {
    const s = KATEGORIEN.flatMap((k) => k.spots).find((x) => x.id === b.dataset.spot)!;
    if (s.status === 'live') {
      if (s.id === 'leberschuss') return act.go('menu');
      return act.go(s.id as Parameters<KneipeActions['go']>[0]);
    }
    if (admin) return act.soon(s.id);
    toast(`${s.icon} ${s.name} – bald verfügbar 🚧`, 'info');
  }));
}

/** Betreiber-Ansicht eines „bald verfügbar“-Bereichs: Stand und Ideen. */
export function renderSoon(app: HTMLElement, id: string, back: () => void) {
  const k = KATEGORIEN.find((x) => x.spots.some((s) => s.id === id));
  const s = k?.spots.find((x) => x.id === id);
  if (!k || !s) return back();
  const p = Math.max(0, Math.min(100, s.progress ?? 0));
  app.innerHTML = `<div class="screen">${WALL}<div class="card stack">
    <h2>${s.icon} ${esc(s.name)}</h2>
    <p class="muted" style="margin-bottom:0">${esc(k.name ?? `Kategorie ${KATEGORIEN.indexOf(k) + 1}`)} · <span class="tag">🔧 Nur du siehst das</span></p>
    <div><label class="field">Fortschritt</label><div class="progress"><div style="width:${p}%"></div></div><small class="muted">${p} %${p === 0 ? ' – noch nicht angefangen' : ''}</small></div>
    <div><label class="field">Stand & Ideen</label><ul class="notes">${(s.notes ?? ['Noch nichts notiert.']).map((n) => `<li>${esc(n)}</li>`).join('')}</ul></div>
    <p class="footnote" style="margin-bottom:0">Alle anderen sehen hier nur „Bald verfügbar“.</p>
    <button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
  app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
}

// ---------------------------------------------------------------- Meistgesucht
// Wer ein Kopfgeld hat, steht hier – ohne Knopf und ohne Link: Man muss ihm in einem Spiel begegnen.
let wantedCache: { at: number; list: Wanted[] } | null = null;
async function paintWanted(app: HTMLElement) {
  if (!wantedCache || Date.now() - wantedCache.at > 30_000) {
    try {
      const list = await fetch('/api/meistgesucht').then((r) => (r.ok ? r.json() as Promise<Wanted[]> : []));
      wantedCache = { at: Date.now(), list };
    } catch { return; }
  }
  const el = app.querySelector<HTMLElement>('#wanted');
  if (!el) return;
  const list = wantedCache.list;
  el.classList.toggle('hidden', !list.length);
  if (!list.length) return;
  const left = (until: number) => { const h = Math.max(0, Math.ceil((until - Date.now()) / 3600_000)); return h <= 1 ? 'noch unter 1 Std' : `noch ${h} Std`; };
  el.innerHTML = `<h3>🎯 Meistgesucht</h3>
    <ol class="wanted">${list.map((w) => `<li>${avatarHtml(w.name, w.avatar, 'small')}<span class="wname"><b>${esc(w.name)}</b><small>${w.thefts === 1 ? 'ein Diebstahl' : `${w.thefts} Diebstähle`} · ${left(w.until)}</small></span><span class="wpot">${fmtKorken(w.pot)}</span></li>`).join('')}</ol>
    <small class="muted">Wer mit einem Gesuchten spielt, kann ihn danach zur Schlägerei herausfordern – der Schnellste zuerst.</small>`;
}
