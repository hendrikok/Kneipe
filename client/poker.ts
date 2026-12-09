// Poker-Abend (Texas Hold'em): Ankündigung + Anmelden, dann der Tisch mit Karten, Einsätzen und Knöpfen.
// Der Server entscheidet alles; der Browser zeigt nur an und schickt Züge (passen, schieben, mitgehen, erhöhen, all-in).
import { POKER, RANKS, SUITS, rankOf, suitOf, type PokerView } from '../shared/poker';
import { api, currentAccount } from './auth';
import { listen } from './net';
import { korkenCall, korkenPill } from './shop';
import { when } from './ticker';
import { WALL, avatarHtml, esc, keepScroll, kk, toast } from './ui';

const STATE: Record<PokerView['state'], string> = { geplant: '📅 geplant', laeuft: '🔴 läuft', fertig: '🏁 vorbei', abgesagt: '✖ abgesagt' };
const STREET: Record<string, string> = { preflop: 'Vor dem Flop', flop: 'Flop', turn: 'Turn', river: 'River', showdown: 'Showdown' };

const card = (c: number | null, cls = '') => c === null
  ? `<span class="pkc back ${cls}"></span>`
  : `<span class="pkc ${suitOf(c) === 1 || suitOf(c) === 2 ? 'red' : ''} ${cls}"><b>${RANKS[rankOf(c)]}</b><i>${SUITS[suitOf(c)]}</i></span>`;

export function renderPoker(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let list: PokerView[] | null = null;
  let busy = false;
  let raiseTo = 0;
  let raiseFor = '';

  const load = async () => {
    try { list = (await api<{ list: PokerView[] }>('/api/poker')).list; } catch (e) { toast((e as Error).message, 'error'); }
    draw();
  };
  const send = async (path: string, body: object, done?: string) => {
    if (busy) return;
    busy = true;
    try {
      list = (await korkenCall<{ list: PokerView[] }>(path, body)).list;
      if (done) toast(done, 'info');
    } catch (e) { toast((e as Error).message, 'error'); }
    busy = false;
    draw();
  };

  const table = (p: PokerView) => {
    const h = p.hand;
    const me = currentAccount()?.id;
    const seat = (s: PokerView['seats'][number], i: number) => {
      const turn = h && !h.result && h.turn === i;
      const won = h?.result?.winners.find((w) => w.seat === i);
      const tags = [h?.dealer === i ? '<span class="pchip d" title="Dealer">D</span>' : '', h?.sb === i && !s.out ? '<span class="pchip">SB</span>' : '', h?.bb === i && !s.out ? '<span class="pchip">BB</span>' : ''].join('');
      return `<div class="pseat ${turn ? 'turn' : ''} ${s.folded ? 'folded' : ''} ${s.out ? 'out' : ''} ${s.id === me ? 'me' : ''} ${won ? 'won' : ''}">
        <div class="pshead">${avatarHtml(s.name, s.avatar, 'small')}<div class="psname"><b>${esc(s.name)}</b><small>${s.out ? `raus · Platz ${s.place}` : `${s.chips.toLocaleString('de-DE')} Chips`}${s.away && !s.out ? ' · 💤' : ''}</small></div>${tags}</div>
        <div class="pscards">${s.inHand && !s.out ? (s.cards ? s.cards.map((c) => card(c)).join('') : s.folded ? '' : card(null) + card(null)) : ''}</div>
        <small class="pslast">${won ? `🏆 +${won.amount}${won.hand ? ` · ${esc(won.hand)}` : ''}` : s.allin && !s.out ? 'All-in' : s.last ? esc(s.last) : ''}${s.bet ? ` <b class="pbet">${s.bet}</b>` : ''}</small>
        ${turn ? `<span class="ptimer"><i style="animation-duration:${Math.max(0, h!.deadline - Date.now())}ms"></i></span>` : ''}</div>`;
    };
    const y = p.you;
    let controls = '';
    if (y && h && !h.result && h.turn === y.seat) {
      const key = `${h.no}-${h.street}-${h.toCall}`;
      if (raiseFor !== key) { raiseFor = key; raiseTo = y.minRaiseTo; }
      raiseTo = Math.min(y.maxRaiseTo, Math.max(y.minRaiseTo, raiseTo));
      const canRaise = y.maxRaiseTo > y.minRaiseTo;
      const potTo = Math.min(y.maxRaiseTo, h.toCall + h.pot + y.callAmount);
      controls = `<div class="card stack pctrl"><b class="pyour">Du bist dran!</b>
        <div class="row"><button class="btn" type="button" data-pact="fold">Passen</button>
          <button class="btn primary" type="button" data-pact="${y.canCheck ? 'check' : 'call'}">${y.canCheck ? 'Schieben' : `Mitgehen ${y.callAmount}`}</button></div>
        ${canRaise ? `<div class="praise"><input type="range" id="praise" min="${y.minRaiseTo}" max="${y.maxRaiseTo}" step="${p.blinds[1] >= 100 ? 10 : 5}" value="${raiseTo}">
          <div class="row"><button class="btn small ghost" type="button" data-rto="${y.minRaiseTo}">Min</button><button class="btn small ghost" type="button" data-rto="${potTo}">Pot</button>
            <button class="btn primary" type="button" data-pact="raise" id="praisebtn">${raiseTo >= y.maxRaiseTo ? 'All-in' : 'Erhöhen auf'} ${raiseTo}</button></div></div>` : ''}
        <button class="btn small ghost" type="button" data-pact="allin">All-in (${y.maxRaiseTo})</button></div>`;
    }
    return `<div class="card stack ptable">
      <div class="hrow"><b>Hand ${h?.no ?? '–'} · ${h ? STREET[h.street] : ''}</b><small>Blinds ${p.blinds[0]}/${p.blinds[1]}${p.nextLevel ? ` · steigen ${when(p.nextLevel).split(' ').pop()}` : ''}</small></div>
      <div class="pfelt"><div class="pboard">${[0, 1, 2, 3, 4].map((k) => (h && h.board[k] !== undefined ? card(h.board[k], 'deal') : '<span class="pkc slot"></span>')).join('')}</div>
        <div class="ppot">Pot <b>${(h?.pot ?? 0).toLocaleString('de-DE')}</b></div>
        ${h?.result ? `<div class="pres">${esc(h.result.text)}</div>` : ''}</div>
      <div class="pseats">${p.seats.map(seat).join('')}</div></div>${controls}`;
  };

  const abend = (p: PokerView) => {
    let body = '';
    if (p.state === 'geplant') {
      const full = p.players.length >= p.max;
      body = `<p style="margin:0">${when(p.start)} Uhr · ${p.players.length}/${p.max} Plätze · Buy-in ${p.buyIn ? kk(p.buyIn) : 'gratis'}${p.bonus ? ` · +${kk(p.bonus)} vom Wirt` : ''}</p>
        ${p.players.length ? `<p class="muted small-note" style="margin:0">Dabei: ${p.players.map((x) => esc(x.name)).join(', ')}</p>` : ''}
        ${p.me ? `<p class="ok" style="margin:0">✓ Du bist dabei.</p><button class="btn small ghost" type="button" data-leave="${p.id}">Abmelden${p.buyIn ? ' (Buy-in zurück)' : ''}</button>`
          : full ? '<p class="muted" style="margin:0">Alle Plätze sind weg.</p>' : `<button class="btn primary big" type="button" data-join="${p.id}">🃏 Platz nehmen${p.buyIn ? ` · ${p.buyIn} Korken` : ' · gratis'}</button>`}`;
    } else if (p.state === 'laeuft') {
      body = table(p);
    } else if (p.state === 'fertig') {
      body = `<ul class="paytable plist">${p.result.map((r) => `<li><span>${r.place === 1 ? '🏆' : `${r.place}.`} ${esc(r.name)}</span>${r.prize ? `<b>${kk(r.prize)}</b>` : ''}</li>`).join('')}</ul>`;
    }
    const head = `<div class="hrow"><h3 style="margin:0">🃏 ${esc(p.name)}</h3><span class="tag">${STATE[p.state]}</span></div>
      ${p.text ? `<p style="margin:0">📣 ${esc(p.text)}</p>` : ''}
      <p class="muted small-note" style="margin:0">Topf ${kk(p.prize)} · Preisgeld ${p.split.join('/')} % · ${POKER.chips} Startchips</p>`;
    return p.state === 'laeuft' ? `<div class="card stack">${head}</div>${body}` : `<div class="card stack">${head}${body}</div>`;
  };

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    keepScroll(app, 'poker');
    const shown = (list ?? []).filter((p) => p.state !== 'abgesagt').slice(0, 5);
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🃏 Poker-Abend</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Texas Hold'em um Spielchips: Jeder startet mit ${POKER.chips}, die Blinds steigen alle ${POKER.levelMs / 60_000} Minuten. Wer keine Chips mehr hat, ist raus – die Besten teilen sich den Topf in Korken. ${POKER.turnMs / 1000} Sekunden Bedenkzeit pro Zug.</p></div>
      ${list === null ? '<div class="card"><p class="muted">Lade…</p></div>' : shown.length ? shown.map(abend).join('') : '<div class="card"><p class="muted" style="margin:0">Gerade ist kein Poker-Abend geplant. Der Wirt kündigt ihn an – dann blinkt er oben auf der Startseite.</p></div>'}
      <button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelectorAll<HTMLButtonElement>('[data-join]').forEach((b) => (b.onclick = () => send('/api/poker/join', { id: b.dataset.join })));
    app.querySelectorAll<HTMLButtonElement>('[data-leave]').forEach((b) => (b.onclick = () => send('/api/poker/leave', { id: b.dataset.leave })));
    const running = shown.find((p) => p.state === 'laeuft' && p.you);
    const slider = app.querySelector<HTMLInputElement>('#praise');
    const rbtn = app.querySelector<HTMLButtonElement>('#praisebtn');
    const setRaise = (n: number) => {
      raiseTo = n;
      if (slider) slider.value = String(n);
      if (rbtn && running?.you) rbtn.textContent = `${n >= running.you.maxRaiseTo ? 'All-in' : 'Erhöhen auf'} ${n}`;
    };
    slider?.addEventListener('input', () => setRaise(Number(slider.value)));
    app.querySelectorAll<HTMLButtonElement>('[data-rto]').forEach((b) => (b.onclick = () => setRaise(Number(b.dataset.rto))));
    app.querySelectorAll<HTMLButtonElement>('[data-pact]').forEach((b) => (b.onclick = () => {
      if (!running) return;
      const action = b.dataset.pact!;
      const amount = action === 'raise' && running.you && raiseTo >= running.you.maxRaiseTo ? undefined : raiseTo;
      void send('/api/poker/act', { id: running.id, action: action === 'raise' && amount === undefined ? 'allin' : action, amount });
    }));
  };

  draw();
  void load();
  const off = listen({ poker: () => { if (!busy) void load(); } });
  const poll = setInterval(() => { if (!document.hidden && list?.some((p) => p.state === 'laeuft')) void load(); }, 4000);
  return () => { alive = false; off(); clearInterval(poll); };
}
