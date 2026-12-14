// Tresen: Zapfmeister. Stammgäste bestellen Pils, Weizen oder Radler – du zapfst, sie geben Trinkgeld in Korken.
// Mit dem Trinkgeld holst du neue Stammgäste (mehr Trinkgeld) und Upgrades (Zapfanlage, Gläser, Aushilfe).
// Der Server gibt die Bestellungen vor und rechnet das Trinkgeld; hier wird nur gezapft.
import {
  AUSHILFE_MAX_H, AUSHILFE_PER_HOUR, DRINK_NAME, GUESTS, TIP_BONUS, UPGRADES, ZAPF_TOLERANCE, fmtKorken, type Drink, type Order, type TresenView,
} from '../shared/korken';
import { api, currentAccount } from './auth';
import { korkenCall, korkenPill, paintKorken } from './shop';
import { WALL, esc, keepScroll, toast } from './ui';

const ASK: Record<Drink, string[]> = {
  pils: ['Ein Pils, bitte!', 'Mach mir mal ein Pils.', 'Pils – aber mit Krone!'],
  weizen: ['Ein Weizen, bitte!', 'Einmal Weißbier.', 'Ein Hefe, schön eingeschenkt.'],
  radler: ['Ein Radler, bitte!', 'Halb und halb – ein Radler.', 'Radler, ich muss noch fahren.'],
};
const HOW: Record<Drink, string> = {
  pils: 'Gedrückt halten zum Zapfen. Der Schaum setzt sich – kurz warten und nachzapfen. Ziel: Bier genau bis zum Eichstrich, darüber eine schöne Schaumkrone.',
  weizen: 'Glas erst schräg halten und beim Einschenken langsam aufrichten (Regler). Zu gerade = zu viel Schaum. Bier bis zum Strich, Krone darüber.',
  radler: 'Halb Bier, halb Limo: beide Hähne nacheinander halten. Limo auf Bier schäumt kräftig – kurz setzen lassen, dann bis zum Eichstrich nachfüllen, eine dünne Krone darüber.',
};

/** Glas: 1 = Rand. Eichstrich (Bier ohne Schaum) bei LINE, die Krone sitzt darüber. */
const LINE = 0.78;
/** Gute Schaumkrone (Höhe über dem Bier) je Getränk. */
const CROWN: Record<Drink, [number, number]> = { pils: [0.06, 0.22], weizen: [0.1, 0.22], radler: [0.03, 0.14] };
/** Bis hierhin setzt sich der Schaum (der Rest bleibt als Krone stehen). */
const FLOOR: Record<Drink, number> = { pils: 0.09, weizen: 0.14, radler: 0.05 };

interface Glass { beer: number; limo: number; foam: number; spilled: number }
const empty = (): Glass => ({ beer: 0, limo: 0, foam: 0, spilled: 0 });

/** Qualität 0 … 1 eines gezapften Biers (tol > 1 = mehr Spielraum durch die bessere Zapfanlage). */
export function quality(d: Drink, g: Glass, tol: number): number {
  const liquid = g.beer + g.limo;
  // Bier (ohne Schaum) muss am Eichstrich stehen
  const fill = Math.abs(liquid - LINE) / 0.18;
  // Schaumkrone darüber: zu wenig oder zu viel kostet
  const [lo, hi] = CROWN[d];
  const crown = g.foam < lo ? (lo - g.foam) / lo : g.foam > hi ? (g.foam - hi) / 0.12 : 0;
  let err: number;
  if (d === 'radler') {
    const ratio = liquid ? g.beer / liquid : 0;
    err = (fill + Math.abs(ratio - 0.5) / 0.22) / 2 + crown * 0.4;
  } else err = fill * 0.8 + crown * 0.5;
  return Math.max(0, Math.min(1, 1 - err / tol - g.spilled * 3));
}
const stars = (q: number) => '★'.repeat(Math.round(q * 5)) + '☆'.repeat(5 - Math.round(q * 5));

export function renderTresen(app: HTMLElement, back: () => void): () => void {
  let v: TresenView | null = null;
  let alive = true;
  let glass = empty();
  let pour: 'beer' | 'limo' | null = null;
  let tilt = 0;
  let raf = 0;
  let last = 0;
  let serving = false;
  let shiftTips = 0;
  let askIdx = 0;

  const order = (): Order | null => (v?.shift ? v.shift.orders.find((o) => !v!.shift!.served.includes(o.id)) ?? null : null);
  const tol = () => ZAPF_TOLERANCE[v?.up.zapfhahn ?? 0] ?? 1;

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'tresen');
    if (!v) { app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`; return; }
    const o = order();
    const g = o ? GUESTS.find((x) => x.id === o.guest)! : null;
    const s = v.shift;
    const zapf = o && g && s ? `<div class="card stack zapf">
        <div class="guest"><span class="gicon">${g.icon}</span><div><b>${esc(g.name)}</b><span class="bubble">${esc(ASK[o.drink][askIdx % 3])}</span></div><span class="tag">${s.served.length + 1}/${s.orders.length}</span></div>
        <div class="tap">
          <div class="zglass ${o.drink}" id="glass" style="--tilt:${o.drink === 'weizen' ? (1 - tilt) * 22 : 0}deg"><div class="liq"></div><div class="foam"></div><div class="mark"></div></div>
          <div class="qbox"><small>Qualität</small><b id="q">${stars(quality(o.drink, glass, tol()))}</b><small class="muted">${esc(HOW[o.drink])}</small></div>
        </div>
        ${o.drink === 'weizen' ? `<label class="field">Glas aufrichten</label><input type="range" id="tilt" min="0" max="100" value="${Math.round(tilt * 100)}" aria-label="Neigung">` : ''}
        <div class="row">${o.drink === 'radler'
          ? '<button class="btn primary hold" data-pour="beer" type="button">🍺 Bier</button><button class="btn primary hold" data-pour="limo" type="button">🍋 Limo</button>'
          : '<button class="btn primary hold" data-pour="beer" type="button">🍺 Zapfen (halten)</button>'}</div>
        <div class="row"><button class="btn" id="tipout" type="button">🫗 Wegkippen</button><button class="btn primary" id="serve" type="button">🛎️ Servieren</button></div>
        <p class="muted small-note" style="margin:0">Trinkgeld diese Schicht: <b>${fmtKorken(shiftTips)}</b>${g.picky ? ` · ${esc(g.name)} gibt nur für sehr gute Biere etwas.` : ''}</p>
        <div class="queue">${s.orders.map((x) => `<span class="${s.served.includes(x.id) ? 'done' : x.id === o.id ? 'now' : ''}" title="${DRINK_NAME[x.drink]}">${GUESTS.find((y) => y.id === x.guest)!.icon}</span>`).join('')}</div>
      </div>`
      : `<div class="card stack"><p style="margin:0">${s ? 'Schicht geschafft! 🍻' : 'Der Tresen ist leer. Zeit für eine Schicht?'}</p>
          <button class="btn primary big" id="shift" type="button">🍺 Schicht starten<small>${v.guests.length} ${v.guests.length === 1 ? 'Stammgast' : 'Stammgäste'} · 8 Bestellungen</small></button></div>`;
    const lvl = (id: string) => v!.up[id] ?? 0;
    const aus = lvl('aushilfe');
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🍺 Zapfmeister</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Zapf für deine Stammgäste und kassier Trinkgeld. Bessere Biere, mehr Trinkgeld – und neue Stammgäste zahlen besser.</p></div>
      ${zapf}
      ${aus ? `<div class="card stack"><h3>🧑‍🍳 Aushilfe</h3><p style="margin:0">Zapft ${fmtKorken(AUSHILFE_PER_HOUR[aus])} pro Stunde, auch wenn du nicht da bist (höchstens ${AUSHILFE_MAX_H} Stunden, dann abholen).</p>
        <button class="btn" id="collect" type="button" ${v.pending ? '' : 'disabled'}>💰 Abholen: ${fmtKorken(v.pending)}</button></div>` : ''}
      <div class="card stack"><h3>👥 Stammgäste</h3><div class="shoplist">${GUESTS.map((x) => {
        const have = v!.guests.includes(x.id);
        if (x.keller && !have) return `<div class="shopitem"><span class="sicon">❓</span><div class="sbody"><b>Verschollener Stammgast</b><small>${esc(x.keller)}</small></div><div class="sbuy"><span class="tag">🔦 im Keller suchen</span></div></div>`;
        return `<div class="shopitem ${have ? 'have' : ''}"><span class="sicon">${x.icon}</span><div class="sbody"><b>${esc(x.name)}</b><small>${esc(x.text)}</small>
          <small class="muted">Trinkt ${x.drinks.map((d) => DRINK_NAME[d]).join(', ')} · bis ${x.tip} Korken Trinkgeld${x.picky ? ' · wählerisch' : ''}</small></div>
          <div class="sbuy">${have ? '<span class="tag">Stammgast ✓</span>' : x.keller ? '<span class="tag">🔦 im Keller verschollen</span>' : `<button class="btn small primary" data-guest="${x.id}" type="button" ${a.korken < x.price ? 'disabled' : ''}>Holen · ${fmtKorken(x.price)}</button>`}</div></div>`;
      }).join('')}</div></div>
      <div class="card stack"><h3>🔧 Upgrades</h3><div class="shoplist">${UPGRADES.map((u) => {
        const l = lvl(u.id);
        const nextL = u.levels[l];
        const now = l ? u.levels[l - 1].text : u.id === 'glaeser' ? `+${Math.round(TIP_BONUS[0] * 100)} % Trinkgeld` : u.id === 'aushilfe' ? 'Keine Aushilfe' : 'Standard-Hahn';
        return `<div class="shopitem ${l ? 'have' : ''}"><span class="sicon">${u.icon}</span><div class="sbody"><b>${esc(u.name)} <small>Stufe ${l}/${u.levels.length}</small></b><small>Jetzt: ${esc(now)}</small>
          ${nextL ? `<small class="muted">Nächste Stufe: ${esc(nextL.text)}</small>` : ''}</div>
          <div class="sbuy">${nextL ? `<button class="btn small primary" data-up="${u.id}" type="button" ${a.korken < nextL.price ? 'disabled' : ''}>Ausbauen · ${fmtKorken(nextL.price)}</button>` : '<span class="tag">Voll ausgebaut ✓</span>'}</div></div>`;
      }).join('')}</div></div>
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    wire();
    paintGlass();
  };

  function paintGlass() {
    const el = app.querySelector<HTMLElement>('#glass');
    const o = order();
    if (!el || !o) return;
    const liquid = glass.beer + glass.limo;
    const shown = Math.min(1, liquid);
    el.querySelector<HTMLElement>('.liq')!.style.height = `${shown * 100}%`;
    const ratio = liquid ? glass.limo / liquid : 0;
    el.querySelector<HTMLElement>('.liq')!.style.background = `color-mix(in srgb, #f0e27a ${Math.round(ratio * 100)}%, ${o.drink === 'weizen' ? '#e8a23a' : '#e0a52a'})`;
    const f = el.querySelector<HTMLElement>('.foam')!;
    f.style.bottom = `${shown * 100}%`;
    f.style.height = `${Math.min(1 - shown, glass.foam) * 100}%`;
    el.style.setProperty('--tilt', `${o.drink === 'weizen' ? (1 - tilt) * 22 : 0}deg`);
    el.classList.toggle('spill', glass.spilled > 0);
    const q = app.querySelector('#q');
    if (q) q.textContent = stars(quality(o.drink, glass, tol()));
  }

  /** Physik des Glases pro Bild. */
  const step = (now: number) => {
    raf = 0;
    const dt = Math.min(0.05, (now - (last || now)) / 1000);
    last = now;
    const o = order();
    if (!o || !alive) return;
    const t = tol();
    if (pour) {
      const calm = 1 / Math.sqrt(t); // bessere Anlage: weniger Schaum
      if (o.drink === 'pils') { glass.beer += 0.18 * dt; glass.foam += 0.1 * dt * calm; }
      else if (o.drink === 'weizen') { const level = glass.beer + glass.foam; glass.beer += 0.18 * dt; glass.foam += (0.03 + 0.5 * Math.abs(tilt - Math.min(1, level))) * dt * calm; }
      // Radler: Bier schäumt etwas, Limo auf Bier schäumt kräftig (Kohlensäure) – je mehr Bier schon drin ist, desto mehr
      else if (pour === 'beer') { glass.beer += 0.22 * dt; glass.foam += (0.03 + 0.12 * glass.limo) * dt * calm; }
      else { glass.limo += 0.22 * dt; glass.foam += (0.015 + 0.16 * glass.beer) * dt * calm; }
    } else if (glass.foam > FLOOR[o.drink]) {
      // Schaum setzt sich bis auf eine feste Krone: ein Teil wird wieder flüssig (beim Radler im Mischverhältnis)
      const s = Math.max(0, Math.min(glass.foam - FLOOR[o.drink], (o.drink === 'weizen' ? 0.04 : o.drink === 'radler' ? 0.06 : 0.08) * dt));
      glass.foam -= s;
      const liq = glass.beer + glass.limo, r = liq ? glass.beer / liq : 1;
      glass.beer += s * 0.4 * r;
      glass.limo += s * 0.4 * (1 - r);
    }
    const total = glass.beer + glass.limo + glass.foam;
    if (total > 1) {
      const over = total - 1;
      glass.spilled += over;
      if (glass.foam >= over) glass.foam -= over; else { glass.beer -= over - glass.foam; glass.foam = 0; }
    }
    const settling = glass.foam > FLOOR[o.drink] + 0.0005;
    if (pour || settling) paintGlass();
    // Nur weiterrechnen, solange gezapft wird oder der Schaum sich noch setzt (spart Akku)
    if (pour || settling) raf = requestAnimationFrame(step);
  };
  const wake = () => { if (!raf) { last = 0; raf = requestAnimationFrame(step); } };

  function wire() {
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { stop(); back(); };
    app.querySelector<HTMLButtonElement>('#shift')?.addEventListener('click', async () => {
      try { v = await api<TresenView>('/api/tresen/shift', {}); glass = empty(); tilt = 0; shiftTips = 0; askIdx = Math.floor(Math.random() * 3); draw(); } catch (e) { toast((e as Error).message, 'error'); }
    });
    app.querySelectorAll<HTMLButtonElement>('[data-pour]').forEach((b) => {
      const on = (e: PointerEvent) => { e.preventDefault(); try { b.setPointerCapture(e.pointerId); } catch { /* egal */ } pour = b.dataset.pour as 'beer' | 'limo'; b.classList.add('on'); wake(); };
      const off = () => { pour = null; b.classList.remove('on'); wake(); };
      b.onpointerdown = on;
      b.onpointerup = off;
      b.onpointercancel = off;
      b.onlostpointercapture = off;
      b.oncontextmenu = (e) => e.preventDefault();
    });
    const tl = app.querySelector<HTMLInputElement>('#tilt');
    if (tl) tl.oninput = () => { tilt = Number(tl.value) / 100; paintGlass(); };
    app.querySelector<HTMLButtonElement>('#tipout')?.addEventListener('click', () => { glass = empty(); tilt = 0; draw(); });
    app.querySelector<HTMLButtonElement>('#serve')?.addEventListener('click', serve);
    app.querySelector<HTMLButtonElement>('#collect')?.addEventListener('click', async () => {
      try { const r = await korkenCall<{ got: number; view: TresenView }>('/api/tresen/collect'); v = r.view; toast(`🧑‍🍳 Die Aushilfe hat ${fmtKorken(r.got)} gezapft`, 'info'); draw(); } catch (e) { toast((e as Error).message, 'error'); }
    });
    app.querySelectorAll<HTMLButtonElement>('[data-guest]').forEach((b) => (b.onclick = async () => {
      const g = GUESTS.find((x) => x.id === b.dataset.guest)!;
      if (!confirm(`${g.icon} ${g.name} für ${fmtKorken(g.price)} zum Stammgast machen?`)) return;
      try { v = await korkenCall<TresenView>('/api/tresen/guest', { id: g.id }); toast(`${g.icon} ${g.name} ist jetzt Stammgast!`, 'big'); draw(); } catch (e) { toast((e as Error).message, 'error'); }
    }));
    app.querySelectorAll<HTMLButtonElement>('[data-up]').forEach((b) => (b.onclick = async () => {
      const u = UPGRADES.find((x) => x.id === b.dataset.up)!;
      const price = u.levels[v!.up[u.id] ?? 0].price;
      if (!confirm(`${u.icon} ${u.name} für ${fmtKorken(price)} ausbauen?`)) return;
      try { v = await korkenCall<TresenView>('/api/tresen/upgrade', { id: u.id }); toast(`${u.icon} ausgebaut!`, 'big'); draw(); } catch (e) { toast((e as Error).message, 'error'); }
    }));
  }

  async function serve() {
    const o = order();
    if (!o || !v?.shift || serving) return;
    if (glass.beer + glass.limo + glass.foam < 0.2) return toast('Das Glas ist ja fast leer. 😄', 'info');
    serving = true;
    pour = null;
    const q = quality(o.drink, glass, tol());
    try {
      const r = await api<{ tip: number; korken: number; done: boolean; tips: number }>('/api/tresen/serve', { shift: v.shift.id, order: o.id, quality: q });
      const g = GUESTS.find((x) => x.id === o.guest)!;
      toast(r.tip ? `${g.icon} ${q > 0.85 ? 'Perfekt!' : q > 0.6 ? 'Passt.' : 'Naja…'} +${fmtKorken(r.tip)} Trinkgeld` : `${g.icon} ${g.picky ? 'Nicht gut genug für den Professor.' : 'Das trink ich so nicht.'} Kein Trinkgeld.`, 'info');
      shiftTips = r.tips;
      v.shift.served.push(o.id);
      if (r.done) { toast(`🍻 Schicht geschafft: ${fmtKorken(r.tips)} Trinkgeld`, 'big'); v = await api<TresenView>('/api/tresen'); v.shift = null; }
      glass = empty();
      tilt = 0;
      askIdx = Math.floor(Math.random() * 3);
      paintKorken();
    } catch (e) { toast((e as Error).message, 'error'); }
    serving = false;
    draw();
  }

  const stop = () => { alive = false; cancelAnimationFrame(raf); };
  draw();
  api<TresenView>('/api/tresen').then((r) => { v = r; if (r.shift) shiftTips = r.shift.tips; draw(); }).catch((e) => toast((e as Error).message, 'error'));
  return stop;
}
