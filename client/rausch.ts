// Hinterzimmer: Drogen unter der Theke – rein virtuell, nur für Korken.
// ❄️ Koks: die ganze Kneipe blinkt und leuchtet · 🌿 Marihuana: Zielhilfe bei Leberschuss, Dart und Billard · 💉 Heroin: alles wackelt.
// Koks + Heroin zusammen = 💥 Speedball: Farben kehren sich um, alles schwankt in Zeitlupe.
// Danach je 1 Minute Kater. Bezahlt und gemerkt wird auf dem Server (bis wann es wirkt); hier im Browser passiert die Wirkung.
// Keine Wirkung in Turnierspielen (die Spielseiten melden das mit setTurnierSperre()) und wenn der Betreiber die Drogen abschaltet.
import { DROGEN, KATER_MS, type DrogeId } from '../shared/korken';
import { simulate, type SimOpts } from '../shared/physics';
import type { AccountView, Cork } from '../shared/types';
import { api, currentAccount, onAuth, patchAccount } from './auth';
import { korkenPill } from './shop';
import { onTicker, refreshTicker, ticker } from './ticker';
import { WALL, esc, keepScroll, kk, toast } from './ui';

let sperre = false;
/** Turnierspiel offen → keine Wirkung (Blinken, Wackeln, Zielhilfe sind aus). */
export function setTurnierSperre(on: boolean) {
  if (sperre === on) return;
  sperre = on;
  paint();
}

/** Vom Betreiber abgeschaltet? */
const aus = () => !!ticker()?.drogenAus;
const bis = (id: DrogeId) => currentAccount()?.rausch?.[id] ?? 0;
const frei = () => !sperre && !aus();
/** Wirkt die Droge gerade (kein Turnierspiel offen, nicht abgeschaltet)? */
export const wirkt = (id: DrogeId) => frei() && bis(id) > Date.now();
/** Kater: die Minute direkt nach der Wirkung. */
const kater = (id: DrogeId) => { const t = bis(id), now = Date.now(); return frei() && t <= now && t + KATER_MS > now; };

const KATER_TEXT: Record<DrogeId, string> = { koks: 'Koks-Kater: alles grau und lahm', gras: 'Gras-Kater: müde und verschwommen', heroin: 'Heroin-Kater: kalt und zittrig' };

const rest = (t: number) => {
  const s = Math.max(0, Math.ceil((t - Date.now()) / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

// ---------------------------------------------------------------- Wirkung auf die ganze Seite
let hud: HTMLElement | null = null;
function paint() {
  const root = document.documentElement;
  for (const d of DROGEN) {
    root.classList.toggle(`rausch-${d.id}`, wirkt(d.id));
    root.classList.toggle(`kater-${d.id}`, kater(d.id));
  }
  root.classList.toggle('rausch-speedball', wirkt('koks') && wirkt('heroin'));
  const now = Date.now();
  const on = DROGEN.filter((d) => bis(d.id) + KATER_MS > now);
  if (!on.length) { hud?.remove(); hud = null; return; }
  if (!hud) {
    hud = document.createElement('div');
    hud.className = 'rauschhud';
    hud.setAttribute('aria-live', 'off');
    document.body.append(hud);
  }
  const chip = (d: (typeof DROGEN)[number]) => bis(d.id) > now
    ? `<span title="${esc(d.name)}">${d.icon} ${rest(bis(d.id))}</span>`
    : `<span class="kater" title="${esc(KATER_TEXT[d.id])}">🤢 ${rest(bis(d.id) + KATER_MS)}</span>`;
  const html = (wirkt('koks') && wirkt('heroin') ? '<span title="Koks + Heroin">💥 Speedball</span>' : '')
    + on.map(chip).join('')
    + (aus() ? '<span title="Der Wirt hat die Drogen abgeschaltet">🚫 aus</span>' : sperre ? '<span title="Im Turnier wirkt nichts">🏆 aus</span>' : '');
  if (hud.innerHTML !== html) hud.innerHTML = html;
}
setInterval(paint, 1000);
onAuth(paint);
onTicker(paint);

// ---------------------------------------------------------------- Seite im Hinterzimmer
export function renderDrogen(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let busy = false;
  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'drogen');
    const zu = aus();
    const irgendwas = DROGEN.some((d) => bis(d.id) + KATER_MS > Date.now());
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🚬 Unter der Theke</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Der Typ in der Ecke hat was dabei. Alles nur im Spiel und nur für Korken. Nochmal nehmen verlängert die Wirkung, danach kommt eine Minute Kater. Koks und Heroin zusammen gibt einen 💥 Speedball.</p>
        ${zu ? '<p style="margin:0"><b>🚫 Der Wirt hat das Hinterzimmer dichtgemacht.</b> Gerade gibt es nichts, und nichts wirkt.</p>' : ''}</div>
      ${a.admin ? `<div class="card stack"><h3 style="margin:0">🛠️ Betreiber</h3>
        <div class="row">${irgendwas ? '<button class="btn small" type="button" id="nuechtern">🧯 Meine Wirkung beenden</button>' : ''}
        <button class="btn small ${zu ? 'primary' : 'ghost'}" type="button" id="drogenaus">${zu ? '✅ Drogen wieder anschalten' : '🚫 Drogen für alle abschalten'}</button></div></div>` : ''}
      ${DROGEN.map((d) => {
        const t = bis(d.id);
        const on = t > Date.now();
        return `<div class="card stack droge droge-${d.id}">
          <div class="hrow"><h3 style="margin:0">${d.icon} ${esc(d.name)}</h3><span class="tag">${on ? `wirkt noch <span data-rest="${d.id}">${rest(t)}</span>` : `${d.min} Minuten`}</span></div>
          <p style="margin:0">${esc(d.text)}</p>
          ${d.warn ? `<p class="muted small-note" style="margin:0">⚠️ ${esc(d.warn)}</p>` : ''}
          <button class="btn primary" type="button" data-nimm="${d.id}" ${busy || zu ? 'disabled' : ''}>${on ? 'Nachlegen' : 'Nehmen'} · ${kk(d.price)}</button>
        </div>`;
      }).join('')}
      <div class="card stack">
        <p class="muted small-note" style="margin:0">🏆 Im Turnier wirkt nichts – und wer gerade im Turnier spielt, kriegt hier auch nichts. Im echten Leben: Finger weg. Hilfe gibt es rund um die Uhr bei der Sucht & Drogen Hotline 01806 313031.</p>
        <button class="btn ghost" id="back" type="button">← Zurück</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    const run = async (fn: () => Promise<void>) => {
      if (busy) return;
      busy = true;
      draw();
      try { await fn(); } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      paint();
      draw();
    };
    app.querySelectorAll<HTMLButtonElement>('[data-nimm]').forEach((b) => (b.onclick = () => run(async () => {
      const d = DROGEN.find((x) => x.id === b.dataset.nimm)!;
      patchAccount(await api<AccountView>('/api/hinterzimmer/nimm', { id: d.id }));
      toast(`${d.icon} ${d.name} – wirkt jetzt ${d.min} Minuten`);
    })));
    app.querySelector<HTMLButtonElement>('#nuechtern')?.addEventListener('click', () => run(async () => {
      patchAccount(await api<AccountView>('/api/hinterzimmer/nuechtern', {}));
      toast('🧯 Wieder nüchtern', 'info');
    }));
    app.querySelector<HTMLButtonElement>('#drogenaus')?.addEventListener('click', () => run(async () => {
      const r = await api<{ aus: boolean }>('/api/admin/drogen', { aus: !aus() });
      await refreshTicker();
      toast(r.aus ? '🚫 Drogen für alle abgeschaltet' : '✅ Drogen wieder an', 'info');
    }));
  };
  draw();
  const unTicker = onTicker(draw);
  const tick = setInterval(() => {
    app.querySelectorAll<HTMLElement>('[data-rest]').forEach((el) => {
      const t = bis(el.dataset.rest as DrogeId);
      if (t <= Date.now()) draw(); else el.textContent = rest(t);
    });
  }, 1000);
  return () => { alive = false; clearInterval(tick); unTicker(); };
}

// ---------------------------------------------------------------- 🌿 Zielhilfe bei Leberschuss
/** Vorausberechnete Flugbahn des geschnippten Korkens und wo angestoßene Korken liegen bleiben (gleiche Physik wie der Server). */
export interface Zielhilfe { path: { x: number; y: number }[]; ends: { x: number; y: number }[] }
let zhKey = '';
let zhVal: Zielhilfe | null = null;
export function zielhilfe(corks: Cork[], shooterId: string, vx: number, vy: number, opts: SimOpts = {}): Zielhilfe | null {
  if (!wirkt('gras')) return null;
  const key = `${shooterId}|${Math.round(vx)}|${Math.round(vy)}|${corks.map((k) => `${Math.round(k.x)},${Math.round(k.y)},${k.onTable ? 1 : 0}`).join(';')}|${JSON.stringify(opts)}`;
  if (key === zhKey) return zhVal;
  const sim = simulate(corks, shooterId, vx, vy, opts);
  const i = sim.ids.indexOf(shooterId);
  const path: Zielhilfe['path'] = [];
  for (const f of sim.frames) {
    const x = f[2 * i], y = f[2 * i + 1];
    if (x == null || y == null || !Number.isFinite(x) || !Number.isFinite(y)) break;
    path.push({ x, y });
  }
  const ends: Zielhilfe['ends'] = [];
  for (const k of corks) {
    const e = sim.final[k.id];
    if (k.id !== shooterId && e?.onTable && Math.hypot(e.x - k.x, e.y - k.y) > 2) ends.push({ x: e.x, y: e.y });
  }
  zhKey = key;
  zhVal = { path, ends };
  return zhVal;
}
