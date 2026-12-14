// Andere Orte: Raketenstartplatz (Mond, Mars), Hafen (U-Boot zum Meeresgrund), Zeitreise ins Jahr 1985 (Keller) –
// und das Aussehen der ganzen Seite je nach Ort (Klassen ort-mond / ort-mars / ort-meer / zeit-1985 am <html>).
// Nur Optik – alle Spiele bleiben gleich.
import { ORTE, RAKETE_PREIS, UBOOT_PREIS, ortInfo, type Ort } from '../shared/weltraum';
import { fmtKorken } from '../shared/korken';
import { api, currentAccount, onAuth, patchAccount } from './auth';
import type { AccountView } from '../shared/types';
import { korkenCall, korkenPill } from './shop';
import { WALL, esc, keepScroll, toast } from './ui';

/** Wo die Kneipe gerade steht (ohne Konto: Erde). */
export const ortJetzt = (): Ort => currentAccount()?.ort ?? 'erde';

/** Im Jahr 1985? (zu sehen nur auf der Erde) */
export const zeit1985 = () => !!currentAccount()?.zeit1985 && ortJetzt() === 'erde';
const listeners = new Set<() => void>();
/** Bescheid sagen, wenn sich Ort oder Zeit ändern (z. B. fürs Wetter). */
export function onOrt(cb: () => void) { listeners.add(cb); return () => listeners.delete(cb); }
let lastKey = '';
function paintOrt() {
  const o = ortJetzt();
  const root = document.documentElement;
  for (const x of ORTE) root.classList.toggle(`ort-${x.id}`, x.id !== 'erde' && o === x.id);
  root.classList.toggle('zeit-1985', zeit1985());
  const key = `${o}|${zeit1985()}`;
  if (key !== lastKey) { lastKey = key; listeners.forEach((cb) => cb()); }
}
onAuth(paintOrt);
paintOrt();

/** Gelbes U-Boot (es gibt kein U-Boot-Emoji). */
const UBOOT_SVG = `<svg viewBox="0 0 120 70" width="150" height="88"><rect x="48" y="8" width="22" height="20" rx="4" fill="#d9a514"/><rect x="57" y="0" width="4" height="10" fill="#777"/>
  <ellipse cx="60" cy="40" rx="50" ry="22" fill="#f2c230"/><circle cx="40" cy="40" r="7" fill="#7fd6ff" stroke="#333" stroke-width="2"/><circle cx="62" cy="40" r="7" fill="#7fd6ff" stroke="#333" stroke-width="2"/>
  <circle cx="84" cy="40" r="7" fill="#7fd6ff" stroke="#333" stroke-width="2"/><path d="M8 40 L0 28 L0 52 Z" fill="#555"/></svg>`;

/** Abtauchen oder Auftauchen: Blasen steigen, das Wasser wird dunkler oder heller. */
function tauchShow(ab: boolean): Promise<void> {
  return new Promise((done) => {
    const el = document.createElement('div');
    el.className = `tauchgang ${ab ? 'ab' : 'auf'}`;
    el.innerHTML = `<div class="tblasen" aria-hidden="true">${Array.from({ length: 18 }, (_, i) => `<i style="--x:${(i * 37) % 100}%;--d:${(i % 6) * 0.25}s;--s:${6 + (i % 4) * 4}px"></i>`).join('')}</div>
      <div class="tboot" aria-hidden="true">${UBOOT_SVG}</div><div class="rcount" role="status">${ab ? '🌊 Fluten!' : '💨 Anblasen!'}</div>`;
    document.body.append(el);
    const count = el.querySelector<HTMLElement>('.rcount')!;
    setTimeout(() => { count.textContent = ab ? '⬇️ 100 m … 500 m … 2000 m' : '⬆️ 2000 m … 500 m … 0 m'; el.classList.add('los'); }, 900);
    setTimeout(() => { count.textContent = ab ? '🐠 Willkommen auf dem Meeresgrund!' : '🌍 Aufgetaucht – zurück an Land!'; el.classList.add('da'); }, 3200);
    setTimeout(() => { el.classList.add('weg'); done(); }, 4600);
    setTimeout(() => el.remove(), 5300);
  });
}

/** Zeitreise: Bild flimmert wie eine alte Videokassette, Jahreszahlen rasen. */
export function zeitShow(nach1985: boolean): Promise<void> {
  return new Promise((done) => {
    const el = document.createElement('div');
    el.className = 'zeitreise';
    el.innerHTML = '<div class="zjahr" role="status"></div><div class="zrausch" aria-hidden="true"></div>';
    document.body.append(el);
    const j = el.querySelector<HTMLElement>('.zjahr')!;
    const von = nach1985 ? new Date().getFullYear() : 1985, bis = nach1985 ? 1985 : new Date().getFullYear();
    const t0 = performance.now(), dauer = 2600;
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / dauer);
      j.textContent = String(Math.round(von + (bis - von) * (1 - Math.pow(1 - p, 3))));
      if (p < 1) requestAnimationFrame(tick);
      else { j.textContent = nach1985 ? '📼 1985' : '📱 Zurück im Heute'; el.classList.add('da'); setTimeout(() => { el.classList.add('weg'); done(); }, 1100); setTimeout(() => el.remove(), 1800); }
    };
    requestAnimationFrame(tick);
  });
}

/** Start-Animation: Countdown, Rakete steigt auf, Sterne rauschen vorbei. */
function startShow(ziel: Ort): Promise<void> {
  return new Promise((done) => {
    const z = ortInfo(ziel);
    const el = document.createElement('div');
    el.className = `raketenstart ziel-${ziel}`;
    el.innerHTML = `<div class="rsterne"></div><div class="rplanet" aria-hidden="true">${z.icon}</div><div class="rrakete" aria-hidden="true">🚀</div><div class="rcount" role="status">3</div>`;
    document.body.append(el);
    const count = el.querySelector<HTMLElement>('.rcount')!;
    const steps = ['3', '2', '1', '🔥 Zündung!', `Kurs auf ${z.name} …`];
    steps.forEach((t, i) => setTimeout(() => { count.textContent = t; if (i === 3) el.classList.add('los'); }, i * 800));
    setTimeout(() => { count.textContent = `${z.icon} Gelandet: ${z.name}!`; el.classList.add('da'); }, steps.length * 800 + 900);
    setTimeout(() => { el.classList.add('weg'); done(); }, steps.length * 800 + 2300);
    setTimeout(() => el.remove(), steps.length * 800 + 3000);
  });
}

export function renderRakete(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let busy = false;
  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'rakete');
    const hier = ortInfo(a.ort);
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🚀 Raketenstartplatz</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Mit der eigenen Rakete nimmst du die ganze Kneipe mit – zum Mond oder zum Mars. Alles sieht dann aus wie dort, gespielt wird ganz normal weiter. Auf dem Parkplatz fährst du dort Mondauto oder Mars-Rover.</p>
        <div class="ortnow"><span class="oicon">${hier.icon}</span><div><small class="muted">Deine Kneipe steht gerade</small><b>${esc(hier.auf)}</b></div></div></div>
      ${a.rakete
        ? `<div class="card stack"><h3 style="margin:0">Wohin soll's gehen?</h3>
            <div class="shoplist">${ORTE.filter((o) => o.mit === 'rakete').map((o) => `<div class="shopitem ${o.id === a.ort ? 'have' : ''}"><span class="sicon">${o.icon}</span><div class="sbody"><b>${esc(o.name)}</b><small>${esc(o.text)}</small></div>
              <div class="sbuy">${o.id === a.ort ? '<span class="tag">Du bist hier</span>' : `<button class="btn small primary" data-flug="${o.id}" type="button">🚀 ${o.id === 'erde' ? 'Heimflug' : 'Abheben'}</button>`}</div></div>`).join('')}</div>
            <small class="muted">Fliegen kostet nichts – die Rakete gehört dir.</small></div>`
        : `<div class="card stack center"><div class="bigrakete" aria-hidden="true">🚀</div>
            <h3 style="margin:0">Eigene Rakete</h3>
            <p style="margin:0">Einmal kaufen, für immer fliegen: Erde, Mond und Mars, so oft du willst.</p>
            <button class="btn primary big" id="kaufen" type="button" ${a.korken < RAKETE_PREIS ? 'disabled' : ''}>🚀 Rakete kaufen · ${fmtKorken(RAKETE_PREIS)}${a.korken < RAKETE_PREIS ? `<small>Dir fehlen noch ${fmtKorken(RAKETE_PREIS - a.korken)}</small>` : ''}</button></div>`}
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelector<HTMLButtonElement>('#kaufen')?.addEventListener('click', async () => {
      if (busy || !confirm(`Eine eigene Rakete für ${RAKETE_PREIS} Korken kaufen?`)) return;
      busy = true;
      try { await korkenCall('/api/rakete/kaufen'); toast('🚀 Die Rakete gehört dir! Wohin soll es gehen?', 'big'); } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    });
    app.querySelectorAll<HTMLButtonElement>('[data-flug]').forEach((b) => (b.onclick = async () => {
      if (busy) return;
      busy = true;
      const ziel = b.dataset.flug as Ort;
      try {
        // Erst prüfen, ob es geht – das neue Aussehen kommt erst nach der Landung
        const r = await buchen('/api/rakete/fliegen', { ort: ziel });
        await startShow(ziel);
        r();
      } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    }));
  };
  draw();
  return () => { alive = false; };
}


/** Flug oder Tauchgang beim Server buchen; das neue Konto wird erst nach der Ankunft übernommen. */
async function buchen(url: string, body: object): Promise<() => void> {
  const r = await api<{ me: AccountView }>(url, body);
  return () => patchAccount(r.me);
}

// ---------------------------------------------------------------- Hafen: U-Boot und Meeresgrund
export function renderHafen(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let busy = false;
  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'hafen');
    const unten = a.ort === 'meer';
    const hier = ortInfo(a.ort);
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">⚓ Hafen</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Mit dem eigenen U-Boot geht die ganze Kneipe auf Tauchstation: Fische vorm Fenster, Luftblasen, blaues Licht. Gespielt wird ganz normal weiter – auf dem Parkplatz fährst du dort Mini-U-Boot.</p>
        <div class="ortnow"><span class="oicon">${hier.icon}</span><div><small class="muted">Deine Kneipe steht gerade</small><b>${esc(hier.auf)}</b></div></div></div>
      ${a.uboot
        ? `<div class="card stack center"><div class="bigrakete" aria-hidden="true">${unten ? '🐠' : '🌊'}</div>
            ${unten
              ? '<button class="btn primary big" data-tauch="0" type="button">⬆️ Auftauchen<small>Zurück auf die Erde</small></button>'
              : `<button class="btn primary big" data-tauch="1" type="button">⬇️ Abtauchen<small>Auf den Meeresgrund${a.ort !== 'erde' ? ` (direkt vom ${esc(hier.name)} aus – frag nicht, wie)` : ''}</small></button>`}
            <small class="muted">Tauchen kostet nichts – das U-Boot gehört dir.</small></div>`
        : `<div class="card stack center"><div class="bigrakete" aria-hidden="true">🌊</div>
            <h3 style="margin:0">Eigenes U-Boot</h3>
            <p style="margin:0">Einmal kaufen, für immer tauchen.</p>
            <button class="btn primary big" id="kaufen" type="button" ${a.korken < UBOOT_PREIS ? 'disabled' : ''}>⚓ U-Boot kaufen · ${fmtKorken(UBOOT_PREIS)}${a.korken < UBOOT_PREIS ? `<small>Dir fehlen noch ${fmtKorken(UBOOT_PREIS - a.korken)}</small>` : ''}</button></div>`}
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelector<HTMLButtonElement>('#kaufen')?.addEventListener('click', async () => {
      if (busy || !confirm(`Ein eigenes U-Boot für ${UBOOT_PREIS} Korken kaufen?`)) return;
      busy = true;
      try { await korkenCall('/api/uboot/kaufen'); toast('⚓ Das U-Boot gehört dir! Leinen los!', 'big'); } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    });
    app.querySelectorAll<HTMLButtonElement>('[data-tauch]').forEach((b) => (b.onclick = async () => {
      if (busy) return;
      busy = true;
      const ab = b.dataset.tauch === '1';
      try { const r = await buchen('/api/uboot/tauchen', { ab }); await tauchShow(ab); r(); } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    }));
  };
  draw();
  return () => { alive = false; };
}

/** Zeitreise beim Server buchen und mit Animation übernehmen (für den Keller). */
export async function zeitreisen(nach1985: boolean) {
  const r = await buchen('/api/zeitmaschine/reisen', { nach1985 });
  await zeitShow(nach1985);
  r();
}
