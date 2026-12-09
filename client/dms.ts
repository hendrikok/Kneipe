// Private Nachrichten: Postfach (alle Gespräche) und ein Gespräch mit einer Person.
import { DM_MAX_LEN, type DmMsg, type DmView } from '../shared/events';
import { NAME_MAX } from '../shared/types';
import { api, currentAccount, loadFriends, patchAccount } from './auth';
import { listen } from './net';
import { WALL, avatarHtml, esc, toast } from './ui';

interface Thread { with: string; name: string; avatar: string | null; msgs: DmMsg[]; blocked: boolean; seen: number }

const hhmm = (ms: number) => {
  const d = new Date(ms), now = new Date();
  const t = d.toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return d.toDateString() === now.toDateString() ? t : `${d.toLocaleDateString('de-DE', { day: '2-digit', month: '2-digit' })} ${t}`;
};

/** Ungelesene Nachrichten neu zählen (Zahl am ✉️-Knopf). */
export async function refreshDmBadge() {
  try { const v = await api<DmView>('/api/dm'); patchAccount({ dmUnread: v.unread }); return v.unread; } catch { return 0; }
}

export function renderDms(app: HTMLElement, back: () => void, openWith?: string): () => void {
  let alive = true;
  let inbox: DmView | null = null;
  let th: Thread | null = null;
  let draft = '';
  let sending = false;
  let names: string[] = [];

  const loadInbox = async () => {
    try { inbox = await api<DmView>('/api/dm'); patchAccount({ dmUnread: inbox.unread }); } catch (e) { toast((e as Error).message, 'error'); }
    if (!th) draw();
  };
  const open = async (who: string) => {
    try {
      th = await api<Thread>(`/api/dm/${encodeURIComponent(who)}`);
      draft = '';
      draw();
      void refreshDmBadge();
    } catch (e) { toast((e as Error).message, 'error'); }
  };

  const drawInbox = () => {
    const v = inbox;
    return `<div class="card stack"><h2 style="margin:0">✉️ Nachrichten</h2>
      <form class="dmnew" id="newdm"><input id="dmto" class="text" list="dmnames" maxlength="${NAME_MAX}" placeholder="An … (Name)" aria-label="An wen? Name eines Spielers" autocomplete="off" spellcheck="false" required>
        <datalist id="dmnames">${names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
        <button class="btn primary" type="submit">✏️ Schreiben</button></form>
      ${!v ? '<p class="muted">Lade…</p>' : v.threads.length ? `<ul class="dmlist">${v.threads.map((t) => `<li><button class="dmrow ${t.unread && !t.blocked ? 'new' : ''}" type="button" data-open="${t.with}">
          ${avatarHtml(t.name, t.avatar, 'small')}<span class="dmmeta"><b>${esc(t.name)}${t.blocked ? ' <span class="tag">blockiert</span>' : ''}</b>
          <small>${t.last ? `${t.last.from === t.with ? '' : 'Du: '}${esc(t.last.text.slice(0, 70))}` : ''}</small></span>
          <span class="dmside">${t.last ? `<small>${hhmm(t.last.at)}</small>` : ''}${t.unread && !t.blocked ? `<span class="nbadge">${t.unread > 9 ? '9+' : t.unread}</span>` : ''}</span></button></li>`).join('')}</ul>`
        : '<p class="muted">Noch keine Nachrichten. Schreib jemandem – oben den Namen eingeben, oder bei deinen Freunden auf ✉️ tippen.</p>'}
      <button class="btn ghost" id="back" type="button">← Zurück</button></div>`;
  };

  const drawThread = (t: Thread) => {
    const me = currentAccount()?.id;
    const lastMine = [...t.msgs].reverse().find((m) => m.from === me);
    return `<div class="card stack dmthread">
      <div class="dmhead"><button class="btn small ghost" id="toinbox" type="button" aria-label="Zum Postfach">←</button>${avatarHtml(t.name, t.avatar, 'small')}<b>${esc(t.name)}</b>
        <button class="btn small ghost" id="block" type="button" title="${t.blocked ? 'Freigeben' : 'Blockieren'}" aria-label="${t.blocked ? 'Freigeben' : 'Blockieren'}">${t.blocked ? '🔓<span class="bl"> Freigeben</span>' : '🚫<span class="bl"> Blockieren</span>'}</button></div>
      <div class="dmmsgs" id="dmmsgs">${t.msgs.length ? t.msgs.map((m) => `<div class="dmmsg ${m.from === me ? 'mine' : ''}"><span>${esc(m.text).replace(/\n/g, '<br>')}</span><small>${hhmm(m.at)}${m === lastMine && t.seen >= m.id ? ' · gelesen' : ''}</small></div>`).join('')
        : `<p class="muted center" style="margin:auto">Schreib ${esc(t.name)} die erste Nachricht.</p>`}</div>
      ${t.blocked ? `<p class="muted center" style="margin:0">Du hast ${esc(t.name)} blockiert – ihr könnt euch nicht schreiben.</p>`
        : `<form class="dmform" id="dmform"><textarea id="dmtext" class="text" rows="2" maxlength="${DM_MAX_LEN}" placeholder="Nachricht…">${esc(draft)}</textarea><button class="btn primary" type="submit" aria-label="Senden">➤</button></form>`}
      </div>`;
  };

  const draw = () => {
    if (!alive) return;
    app.innerHTML = `<div class="screen">${WALL}${th ? drawThread(th) : drawInbox()}</div>`;
    app.querySelector<HTMLButtonElement>('#back')?.addEventListener('click', () => { stop(); back(); });
    app.querySelector<HTMLButtonElement>('#toinbox')?.addEventListener('click', () => { th = null; draw(); void loadInbox(); });
    app.querySelectorAll<HTMLButtonElement>('[data-open]').forEach((b) => (b.onclick = () => open(b.dataset.open!)));
    const nf = app.querySelector<HTMLFormElement>('#newdm');
    if (nf) nf.onsubmit = (e) => { e.preventDefault(); const n = nf.querySelector<HTMLInputElement>('#dmto')!.value.trim(); if (n) void open(n); };
    const box = app.querySelector<HTMLElement>('#dmmsgs');
    if (box) box.scrollTop = box.scrollHeight;
    app.querySelector<HTMLButtonElement>('#block')?.addEventListener('click', async () => {
      if (!th) return;
      const on = !th.blocked;
      if (on && !confirm(`${th.name} blockieren? Ihr könnt euch dann keine Nachrichten mehr schicken.`)) return;
      try { await api('/api/dm/block', { with: th.with, on }); th.blocked = on; draw(); void refreshDmBadge(); } catch (e) { toast((e as Error).message, 'error'); }
    });
    const f = app.querySelector<HTMLFormElement>('#dmform');
    if (f) {
      const ta = f.querySelector<HTMLTextAreaElement>('#dmtext')!;
      // Feld wächst mit dem Text (bis ca. 6 Zeilen), statt Zeilen abzuschneiden
      const fit = () => { ta.style.height = 'auto'; ta.style.height = `${Math.min(ta.scrollHeight + 2, 168)}px`; };
      ta.oninput = () => { draft = ta.value; fit(); };
      fit();
      // Enter schickt ab, Shift+Enter macht eine neue Zeile
      ta.onkeydown = (e) => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); f.requestSubmit(); } };
      f.onsubmit = async (e) => {
        e.preventDefault();
        const text = ta.value.trim();
        if (!text || sending || !th) return;
        sending = true;
        try {
          const r = await api<{ with: string; msg: DmMsg }>('/api/dm/send', { to: th.with, text });
          if (th && !th.msgs.some((m) => m.id === r.msg.id)) th.msgs.push(r.msg);
          draft = '';
          draw();
          app.querySelector<HTMLTextAreaElement>('#dmtext')?.focus();
        } catch (err) { toast((err as Error).message, 'error'); }
        sending = false;
      };
    }
  };

  const off = listen({
    dm: (m) => {
      if (th && m.with === th.with) {
        if (!th.msgs.some((x) => x.id === m.msg.id)) { th.msgs.push(m.msg); const ta = app.querySelector<HTMLTextAreaElement>('#dmtext'); draft = ta?.value ?? draft; draw(); app.querySelector<HTMLTextAreaElement>('#dmtext')?.focus(); }
        if (m.msg.from === th.with) void api('/api/dm/read', { with: th.with }).catch(() => {});
      } else void loadInbox();
    },
    dmSeen: (m) => { if (th && m.by === th.with) { th.seen = m.upTo; const ta = app.querySelector<HTMLTextAreaElement>('#dmtext'); draft = ta?.value ?? draft; draw(); } },
  });
  const stop = () => { alive = false; off(); };
  draw();
  void loadInbox();
  loadFriends().then((f) => { names = f.friends.map((x) => x.name); if (!th) draw(); }).catch(() => {});
  if (openWith) void open(openWith);
  return stop;
}
