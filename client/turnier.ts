// Kneipen-Turnier: Ankündigung, Anmelden / Zuschauen, Turnierbaum, eigenes Spiel.
// Geplant wird es vom Betreiber (Betreiber-Seite); hier sieht jeder, was ansteht.
import { TURNIER_GAME_NAME, TURNIER_SPLIT_TEXT, type TurnierMatch, type TurnierView } from '../shared/events';
import type { TableGame } from '../shared/korken';
import { api } from './auth';
import { listen } from './net';
import { refreshTicker, when } from './ticker';
import { KK, WALL, avatarHtml, esc, toast } from './ui';

interface Opts { back: () => void; join: (code: string, game: TableGame) => void }

const roundName = (n: number, r: number) => {
  const left = n - r;
  return left === 1 ? 'Finale' : left === 2 ? 'Halbfinale' : left === 3 ? 'Viertelfinale' : `Runde ${r + 1}`;
};
const STATE: Record<TurnierView['state'], string> = { geplant: '📅 geplant', laeuft: '🔴 läuft', fertig: '🏁 vorbei', abgesagt: '✖ abgesagt' };

export function renderTurnier(app: HTMLElement, o: Opts): () => void {
  let alive = true;
  let list: TurnierView[] | null = null;
  let busy = false;

  const load = async () => {
    try { list = (await api<{ list: TurnierView[] }>('/api/turnier')).list; } catch (e) { toast((e as Error).message, 'error'); }
    draw();
  };

  const match = (t: TurnierView, m: TurnierMatch) => {
    const side = (p: TurnierMatch['a']) => {
      if (!p) return `<span class="tmp muted">${m.r === 0 ? 'Freilos' : '…'}</span>`;
      const won = m.winner === p.id, lost = !!m.winner && !won;
      return `<span class="tmp ${won ? 'won' : lost ? 'lost' : ''}">${won ? '🏆 ' : ''}${esc(p.name)}</span>`;
    };
    const live = m.code && (m.state === 'bereit' || m.state === 'laeuft');
    const tag = m.state === 'laeuft' ? '<span class="tml">● live</span>' : m.state === 'bereit' ? '<span class="tml wait">wartet auf Spieler</span>' : '';
    return `<div class="tm ${m.state}">${side(m.a)}${side(m.b)}${tag}${m.note && !(m.note === 'Freilos' && (!m.a || !m.b)) ? `<small class="muted">${esc(m.note)}</small>` : ''}
      ${live && t.myMatch?.code !== m.code ? `<button class="btn small ghost" type="button" data-watch="${esc(m.code!)}" data-game="${t.game}">👀 Zuschauen</button>` : ''}</div>`;
  };

  const bracket = (t: TurnierView) => !t.rounds.length ? '' : `<div class="bracket">${t.rounds.map((ms, r) => `
    <div class="bround"><h4>${roundName(t.rounds.length, r)}</h4>${ms.map((m) => match(t, m)).join('')}</div>`).join('')}</div>`;

  const card = (t: TurnierView) => {
    const full = t.players.length >= t.max;
    let actions = '';
    if (t.state === 'geplant') {
      actions = t.me === 'spieler'
        ? `<p class="ok" style="margin:0">✓ Du bist angemeldet.</p><button class="btn small ghost" type="button" data-act="leave" data-id="${t.id}">Abmelden${t.fee ? ' (Startgeld zurück)' : ''}</button>`
        : t.me === 'zuschauer'
          ? `<p class="muted" style="margin:0">👀 Du bist als Zuschauer eingetragen${full ? '' : ' – es ist wieder ein Platz frei!'}</p>
             <div class="row">${full ? '' : `<button class="btn primary" type="button" data-act="join" data-id="${t.id}">Doch mitspielen${t.fee ? ` (${t.fee} Korken)` : ''}</button>`}<button class="btn small ghost" type="button" data-act="leave" data-id="${t.id}">Austragen</button></div>`
          : full
            ? `<p class="muted" style="margin:0">Alle ${t.max} Plätze sind weg.</p><button class="btn primary" type="button" data-act="watch" data-id="${t.id}">👀 Zum Zuschauen eintragen</button>`
            : `<button class="btn primary big" type="button" data-act="join" data-id="${t.id}">✍️ Anmelden${t.fee ? ` · ${t.fee} Korken Startgeld` : ' · gratis'}</button>`;
    } else if (t.state === 'laeuft') {
      actions = t.myMatch
        ? `<div class="tmine"><b>▶ Dein Spiel gegen ${esc(t.myMatch.vs)}</b>${t.myMatch.deadline ? `<small>Sei bis ${new Date(t.myMatch.deadline).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })} Uhr da, sonst gewinnt ${esc(t.myMatch.vs)} kampflos.</small>` : '<small>Läuft gerade.</small>'}
           <button class="btn primary big" type="button" data-play="${esc(t.myMatch.code)}" data-game="${t.myMatch.game}">Jetzt spielen</button></div>`
        : t.me === null ? `<button class="btn small ghost" type="button" data-act="watch" data-id="${t.id}">👀 Als Zuschauer eintragen (Bescheid bei Start/Ende)</button>` : '';
    }
    const result = t.result.length ? `<ol class="tresult">${t.result.map((r) => `<li><b>${r.place === 1 ? '🥇' : r.place === 2 ? '🥈' : '🥉'} ${esc(r.name)}</b>${r.prize ? ` · ${KK} ${r.prize}` : ''}</li>`).join('')}</ol>` : '';
    const people = t.state === 'geplant' && t.players.length
      ? `<div class="tplayers">${t.players.map((p) => `<span class="tpl">${avatarHtml(p.name, p.avatar, 'small')}${esc(p.name)}</span>`).join('')}</div>` : '';
    return `<div class="card stack turnier ${t.state}">
      <div class="thead"><h2>🏆 ${esc(t.name)}</h2><span class="tag">${STATE[t.state]}</span></div>
      <div class="tfacts">
        <span>${TURNIER_GAME_NAME[t.game]}</span>
        <span>🕗 ${when(t.start)} Uhr</span>
        <span>👥 ${t.players.length}/${t.max}${t.watchers ? ` · 👀 ${t.watchers}` : ''}</span>
        <span>🎟️ ${t.fee ? `${t.fee} Korken` : 'gratis'}</span>
        <span>${KK} Topf ${t.pot}${t.bonus ? ` (inkl. ${t.bonus} vom Wirt)` : ''}</span>
        <span>🏅 ${TURNIER_SPLIT_TEXT[t.split]}</span>
      </div>
      ${t.text ? `<p style="margin:0">${esc(t.text)}</p>` : ''}
      ${people}${actions}${result}${bracket(t)}</div>`;
  };

  const draw = () => {
    if (!alive) return;
    const y = window.scrollY;
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><h2 style="margin:0">🏆 Kneipen-Turnier</h2>
        <p class="muted" style="margin:0">K.-o.-System, jedes Spiel 1 gegen 1 an einem eigenen Tisch. Wenn dein Spiel bereit ist, bekommst du Bescheid – dann hast du 5 Minuten, sonst gewinnt dein Gegner kampflos. Abmelden geht bis zum Start (Startgeld zurück).</p></div>
      ${list === null ? '<div class="card center muted">Lade…</div>' : list.length ? list.map(card).join('') : '<div class="card center muted">Gerade ist kein Turnier geplant. Der Wirt kündigt das nächste oben an.</div>'}
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    window.scrollTo(0, y);
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { stop(); o.back(); };
    app.querySelectorAll<HTMLButtonElement>('[data-act]').forEach((b) => (b.onclick = async () => {
      if (busy) return;
      const act = b.dataset.act!;
      const t = list?.find((x) => x.id === b.dataset.id);
      if (act === 'join' && t?.fee && !confirm(`${t.fee} Korken Startgeld zahlen und für „${t.name}" anmelden?`)) return;
      busy = true;
      try {
        list = (await api<{ list: TurnierView[] }>(`/api/turnier/${act}`, { id: b.dataset.id })).list;
        toast(act === 'join' ? '✍️ Angemeldet – viel Glück!' : act === 'watch' ? '👀 Eingetragen – du bekommst Bescheid' : 'Ausgetragen', 'info');
        void refreshTicker();
      } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    }));
    app.querySelectorAll<HTMLButtonElement>('[data-play],[data-watch]').forEach((b) => (b.onclick = () => {
      stop();
      o.join(b.dataset.play ?? b.dataset.watch!, b.dataset.game as TableGame);
    }));
  };

  const off = listen({ ticker: () => void load(), turnier: () => void load() });
  const stop = () => { alive = false; off(); };
  draw();
  void load();
  return stop;
}
