// Stammtische in der Kneipe: gründen, beitreten (Anfrage – der Wirt bestätigt), Chat und Leute.
// Dazu der kleine Stammtisch-Chat für die Lobby (Einladungen an alle am Stammtisch).
import {
  TISCH_CHAT_MAX, TISCH_ICONS, TISCH_NAME_MAX, TISCH_ROLES, TISCH_ROLE_ORDER, TISCH_WIN_BONUS, checkTischName, tischCan, tischCanKick,
  type AccountView, type TischChatMsg, type TischDetail, type TischPage, type TischRole,
} from '../shared/types';
import {
  FEHDE_HOURS, FEHDE_OFFER_MS, FEHDE_POINTS, FEHDE_STAKES, FREIBIER_PRICE, QUIZ_FEE, RUNDE_EACH, SEATS_MAX, SEATS_PRICE, SEATS_STEP, VOTE_FROM, WIMPEL_COLORS, WIMPEL_ICONS, fmtKorken, shopItem,
  type FehdeView, type KasseAction, type TableGame,
} from '../shared/korken';
import { api, currentAccount, reloadAccount } from './auth';
import { friendRow, patchPresence } from './account';
import { call, listen } from './net';
import { WALL, avatarHtml, esc, keepScroll, kk, tischChip, toast } from './ui';

// ---------------------------------------------------------------- Daten
export const loadTische = () => api<TischPage>('/api/tische');
const post = (what: string, body: object = {}) => api<TischPage>(`/api/tische/${what}`, body);
export const sendTischChat = (text: string) => api('/api/tische/chat', { text });

/** Bis zu welcher Nachricht der Stammtisch-Chat gelesen ist (pro Gerät). */
const SEEN_KEY = 'kneipe-tisch-gelesen';
function seen(): { id: string; n: number } {
  try { return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}'); } catch { return { id: '', n: 0 }; }
}
function markSeen(id: string, n: number) {
  if (seen().id === id && seen().n >= n) return;
  localStorage.setItem(SEEN_KEY, JSON.stringify({ id, n }));
}
/** Ungelesene Nachrichten im eigenen Stammtisch-Chat. */
export function unreadTisch(a: AccountView | null): number {
  const t = a?.tisch;
  if (!t) return 0;
  const s = seen();
  return Math.max(0, t.last - (s.id === t.id ? s.n : 0));
}

const time = (at: number) => new Date(at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
const GAME_NAME: Record<TableGame | 'leberschuss', string> = { leberschuss: '🍺 Leberschuss', maexchen: '🎲 Mäxchen', dart: '🎯 Dart', billard: '🎱 Billard', werbinich: '🤔 Wer bin ich?', kegeln: '🎳 Kegeln' };
/** Eine Chat-Zeile. Einladungen bekommen einen Beitreten-Knopf, Abstimmungen einen Knopf zur Kasse. */
function chatLine(m: TischChatMsg, meId: string | undefined) {
  if (m.kind === 'info') return `<div class="cinfo">${esc(m.text)}</div>`;
  const mine = m.from === meId;
  if (m.kind === 'invite') {
    return `<div class="cinvite ${mine ? 'mine' : ''}">${avatarHtml(m.name, m.avatar, 'small', !!m.deko)}<span class="ctext"><b>${esc(m.name)}</b> lädt zu ${GAME_NAME[m.game ?? 'leberschuss']} ein<small>${m.game ? 'Tisch' : 'Raum'} ${esc(m.code ?? '')} · ${time(m.at)}</small></span>
      ${mine ? '' : `<button class="btn small primary joinbtn" data-join="${esc(m.code ?? '')}" data-game="${m.game ?? ''}" type="button">Beitreten</button>`}</div>`;
  }
  if (m.kind === 'antrag') return `<div class="cantrag">🗳️ <b>${esc(m.name)}</b> ${esc(m.text)}<button class="btn small" data-tokasse type="button">Zur Kasse</button></div>`;
  return `<div class="cmsg ${mine ? 'mine' : ''}" title="${time(m.at)}"><b class="cn">${esc(m.name)}</b><span class="ct">${esc(m.text)}</span></div>`;
}

// ---------------------------------------------------------------- Seite „Stammtische“
export interface TischeActions {
  back: () => void;
  /** Einladung aus dem Chat annehmen: in den Raum (Leberschuss) oder an den Spieltisch (Mäxchen, Dart) wechseln. */
  join: (code: string, game?: TableGame) => void;
}

export function renderTische(app: HTMLElement, act: TischeActions): () => void {
  let v: TischPage | null = null;
  let tab: 'chat' | 'leute' | 'kasse' | 'fehde' = 'chat';
  let wimpelColor: string | null = null;
  let icon = TISCH_ICONS[0];
  let editing = false;
  let filter = '';
  let alive = true;

  const me = () => currentAccount()?.id;
  const shape = (p: TischPage | null) => JSON.stringify(p ? { ...p, mine: p.mine ? { ...p.mine, chat: null } : null } : null);

  const paintChat = () => {
    const list = app.querySelector<HTMLElement>('#tchat');
    const t = v?.mine;
    if (!list || !t) return;
    const atBottom = list.scrollHeight - list.scrollTop - list.clientHeight < 40;
    // Spiel-Einladungen stehen nicht im Chat, sondern im Einladungen-Ordner (alte ausblenden)
    const chat = t.chat.filter((m) => m.kind !== 'invite');
    list.innerHTML = chat.length ? chat.map((m) => chatLine(m, me())).join('') : '<div class="muted cempty">Noch still am Stammtisch. Sag was! 🍺</div>';
    if (atBottom || list.scrollTop === 0) list.scrollTop = list.scrollHeight;
    list.querySelectorAll<HTMLButtonElement>('[data-join]').forEach((b) => (b.onclick = () => act.join(b.dataset.join!, (b.dataset.game || undefined) as TableGame | undefined)));
    list.querySelectorAll<HTMLButtonElement>('[data-tokasse]').forEach((b) => (b.onclick = () => { tab = 'kasse'; draw(); }));
    markSeen(t.id, t.chat.at(-1)?.id ?? 0);
  };

  /** Stammtisch-Kasse: einzahlen (alle), ausgeben (Wirt), abstimmen, Kassenbuch. */
  const kasseView = (t: TischDetail) => {
    const owner = tischCan(t.myRole, 'kasse');
    const online = t.members.filter((m) => m.online).length;
    const v2 = t.antrag;
    const myVote = v2 ? (v2.yes.includes(me() ?? '') ? 'ja' : v2.no.includes(me() ?? '') ? 'nein' : null) : null;
    const free = t.freibierUntil > Date.now();
    const wc = wimpelColor ?? t.color ?? WIMPEL_COLORS[0];
    const opt = (action: KasseAction, label: string, cost: number, note = '', off = false) =>
      `<button class="btn kopt" data-spend='${esc(JSON.stringify(action))}' type="button" ${off || cost > t.kasse ? 'disabled' : ''}>${label}<small>${fmtKorken(cost)}${cost >= VOTE_FROM && t.members.length > 1 ? ' · Abstimmung' : ''}${note ? ` · ${esc(note)}` : ''}</small></button>`;
    return `<div class="kasse"><span class="kbig">${kk(t.kasse)}</span><small>in der Stammtisch-Kasse</small></div>
      ${free ? `<p class="pending" style="margin:0">🍺 Freibier bis ${new Date(t.freibierUntil).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr – doppelte Korken in Leberschuss!</p>` : ''}
      ${v2 ? `<div class="antrag"><b>🗳️ Abstimmung</b><span>${esc(v2.byName)} möchte ${fmtKorken(v2.cost)} ausgeben: ${esc(v2.text)}.</span>
        <small>👍 ${v2.yes.length} · 👎 ${v2.no.length} von ${t.members.length} · läuft bis ${new Date(v2.until).toLocaleString('de-DE', { weekday: 'short', hour: '2-digit', minute: '2-digit' })} Uhr. Mehr als die Hälfte muss zustimmen.</small>
        <div class="row"><button class="btn small ${myVote === 'ja' ? 'primary' : ''}" data-vote="ja" type="button">👍 Dafür</button><button class="btn small ${myVote === 'nein' ? 'primary' : ''}" data-vote="nein" type="button">👎 Dagegen</button></div></div>` : ''}
      <form class="cform" id="payin"><input id="payamount" class="text" type="number" min="1" step="1" inputmode="numeric" placeholder="Korken einzahlen"><button class="btn small primary" type="submit">💰 Einzahlen</button></form>
      <p class="muted small-note" style="margin:8px 2px 0">Du hast ${fmtKorken(currentAccount()?.korken ?? 0)}. Eingezahlt ist eingezahlt – zurückholen geht nicht. Ausgeben können der Wirt, die Ersatzwirte und die Kassenwarte; ab ${fmtKorken(VOTE_FROM)} stimmt der Stammtisch ab.</p>
      ${owner ? `<h3>🧾 Ausgeben</h3><div class="kopts">
        ${RUNDE_EACH.map((e) => opt({ kind: 'runde', each: e }, `🍻 Runde: je ${fmtKorken(e)}`, e * Math.max(1, online), `${online} online`, !online)).join('')}
        ${opt({ kind: 'freibier' }, '🍺 Freibier-Stunde', FREIBIER_PRICE, 'doppelte Korken in Leberschuss')}
        ${opt({ kind: 'platz' }, `🪑 ${SEATS_STEP} Plätze mehr`, SEATS_PRICE, `jetzt ${t.seats}`, t.seats >= SEATS_MAX)}
        ${opt({ kind: 'quiz' }, '🧠 Kneipenquiz-Startgeld', QUIZ_FEE, t.quiz ? 'angemeldet ✓' : 'diese Woche', t.quiz)}
      </div>
      <h3>🚩 Wimpel</h3>
      <div class="wpick">${WIMPEL_COLORS.map((c) => `<button class="wcol ${c === wc ? 'on' : ''}" data-wcol="${c}" style="background:${c}" type="button" aria-label="Farbe"></button>`).join('')}</div>
      ${t.color ? `<button class="btn" data-spend='${esc(JSON.stringify({ kind: 'wimpel', color: wc }))}' type="button">🚩 Wimpel-Farbe ändern<small>kostenlos</small></button>`
        : opt({ kind: 'wimpel', color: wc }, '🚩 Stammtisch-Wimpel kaufen', shopItem('wimpel')!.price, 'Farbe am Schild + exklusive Zeichen')}
      ` : ''}
      <h3>📒 Kassenbuch</h3>
      ${t.buch.length ? `<ul class="buch">${t.buch.map((b) => `<li><span>${new Date(b.at).toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })}</span><span><b>${esc(b.name)}</b> ${esc(b.text)}</span><b class="${b.amount < 0 ? 'neg' : 'pos'}">${b.amount > 0 ? '+' : '−'}${fmtKorken(Math.abs(b.amount))}</b></li>`).join('')}</ul>` : '<p class="muted" style="margin:0">Noch nichts gebucht.</p>'}`;
  };

  /** Fehde: laufender Stand, Angebot annehmen/ablehnen, oder (Wirt) einem anderen Stammtisch die Fehde ansagen. */
  const fehdeView = (t: TischDetail) => {
    const owner = tischCan(t.myRole, 'fehde');
    const f = t.fehde;
    const rules = `<p class="muted small-note" style="margin:0">Fehde: Zwei Stammtische setzen je gleich viel aus der Kasse. Solange sie läuft, zählen alle Punkte, die eure Mitglieder in Online-Spielen holen (Sieg +${TISCH_WIN_BONUS}). Wer am Ende mehr hat, bekommt beide Einsätze und ${FEHDE_POINTS} Ranglisten-Punkte; bei Gleichstand gibt es die Einsätze zurück.</p>`;
    const other = (o: FehdeView['other']) => tischChip(o).trim() || `${esc(o.icon)} ${esc(o.name)}`;
    if (f?.state === 'laeuft') {
      const lead = f.mine > f.theirs ? 'Ihr führt!' : f.mine < f.theirs ? 'Ihr liegt hinten – ran an die Spiele!' : 'Gleichstand.';
      return `<h3>⚔️ Fehde gegen ${other(f.other)}</h3>
        <div class="fscore"><div><span>${esc(t.icon)}</span><b>${f.mine}</b><small>${esc(t.name)}</small></div><span class="fvs">:</span><div><span>${esc(f.other.icon)}</span><b>${f.theirs}</b><small>${esc(f.other.name)}</small></div></div>
        <p class="center" style="margin:0">${lead} Noch ${left(f.end)} · im Topf ${fmtKorken(f.stake * 2)}</p>${rules}`;
    }
    if (f && !f.ours) return `<h3>⚔️ ${other(f.other)} sagt euch die Fehde an!</h3>
        <p style="margin:0">${f.hours} Stunden, je ${fmtKorken(f.stake)} Einsatz aus der Kasse (ihr habt ${fmtKorken(t.kasse)}). Antwort bis ${left(f.created + FEHDE_OFFER_MS)}.</p>
        ${owner ? `<div class="row"><button class="btn primary" data-fehde="ja" type="button" ${t.kasse < f.stake ? 'disabled' : ''}>⚔️ Annehmen</button><button class="btn ghost" data-fehde="nein" type="button">🏳️ Ablehnen</button></div>` : '<p class="muted" style="margin:0">Euer Wirt oder ein Ersatzwirt entscheidet.</p>'}${rules}`;
    if (f) return `<h3>⚔️ Fehde angesagt</h3>
        <p style="margin:0">Ihr habt ${other(f.other)} herausgefordert: ${f.hours} Stunden, je ${fmtKorken(f.stake)}. Deren Wirt hat noch ${left(f.created + FEHDE_OFFER_MS)} Zeit. Lehnen sie ab oder antworten nicht, ist euer Einsatz wieder da.</p>
        ${owner ? '<button class="btn ghost" id="fehdeback" type="button">🏳️ Zurückziehen</button>' : ''}${rules}`;
    if (!owner) return `<h3>⚔️ Fehde</h3><p style="margin:0">Gerade keine Fehde. Der Wirt oder ein Ersatzwirt kann einem anderen Stammtisch eine ansagen.</p>${rules}`;
    if (!t.fehdeZiele.length) return `<h3>⚔️ Fehde</h3><p class="muted" style="margin:0">Gerade ist kein anderer Stammtisch frei für eine Fehde.</p>${rules}`;
    return `<h3>⚔️ Fehde ansagen</h3>
      <form class="stack" id="fehdeform">
        <label class="field" for="fgegner">Gegen</label><select id="fgegner" class="text">${t.fehdeZiele.map((x) => `<option value="${x.id}">${esc(x.icon)} ${esc(x.name)}</option>`).join('')}</select>
        <label class="field" for="fstake">Einsatz je Stammtisch</label><select id="fstake" class="text">${FEHDE_STAKES.map((n) => `<option value="${n}" ${n > t.kasse ? 'disabled' : ''}>${fmtKorken(n)}</option>`).join('')}</select>
        <label class="field" for="fhours">Dauer</label><select id="fhours" class="text">${FEHDE_HOURS.map((h) => `<option value="${h}">${h} Stunden</option>`).join('')}</select>
        <button class="btn primary" type="submit" ${t.kasse < FEHDE_STAKES[0]! ? 'disabled' : ''}>⚔️ Fehde ansagen</button>
        <small class="muted">In der Kasse: ${fmtKorken(t.kasse)}.</small></form>${rules}`;
  };
  const left = (until: number) => {
    const m = Math.max(0, Math.round((until - Date.now()) / 60_000));
    return m >= 120 ? `${Math.round(m / 60)} Std` : m >= 60 ? `1 Std ${m - 60} Min` : `${m} Min`;
  };

  const header = (t: TischDetail) => {
    const owner = t.members.find((m) => m.owner);
    const deps = t.members.filter((m) => m.role === 'ersatz');
    return `<div class="tischhead"><span class="ticon">${t.icon}</span><div><h2>${esc(t.name)}</h2>
      <small>👑 Wirt: ${esc(owner?.name ?? '?')}${deps.length ? ` · 🎩 ${deps.map((d) => esc(d.name)).join(', ')}` : ''} · ${t.members.length} ${t.members.length === 1 ? 'Person' : 'Leute'}${t.myRole !== 'gast' ? ` · du: ${TISCH_ROLES[t.myRole].icon} ${TISCH_ROLES[t.myRole].name}` : ''}</small></div></div>
      <div class="statgrid tstats"><div><b>${t.points}</b><small>Punkte</small></div><div><b>${t.rank}.</b><small>Platz</small></div><div><b>${t.wins}/${t.games}</b><small>Siege/Spiele</small></div></div>`;
  };

  const iconPicker = (current: string, wimpel = false) => `<div class="iconpick">${[...TISCH_ICONS, ...(wimpel ? WIMPEL_ICONS : [])].map((i) => `<button class="ipick ${i === current ? 'on' : ''} ${WIMPEL_ICONS.includes(i) ? 'wx' : ''}" data-icon="${i}" type="button" ${WIMPEL_ICONS.includes(i) ? 'title="Nur mit Wimpel"' : ''}>${i}</button>`).join('')}</div>`;

  /** Ämter: Wirt wählt pro Person aus (Wirt-Amt übergeben steht extra), alle sehen die Schilder. */
  const roleTag = (r: TischRole) => (r === 'gast' ? '' : `<span class="tag role-${r}" title="${esc(TISCH_ROLES[r].text)}">${TISCH_ROLES[r].icon} ${TISCH_ROLES[r].name}</span>`);
  const roleSelect = (t: TischDetail, id: string, r: TischRole) => `<select class="text rolesel" data-role="${id}" aria-label="Amt">${TISCH_ROLE_ORDER.filter((x) => x !== 'wirt').map((x) => {
      const full = x !== 'gast' && x !== r && t.members.filter((m) => m.role === x).length >= TISCH_ROLES[x].max;
      return `<option value="${x}" ${x === r ? 'selected' : ''} ${full ? 'disabled' : ''}>${TISCH_ROLES[x].icon} ${TISCH_ROLES[x].name}${full ? ' (voll)' : ''}</option>`;
    }).join('')}<option value="wirt">👑 Wirt-Amt übergeben…</option></select>`;
  const memberView = (t: TischDetail) => {
    const owner = tischCan(t.myRole, 'anfragen');
    const isWirt = t.myRole === 'wirt';
    return `${owner && t.requests.length ? `<h3>📨 Beitrittsanfragen</h3><ul class="flist">${t.requests.map((f) => friendRow(f, `<button class="btn small primary" data-accept="${f.id}" type="button">Aufnehmen</button><button class="btn small ghost" data-decline="${f.id}" type="button" aria-label="Ablehnen">✕</button>`)).join('')}</ul>` : ''}
      <h3>👥 Am Stammtisch</h3>
      <ul class="flist tmembers">${t.members.map((f) => friendRow({ ...f, tisch: null }, `${f.id === me() ? '<span class="tag">Du</span>' : ''}${isWirt && f.id !== me() ? roleSelect(t, f.id, f.role) : roleTag(f.role)}${f.id !== me() && tischCanKick(t.myRole, f.role) ? `<button class="btn small ghost" data-kick="${f.id}" data-name="${esc(f.name)}" type="button" aria-label="Rausnehmen">✕</button>` : ''}`)).join('')}</ul>
      <details class="roles"><summary>📜 Ämter am Stammtisch</summary><ul>${TISCH_ROLE_ORDER.map((r) => `<li><b>${TISCH_ROLES[r].icon} ${TISCH_ROLES[r].name}</b>${TISCH_ROLES[r].max && r !== 'wirt' ? ` <small>(bis ${TISCH_ROLES[r].max})</small>` : ''}<span>${esc(TISCH_ROLES[r].text)}</span></li>`).join('')}</ul></details>
      ${isWirt ? `<p class="muted small-note">Als Wirt vergibst du die Ämter über das Feld neben jedem Namen. Gehst du, wird ${t.members.length > 1 ? 'der erste Ersatzwirt (oder wer am längsten dabei ist)' : 'niemand'} neuer Wirt${t.members.length > 1 ? '' : ' – der Stammtisch wird dann aufgelöst'}.</p>` : ''}`;
  };

  const draw = () => {
    if (!alive) return;
    const input = app.querySelector<HTMLInputElement>('#tinput');
    const typed = input?.value ?? '';
    const focused = !!input && document.activeElement === input;
    keepScroll(app, 'tische');
    const t = v?.mine;
    let body: string;
    if (!v) body = '<div class="card stack"><p class="center muted" style="margin:0">Lade…</p><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div>';
    else if (t) {
      const owner = tischCan(t.myRole, 'edit');
      const answers = tischCan(t.myRole, 'anfragen');
      body = `<div class="card stack">${header(t)}
        ${owner ? `<button class="btn small ghost" id="edit" type="button">✏️ Name & Zeichen ändern</button>` : ''}
        ${owner && editing ? `<form class="stack" id="editform"><input id="tname" class="text" maxlength="${TISCH_NAME_MAX}" value="${esc(t.name)}">${iconPicker(icon, !!t.color)}
          <button class="btn" type="submit">Speichern</button><div class="err"></div></form>` : ''}
        <div class="tabs"><button class="btn small ${tab === 'chat' ? 'primary' : 'ghost'}" data-tab="chat" type="button">💬 Chat</button>
          <button class="btn small ${tab === 'leute' ? 'primary' : 'ghost'}" data-tab="leute" type="button">👥 Leute${answers && t.requests.length ? ` <span class="nbadge">${t.requests.length}</span>` : ''}</button>
          <button class="btn small ${tab === 'kasse' ? 'primary' : 'ghost'}" data-tab="kasse" type="button">💰 Kasse${t.antrag ? ' <span class="nbadge">!</span>' : ''}</button>
          <button class="btn small ${tab === 'fehde' ? 'primary' : 'ghost'}" data-tab="fehde" type="button">⚔️ Fehde${t.fehde && !t.fehde.ours && t.fehde.state === 'offen' ? ' <span class="nbadge">!</span>' : ''}</button></div>
      </div>
      ${tab === 'chat' ? `<div class="card chat stack"><div class="clist tclist" id="tchat" aria-live="polite"></div>
        <form class="cform" id="tform"><input id="tinput" class="text" maxlength="${TISCH_CHAT_MAX}" placeholder="Nachricht an den Stammtisch…" autocomplete="off" enterkeyhint="send">
          <button class="btn small primary" type="submit">Senden</button></form>
        <p class="muted small-note" style="margin:0">Spieleinladungen kommen hier an: In einer Leberschuss-Lobby lädst du mit einem Tipp den ganzen Stammtisch ein.</p></div>`
        : tab === 'kasse' ? `<div class="card stack">${kasseView(t)}</div>` : tab === 'fehde' ? `<div class="card stack">${fehdeView(t)}</div>` : `<div class="card stack">${memberView(t)}</div>`}
      <div class="card stack">
        <button class="btn ghost" id="leave" type="button">🚪 Stammtisch verlassen</button>
        ${tischCan(t.myRole, 'aufloesen') ? '<button class="btn ghost" id="dissolve" type="button">💥 Stammtisch auflösen</button>' : ''}
        <button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div>`;
    } else {
      const list = v.list.filter((x) => !filter || x.name.toLocaleLowerCase('de').includes(filter.toLocaleLowerCase('de')));
      body = `<div class="card stack"><h2>🍻 Stammtische</h2>
        <p class="muted" style="margin:0">Ein Stammtisch ist deine feste Runde in der Kneipe: eigener Chat, Spieleinladungen an alle und gemeinsame Punkte für die Stammtisch-Rangliste. Du sitzt an höchstens einem.</p>
        ${v.pending ? `<div class="pending">⏳ Deine Anfrage an <b>${v.pending.icon} ${esc(v.pending.name)}</b> liegt beim Wirt.<button class="btn small ghost" id="cancel" type="button">Zurückziehen</button></div>` : ''}
      </div>
      <form class="card stack" id="createform"><h3>➕ Stammtisch gründen</h3>
        <input id="tname" class="text" maxlength="${TISCH_NAME_MAX}" placeholder="Name, z. B. Die Durstigen" autocomplete="off">
        <label class="field">Zeichen</label>${iconPicker(icon)}
        <p class="muted small-note" style="margin:0">Du bist dann der Wirt und bestätigst, wer dazukommt.</p>
        <button class="btn primary" type="submit">Gründen</button><div class="err"></div></form>
      <div class="card stack"><h3>🔎 Einem Stammtisch beitreten</h3>
        ${v.list.length > 5 ? `<input id="tfilter" class="text" placeholder="Suchen…" value="${esc(filter)}" autocomplete="off">` : ''}
        ${list.length ? `<ul class="flist">${list.map((x) => `<li><span class="ticon small">${x.icon}</span><span class="fn"><b>${esc(x.name)}</b><small>${x.members} ${x.members === 1 ? 'Person' : 'Leute'} · ${x.points} Punkte · Wirt: ${esc(x.ownerName)}</small></span>
          ${x.requested ? '<span class="tag">Angefragt ✓</span>' : x.full ? '<span class="tag">Voll</span>' : `<button class="btn small primary" data-request="${x.id}" type="button">Anfragen</button>`}</li>`).join('')}</ul>`
          : `<p class="muted" style="margin:0">${v.list.length ? 'Kein Stammtisch passt zur Suche.' : 'Noch gibt es keinen Stammtisch – gründ den ersten!'}</p>`}
        <p class="muted small-note" style="margin:0">Der Wirt des Stammtischs bestätigt deine Anfrage. Eine neue Anfrage ersetzt die alte.</p>
      </div>
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div>`;
    }
    app.innerHTML = `<div class="screen">${WALL}${body}</div>`;
    wire();
    paintChat();
    const inp = app.querySelector<HTMLInputElement>('#tinput');
    if (inp) { inp.value = typed; if (focused) inp.focus({ preventScroll: true }); }
  };

  /** Neue Daten: nur der Chat neu, wenn sich sonst nichts geändert hat (Eingabe und Scrollen bleiben). */
  const set = (next: TischPage) => {
    const same = shape(next) === shape(v);
    v = next;
    if (same && app.querySelector('#tchat')) paintChat(); else draw();
  };
  const run = async (fn: () => Promise<TischPage>, ok?: string) => {
    try { set(await fn()); if (ok) toast(ok, 'info'); reloadAccount().catch(() => {}); } catch (e) { toast((e as Error).message, 'error'); }
  };

  function wire() {
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { stop(); act.back(); };
    app.querySelectorAll<HTMLButtonElement>('[data-icon]').forEach((b) => (b.onclick = () => {
      icon = b.dataset.icon!;
      app.querySelectorAll('.ipick').forEach((x) => x.classList.toggle('on', x === b));
    }));
    app.querySelector<HTMLButtonElement>('#cancel')?.addEventListener('click', () => run(() => post('cancel'), 'Anfrage zurückgezogen'));
    const cf = app.querySelector<HTMLFormElement>('#createform');
    if (cf) cf.onsubmit = (e) => {
      e.preventDefault();
      const name = cf.querySelector<HTMLInputElement>('#tname')!.value.trim().replace(/\s+/g, ' ');
      const bad = checkTischName(name);
      if (bad) { cf.querySelector('.err')!.textContent = bad; return; }
      tab = 'chat';
      run(() => post('create', { name, icon }), `${icon} ${name} ist gegründet – Prost! 🍻`);
    };
    const fl = app.querySelector<HTMLInputElement>('#tfilter');
    if (fl) fl.oninput = () => { filter = fl.value; draw(); const f = app.querySelector<HTMLInputElement>('#tfilter')!; f.focus(); f.setSelectionRange(f.value.length, f.value.length); };
    app.querySelectorAll<HTMLButtonElement>('[data-request]').forEach((b) => (b.onclick = () => run(() => post('request', { id: b.dataset.request }), 'Anfrage geschickt – der Wirt muss noch zustimmen')));
    app.querySelectorAll<HTMLButtonElement>('[data-tab]').forEach((b) => (b.onclick = () => { tab = b.dataset.tab as typeof tab; draw(); }));
    // Kasse
    const pf = app.querySelector<HTMLFormElement>('#payin');
    if (pf) pf.onsubmit = (e) => {
      e.preventDefault();
      const n = Math.floor(Number(pf.querySelector<HTMLInputElement>('#payamount')!.value));
      if (!(n >= 1)) return toast('Wie viele Korken?', 'error');
      if (confirm(`${fmtKorken(n)} in die Stammtisch-Kasse einzahlen? Zurückholen geht nicht.`)) run(() => post('einzahlen', { amount: n }), `${fmtKorken(n)} eingezahlt 💰`);
    };
    app.querySelectorAll<HTMLButtonElement>('[data-wcol]').forEach((b) => (b.onclick = () => { wimpelColor = b.dataset.wcol!; draw(); }));
    app.querySelectorAll<HTMLButtonElement>('[data-spend]').forEach((b) => (b.onclick = async () => {
      const action = JSON.parse(b.dataset.spend!) as KasseAction;
      if (!confirm(`${b.firstChild?.textContent?.trim()} – wirklich aus der Kasse ausgeben?`)) return;
      try {
        const r = await api<TischPage & { vote: boolean }>('/api/tische/ausgeben', { action });
        set(r);
        toast(r.vote ? 'Abstimmung gestartet – der Stammtisch entscheidet 🗳️' : 'Erledigt 🍻', 'info');
        reloadAccount().catch(() => {});
      } catch (e) { toast((e as Error).message, 'error'); }
    }));
    // Fehde
    const ff = app.querySelector<HTMLFormElement>('#fehdeform');
    if (ff) ff.onsubmit = (e) => {
      e.preventDefault();
      const target = ff.querySelector<HTMLSelectElement>('#fgegner')!, stake = Number(ff.querySelector<HTMLSelectElement>('#fstake')!.value), hours = Number(ff.querySelector<HTMLSelectElement>('#fhours')!.value);
      const name = target.selectedOptions[0]?.textContent ?? '';
      if (confirm(`${name} die Fehde ansagen?\n\n${hours} Stunden, ${fmtKorken(stake)} Einsatz aus der Kasse. Gewinnt ihr, gibt es ${fmtKorken(stake * 2)} zurück.`)) run(() => post('fehde', { target: target.value, stake, hours }), '⚔️ Fehde angesagt!');
    };
    app.querySelectorAll<HTMLButtonElement>('[data-fehde]').forEach((b) => (b.onclick = () => {
      const ja = b.dataset.fehde === 'ja';
      const f = v?.mine?.fehde;
      if (!f || !confirm(ja ? `Fehde annehmen? ${fmtKorken(f.stake)} gehen aus der Kasse in den Topf.` : 'Fehde ablehnen?')) return;
      run(() => post('fehde/antwort', { id: f.id, ja }), ja ? '⚔️ Die Fehde läuft!' : 'Abgelehnt');
    }));
    app.querySelector<HTMLButtonElement>('#fehdeback')?.addEventListener('click', () => { if (confirm('Fehde zurückziehen? Der Einsatz kommt zurück in die Kasse.')) run(() => post('fehde/zurueck'), 'Zurückgezogen'); });
    app.querySelectorAll<HTMLButtonElement>('[data-vote]').forEach((b) => (b.onclick = () => run(() => post('abstimmen', { id: v?.mine?.antrag?.id, ja: b.dataset.vote === 'ja' }), 'Stimme abgegeben')));
    app.querySelector<HTMLButtonElement>('#edit')?.addEventListener('click', () => { editing = !editing; icon = v?.mine?.icon ?? icon; draw(); });
    const ef = app.querySelector<HTMLFormElement>('#editform');
    if (ef) ef.onsubmit = (e) => {
      e.preventDefault();
      const name = ef.querySelector<HTMLInputElement>('#tname')!.value.trim().replace(/\s+/g, ' ');
      const bad = checkTischName(name);
      if (bad) { ef.querySelector('.err')!.textContent = bad; return; }
      editing = false;
      run(() => post('edit', { name, icon }), 'Gespeichert');
    };
    const tf = app.querySelector<HTMLFormElement>('#tform');
    if (tf) tf.onsubmit = async (e) => {
      e.preventDefault();
      const inp = tf.querySelector<HTMLInputElement>('#tinput')!;
      const text = inp.value.trim();
      if (!text) return;
      try { await sendTischChat(text); if (inp.value.trim() === text) inp.value = ''; } catch (e2) { toast((e2 as Error).message, 'error'); }
    };
    app.querySelector<HTMLInputElement>('#tinput')?.addEventListener('keydown', (e) => e.stopPropagation());
    app.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((b) => (b.onclick = () => run(() => post('answer', { id: b.dataset.accept, accept: true }), 'Aufgenommen 🍻')));
    app.querySelectorAll<HTMLButtonElement>('[data-decline]').forEach((b) => (b.onclick = () => run(() => post('answer', { id: b.dataset.decline, accept: false }))));
    app.querySelectorAll<HTMLSelectElement>('[data-role]').forEach((s) => (s.onchange = () => {
      const t = v?.mine;
      const m = t?.members.find((x) => x.id === s.dataset.role);
      if (!t || !m) return;
      const role = s.value as TischRole;
      const R = TISCH_ROLES[role];
      const ok = role === 'wirt'
        ? confirm(`Das Wirt-Amt an ${m.name} übergeben? Du wirst dann 🎩 Ersatzwirt und kannst keine Ämter mehr vergeben.`)
        : role === 'gast' ? confirm(`${m.name} das Amt ${TISCH_ROLES[m.role].icon} ${TISCH_ROLES[m.role].name} abnehmen?`)
        : confirm(`${m.name} zum ${R.icon} ${R.name} machen?\n\n${R.text}`);
      if (!ok) { s.value = m.role; return; }
      run(() => post('rolle', { id: m.id, role }), role === 'wirt' ? `👑 ${m.name} ist jetzt Wirt` : `${R.icon} ${m.name}: ${R.name}`);
    }));
    app.querySelectorAll<HTMLButtonElement>('[data-kick]').forEach((b) => (b.onclick = () => {
      if (confirm(`${b.dataset.name} vom Stammtisch nehmen?`)) run(() => post('kick', { id: b.dataset.kick }));
    }));
    app.querySelector<HTMLButtonElement>('#leave')?.addEventListener('click', () => {
      const t = v?.mine;
      if (!t) return;
      const alone = t.members.length === 1;
      const msg = alone ? `Du bist allein am Stammtisch. Wenn du gehst, wird „${t.name}“ aufgelöst – mit Chat und Punkten. Wirklich gehen?`
        : t.owner === me() ? `„${t.name}“ verlassen? ${t.members.some((m) => m.role === 'ersatz') ? 'Der erste Ersatzwirt' : 'Ein anderes Mitglied'} wird Wirt.` : `„${t.name}“ verlassen? Zurück kommst du nur, wenn der Wirt dich wieder aufnimmt.`;
      if (confirm(msg)) run(() => post('leave'), 'Du hast den Stammtisch verlassen');
    });
    app.querySelector<HTMLButtonElement>('#dissolve')?.addEventListener('click', () => {
      const t = v?.mine;
      if (t && confirm(`„${t.name}“ auflösen? Alle ${t.members.length} verlieren ihren Platz, Chat und Punkte sind weg. Das lässt sich nicht rückgängig machen.`)) {
        run(() => post('dissolve'), 'Stammtisch aufgelöst');
      }
    });
  }

  const refresh = async () => { try { const next = await loadTische(); if (alive) set(next); } catch (e) { if (alive) toast((e as Error).message, 'error'); } };
  const unlisten = listen({
    tisch: (m) => {
      if (m.chat && v?.mine && !v.mine.chat.some((x) => x.id === m.chat!.id)) { v.mine.chat = [...v.mine.chat, m.chat].slice(-100); paintChat(); return; }
      refresh();
    },
    friends: refresh,
    // jemand kommt/geht: Punkt sofort tauschen, Zahl „x online“ kurz danach neu laden
    presence: (m) => { patchPresence(app, m); clearTimeout(presTimer); presTimer = window.setTimeout(refresh, 1500); },
  });
  let presTimer = 0;
  const stop = () => { alive = false; unlisten(); };
  draw();
  refresh();
  return stop;
}

// ---------------------------------------------------------------- Stammtisch-Chat in der Lobby
/** Letzte Nachrichten des eigenen Stammtischs mit Eingabe und „Alle einladen“. */
export class LobbyTischChat {
  readonly el = document.createElement('div');
  private t: TischDetail | null = null;
  private loaded = false;
  private unlisten: () => void;

  constructor(private join: (code: string, game?: TableGame) => void) {
    this.el.className = 'lobbytisch stack';
    this.unlisten = listen({
      tisch: (m) => {
        if (m.chat && this.t && !this.t.chat.some((x) => x.id === m.chat!.id)) { this.t.chat = [...this.t.chat, m.chat].slice(-100); this.paint(); }
        else this.load();
      },
      presence: (m) => {
        const x = this.t?.members.find((p) => p.id === m.id);
        if (x && x.online !== m.on) { x.online = m.on; this.paint(); }
      },
    });
    this.load();
  }

  private async load() {
    try { this.t = (await loadTische()).mine; } catch { this.t = null; }
    this.loaded = true;
    this.paint();
  }

  private paint() {
    const a = currentAccount();
    if (!this.loaded) { this.el.innerHTML = '<p class="muted" style="margin:0">Lade…</p>'; return; }
    const t = this.t;
    if (!t) {
      this.el.innerHTML = `<p class="muted" style="margin:0">${a?.tischPending ? `Deine Anfrage an ${a.tischPending.icon} ${esc(a.tischPending.name)} läuft noch.` : 'Du sitzt noch an keinem Stammtisch.'} In der Kneipe unter „🍻 Stammtische“ kannst du einen gründen oder beitreten.</p>`;
      return;
    }
    const input = this.el.querySelector<HTMLInputElement>('input');
    const typed = input?.value ?? '';
    const focused = !!input && document.activeElement === input;
    const last = t.chat.filter((m) => m.kind !== 'invite').slice(-4);
    this.el.innerHTML = `<div class="ltitle"><b>${t.icon} ${esc(t.name)}</b><small>${t.members.filter((m) => m.online).length} von ${t.members.length} online</small></div>
      <div class="clist tmini">${last.length ? last.map((m) => chatLine(m, a?.id)).join('') : '<div class="muted cempty">Noch still am Stammtisch.</div>'}</div>
      <form class="cform"><input class="text" maxlength="${TISCH_CHAT_MAX}" placeholder="An den Stammtisch…" autocomplete="off" enterkeyhint="send"><button class="btn small" type="submit">Senden</button></form>
      <button class="btn primary" type="button" data-invite-all>📣 Ganzen Stammtisch einladen</button>`;
    const list = this.el.querySelector<HTMLElement>('.tmini')!;
    list.scrollTop = list.scrollHeight;
    markSeen(t.id, t.chat.at(-1)?.id ?? 0);
    list.querySelectorAll<HTMLButtonElement>('[data-join]').forEach((b) => (b.onclick = () => this.join(b.dataset.join!, (b.dataset.game || undefined) as TableGame | undefined)));
    const inp = this.el.querySelector<HTMLInputElement>('input')!;
    inp.value = typed;
    if (focused) inp.focus({ preventScroll: true });
    inp.addEventListener('keydown', (e) => e.stopPropagation());
    this.el.querySelector<HTMLFormElement>('form')!.onsubmit = async (e) => {
      e.preventDefault();
      const text = inp.value.trim();
      if (!text) return;
      try { await sendTischChat(text); if (inp.value.trim() === text) inp.value = ''; } catch (e2) { toast((e2 as Error).message, 'error'); }
    };
    this.el.querySelector<HTMLButtonElement>('[data-invite-all]')!.onclick = async (e) => {
      const b = e.currentTarget as HTMLButtonElement;
      b.disabled = true;
      const r = await call('inviteTisch');
      if (r.ok) toast(r.sent ? `Einladung an den Stammtisch – liegt bei ${r.sent} im Einladungen-Ordner${r.reached ? `, ${r.reached} gerade online` : ''} 🍻` : 'Außer dir ist gerade keiner vom Stammtisch frei.', 'info');
      setTimeout(() => { if (b.isConnected) b.disabled = false; }, 30_000);
    };
  }

  /** In die neu gezeichnete Lobby einsetzen, ohne Eingabe und Fokus zu verlieren. */
  mount(slot: Element) {
    const input = this.el.querySelector<HTMLInputElement>('input');
    const focused = !!input && document.activeElement === input;
    slot.replaceWith(this.el);
    if (focused) input!.focus({ preventScroll: true });
  }

  destroy() {
    this.unlisten();
    this.el.remove();
  }
}

/** Hinweis für die Regeln: so sammelt ein Stammtisch Punkte. */
export const TISCH_POINTS_TEXT = `Jedes Online-Spiel eines Mitglieds bringt dem Stammtisch die Punkte, die das Mitglied erzielt hat, ein Sieg zusätzlich ${TISCH_WIN_BONUS}.`;
