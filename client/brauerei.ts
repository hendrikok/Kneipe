// Hausbrauerei unter dem Tresen: Sud ansetzen (Rezept, Malz, Hopfen, Maischtemperatur), warten, abfüllen –
// verkaufen oder als Hausbier an den Zapfhahn hängen (mehr Trinkgeld beim Zapfmeister).
import { BIERE, BRAU, brauSell, fmtKorken, tapBonus, type BierId, type BrauView } from '../shared/korken';
import { api, currentAccount } from './auth';
import { korkenCall, korkenPill } from './shop';
import { WALL, esc, keepScroll, kk, toast } from './ui';

const WORD = ['', 'sehr wenig', 'wenig', 'mittel', 'viel', 'sehr viel'];
const hint = (n: number) => (n <= 2 ? 'wenig' : n >= 4 ? 'viel' : 'mittel');
const left = (t: number) => {
  const s = Math.max(0, Math.ceil((t - Date.now()) / 1000));
  const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60);
  return h ? `${h} h ${m} min` : m ? `${m} min ${s % 60} s` : `${s} s`;
};
const PICK_KEY = 'kneipe-brau-rezept';

export function renderBrauerei(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let v: BrauView | null = null;
  let busy = false;
  let form: number | null = null;
  let pick: BierId = (BIERE.find((b) => b.id === localStorage.getItem(PICK_KEY))?.id) ?? 'helles';
  const set = { malz: 3, hopfen: 3, temp: 66 };

  const load = async () => {
    try { v = await api<BrauView>('/api/brauerei'); } catch (e) { toast((e as Error).message, 'error'); }
    draw();
  };
  const send = async (path: string, body: object, done?: (r: { view: BrauView; got?: number }) => void) => {
    if (busy) return;
    busy = true;
    try {
      const r = await korkenCall<{ view: BrauView; got?: number }>(path, body);
      v = r.view;
      done?.(r);
    } catch (e) { toast((e as Error).message, 'error'); }
    busy = false;
    draw();
  };

  const kessel = (slot: number) => {
    const s = v!.sude.find((x) => x.slot === slot);
    if (!s) {
      if (form === slot) return brewForm(slot);
      return `<div class="card stack kessel empty"><div class="hrow"><b>🛢️ Sudkessel ${slot + 1}</b><span class="tag">leer</span></div>
        <button class="btn primary" type="button" data-new="${slot}">🔥 Neuen Sud ansetzen</button></div>`;
    }
    const r = BIERE.find((b) => b.id === s.bier)!;
    const ready = Date.now() >= s.ready;
    const pct = Math.min(100, Math.round(((Date.now() - s.started) / (s.ready - s.started)) * 100));
    return `<div class="card stack kessel ${ready ? 'ready' : ''}"><div class="hrow"><b>🛢️ Sudkessel ${slot + 1}: ${r.icon} ${esc(r.name)}</b>${ready ? `<span class="tag">Güte ${s.quality} %</span>` : ''}</div>
      ${ready
        ? `<p style="margin:0">Fertig! ${s.quality >= 95 ? '🏅 Ein Meisterstück.' : s.quality >= 80 ? 'Schmeckt richtig gut.' : s.quality >= 60 ? 'Trinkbar.' : 'Naja … war wohl nicht ganz das Rezept.'}</p>
          <div class="row"><button class="btn primary" type="button" data-sell="${slot}">💰 Verkaufen · +${fmtKorken(brauSell(r, s.quality))}</button>
            <button class="btn" type="button" data-tap="${slot}">🍺 An den Zapfhahn</button></div>
          <small class="muted">Am Zapfhahn: ${BRAU.tapServes} Gäste lang +${Math.round(tapBonus(s.quality) * 100)} % Trinkgeld beim Zapfmeister${v!.tap ? ' (ersetzt das jetzige Hausbier)' : ''}.</small>`
        : `<div class="progress"><div style="width:${pct}%"></div></div><small class="muted">Gärt noch <span data-brclock="${s.ready}">${left(s.ready)}</span> · die Güte zeigt sich beim Abfüllen</small>
          <button class="btn small ghost" type="button" data-dump="${slot}">Wegschütten</button>`}</div>`;
  };

  const brewForm = (slot: number) => {
    const r = BIERE.find((b) => b.id === pick)!;
    const best = v!.best[r.id];
    return `<div class="card stack kessel form"><div class="hrow"><b>🛢️ Sudkessel ${slot + 1}: neuer Sud</b><button class="btn small ghost" type="button" id="brcancel">✕</button></div>
      <div class="bierpick">${BIERE.map((b) => {
        const locked = v!.brewed < b.unlock;
        return `<button type="button" class="bierbtn ${b.id === pick ? 'on' : ''}" data-bier="${b.id}" ${locked ? 'disabled' : ''}><span>${locked ? '🔒' : b.icon}</span><b>${esc(b.name)}</b>
          <small>${locked ? `ab ${b.unlock} Suden` : `${b.cost} Korken · ${b.hours} h`}</small></button>`;
      }).join('')}</div>
      <p class="muted" style="margin:0">${r.icon} <b>${esc(r.name)}</b>: ${esc(r.text)}. Tipp vom Braumeister: ${hint(r.malz)} Malz, ${hint(r.hopfen)} Hopfen, um die ${Math.round(r.temp / 5) * 5} °C.
        Verkauf bis ${fmtKorken(r.sell)}${best ? ` · dein bester Sud: ${best} %` : ''}.</p>
      <label class="field" for="brmalz">Malz: <b id="brmalzv">${WORD[set.malz]}</b></label><input id="brmalz" type="range" min="1" max="5" step="1" value="${set.malz}">
      <label class="field" for="brhopfen">Hopfen: <b id="brhopfenv">${WORD[set.hopfen]}</b></label><input id="brhopfen" type="range" min="1" max="5" step="1" value="${set.hopfen}">
      <label class="field" for="brtemp">Maischtemperatur: <b id="brtempv">${set.temp} °C</b></label><input id="brtemp" type="range" min="${BRAU.temp.min}" max="${BRAU.temp.max}" step="1" value="${set.temp}">
      <button class="btn primary big" type="button" id="brgo" data-slot="${slot}">🔥 Brauen · ${r.cost} Korken · ${r.hours} ${r.hours === 1 ? 'Stunde' : 'Stunden'}</button></div>`;
  };

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, 'brauerei');
    if (!v) { app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`; return; }
    const tapR = v.tap ? BIERE.find((b) => b.id === v!.tap!.bier)! : null;
    const nextKessel = BRAU.kessel[v.kessel];
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🛢️ Hausbrauerei</h2>${korkenPill(a)}</div>
        <p class="muted" style="margin:0">Unter dem Tresen braust du dein eigenes Bier. Je näher Malz, Hopfen und Temperatur am Rezept liegen, desto besser wird es.
          Fertiges Bier verkaufst du oder hängst es an den Zapfhahn – dann geben deine Gäste mehr Trinkgeld. Neue Rezepte gibt es mit Erfahrung.</p>
        <p style="margin:0">🍺 ${v.brewed} ${v.brewed === 1 ? 'Sud' : 'Sude'} gebraut</p>
        <div class="taphahn ${v.tap ? 'on' : ''}">${v.tap && tapR ? `🚰 Am Zapfhahn: <b>${tapR.icon} ${esc(tapR.name)}</b> (Güte ${v.tap.quality} %) · noch ${v.tap.left} Gäste · +${Math.round(tapBonus(v.tap.quality) * 100)} % Trinkgeld` : '🚰 Am Zapfhahn: nur das normale Fassbier'}</div>
      </div>
      ${Array.from({ length: v.kessel }, (_, i) => kessel(i)).join('')}
      ${nextKessel !== undefined ? `<div class="card stack"><button class="btn" type="button" id="brbuy">🛢️ ${v.kessel + 1}. Sudkessel kaufen · ${kk(nextKessel)}</button></div>` : ''}
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelectorAll<HTMLButtonElement>('[data-new]').forEach((b) => (b.onclick = () => { form = Number(b.dataset.new); draw(); }));
    app.querySelector<HTMLButtonElement>('#brcancel')?.addEventListener('click', () => { form = null; draw(); });
    app.querySelectorAll<HTMLButtonElement>('[data-bier]').forEach((b) => (b.onclick = () => { pick = b.dataset.bier as BierId; localStorage.setItem(PICK_KEY, pick); draw(); }));
    const slider = (id: 'malz' | 'hopfen' | 'temp') => {
      const el = app.querySelector<HTMLInputElement>(`#br${id}`);
      if (!el) return;
      el.oninput = () => {
        set[id] = Number(el.value);
        app.querySelector(`#br${id}v`)!.textContent = id === 'temp' ? `${set.temp} °C` : WORD[set[id]];
      };
    };
    slider('malz'); slider('hopfen'); slider('temp');
    app.querySelector<HTMLButtonElement>('#brgo')?.addEventListener('click', (e) => {
      const slot = Number((e.currentTarget as HTMLElement).dataset.slot);
      void send('/api/brauerei/brew', { slot, bier: pick, ...set }, () => { form = null; });
    });
    app.querySelectorAll<HTMLButtonElement>('[data-sell]').forEach((b) => (b.onclick = () => send('/api/brauerei/bottle', { slot: Number(b.dataset.sell), mode: 'verkaufen' })));
    app.querySelectorAll<HTMLButtonElement>('[data-tap]').forEach((b) => (b.onclick = () => send('/api/brauerei/bottle', { slot: Number(b.dataset.tap), mode: 'zapfen' }, () => toast('🚰 Hausbier hängt am Zapfhahn!', 'info'))));
    app.querySelectorAll<HTMLButtonElement>('[data-dump]').forEach((b) => (b.onclick = () => { if (confirm('Den Sud wirklich wegschütten? Die Zutaten sind dann weg.')) void send('/api/brauerei/dump', { slot: Number(b.dataset.dump) }); }));
    app.querySelector<HTMLButtonElement>('#brbuy')?.addEventListener('click', () => {
      if (nextKessel !== undefined && confirm(`Einen ${v!.kessel + 1}. Sudkessel für ${nextKessel} Korken kaufen?`)) void send('/api/brauerei/kessel', {});
    });
  };

  draw();
  void load();
  const clock = setInterval(() => {
    if (document.hidden) return;
    let redraw = false;
    app.querySelectorAll<HTMLElement>('[data-brclock]').forEach((el) => {
      const t = Number(el.dataset.brclock);
      el.textContent = left(t);
      if (t <= Date.now()) redraw = true;
    });
    if (redraw && form === null) draw();
  }, 1000);
  return () => { alive = false; clearInterval(clock); };
}
