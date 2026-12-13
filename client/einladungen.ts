// Einladungen-Ordner: alle Einladungen an mich – von Freunden und an meinen ganzen Stammtisch.
// Sie warten hier auch, wenn man gerade nicht online war, und verschwinden, sobald der Tisch losgelegt hat oder zu ist.
import type { TableGame } from '../shared/korken';
import type { InviteView } from '../shared/types';
import { agoText } from './account';
import { api, patchAccount } from './auth';
import { listen } from './net';
import { WALL, avatarHtml, esc, toast } from './ui';

const GAME: Record<TableGame | 'leberschuss', string> = { leberschuss: '🍺 Leberschuss', maexchen: '🎲 Mäxchen', dart: '🎯 Dart', billard: '🎱 Billard', werbinich: '🤔 Wer bin ich?', kegeln: '🎳 Kegeln' };

/** Zahl neuer Einladungen am 📨-Knopf der Startseite (ohne neu zu zeichnen). */
export function paintInviteBadge(n: number) {
  document.querySelectorAll('.invbadge').forEach((el) => { el.textContent = n ? ` ${Math.min(99, n)}` : ''; });
}

export function renderInvites(app: HTMLElement, back: () => void, join: (code: string, game?: TableGame) => void): () => void {
  let alive = true;
  let list: InviteView[] | null = null;

  const load = async () => {
    try { list = (await api<{ list: InviteView[] }>('/api/invites')).list; patchAccount({ invUnread: 0 }); } catch (e) { toast((e as Error).message, 'error'); }
    if (alive) draw();
  };
  const post = async (path: string, body: object) => {
    try { list = (await api<{ list: InviteView[] }>(path, body)).list; } catch (e) { toast((e as Error).message, 'error'); }
    if (alive) draw();
  };

  const row = (x: InviteView) => `<li class="invrow">
      ${avatarHtml(x.from, x.avatar)}
      <span class="invtext"><b>${esc(x.from)}</b> ${x.via ? `lädt deinen Stammtisch <span class="nowrap">${esc(x.via)}</span>` : 'lädt dich'} zu <b>${GAME[x.game ?? 'leberschuss']}</b> ein
        <small>${x.game ? 'Tisch' : 'Raum'} ${esc(x.code)} · ${agoText(x.at)}</small></span>
      <span class="invbtns"><button class="btn small primary" data-join="${esc(x.id)}" type="button">Beitreten</button>
        <button class="btn small ghost" data-drop="${esc(x.id)}" type="button" aria-label="Einladung entfernen">✕</button></span></li>`;

  const draw = () => {
    if (!alive) return;
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><h2 style="margin:0">📨 Einladungen</h2>
        <p class="muted small-note" style="margin:0">Hier landen alle Einladungen – von Freunden und an deinen Stammtisch, auch wenn du gerade nicht da warst. Sobald das Spiel losgeht oder der Tisch zu ist, verschwinden sie von selbst.</p>
        ${!list ? '<p class="muted">Lade…</p>' : list.length ? `<ul class="invlist">${list.map(row).join('')}</ul>
          <button class="btn small ghost" id="clear" type="button">🗑️ Alle entfernen</button>` : '<p class="muted center">Gerade keine Einladungen. 🍺</p>'}
        <button class="btn ghost" id="back" type="button">← Zurück</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelector<HTMLButtonElement>('#clear')?.addEventListener('click', () => { if (confirm('Alle Einladungen entfernen?')) void post('/api/invites/clear', {}); });
    app.querySelectorAll<HTMLButtonElement>('[data-drop]').forEach((b) => (b.onclick = () => post('/api/invites/dismiss', { id: b.dataset.drop })));
    app.querySelectorAll<HTMLButtonElement>('[data-join]').forEach((b) => (b.onclick = () => {
      const x = list?.find((i) => i.id === b.dataset.join);
      if (x) join(x.code, x.game);
    }));
  };

  const off = listen({ invited: () => { void load(); } });
  draw();
  void load();
  return () => { alive = false; off(); };
}
