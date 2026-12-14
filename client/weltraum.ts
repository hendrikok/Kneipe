// Weltraum-Kneipe: Raketenstartplatz (Rakete kaufen, zum Mond oder Mars fliegen) und das Aussehen der ganzen Seite
// je nach Ort (Klasse ort-mond / ort-mars am <html>). Nur Optik – alle Spiele bleiben gleich.
import { ORTE, RAKETE_PREIS, ortInfo, type Ort } from '../shared/weltraum';
import { fmtKorken } from '../shared/korken';
import { api, currentAccount, onAuth, patchAccount } from './auth';
import type { AccountView } from '../shared/types';
import { korkenCall, korkenPill } from './shop';
import { WALL, esc, keepScroll, toast } from './ui';

/** Wo die Kneipe gerade steht (ohne Konto: Erde). */
export const ortJetzt = (): Ort => currentAccount()?.ort ?? 'erde';

function paintOrt() {
  const o = ortJetzt();
  const root = document.documentElement;
  root.classList.toggle('ort-mond', o === 'mond');
  root.classList.toggle('ort-mars', o === 'mars');
}
onAuth(paintOrt);
paintOrt();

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
        <div class="ortnow"><span class="oicon">${hier.icon}</span><div><small class="muted">Deine Kneipe steht gerade auf dem</small><b>${esc(hier.name)}</b></div></div></div>
      ${a.rakete
        ? `<div class="card stack"><h3 style="margin:0">Wohin soll's gehen?</h3>
            <div class="shoplist">${ORTE.map((o) => `<div class="shopitem ${o.id === a.ort ? 'have' : ''}"><span class="sicon">${o.icon}</span><div class="sbody"><b>${esc(o.name)}</b><small>${esc(o.text)}</small></div>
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
        const r = await fetchFlug(ziel);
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

/** Flug beim Server buchen; das zurückgegebene Konto wird erst nach der Landung übernommen. */
async function fetchFlug(ziel: Ort): Promise<() => void> {
  const r = await api<{ me: AccountView }>('/api/rakete/fliegen', { ort: ziel });
  return () => patchAccount(r.me);
}
