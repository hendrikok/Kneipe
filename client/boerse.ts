// Kneipenbörse: Kurse der Getränke-Aktien, kleiner Verlauf, eigenes Depot, kaufen und verkaufen.
import { AKTIEN, BOERSE, BOERSE_MENGEN, fmtKurs, kaufPreis, verkaufErloes, type AktieId, type BoerseView } from '../shared/boerse';
import { fmtKorken } from '../shared/korken';
import { api, currentAccount } from './auth';
import { korkenCall, korkenPill } from './shop';
import { WALL, esc, keepScroll, segmented, toast, wireControls } from './ui';

const MENGE_KEY = 'kneipe-boerse-menge';

/** Kleiner Verlauf als Linie (grün = gestiegen, rot = gefallen). */
function spark(xs: number[]): string {
  if (xs.length < 2) return '<svg class="spark" viewBox="0 0 120 34" aria-hidden="true"></svg>';
  const lo = Math.min(...xs), hi = Math.max(...xs), span = hi - lo || 1;
  const pts = xs.map((v, i) => `${((i / (xs.length - 1)) * 118 + 1).toFixed(1)},${(32 - ((v - lo) / span) * 30).toFixed(1)}`).join(' ');
  const up = xs[xs.length - 1] >= xs[0];
  return `<svg class="spark" viewBox="0 0 120 34" preserveAspectRatio="none" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${up ? '#7dff8a' : '#ff4f5e'}" stroke-width="1.6" vector-effect="non-scaling-stroke"/></svg>`;
}
const pct = (a: number, b: number) => (b ? ((a - b) / b) * 100 : 0);
const signed = (n: number, digits = 1) => `${n > 0 ? '+' : n < 0 ? '−' : '±'}${Math.abs(n).toLocaleString('de-DE', { maximumFractionDigits: digits, minimumFractionDigits: digits })}`;

export function renderBoerse(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let v: BoerseView | null = null;
  let busy = false;
  let menge = BOERSE_MENGEN.includes(Number(localStorage.getItem(MENGE_KEY))) ? Number(localStorage.getItem(MENGE_KEY)) : 10;

  const load = async () => {
    try { v = await api<BoerseView>('/api/boerse'); } catch (e) { toast((e as Error).message, 'error'); }
    draw();
  };
  const trade = async (path: string, id: AktieId, n: number) => {
    if (busy) return;
    busy = true;
    try { v = (await korkenCall<{ view: BoerseView }>(path, { id, n })).view; } catch (e) { toast((e as Error).message, 'error'); }
    busy = false;
    draw();
  };
  const left = () => {
    const s = Math.max(0, Math.ceil(((v?.next ?? 0) - Date.now()) / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'boerse');
    if (!v) { app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`; return; }
    let wert = 0, einsatz = 0;
    for (const x of AKTIEN) { const p = v.depot[x.id]; if (p) { wert += verkaufErloes(v.kurse[x.id], p.n); einsatz += p.cost; } }
    const rows = AKTIEN.map((x) => {
      const k = v!.kurse[x.id], hist = v!.verlauf[x.id];
      const ref = hist[Math.max(0, hist.length - 31)] ?? k;
      const ch = pct(k, ref);
      const p = v!.depot[x.id];
      const buy = kaufPreis(k, menge);
      const sellN = Math.min(menge, p?.n ?? 0);
      const pos = p ? verkaufErloes(k, p.n) - p.cost : 0;
      return `<div class="card stack aktie">
        <div class="hrow"><b>${x.icon} ${esc(x.name)}</b><span class="kurs">${fmtKurs(k)} <small class="${ch >= 0 ? 'up' : 'down'}">${signed(ch)} %</small></span></div>
        ${spark(hist.slice(-90))}
        <small class="muted">${esc(x.text)}</small>
        ${p ? `<small>Im Depot: <b>${p.n} Stück</b> · Wert ${fmtKorken(verkaufErloes(k, p.n))} · <span class="${pos >= 0 ? 'up' : 'down'}">${signed(pos, 0)} Korken</span></small>` : ''}
        <div class="row"><button class="btn small primary" data-buy="${x.id}" type="button" ${a.korken < buy ? 'disabled' : ''}>Kaufen ${menge}× · ${fmtKorken(buy)}</button>
          <button class="btn small" data-sell="${x.id}" data-n="${sellN}" type="button" ${sellN ? '' : 'disabled'}>Verkaufen ${sellN || menge}×${sellN ? ` · +${fmtKorken(verkaufErloes(k, sellN))}` : ''}</button></div>
      </div>`;
    }).join('');
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">📈 Kneipenbörse</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Aktien auf Getränke: billig kaufen, teuer verkaufen. Die Kurse gelten für alle in der Kneipe – wer viel kauft, treibt den Kurs hoch, wer verkauft, drückt ihn. Was am Zapfhahn bestellt wird, hebt die Sorte. Gebühr: ${Math.round(BOERSE.fee * 100)} % pro Kauf und Verkauf.</p>
        <div class="hrow"><span>💼 Depot: <b>${fmtKorken(wert)}</b>${einsatz ? ` <small class="${wert - einsatz >= 0 ? 'up' : 'down'}">(${signed(wert - einsatz, 0)})</small>` : ''}</span><span class="tag">Neuer Kurs in <span id="bnext">${left()}</span></span></div>
        <div class="setting"><span>Stück pro Klick</span>${segmented('menge', BOERSE_MENGEN.map((n) => ({ value: String(n), label: String(n) })), String(menge))}</div>
        ${v.news.length ? `<ul class="bnews">${v.news.map((n) => `<li><small class="muted">${new Date(n.at).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' })}</small> ${esc(n.text)}</li>`).join('')}</ul>` : ''}
      </div>
      ${rows}
      <div class="card stack"><p class="footnote" style="margin:0">Nur Spielgeld: Korken kann man weder kaufen noch auszahlen.</p><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    wireControls(app, (name, val) => { if (name === 'menge') { menge = Number(val); localStorage.setItem(MENGE_KEY, val); draw(); } }, () => {});
    app.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => (b.onclick = () => trade('/api/boerse/kaufen', b.dataset.buy as AktieId, menge)));
    app.querySelectorAll<HTMLButtonElement>('[data-sell]').forEach((b) => (b.onclick = () => trade('/api/boerse/verkaufen', b.dataset.sell as AktieId, Number(b.dataset.n))));
  };

  draw();
  void load();
  const clock = setInterval(() => {
    if (document.hidden || !v) return;
    if (Date.now() > v.next + 1500 && !busy) { v.next = Date.now() + 60_000; void load(); return; }
    const el = app.querySelector('#bnext');
    if (el) el.textContent = left();
  }, 1000);
  return () => { alive = false; clearInterval(clock); };
}
