// Wetter über der ganzen Seite (nur auf der Erde): Regen, Schnee, Gewitterblitze, Hitzeflimmern. Nebel gibt es nur auf dem Parkplatz.
// Für alle gleich (shared/wetter.ts rechnet es aus der Uhrzeit aus). Abschaltbar; bei „weniger Bewegung“ steht alles still.
// Blitze: höchstens einer alle paar Sekunden (weit unter der Warngrenze von 3 Blitzen pro Sekunde).
import { WETTER_MS, wetterAm } from '../shared/wetter';
import { onAuth } from './auth';
import { onTicker, ticker } from './ticker';
import { onOrt, ortJetzt } from './weltraum';

const KEY = 'kneipe-wetter-aus';
export const wetterAus = () => localStorage.getItem(KEY) === '1';
let layer: HTMLElement | null = null;
let timer = 0;

/** Wetter jetzt – mit dem, was der Betreiber eingestellt hat. */
export const aktuellesWetter = () => wetterAm(Date.now(), ticker()?.wetter);

function paint() {
  const w = aktuellesWetter();
  const zeigen = ortJetzt() === 'erde' && !wetterAus();
  const root = document.documentElement;
  for (const c of [...root.classList]) if (c.startsWith('wetter-')) root.classList.remove(c);
  if (zeigen) root.classList.add(`wetter-${w.id}`);
  if (!layer) {
    layer = document.createElement('div');
    layer.id = 'wetter';
    layer.setAttribute('aria-hidden', 'true');
    document.body.prepend(layer);
  }
  // Nebel nur auf dem Parkplatz, nicht über der Seite
  const art = zeigen && ['regen', 'gewitter', 'schnee', 'hitze'].includes(w.id) ? w.id : '';
  if (layer.dataset.art !== art) {
    layer.dataset.art = art;
    layer.innerHTML = art === 'regen' || art === 'gewitter' ? '<i class="w-regen a"></i><i class="w-regen b"></i>' + (art === 'gewitter' ? '<i class="w-blitz"></i>' : '')
      : art === 'schnee' ? '<i class="w-schnee a"></i><i class="w-schnee b"></i><i class="w-schnee c"></i>'
      : art === 'hitze' ? '<i class="w-hitze"></i>' : '';
  }
  // Wetterzeile auf der Startseite gleich mit erneuern
  const z = document.querySelector('.wetterzeile');
  if (z) z.outerHTML = wetterZeile();
  // Pünktlich zum nächsten Wetterwechsel neu zeichnen
  clearTimeout(timer);
  timer = window.setTimeout(paint, Math.min(WETTER_MS, w.bis - Date.now() + 1000));
}

export function setWetterAus(aus: boolean) {
  if (aus) localStorage.setItem(KEY, '1'); else localStorage.removeItem(KEY);
  paint();
}

/** Zeile für die Startseite: Wetter, Temperatur, was es bewirkt. */
export function wetterZeile(): string {
  if (ortJetzt() !== 'erde') return '';
  const w = aktuellesWetter();
  const bis = new Date(w.bis).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' });
  return `<div class="wetterzeile"><span class="wicon" aria-hidden="true">${w.icon}</span><span><b>${w.name} · ${w.temp} °C</b><small>${w.text} · ${w.gemacht ? `vom Wirt bestellt bis ${bis} Uhr` : `bis ${bis} Uhr`}</small></span>
    <button class="btn small ghost" id="wetterfx" type="button" title="Regen, Schnee und Blitze über der Seite">${wetterAus() ? '✨ Effekte an' : '🚫 Effekte aus'}</button></div>`;
}

export function initWetter() {
  paint();
  onAuth(paint);
  onOrt(paint);
  onTicker(paint);
  // Knopf „Effekte an/aus“ in der Wetterzeile (die Zeile wird öfter neu gezeichnet)
  document.addEventListener('click', (e) => { if ((e.target as HTMLElement).closest?.('#wetterfx')) setWetterAus(!wetterAus()); });
}
