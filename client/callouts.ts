// Ansagen (Treffer, Leberknaller, Omern, du bist dran …) als Meldungs-Spalte am Rand – wie ein zweiter Chat.
// Auf Wunsch werden sie auch gesprochen.
import { Announcement } from '../shared/types';
import { announceSound } from './sound';
import { esc } from './ui';

export type Callout = Omit<Announcement, 'id'>;

const VOICE_KEY = 'kneipe-voice';
export const voiceSupported = () => typeof window !== 'undefined' && 'speechSynthesis' in window;
export const voiceOn = () => voiceSupported() && localStorage.getItem(VOICE_KEY) === '1';
export function setVoice(on: boolean) {
  localStorage.setItem(VOICE_KEY, on ? '1' : '0');
  if (!on && voiceSupported()) speechSynthesis.cancel();
}

function speak(text: string) {
  if (!voiceOn()) return;
  const clean = text.replace(/[\p{Extended_Pictographic}\u{FE0F}]/gu, '').replace(/\s+/g, ' ').trim();
  if (!clean) return;
  // Lieber die aktuelle Ansage als einen langen Rückstau
  if (speechSynthesis.pending) speechSynthesis.cancel();
  const u = new SpeechSynthesisUtterance(clean);
  u.lang = 'de-DE';
  const voice = speechSynthesis.getVoices().find((v) => v.lang?.toLowerCase().startsWith('de'));
  if (voice) u.voice = voice;
  u.rate = 1.05;
  speechSynthesis.speak(u);
}

/** Kurven-Rufe: eigene Sprüche, die manchmal unter großen Ansagen stehen. */
const CHANTS: [RegExp, string[]][] = [
  [/^\+3/, ['Was für ein Hammer!', 'Die Kurve bebt!', 'Steht auf für die Drei!', 'Ganz Kneipe springt!']],
  [/LEBERKNALLER/, ['Die ganze Kneipe johlt!', 'Das tut der Leber weh!', 'Leberknaller – olé, olé!']],
  [/Abgewehrt/, ['Mauern wie früher!', 'Hinten steht die Null!', 'Nicht mit uns!']],
  [/OMERT/, ['Tresen zu – Pech gehabt!', 'Ganz kalt geomert!']],
  [/GEWINNT/, ['Tresenmeister! Tresenmeister!', 'So sehen Sieger aus!', 'Auswärtssieg am Tresen!']],
  [/Ecken-Bonus/, ['Ecke, Ecke, Ecke!']],
];
function chantFor(text: string): string | null {
  const hit = CHANTS.find(([re]) => re.test(text));
  if (!hit || Math.random() < 0.35) return null;
  return hit[1][Math.floor(Math.random() * hit[1].length)];
}

/** Höchstens so viele Meldungen stehen gleichzeitig in der Spalte. */
const MAX_SHOWN = 4;

/**
 * Meldungs-Spalte am Rand: Neue Ansagen kommen kurz nacheinander unten dazu, ältere rutschen nach oben
 * und blenden sich nach ein paar Sekunden aus. Nichts davon blockiert Klicks.
 */
export class Callouts {
  private queue: Callout[] = [];
  private timer = 0;
  private lastAt = 0;

  constructor(private box: HTMLElement) {}

  push(c: Callout) {
    if (this.queue.length >= 5 && !c.big) return;
    this.queue.push(c);
    this.pump();
  }

  /** Kleiner Abstand zwischen zwei Meldungen, damit man sie einzeln mitbekommt. */
  private pump() {
    if (this.timer || !this.queue.length) return;
    const wait = Math.max(0, this.lastAt + 450 - Date.now());
    this.timer = window.setTimeout(() => {
      this.timer = 0;
      const c = this.queue.shift();
      if (c) this.show(c);
      this.pump();
    }, wait);
  }

  private show(c: Callout) {
    this.lastAt = Date.now();
    const el = document.createElement('div');
    el.className = `callout ${c.tone}${c.big ? ' big' : ''}`;
    const chant = c.big ? chantFor(c.text) : null;
    el.innerHTML = `<div class="ct">${esc(c.text)}</div>${c.sub ? `<div class="cs">${esc(c.sub)}</div>` : ''}${chant ? `<div class="cc">♪ ${esc(chant)} ♪</div>` : ''}`;
    this.box.appendChild(el);
    while (this.box.children.length > MAX_SHOWN) this.box.firstElementChild!.remove();
    announceSound(c.text);
    if (c.big) speak(c.sub ? `${c.text}. ${c.sub}` : c.text);
    window.setTimeout(() => {
      el.classList.add('gone');
      window.setTimeout(() => el.remove(), 450);
    }, c.big ? 5200 : 4000);
  }

  clear() {
    clearTimeout(this.timer);
    this.timer = 0;
    this.queue = [];
    this.box.innerHTML = '';
  }
}
