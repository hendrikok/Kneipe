// Anmelden/Registrieren, Konto-Einstellungen (Name, Passwort, Profilbild) und Freundesliste.
import { NAME_MAX, NAME_MIN, PASS_MIN, TISCH_ROLES, checkName, type FriendInfo, type FriendsView } from '../shared/types';
import {
  acceptFriend, changePassword, currentAccount, loadFriends, login, logout, register, removeAvatar, removeFriend, rename, requestFriend, uploadAvatar,
} from './auth';
import { listen, type Presence } from './net';
import { WALL, avatarHtml, esc, keepScroll, ownDeko, segmented, tischChip, toast } from './ui';
import { disablePush, enablePush, pushState, resyncPush, setPushPrefs, type PushState } from './push';

const pwField = (id: string, label: string, auto: string) => `<div><label class="field" for="${id}">${label}</label>
  <div class="pwfield"><input id="${id}" class="text" type="password" maxlength="100" autocomplete="${auto}">
  <button class="eye" type="button" data-eye="${id}" aria-label="Passwort zeigen">👁️</button></div></div>`;

function wireEyes(root: HTMLElement) {
  root.querySelectorAll<HTMLButtonElement>('[data-eye]').forEach((b) => (b.onclick = () => {
    const el = root.querySelector<HTMLInputElement>(`#${b.dataset.eye}`)!;
    el.type = el.type === 'password' ? 'text' : 'password';
  }));
}

/** Busy-Zustand für einen Knopf während einer Anfrage. */
async function busy<T>(btn: HTMLButtonElement, fn: () => Promise<T>): Promise<T | undefined> {
  btn.disabled = true;
  try { return await fn(); } finally { btn.disabled = false; }
}

// ---------------------------------------------------------------- Anmelden / Registrieren
export function renderLogin(app: HTMLElement, done: () => void, back: () => void, why = '') {
  let mode: 'login' | 'register' = 'login';
  const draw = () => {
    app.innerHTML = `<div class="screen">${WALL}<div class="card stack">
      <h2>${mode === 'login' ? '🔑 Anmelden' : '🍺 Konto erstellen'}</h2>
      ${why ? `<p class="muted" style="margin:0">${esc(why)}</p>` : ''}
      <div class="tabs"><button class="btn small ${mode === 'login' ? 'primary' : 'ghost'}" data-mode="login" type="button">Anmelden</button>
        <button class="btn small ${mode === 'register' ? 'primary' : 'ghost'}" data-mode="register" type="button">Neues Konto</button></div>
      <form class="stack" id="authform" autocomplete="on">
        <div><label class="field" for="aname">Name</label>
          <input id="aname" class="text" maxlength="${NAME_MAX}" autocomplete="username" autocapitalize="off" spellcheck="false" placeholder="z. B. Schnippkönig"></div>
        ${pwField('apass', 'Passwort', mode === 'login' ? 'current-password' : 'new-password')}
        ${mode === 'register' ? pwField('apass2', 'Passwort wiederholen', 'new-password') : ''}
        ${mode === 'register' ? `<p class="muted small-note" style="margin:0">Name: ${NAME_MIN}–${NAME_MAX} Zeichen (Buchstaben, Ziffern, Leerzeichen, . _ -). Passwort: mindestens ${PASS_MIN} Zeichen. Name und Passwort kannst du später in den Einstellungen ändern.</p>` : ''}
        <button class="btn primary" type="submit">${mode === 'login' ? 'Anmelden' : 'Konto erstellen'}</button>
        <div class="err"></div>
      </form>
      <p class="muted small-note" style="margin:0">Dein Konto bleibt gespeichert – mit Statistik, Titeln, Designs und Freunden. Es gibt keine Passwort-Wiederherstellung per E-Mail: merk dir dein Passwort gut.</p>
      <button class="btn ghost" id="back" type="button">← Zurück</button></div></div>`;
    wireEyes(app);
    app.querySelectorAll<HTMLButtonElement>('[data-mode]').forEach((b) => (b.onclick = () => { mode = b.dataset.mode as typeof mode; draw(); }));
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    const form = app.querySelector<HTMLFormElement>('#authform')!;
    const err = form.querySelector('.err')!;
    const nameEl = form.querySelector<HTMLInputElement>('#aname')!;
    nameEl.focus();
    form.onsubmit = async (e) => {
      e.preventDefault();
      const name = nameEl.value.trim().replace(/\s+/g, ' ');
      const pw = form.querySelector<HTMLInputElement>('#apass')!.value;
      err.textContent = '';
      if (mode === 'register') {
        const bad = checkName(name);
        if (bad) { err.textContent = bad; return; }
        if (pw.length < PASS_MIN) { err.textContent = `Das Passwort braucht mindestens ${PASS_MIN} Zeichen.`; return; }
        if (pw !== form.querySelector<HTMLInputElement>('#apass2')!.value) { err.textContent = 'Die Passwörter sind nicht gleich.'; return; }
      }
      try {
        await busy(form.querySelector('button[type=submit]')!, () => (mode === 'login' ? login(name, pw) : register(name, pw)));
        toast(mode === 'login' ? `Willkommen zurück, ${name}! 🍻` : `Konto erstellt – Prost, ${name}! 🍻`, 'info');
        done();
      } catch (e2) {
        err.textContent = (e2 as Error).message;
      }
    };
  };
  draw();
}

// ---------------------------------------------------------------- Konto-Einstellungen
export function renderAccount(app: HTMLElement, back: () => void, loggedOut: () => void) {
  const draw = () => {
    const a = currentAccount();
    if (!a) return loggedOut();
    keepScroll(app, 'account');
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack">
        <h2>⚙️ Konto</h2>
        <div class="avarow">${avatarHtml(a.name, a.avatar, 'big', ownDeko(a))}
          <div class="stack" style="gap:6px;flex:1;min-width:160px"><b style="font-size:20px">${esc(a.name)}</b>
            ${a.tisch ? `<span>🍻 Stammtisch: ${tischChip(a.tisch)}${a.tisch.role && a.tisch.role !== 'gast' ? ` <span class="tag">${TISCH_ROLES[a.tisch.role].icon} ${TISCH_ROLES[a.tisch.role].name}</span>` : ''}</span>` : '<small class="muted">An keinem Stammtisch</small>'}
            <label class="btn small" for="avafile" style="text-align:center">📷 Profilbild wählen</label>
            <input id="avafile" type="file" accept="image/*" hidden>
            ${a.avatar ? '<button class="btn small ghost" id="avadel" type="button">Bild entfernen</button>' : ''}</div></div>
      </div>
      <form class="card stack" id="nameform">
        <h3>✏️ Name ändern</h3>
        <p class="muted small-note" style="margin:0">Mit dem neuen Namen meldest du dich ab jetzt an.</p>
        <input id="newname" class="text" maxlength="${NAME_MAX}" value="${esc(a.name)}" autocomplete="username" spellcheck="false">
        <button class="btn" type="submit">Name speichern</button><div class="err"></div>
      </form>
      <form class="card stack" id="pwform">
        <h3>🔒 Passwort ändern</h3>
        <input type="text" autocomplete="username" value="${esc(a.name)}" hidden>
        ${pwField('pwcur', 'Aktuelles Passwort', 'current-password')}
        ${pwField('pwnew', 'Neues Passwort', 'new-password')}
        ${pwField('pwnew2', 'Neues Passwort wiederholen', 'new-password')}
        <p class="muted small-note" style="margin:0">Zur Sicherheit nur mit deinem aktuellen Passwort. Andere Geräte werden danach abgemeldet.</p>
        <button class="btn" type="submit">Passwort ändern</button><div class="err"></div>
      </form>
      <div class="card stack" id="pushcard"><h3>🔔 Mitteilungen aufs Handy</h3><div class="stack" id="pushbody"><p class="muted small-note" style="margin:0">Lade …</p></div></div>
      <div class="card stack">
        <button class="btn ghost" id="logout" type="button">🚪 Abmelden</button>
        <button class="btn ghost" id="back" type="button">← Zurück</button>
      </div></div>`;
    wireEyes(app);
    void paintPush(app.querySelector<HTMLElement>('#pushbody')!);
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelector<HTMLButtonElement>('#logout')!.onclick = async () => {
      if (!confirm('Abmelden? Dein Konto bleibt gespeichert.')) return;
      await disablePush().catch(() => {}); // Mitteilungen gehören zum Konto – nach dem Abmelden nicht mehr aufs Gerät
      await logout();
      loggedOut();
    };
    app.querySelector<HTMLInputElement>('#avafile')!.onchange = async (e) => {
      const f = (e.target as HTMLInputElement).files?.[0];
      if (!f) return;
      try { await uploadAvatar(f); toast('Profilbild gespeichert 📷', 'info'); draw(); } catch (e2) { toast((e2 as Error).message, 'error'); }
    };
    app.querySelector('#avadel')?.addEventListener('click', async () => {
      try { await removeAvatar(); draw(); } catch (e2) { toast((e2 as Error).message, 'error'); }
    });
    const nf = app.querySelector<HTMLFormElement>('#nameform')!;
    nf.onsubmit = async (e) => {
      e.preventDefault();
      const err = nf.querySelector('.err')!;
      const name = nf.querySelector<HTMLInputElement>('#newname')!.value.trim().replace(/\s+/g, ' ');
      const bad = checkName(name);
      if (bad) { err.textContent = bad; return; }
      try { await busy(nf.querySelector('button')!, () => rename(name)); toast('Name geändert', 'info'); draw(); } catch (e2) { err.textContent = (e2 as Error).message; }
    };
    const pf = app.querySelector<HTMLFormElement>('#pwform')!;
    pf.onsubmit = async (e) => {
      e.preventDefault();
      const err = pf.querySelector('.err')!;
      const v = (id: string) => pf.querySelector<HTMLInputElement>(`#${id}`)!.value;
      if (!v('pwcur')) { err.textContent = 'Bitte gib dein aktuelles Passwort ein.'; return; }
      if (v('pwnew').length < PASS_MIN) { err.textContent = `Das neue Passwort braucht mindestens ${PASS_MIN} Zeichen.`; return; }
      if (v('pwnew') !== v('pwnew2')) { err.textContent = 'Die neuen Passwörter sind nicht gleich.'; return; }
      try {
        await busy(pf.querySelector('button[type=submit]')!, () => changePassword(v('pwcur'), v('pwnew')));
        await resyncPush(); // der Server meldet beim Passwortwechsel alle Geräte ab – dieses wieder an
        toast('Passwort geändert 🔒', 'info');
        draw();
      } catch (e2) { err.textContent = (e2 as Error).message; }
    };
  };
  draw();
}

// ---------------------------------------------------------------- Mitteilungen aufs Handy
const PUSH_TEXT: Record<Exclude<PushState['kind'], 'on' | 'off'>, string> = {
  insecure: 'Geht nur, wenn die Kneipe über <b>https://</b> läuft (das stellt der Betreiber am Server ein).',
  ios: 'Auf dem iPhone: erst unten auf <b>Teilen → „Zum Home-Bildschirm“</b>, dann die Kneipe von dort öffnen und hier einschalten.',
  unsupported: 'Dieser Browser kann leider keine Mitteilungen.',
  denied: 'Mitteilungen sind für die Kneipe blockiert. Erlaube sie in den Website-Einstellungen des Browsers (Schloss neben der Adresse) und lade die Seite neu.',
};
async function paintPush(el: HTMLElement) {
  let st: PushState;
  try { st = await pushState(); } catch { st = { kind: 'off', prefs: { dm: true, tisch: true, invite: true } }; }
  if (!el.isConnected) return;
  const onoff = (name: string, on: boolean) => segmented(name, [{ value: 'an', label: 'An' }, { value: 'aus', label: 'Aus' }], on ? 'an' : 'aus');
  el.innerHTML = st.kind === 'on'
    ? `<p class="small-note" style="margin:0">✅ An auf diesem Gerät. Du bekommst eine Mitteilung, wenn du die Kneipe gerade nicht offen hast.</p>
      <div class="setting"><div><b>✉️ Private Nachrichten</b></div>${onoff('pdm', st.prefs.dm)}</div>
      <div class="setting"><div><b>🍻 Stammtisch-Chat</b></div>${onoff('ptisch', st.prefs.tisch)}</div>
      <div class="setting"><div><b>📨 Einladungen zum Spielen</b></div>${onoff('pinv', st.prefs.invite ?? true)}</div>
      <button class="btn ghost" id="pushoff" type="button">🔕 Auf diesem Gerät ausschalten</button>`
    : st.kind === 'off'
    ? `<p class="muted small-note" style="margin:0">Bekomm eine Mitteilung bei neuen privaten Nachrichten, im Stammtisch-Chat und bei Einladungen zum Spielen – auch wenn die Kneipe zu ist.</p>
      <button class="btn" id="pushon" type="button">🔔 Einschalten</button>`
    : `<p class="muted small-note" style="margin:0">${PUSH_TEXT[st.kind]}</p>`;
  el.querySelector<HTMLButtonElement>('#pushon')?.addEventListener('click', async (e) => {
    try { const r = await busy(e.currentTarget as HTMLButtonElement, enablePush); if (r?.kind === 'on') toast('Mitteilungen sind an 🔔', 'info'); } catch (x) { toast((x as Error).message || 'Hat nicht geklappt.', 'error'); }
    void paintPush(el);
  });
  el.querySelector<HTMLButtonElement>('#pushoff')?.addEventListener('click', async () => { await disablePush(); void paintPush(el); });
  el.querySelectorAll<HTMLButtonElement>('[data-seg="pdm"], [data-seg="ptisch"], [data-seg="pinv"]').forEach((b) => (b.onclick = async () => {
    const on = b.dataset.val === 'an';
    try { await setPushPrefs(b.dataset.seg === 'pdm' ? { dm: on } : b.dataset.seg === 'pinv' ? { invite: on } : { tisch: on }); } catch (x) { toast((x as Error).message, 'error'); }
    void paintPush(el);
  }));
}

// ---------------------------------------------------------------- Freunde
/** „vor 5 Min.“, „gestern“ … */
export function agoText(t: number) {
  const m = Math.floor((Date.now() - t) / 60_000);
  if (m < 2) return 'gerade eben';
  if (m < 60) return `vor ${m} Min.`;
  const h = Math.floor(m / 60);
  if (h < 24) return `vor ${h} Std.`;
  const d = Math.floor(h / 24);
  return d === 1 ? 'gestern' : d < 60 ? `vor ${d} Tagen` : 'lange nicht da';
}
const statusText = (on: boolean, seen?: number, wo?: string) => (on ? (wo ? `online · ${wo}` : 'online') : `offline${seen ? ` · ${agoText(seen)}` : ''}`);
export function friendRow(f: FriendInfo, buttons: string) {
  return `<li data-pid="${esc(f.id)}"><span class="dot ${f.online ? 'on' : ''}" aria-hidden="true"></span>${avatarHtml(f.name, f.avatar, '', !!f.deko)}
    <span class="fn"><b>${esc(f.name)}${tischChip(f.tisch)}</b>${f.title ? `<small>${esc(f.title)}</small>` : ''}<small class="ostat ${f.online ? 'on' : ''}">${statusText(f.online, f.seen, f.wo)}</small></span>${buttons}</li>`;
}
/** Punkt und Text „online/offline“ in einer Liste live austauschen (ohne neu zu laden). */
export function patchPresence(root: ParentNode, m: Presence) {
  root.querySelectorAll(`[data-pid="${CSS.escape(m.id)}"]`).forEach((li) => {
    li.querySelector('.dot')?.classList.toggle('on', m.on);
    const s = li.querySelector('.ostat');
    if (s) { s.classList.toggle('on', m.on); s.textContent = statusText(m.on, m.seen, m.wo); }
  });
}

export function renderFriends(app: HTMLElement, back: () => void, dm?: (id: string) => void) {
  let v: FriendsView | null = null;
  let alive = true;
  const draw = () => {
    if (!alive) return;
    keepScroll(app, 'friends');
    app.innerHTML = `<div class="screen">${WALL}<div class="card stack">
      <h2>👥 Freunde</h2>
      <form class="row" id="addform"><input id="fname" class="text" maxlength="${NAME_MAX}" placeholder="Name eines Spielers" autocomplete="off" spellcheck="false">
        <button class="btn" type="submit" style="flex:.6">➕ Anfragen</button></form>
      ${!v ? '<p class="muted">Lade…</p>' : `
      ${v.incoming.length ? `<h3>📨 Anfragen an dich</h3><ul class="flist">${v.incoming.map((f) => friendRow(f, `<button class="btn small primary" data-accept="${f.id}" type="button">Annehmen</button><button class="btn small ghost" data-remove="${f.id}" type="button" aria-label="Ablehnen">✕</button>`)).join('')}</ul>` : ''}
      <h3>🍻 Deine Freunde</h3>
      ${v.friends.length ? `<ul class="flist">${v.friends.map((f) => friendRow(f, `${dm ? `<button class="btn small" data-dm="${f.id}" type="button" title="Nachricht schreiben" aria-label="${esc(f.name)} schreiben">✉️</button>` : ''}<button class="btn small ghost" data-remove="${f.id}" data-name="${esc(f.name)}" type="button" aria-label="Entfernen">✕</button>`)).join('')}</ul>`
        : '<p class="muted" style="margin:0">Noch keine Freunde. Frag jemanden per Namen an – sobald er annimmt, könnt ihr euch direkt an den Tisch einladen.</p>'}
      ${v.outgoing.length ? `<h3>⏳ Wartet auf Antwort</h3><ul class="flist">${v.outgoing.map((f) => friendRow(f, `<button class="btn small ghost" data-remove="${f.id}" type="button">Zurückziehen</button>`)).join('')}</ul>` : ''}`}
      <button class="btn ghost" id="back" type="button">← Zurück</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { alive = false; unlisten(); back(); };
    const af = app.querySelector<HTMLFormElement>('#addform')!;
    af.onsubmit = async (e) => {
      e.preventDefault();
      const name = af.querySelector<HTMLInputElement>('#fname')!.value.trim();
      if (!name) return;
      try { v = await requestFriend(name); toast(v.friends.some((f) => f.name.toLowerCase() === name.toLowerCase()) ? `Ihr seid jetzt Freunde! 🍻` : `Anfrage an ${name} geschickt`, 'info'); draw(); }
      catch (e2) { toast((e2 as Error).message, 'error'); }
    };
    app.querySelectorAll<HTMLButtonElement>('[data-dm]').forEach((b) => (b.onclick = () => { alive = false; unlisten(); dm?.(b.dataset.dm!); }));
    app.querySelectorAll<HTMLButtonElement>('[data-accept]').forEach((b) => (b.onclick = async () => {
      try { v = await acceptFriend(b.dataset.accept!); draw(); } catch (e2) { toast((e2 as Error).message, 'error'); }
    }));
    app.querySelectorAll<HTMLButtonElement>('[data-remove]').forEach((b) => (b.onclick = async () => {
      if (b.dataset.name && !confirm(`${b.dataset.name} aus deinen Freunden entfernen?`)) return;
      try { v = await removeFriend(b.dataset.remove!); draw(); } catch (e2) { toast((e2 as Error).message, 'error'); }
    }));
  };
  const refresh = async () => { try { v = await loadFriends(); draw(); } catch (e) { toast((e as Error).message, 'error'); } };
  const unlisten = listen({ friends: refresh, presence: (m) => patchPresence(app, m) });
  draw();
  refresh();
  // Ob ein Spiel gerade losgeht oder vorbei ist, merkt die Liste so (nur Text austauschen, Eingaben bleiben)
  const poll = setInterval(async () => {
    if (!alive || document.hidden) return;
    try { const n = await loadFriends(); v = n; for (const f of n.friends) patchPresence(app, { id: f.id, on: f.online, seen: f.seen, wo: f.wo }); } catch { /* nächstes Mal */ }
  }, 15_000);
  return () => { alive = false; clearInterval(poll); unlisten(); };
}
