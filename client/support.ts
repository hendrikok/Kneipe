// Support: Jeder mit Konto kann Hilfe-Anfragen und Vorschläge schicken.
// Nur das Betreiber-Konto sieht das Postfach (der Server prüft das – hier wird es nur passend angezeigt).
import { SUPPORT_MAX, SUPPORT_MIN, type SupportKind, type SupportMsg } from '../shared/types';
import { api, currentAccount, patchAccount } from './auth';
import { listen } from './net';
import { WALL, avatarHtml, esc, keepScroll, toast } from './ui';

const KIND: Record<SupportKind, { icon: string; name: string; intro: string; hint: string }> = {
  hilfe: {
    icon: '🆘', name: 'Hilfe',
    intro: 'Problem oder Frage? Beschreib kurz, was passiert ist – am besten mit Gerät (Handy/PC) und wo im Spiel.',
    hint: 'z. B. „Im Solo-Spiel bleibt nach dem Omern alles hängen, iPhone, Safari“',
  },
  vorschlag: {
    icon: '💡', name: 'Vorschlag',
    intro: 'Idee fürs Spiel, ein neues Minispiel, eine Regel oder ein Design? Her damit!',
    hint: 'z. B. „Ein Minispiel, bei dem man den Kronkorken mit dem Feuerzeug aufmacht“',
  },
};

const when = (t: number) => new Date(t).toLocaleString('de-DE', { day: '2-digit', month: '2-digit', year: '2-digit', hour: '2-digit', minute: '2-digit' });
export const loadUnread = () => api<{ unread: number }>('/api/support/unread').then((r) => r.unread);

/** Seite „Hilfe & Vorschläge“ – für den Betreiber das Postfach. Gibt eine Aufräum-Funktion zurück. */
export function renderSupport(app: HTMLElement, back: () => void): () => void {
  return currentAccount()?.admin ? renderInbox(app, back) : renderWrite(app, back);
}

// ---------------------------------------------------------------- Schreiben (alle)
function renderWrite(app: HTMLElement, back: () => void) {
  let kind: SupportKind = 'hilfe';
  const drafts: Record<SupportKind, string> = { hilfe: '', vorschlag: '' };
  let busy = false;
  const draw = () => {
    const k = KIND[kind];
    keepScroll(app, 'support');
    app.innerHTML = `<div class="screen">${WALL}<div class="card stack support">
      <h2>💬 Hilfe & Vorschläge</h2>
      <div class="tabs">${(Object.keys(KIND) as SupportKind[]).map((x) =>
        `<button class="btn small ${x === kind ? 'primary' : 'ghost'}" data-kind="${x}" type="button">${KIND[x].icon} ${KIND[x].name}</button>`).join('')}</div>
      <p class="muted" style="margin-bottom:0">${esc(k.intro)}</p>
      <textarea id="stext" class="text" rows="6" maxlength="${SUPPORT_MAX}" placeholder="${esc(k.hint)}">${esc(drafts[kind])}</textarea>
      <div class="scount muted"><span id="scnt">${drafts[kind].length}</span> / ${SUPPORT_MAX}</div>
      <button class="btn primary" id="ssend" type="button">${k.icon} ${k.name === 'Hilfe' ? 'Hilfe anfragen' : 'Vorschlag schicken'}</button>
      <p class="footnote" style="margin-bottom:0">🔒 Deine Nachricht geht direkt an den Betreiber – nur er kann sie lesen, sonst niemand. Seine Antwort erscheint unten bei deinen Nachrichten – du bekommst einen Hinweis.</p>
      <button class="btn ghost" id="back" type="button">← Zurück</button></div>
      ${mine.length ? `<div class="card stack support"><h3>📬 Deine Nachrichten</h3><ul class="slist">${mine.map((m) => `<li class="${m.fresh ? 'unread' : ''}">
        <div class="shead"><span class="tag ${m.kind}">${KIND[m.kind].icon} ${KIND[m.kind].name}</span><small>${when(m.at)}</small>${m.fresh ? '<span class="tag snew">Neue Antwort</span>' : ''}</div>
        <div class="stxt">${esc(m.text)}</div>
        ${m.reply ? `<div class="sreply"><b>🍺 Antwort vom Wirt</b> <small>${when(m.reply.at)}</small><div class="stxt">${esc(m.reply.text)}</div></div>` : '<small class="muted">Noch keine Antwort.</small>'}</li>`).join('')}</ul></div>` : ''}</div>`;
    const ta = app.querySelector<HTMLTextAreaElement>('#stext')!;
    const cnt = app.querySelector<HTMLElement>('#scnt')!;
    const send = app.querySelector<HTMLButtonElement>('#ssend')!;
    const sync = () => { drafts[kind] = ta.value; cnt.textContent = String(ta.value.length); send.disabled = busy || ta.value.trim().length < SUPPORT_MIN; };
    ta.oninput = sync;
    sync();
    app.querySelectorAll<HTMLButtonElement>('[data-kind]').forEach((b) => (b.onclick = () => { kind = b.dataset.kind as SupportKind; draw(); }));
    send.onclick = async () => {
      busy = true; sync();
      try {
        await api('/api/support', { kind, text: ta.value });
        drafts[kind] = '';
        toast(kind === 'hilfe' ? 'Danke! Deine Anfrage ist angekommen. 🍻' : 'Danke für den Vorschlag! 🍻', 'info');
        await loadMine();
      } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    };
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { alive = false; unlisten(); back(); };
  };
  let mine: SupportMsg[] = [];
  let alive = true;
  const loadMine = async () => {
    try { mine = (await api<{ msgs: SupportMsg[] }>('/api/support/mine')).msgs; patchAccount({ supportNew: 0 }); } catch { /* egal */ }
  };
  // Neue Antwort, während die Seite offen ist: Liste neu laden (Entwurf bleibt erhalten)
  const unlisten = listen({ supportReply: () => { void loadMine().then(() => { if (alive) draw(); }); } });
  draw();
  void loadMine().then(() => { if (alive) draw(); });
  return () => { alive = false; unlisten(); };
}

// ---------------------------------------------------------------- Postfach (nur Betreiber)
function renderInbox(app: HTMLElement, back: () => void) {
  let box: { msgs: SupportMsg[]; unread: number } | null = null;
  let filter: 'alle' | SupportKind = 'alle';
  /** Bei welcher Nachricht gerade das Antwortfeld offen ist (Entwürfe überleben Neuzeichnen). */
  let replying: number | null = null;
  const drafts = new Map<number, string>();
  let alive = true;
  const count = (k: SupportKind) => box?.msgs.filter((m) => m.kind === k && !m.read).length ?? 0;
  const draw = () => {
    if (!alive) return;
    const list = box?.msgs.filter((m) => filter === 'alle' || m.kind === filter) ?? [];
    const tab = (f: typeof filter, label: string, n: number) =>
      `<button class="btn small ${f === filter ? 'primary' : 'ghost'}" data-f="${f}" type="button">${label}${n ? ` <span class="cbadge">${n}</span>` : ''}</button>`;
    keepScroll(app, 'inbox');
    app.innerHTML = `<div class="screen">${WALL}<div class="card stack support">
      <h2>📥 Postfach <span class="tag">nur du</span></h2>
      <div class="tabs">${tab('alle', 'Alle', box?.unread ?? 0)}${tab('hilfe', '🆘 Hilfe', count('hilfe'))}${tab('vorschlag', '💡 Vorschläge', count('vorschlag'))}</div>
      ${!box ? '<p class="muted">Lade…</p>' : !list.length ? '<p class="muted" style="margin-bottom:0">Noch keine Nachrichten. Sobald jemand unter „💬 Hilfe & Vorschläge“ schreibt, landet es hier.</p>'
        : `<ul class="slist">${list.map((m) => `<li class="${m.read ? '' : 'unread'}">
          <div class="shead">${avatarHtml(m.from.name, m.from.avatar, 'small')}<b>${esc(m.from.name)}</b>
            <span class="tag ${m.kind}">${KIND[m.kind].icon} ${KIND[m.kind].name}</span><small>${when(m.at)}</small></div>
          <div class="stxt">${esc(m.text)}</div>
          ${m.reply ? `<div class="sreply"><b>🍺 Deine Antwort</b> <small>${when(m.reply.at)}</small><div class="stxt">${esc(m.reply.text)}</div></div>` : ''}
          ${replying === m.id ? `<textarea class="text" id="rtext" rows="4" maxlength="${SUPPORT_MAX}" placeholder="Antwort an ${esc(m.from.name)}…">${esc(drafts.get(m.id) ?? m.reply?.text ?? '')}</textarea>
            <div class="row"><button class="btn small primary" data-send="${m.id}" type="button">📤 Antwort schicken</button><button class="btn small ghost" data-cancel type="button">Abbrechen</button></div>` : ''}
          <div class="row sbtns">${replying === m.id ? '' : `<button class="btn small" data-reply="${m.id}" type="button">💬 ${m.reply ? 'Antwort ändern' : 'Antworten'}</button>`}<button class="btn small ghost" data-read="${m.id}" data-to="${m.read ? '0' : '1'}" type="button">${m.read ? '↩︎ Ungelesen' : '✓ Gelesen'}</button>
            <button class="btn small ghost" data-del="${m.id}" type="button">🗑️ Löschen</button></div></li>`).join('')}</ul>`}
      ${box?.unread ? '<button class="btn ghost" id="allread" type="button">✓ Alle als gelesen markieren</button>' : ''}
      <button class="btn ghost" id="back" type="button">← Zurück</button></div></div>`;
    const rt = app.querySelector<HTMLTextAreaElement>('#rtext');
    if (rt) { rt.oninput = () => drafts.set(replying!, rt.value); rt.focus(); }
    app.querySelectorAll<HTMLButtonElement>('[data-reply]').forEach((b) => (b.onclick = () => { replying = Number(b.dataset.reply); draw(); }));
    app.querySelector<HTMLButtonElement>('[data-cancel]')?.addEventListener('click', () => { replying = null; draw(); });
    app.querySelectorAll<HTMLButtonElement>('[data-send]').forEach((b) => (b.onclick = async () => {
      const id = Number(b.dataset.send);
      const text = (app.querySelector<HTMLTextAreaElement>('#rtext')?.value ?? '').trim();
      if (!text) return toast('Schreib eine Antwort.', 'error');
      b.disabled = true;
      try { box = await api('/api/support/reply', { id, text }); replying = null; drafts.delete(id); toast('Antwort verschickt 📤', 'info'); draw(); }
      catch (e) { b.disabled = false; toast((e as Error).message, 'error'); }
    }));
    app.querySelectorAll<HTMLButtonElement>('[data-f]').forEach((b) => (b.onclick = () => { filter = b.dataset.f as typeof filter; draw(); }));
    app.querySelectorAll<HTMLButtonElement>('[data-read]').forEach((b) => (b.onclick = () => act('/api/support/read', { id: Number(b.dataset.read), read: b.dataset.to === '1' })));
    app.querySelectorAll<HTMLButtonElement>('[data-del]').forEach((b) => (b.onclick = () => { if (confirm('Diese Nachricht löschen?')) act('/api/support/delete', { id: Number(b.dataset.del) }); }));
    const all = app.querySelector<HTMLButtonElement>('#allread');
    if (all) all.onclick = () => act('/api/support/read', { id: 'alle' });
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { alive = false; unlisten(); back(); };
  };
  const act = async (url: string, body: object) => {
    try { box = await api(url, body); draw(); } catch (e) { toast((e as Error).message, 'error'); }
  };
  const refresh = async () => { try { box = await api('/api/support'); draw(); } catch (e) { toast((e as Error).message, 'error'); } };
  const unlisten = listen({ support: refresh });
  draw();
  refresh();
  return () => { alive = false; unlisten(); };
}
