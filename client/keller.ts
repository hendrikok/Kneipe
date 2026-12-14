// Keller: dunkler Raum, die Taschenlampe folgt Finger oder Maus. In eine Ecke tippen = hinleuchten (kostet eine Batterie).
import { GUESTS } from '../shared/korken';
import { KELLER_LAMPE, type Fund, type KellerView } from '../shared/keller';
import { api, currentAccount } from './auth';
import { korkenCall, korkenPill } from './shop';
import { WALL, esc, keepScroll, toast } from './ui';

export function renderKeller(app: HTMLElement, back: () => void, tresen: () => void): () => void {
  let alive = true;
  let v: KellerView | null = null;
  let busy = false;
  let last: { i: number; fund: Fund } | null = null;

  const load = async () => {
    try { v = await api<KellerView>('/api/keller'); } catch (e) { toast((e as Error).message, 'error'); }
    draw();
  };

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'keller');
    if (!v) { app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`; return; }
    const gaeste = GUESTS.filter((g) => g.keller);
    const leer = v.lampe <= 0;
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🔦 Keller</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Jeden Tag ein anderer Raum. Leuchte mit der Taschenlampe in die Ecken: Korken, alte Fässer, Ratten – und manchmal ein verschollener Stammgast, der danach an deinem Tresen trinkt.</p></div>
      <div class="card stack">
        <div class="hrow"><h3 style="margin:0">${v.raum.icon} ${esc(v.raum.name)}</h3><span class="tag" title="Batterien">${'🔋'.repeat(v.lampe)}${'🪫'.repeat(KELLER_LAMPE - v.lampe)}</span></div>
        <p class="muted" style="margin:0">${esc(v.raum.text)}</p>
        <div class="kellerraum ${leer ? 'aus' : ''}" id="kraum">
          ${v.ecken.map((e, i) => `<button class="kecke ${e.fund ? `offen f-${e.fund.art}` : ''} ${last?.i === i ? 'neu' : ''}" data-ecke="${i}" type="button" ${e.fund || leer ? 'disabled' : ''}>
            ${e.fund ? `<span class="kfund">${e.fund.icon}</span><small>${esc(e.fund.text)}</small>` : `<span class="kfund">❔</span><small>${esc(e.label)}</small>`}</button>`).join('')}
          <div class="klicht" aria-hidden="true"></div>
        </div>
        <p class="center ${leer ? '' : 'muted'}" style="margin:0">${leer ? '🪫 Batterien leer – morgen wartet ein neuer Raum.' : `Tipp auf eine Ecke, um hinzuleuchten · noch ${v.lampe} ${v.lampe === 1 ? 'Batterie' : 'Batterien'}`}</p>
      </div>
      <div class="card stack"><h3 style="margin:0">🧭 Verschollene Stammgäste · ${v.found.length}/${gaeste.length}</h3>
        <div class="shoplist">${gaeste.map((g) => v!.found.includes(g.id)
          ? `<div class="shopitem have"><span class="sicon">${g.icon}</span><div class="sbody"><b>${esc(g.name)}</b><small>${esc(g.text)}</small></div><div class="sbuy"><span class="tag">am Tresen ✓</span></div></div>`
          : `<div class="shopitem"><span class="sicon">❓</span><div class="sbody"><b>???</b><small>${esc(g.keller ?? '')}</small></div><div class="sbuy"><span class="tag">verschollen</span></div></div>`).join('')}</div>
        ${v.found.length ? '<button class="btn" id="totresen" type="button">🍺 Zum Zapfmeister</button>' : ''}
      </div>
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelector<HTMLButtonElement>('#totresen')?.addEventListener('click', tresen);
    const raum = app.querySelector<HTMLElement>('#kraum')!;
    const light = (e: PointerEvent) => {
      const r = raum.getBoundingClientRect();
      raum.style.setProperty('--lx', `${e.clientX - r.left}px`);
      raum.style.setProperty('--ly', `${e.clientY - r.top}px`);
    };
    raum.addEventListener('pointermove', light);
    raum.addEventListener('pointerdown', light);
    app.querySelectorAll<HTMLButtonElement>('[data-ecke]').forEach((b) => (b.onclick = async () => {
      if (busy) return;
      busy = true;
      const i = Number(b.dataset.ecke);
      try {
        const r = await korkenCall<{ view: KellerView; fund: Fund }>('/api/keller/leuchten', { spot: i });
        v = r.view;
        last = { i, fund: r.fund };
        if (r.fund.art === 'gast') toast(`${r.fund.icon} ${r.fund.text}`, 'big');
        else if (r.fund.art === 'schatz') toast(`💰 ${r.fund.text}`, 'big');
      } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    }));
  };

  draw();
  void load();
  return () => { alive = false; };
}
