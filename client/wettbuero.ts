// Wettbüro im Hinterzimmer: alle laufenden Online-Spiele, Turnierspiele, Turniersieger und Fehden zum Wetten.
// Totalisator: Wer richtig liegt, teilt sich den Topf (5 % an die Bank). Ohne Gegenwette gibt es den Einsatz zurück.
import { WETTE, type TableGame, type WettKind, type WettMarket } from '../shared/korken';
import { api, currentAccount, patchAccount } from './auth';
import { korkenPill, paintKorken } from './shop';
import { WALL, esc, keepScroll, kk, toast } from './ui';

interface Opts { back: () => void; watch: (code: string, game: TableGame | 'leberschuss') => void }

const KIND: Record<WettKind, string> = { spiel: '🎮 Spiel', turnier: '🏆 Turnier', fehde: '⚔️ Fehde' };
type Filter = 'alle' | WettKind;
let filter: Filter = 'alle';
let amount = 10;

const left = (t: number) => {
  const s = Math.max(0, Math.ceil((t - Date.now()) / 1000));
  if (s >= 3600) return `${Math.floor(s / 3600)} h ${Math.floor((s % 3600) / 60)} min`;
  if (s >= 60) return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')} min`;
  return `${s} s`;
};

export function renderWettbuero(app: HTMLElement, o: Opts): () => void {
  let alive = true;
  let list: WettMarket[] | null = null;
  let busy = false;

  const load = async () => {
    try { list = (await api<{ list: WettMarket[] }>('/api/wettbuero')).list; } catch (e) { toast((e as Error).message, 'error'); }
    if (alive) draw();
  };

  const card = (m: WettMarket) => {
    const open = m.result === null && m.closes > Date.now();
    const label = (id: string) => m.options.find((x) => x.id === id)?.label ?? '?';
    const state = m.result === '' ? (m.pool ? 'Aufgehoben – alle Einsätze zurück' : 'Vorbei – keine Wetten')
      : m.result ? `Ausgang: <b>${esc(label(m.result))}</b>`
      : open ? `Wetten noch <b data-wbclock="${m.closes}">${left(m.closes)}</b> offen` : 'Wetten zu – läuft noch';
    const canBet = open && !m.player && !m.mine;
    const rows = m.options.map((x) => `<li class="${m.result === x.id ? 'won' : ''} ${m.mine?.option === x.id ? 'mine' : ''}">
        <span class="wl"><b>${esc(x.label)}</b><small>${x.n ? `${x.n} ${x.n === 1 ? 'Wette' : 'Wetten'} · ${kk(x.sum)}` : 'noch keiner'}</small></span>
        <span class="wq" title="Auszahlung je gesetztem Korken">${x.quote ? `×${x.quote.toLocaleString('de-DE')}` : '–'}</span>
        ${canBet ? `<button class="btn small primary" type="button" data-bet="${esc(m.key)}" data-opt="${esc(x.id)}">Setzen</button>` : ''}</li>`).join('');
    let foot = '';
    if (m.mine) {
      foot = `<p class="wmine">Dein Tipp: ${kk(m.mine.amount)} auf <b>${esc(label(m.mine.option))}</b>${m.mine.win === undefined ? ''
        : m.mine.win ? ` → ${m.result === '' ? 'zurück' : 'gewonnen'}: <b>${kk(m.mine.win)}</b>` : ' → leider verloren'}</p>`;
    } else if (m.player && m.result === null) {
      foot = `<p class="muted small-note" style="margin:0">${m.kind === 'fehde' ? 'Dein Stammtisch ist dabei – du wettest hier nicht.' : 'Du spielst mit – du wettest hier nicht.'}</p>`;
    }
    const watch = m.watch && m.result === null && !m.player
      ? `<button class="btn small ghost" type="button" data-watch="${esc(m.watch.code)}" data-game="${m.watch.game}">👀 Zuschauen</button>` : '';
    return `<div class="card stack wbcard ${m.result !== null ? 'done' : open ? 'open' : ''}">
      <div class="wbhead"><span class="tag">${KIND[m.kind]}</span>${watch}</div>
      <div class="whead"><b>${esc(m.title)}</b>${m.sub ? `<small>${esc(m.sub)}</small>` : ''}<small>${state} · Topf ${kk(m.pool)}</small></div>
      <ul class="wopts">${rows}</ul>${foot}</div>`;
  };

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    keepScroll(app, 'wettbuero');
    const shown = (list ?? []).filter((m) => filter === 'alle' || m.kind === filter);
    const count = (k: Filter) => (list ?? []).filter((m) => (k === 'alle' || m.kind === k) && m.result === null).length;
    const tab = (k: Filter, name: string) => `<button class="btn small ${filter === k ? 'primary' : 'ghost'}" type="button" data-filter="${k}">${name}${count(k) ? ` · ${count(k)}` : ''}</button>`;
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🎟️ Wettbüro</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Hier wird auf alles gewettet, was gerade in der Kneipe läuft: Online-Spiele, Turniere und Stammtisch-Fehden.
          Wer richtig liegt, teilt sich den Topf (5 % an die Bank). Ohne Gegenwette gibt es den Einsatz zurück. Wer mitspielt, wettet nicht.</p>
        <div class="wamt"><span>Einsatz</span>${WETTE.stakes.map((n) => `<button class="btn small ${n === amount ? 'on' : ''}" data-wamt="${n}" type="button">${n}</button>`).join('')}</div>
        <div class="row wrap">${tab('alle', 'Alles')}${tab('spiel', '🎮 Spiele')}${tab('turnier', '🏆 Turniere')}${tab('fehde', '⚔️ Fehden')}</div>
      </div>
      ${list === null ? '<div class="card"><p class="muted">Lade…</p></div>'
        : shown.length ? shown.map(card).join('')
        : `<div class="card stack"><p class="muted" style="margin:0">Gerade läuft hier nichts zum Wetten. Sobald jemand online spielt, ein Turnier startet oder eine Fehde beginnt, steht es hier.</p></div>`}
      <button class="btn ghost" id="back" type="button">← Zurück</button>
    </div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = o.back;
    app.querySelectorAll<HTMLButtonElement>('[data-filter]').forEach((b) => (b.onclick = () => { filter = b.dataset.filter as Filter; draw(); }));
    app.querySelectorAll<HTMLButtonElement>('[data-wamt]').forEach((b) => (b.onclick = () => { amount = Number(b.dataset.wamt); draw(); }));
    app.querySelectorAll<HTMLButtonElement>('[data-watch]').forEach((b) => (b.onclick = () => o.watch(b.dataset.watch!, b.dataset.game as TableGame | 'leberschuss')));
    app.querySelectorAll<HTMLButtonElement>('[data-bet]').forEach((b) => (b.onclick = async () => {
      if (busy) return;
      busy = true;
      b.disabled = true;
      try {
        const r = await api<{ list: WettMarket[]; korken: number }>('/api/wettbuero/bet', { key: b.dataset.bet, option: b.dataset.opt, amount });
        list = r.list;
        patchAccount({ korken: r.korken });
        paintKorken();
      } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    }));
  };

  draw();
  void load();
  const poll = setInterval(() => { if (!document.hidden) void load(); }, 8000);
  const clock = setInterval(() => {
    app.querySelectorAll<HTMLElement>('[data-wbclock]').forEach((el) => {
      const t = Number(el.dataset.wbclock);
      el.textContent = left(t);
      if (t <= Date.now()) void load();
    });
  }, 1000);
  return () => { alive = false; clearInterval(poll); clearInterval(clock); };
}
