// Kneipenkatze „Korki“: läuft ab und zu quer über eine Seite. Antippen = streicheln = ein paar Korken (3-mal am Tag).
// Wann sie kommt, sagt der Server. In Spielen (alles mit Spielfeld) bleibt sie weg, damit sie nicht stört.
import { api, currentAccount, onAuth } from './auth';
import { korkenCall } from './shop';
import { toast } from './ui';

interface Plan { token: string; in: number; dauer: number; n: number }
let timer = 0;
let el: HTMLButtonElement | null = null;
let fuer = '';

const later = (ms: number) => { clearTimeout(timer); timer = window.setTimeout(plan, ms); };

async function plan() {
  clearTimeout(timer);
  const a = currentAccount();
  if (!a) return;
  let k: Plan | null;
  try { k = (await api<{ katze: Plan | null }>('/api/katze')).katze; } catch { return later(5 * 60_000); }
  if (!k) return later(60 * 60_000); // heute keine Katze mehr – später nochmal schauen (neuer Tag)
  const plan = k;
  timer = window.setTimeout(() => zeigen(plan), plan.in);
}

function zeigen(k: Plan) {
  const ende = Date.now() + k.dauer;
  const danach = () => later(Math.max(1500, ende - Date.now() + 1500));
  // Nicht mitten ins Spiel, nicht in einen versteckten Tab
  if (!currentAccount() || document.hidden || document.querySelector('canvas') || el) return danach();
  const vonLinks = Math.random() < 0.5;
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `kneipenkatze ${vonLinks ? 'rechts' : 'links'}`;
  b.setAttribute('aria-label', 'Kneipenkatze Korki – streicheln');
  b.innerHTML = '<span class="kkopf">🐈</span><span class="kblase">Miau?</span>';
  b.style.top = `${30 + Math.random() * 55}%`;
  b.style.setProperty('--dauer', `${Math.max(6, Math.min(16, k.dauer / 1000 - 2))}s`);
  document.body.append(b);
  el = b;
  const weg = () => { b.remove(); if (el === b) el = null; };
  b.addEventListener('animationend', (e) => { if (e.target === b) { weg(); danach(); } });
  b.onclick = async () => {
    if (b.classList.contains('gestreichelt')) return;
    b.classList.add('gestreichelt');
    b.querySelector('.kblase')!.textContent = 'Schnurr ❤️';
    try {
      const r = await korkenCall<{ korken: number; n: number; total: number; bonus: boolean }>('/api/katze/streicheln', { token: k.token });
      toast(r.bonus ? `🐈 Korki schnurrt! +${r.korken} Korken – dritte Katze heute, mit Bonus! 🎉` : `🐈 Korki schnurrt: +${r.korken} Korken (${r.n}/3 heute)`, r.bonus ? 'big' : 'info');
    } catch (e) { toast((e as Error).message, 'error'); }
    setTimeout(weg, 900);
    later(3000);
  };
}

export function initKatze() {
  const check = () => {
    const id = currentAccount()?.id ?? '';
    if (id === fuer) return;
    fuer = id;
    el?.remove(); el = null;
    if (id) later(2000); else clearTimeout(timer);
  };
  onAuth(check);
  check();
}
