// Echt-Bier: statt Minispiel in echt trinken (0,2-, 0,33- oder 0,5-Flasche) und danach angeben, wie viel man getrunken hat.
// Ein echter Schluck ist so groß, wie man ihn nimmt – keine Grenze. Optional: ein Foto als Beweis für die
// anderen (auf Wunsch mit Pegel-Messung als Hilfe). Das Foto wird nirgends gespeichert.
import { BOTTLE_ML, PROOF_MAX, bottleLabel, type ProofMsg, type VoteView } from '../shared/types';
import { esc } from './ui';

/** Grobe Form einer Flasche: bis zur Schulter steckt der Großteil drin (bei 0,33 l ≈ 280 ml), der Rest im Hals. */
const BODY_SHARE = 280 / 330;
/** Wie hoch der gefüllte Hals über der Schulter ist, im Verhältnis zur Körperhöhe (Schätzung). */
const NECK_RATIO = 0.45;

export interface RealDrinkOptions {
  /** Wie viele echte Schlücke ich jetzt nehme. */
  sips: number;
  /** Bierstand vorher (0–1 einer Flasche). */
  beer: number;
  /** Flaschengröße der Gruppe in ml (Standard 330). */
  bottle?: number;
  /** Eintragen (Restmenge, Foto, Schlücke bis die Flasche leer war, am Foto gemessene Menge); Fehlertext zurück, wenn der Server ablehnt. */
  submit: (leftMl: number, photo: string | null, sipsUsed: number, measured: number | null) => Promise<string | null>;
}

/** Restmenge aus drei angetippten Punkten (Boden, Schulter, Pegel) – Projektion, damit schräge Fotos auch gehen. */
export function mlFromPoints(b: { x: number; y: number }, s: { x: number; y: number }, p: { x: number; y: number }, bottle: number = BOTTLE_ML): number {
  const BODY_ML = Math.round(bottle * BODY_SHARE);
  const ax = s.x - b.x, ay = s.y - b.y;
  const len2 = ax * ax + ay * ay;
  if (len2 < 25) return NaN;
  const t = ((p.x - b.x) * ax + (p.y - b.y) * ay) / len2;
  if (t <= 0) return 0;
  if (t <= 1) return Math.round(BODY_ML * t);
  return Math.round(BODY_ML + (bottle - BODY_ML) * Math.min(1, (t - 1) / NECK_RATIO));
}

/** Füllhöhe im Flaschenbild (0–1) passend zum Modell oben. */
function levelOf(ml: number, bottle: number) {
  const BODY_ML = bottle * BODY_SHARE;
  const body = 0.62; // Anteil der Bildhöhe bis zur Schulter
  return ml <= BODY_ML ? (ml / BODY_ML) * body : body + ((ml - BODY_ML) / (bottle - BODY_ML)) * (0.9 - body);
}

const BOTTLE_PATH = 'M22 4 h16 v22 c0 10 14 14 14 30 v88 a8 8 0 0 1 -8 8 h-28 a8 8 0 0 1 -8 -8 v-88 c0 -16 14 -20 14 -30 z';

export class RealDrinkPanel {
  private root: HTMLElement;
  private range: HTMLInputElement;
  private num: HTMLInputElement;
  /** Getrunken (ml). */
  private drank = 0;
  /** Vorher in der Flasche (ml). */
  private max: number;
  private used: number;
  private photo: string | null = null;
  /** Am Foto gemessen: so viel getrunken (ml). */
  private measured: number | null = null;
  /** Gegencheck-Hinweis wurde bestätigt (bis sich die Angabe ändert). */
  private warned = false;
  private busy = false;
  private cleanup: (() => void)[] = [];
  private bottle: number;

  constructor(container: HTMLElement, private opts: RealDrinkOptions) {
    this.bottle = opts.bottle || BOTTLE_ML;
    this.max = Math.round(opts.beer * this.bottle);
    this.used = opts.sips;
    const n = opts.sips;
    container.innerHTML = `<div class="realdrink">
      <div class="rd-due">🍺 Nimm jetzt <b>${n} echte${n === 1 ? 'n Schluck' : ' Schlücke'}</b> aus deiner ${bottleLabel(this.bottle)}-Flasche – so groß du willst.</div>
      <div class="rd-main">
        <svg class="rd-bottle" viewBox="0 0 60 156" aria-hidden="true">
          <defs><clipPath id="rdclip"><path d="${BOTTLE_PATH}"/></clipPath></defs>
          <g clip-path="url(#rdclip)"><rect x="0" y="0" width="60" height="156" fill="rgba(255,255,255,0.06)"/>
            <rect class="rd-beer" x="0" width="60" fill="#e8a62a"/><rect class="rd-foam" x="0" width="60" height="4" fill="#fff4d6"/></g>
          <path d="${BOTTLE_PATH}" fill="none" stroke="rgba(255,255,255,0.75)" stroke-width="2"/>
        </svg>
        <div class="rd-ctrl">
          <label class="field" for="rdnum">So viel hast du getrunken</label>
          <div class="rd-numrow"><input id="rdnum" class="text rd-num" type="number" inputmode="numeric" min="0" max="${this.max}" step="1" value="" placeholder="0"><span>ml</span></div>
          <input class="rd-range" type="range" min="0" max="${this.max}" step="5" value="0" aria-label="Getrunken in ml">
          <small class="muted rd-left"></small>
          <div class="rd-empty hidden"><span>Flasche leer nach</span>
            <button class="btn small ghost" data-used="-1" type="button">−</button><b class="rd-used"></b>
            <button class="btn small ghost" data-used="1" type="button">+</button><span>von ${n} ${n === 1 ? 'Schluck' : 'Schlücken'} – den Rest trinkt dein Partner</span></div>
          <div class="row rd-btns">
            <button class="btn small" data-photo type="button">📷 Beweisfoto (optional)</button>
            <button class="btn small primary" data-ok type="button" disabled>✓ Eintragen</button>
          </div>
          <label class="rd-send hidden"><input type="checkbox" checked> 📸 Foto den anderen zeigen – sie stimmen ab, ob die Angabe stimmt</label>
          <div class="rd-warn hidden"><p></p><div class="row"><button class="btn small" data-fix type="button">Angabe ändern</button><button class="btn small primary" data-sure type="button">Ja, bestätigen</button></div></div>
          <img class="rd-thumb hidden" alt="Dein Beweisfoto">
          <div class="rd-err"></div>
        </div>
      </div>
      <input class="hidden" type="file" accept="image/*" capture="environment">
    </div>`;
    this.root = container.querySelector('.realdrink')!;
    this.range = this.root.querySelector('.rd-range')!;
    this.num = this.root.querySelector('.rd-num')!;
    this.range.oninput = () => this.set(Number(this.range.value));
    this.num.oninput = () => this.set(this.num.value === '' ? 0 : Number(this.num.value), true);
    this.num.onkeydown = (e) => { if (e.key === 'Enter') this.send(); };
    this.root.querySelectorAll<HTMLButtonElement>('[data-used]').forEach((b) => (b.onclick = () => {
      this.used = Math.max(1, Math.min(n, this.used + Number(b.dataset.used)));
      this.paintUsed();
    }));
    this.root.querySelector<HTMLButtonElement>('[data-ok]')!.onclick = () => this.send();
    this.root.querySelector<HTMLButtonElement>('[data-sure]')!.onclick = () => { this.warned = true; this.hideWarn(); this.send(); };
    this.root.querySelector<HTMLButtonElement>('[data-fix]')!.onclick = () => { this.hideWarn(); this.num.focus(); };
    const file = this.root.querySelector<HTMLInputElement>('input[type=file]')!;
    this.root.querySelector<HTMLButtonElement>('[data-photo]')!.onclick = () => file.click();
    file.onchange = () => { const f = file.files?.[0]; file.value = ''; if (f) this.takePhoto(f); };
    this.set(0);
  }

  /** Bierstand vom Server. */
  set beer(v: number) {
    const m = Math.round(v * this.bottle);
    if (m === this.max) return;
    this.max = m;
    this.range.max = this.num.max = String(m);
    if (this.drank > m) this.set(m);
  }

  destroy() {
    this.cleanup.forEach((f) => f());
    this.cleanup = [];
    this.photo = null;
  }

  private set(ml: number, typing = false) {
    const before = this.drank;
    this.drank = Math.max(0, Math.min(this.max, Math.round(Number.isFinite(ml) ? ml : 0)));
    if (this.drank !== before) { this.warned = false; this.hideWarn(); }
    this.range.value = String(this.drank);
    if (!typing || Number(this.num.value) !== this.drank) this.num.value = this.drank ? String(this.drank) : '';
    const left = this.max - this.drank;
    this.root.querySelector('.rd-left')!.textContent = `Noch in der Flasche: ${left} ml (vorher ${this.max} ml)`;
    const h = 156 * levelOf(left, this.bottle);
    const beer = this.root.querySelector<SVGRectElement>('.rd-beer')!;
    beer.setAttribute('y', String(156 - 4 - h));
    beer.setAttribute('height', String(h + 4));
    const foam = this.root.querySelector<SVGRectElement>('.rd-foam')!;
    foam.setAttribute('y', String(156 - 4 - h));
    foam.style.display = left > 0 ? '' : 'none';
    // Flasche leer und mehr als ein Schluck: wie viele hat es gebraucht?
    this.root.querySelector('.rd-empty')!.classList.toggle('hidden', !(left <= 0 && this.opts.sips > 1));
    this.paintUsed();
    this.root.querySelector<HTMLButtonElement>('[data-ok]')!.disabled = this.drank < 1;
  }

  private paintUsed() {
    this.root.querySelector('.rd-used')!.textContent = String(this.used);
  }

  private hideWarn() { this.root.querySelector('.rd-warn')!.classList.add('hidden'); }

  /**
   * Gegencheck: Passt die Angabe zur Messung am Foto? Nur ein Hinweis – entscheiden muss man selbst.
   * Abweichung ab 20 ml bzw. 25 % zählt.
   */
  private check(): string | null {
    if (this.measured == null) return null;
    const m = this.measured, d = this.drank;
    const slack = Math.max(20, m * 0.25);
    if (d > m + slack) return `Der Schluck sieht auf dem Foto kleiner aus als angegeben (Foto ≈ ${m} ml, angegeben ${d} ml). Sicher, dass du ihn so bestätigen möchtest?`;
    if (d < m - slack) return `Auf dem Foto sieht es nach mehr aus, als du angibst (Foto ≈ ${m} ml, angegeben ${d} ml). Sicher, dass du so bestätigen möchtest?`;
    return null;
  }

  private async send() {
    if (this.busy || this.drank < 1) return;
    const sendPhoto = !!this.photo && this.root.querySelector<HTMLInputElement>('.rd-send input')!.checked;
    const hint = sendPhoto && !this.warned ? this.check() : null;
    if (hint) {
      const w = this.root.querySelector('.rd-warn')!;
      w.querySelector('p')!.textContent = `🤔 ${hint}`;
      w.classList.remove('hidden');
      return;
    }
    this.busy = true;
    const btn = this.root.querySelector<HTMLButtonElement>('[data-ok]')!;
    btn.disabled = true;
    const left = this.max - this.drank;
    const err = await this.opts.submit(left, sendPhoto ? this.photo : null, left <= 0 ? this.used : this.opts.sips, sendPhoto ? this.measured : null);
    this.busy = false;
    if (!this.root.isConnected) return;
    btn.disabled = this.drank < 1;
    this.root.querySelector('.rd-err')!.textContent = err ?? '';
  }

  // ------------------------------------------------------------ Foto: Beweis, auf Wunsch mit Pegel-Messung
  private async takePhoto(file: File) {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.src = url;
    try { await img.decode(); } catch { URL.revokeObjectURL(url); this.root.querySelector('.rd-err')!.textContent = 'Das Foto konnte nicht gelesen werden.'; return; }
    const STEPS = ['Pegel markieren – 1/3: Tippe auf den <b>Flaschenboden</b>', '2/3: Tippe auf die <b>Schulter</b> – wo die Flasche schmaler wird', '3/3: Tippe auf den <b>Bierpegel</b> (Oberkante des Biers, ohne Schaum)'];
    const box = document.createElement('div');
    box.className = 'rd-photo';
    box.innerHTML = `<div class="rd-pcard"><p class="rd-step"></p><div class="rd-pwrap"><canvas></canvas></div>
      <p class="rd-res muted"></p><div class="row">
      <button class="btn small ghost" data-cancel type="button">Abbrechen</button>
      <button class="btn small ghost" data-redo type="button">↺ Neu tippen</button>
      <button class="btn small primary" data-use type="button" disabled>Foto verwenden</button></div></div>`;
    document.body.appendChild(box);
    const close = () => { box.remove(); URL.revokeObjectURL(url); };
    this.cleanup.push(close);
    const cv = box.querySelector('canvas')!;
    const maxW = Math.min(window.innerWidth - 40, 520), maxH = window.innerHeight * 0.6;
    const sc = Math.min(maxW / img.naturalWidth, maxH / img.naturalHeight, 1);
    const w = Math.round(img.naturalWidth * sc), h = Math.round(img.naturalHeight * sc);
    const dpr = window.devicePixelRatio || 1;
    cv.width = w * dpr; cv.height = h * dpr;
    cv.style.width = `${w}px`; cv.style.height = `${h}px`;
    const g = cv.getContext('2d')!;
    const pts: { x: number; y: number }[] = [];
    let left = NaN;
    const paint = () => {
      g.setTransform(dpr, 0, 0, dpr, 0, 0);
      g.drawImage(img, 0, 0, w, h);
      const names = ['Boden', 'Schulter', 'Pegel'], cols = ['#5ab0ff', '#ffcf6e', '#6fcf6a'];
      pts.forEach((p, i) => {
        g.strokeStyle = cols[i]; g.fillStyle = cols[i]; g.lineWidth = 2;
        g.beginPath(); g.moveTo(Math.max(0, p.x - 40), p.y); g.lineTo(Math.min(w, p.x + 40), p.y); g.stroke();
        g.beginPath(); g.arc(p.x, p.y, 5, 0, Math.PI * 2); g.fill();
        g.font = '700 12px system-ui'; g.fillText(names[i], Math.min(w - 60, p.x + 44), p.y + 4);
      });
      box.querySelector('.rd-step')!.innerHTML = pts.length < 3 ? STEPS[pts.length] : 'Fertig – passt die Schätzung?';
      const res = box.querySelector('.rd-res')!;
      if (pts.length === 3) {
        left = Math.min(this.max, mlFromPoints(pts[0], pts[1], pts[2], this.bottle));
        res.innerHTML = Number.isFinite(left) ? `≈ <b>${left} ml</b> noch drin → getrunken ≈ <b>${this.max - left} ml</b>` : 'Boden und Schulter liegen zu nah beieinander – neu tippen.';
      } else res.textContent = 'Damit das Spiel deine Angabe gegenchecken kann, markiere den Pegel.';
      box.querySelector<HTMLButtonElement>('[data-use]')!.disabled = !(pts.length === 3 && Number.isFinite(left));
    };
    cv.onpointerdown = (e) => {
      if (pts.length >= 3) return;
      const r = cv.getBoundingClientRect();
      pts.push({ x: e.clientX - r.left, y: e.clientY - r.top });
      paint();
    };
    const keep = () => {
      this.photo = proofImage(img, pts[2], sc);
      this.measured = this.max - left;
      this.warned = false;
      // Noch nichts eingetragen? Dann die Messung vorschlagen – sonst bleibt deine Angabe und wird gegengecheckt
      if (this.drank < 1) this.set(this.measured);
      const thumb = this.root.querySelector<HTMLImageElement>('.rd-thumb')!;
      thumb.src = this.photo;
      thumb.classList.remove('hidden');
      this.root.querySelector('.rd-send')!.classList.remove('hidden');
      close();
    };
    box.querySelector<HTMLButtonElement>('[data-redo]')!.onclick = () => { pts.length = 0; paint(); };
    box.querySelector<HTMLButtonElement>('[data-cancel]')!.onclick = close;
    box.querySelector<HTMLButtonElement>('[data-use]')!.onclick = keep;
    paint();
  }
}

/** Kleines Beweisfoto (max. 360 px) mit eingezeichnetem Pegel. */
function proofImage(img: HTMLImageElement, level: { x: number; y: number } | null, sc: number): string {
  const s = Math.min(1, 360 / Math.max(img.naturalWidth, img.naturalHeight));
  const c = document.createElement('canvas');
  c.width = Math.round(img.naturalWidth * s);
  c.height = Math.round(img.naturalHeight * s);
  const g = c.getContext('2d')!;
  g.drawImage(img, 0, 0, c.width, c.height);
  if (level) {
    const y = (level.y / sc) * s;
    g.strokeStyle = '#6fcf6a';
    g.lineWidth = 3;
    g.setLineDash([8, 5]);
    g.beginPath(); g.moveTo(0, y); g.lineTo(c.width, y); g.stroke();
  }
  for (let q = 0.7; q >= 0.3; q -= 0.1) {
    const w = c.toDataURL('image/webp', q);
    const out = w.startsWith('data:image/webp') ? w : c.toDataURL('image/jpeg', q);
    if (out.length <= PROOF_MAX) return out;
  }
  return c.toDataURL('image/jpeg', 0.25);
}

// ---------------------------------------------------------------- Beweisfotos der anderen und Abstimmung
// Fotos nur im Speicher des Browsers, nie auf dem Server. Spätestens am Spielende (oder beim Verlassen) weg.
const shown = new Set<HTMLElement>();
/** Fotos laufender Abstimmungen (Abstimmungs-id → Nachricht). */
const pending = new Map<string, ProofMsg>();
/** Offene Abstimm-Karten (Abstimmungs-id → Karte). */
const cards = new Map<string, { el: HTMLElement; tick: number }>();

/** Beweisfoto eines Mitspielers kurz einblenden (tippen = schließen). Wer abstimmen darf, bekommt stattdessen die Abstimm-Karte. */
export function showProof(m: ProofMsg, iVote: boolean) {
  if (m.vote) pending.set(m.vote, m);
  if (iVote) return;
  const el = document.createElement('div');
  el.className = 'proofbox';
  el.innerHTML = `<img src="${esc(m.image)}" alt="Beweisfoto von ${esc(m.name)}"><div><b>📸 ${esc(m.name)}</b><small>${m.drank} ml getrunken · noch ${m.left} ml${m.vote ? '<br>Der Tisch stimmt ab, ob das stimmt …' : ''}</small></div>`;
  document.body.appendChild(el);
  shown.add(el);
  const drop = () => { clearTimeout(t); el.remove(); shown.delete(el); };
  const t = setTimeout(drop, 9000);
  el.onclick = drop;
}

function dropCard(id: string) {
  const c = cards.get(id);
  if (c) { clearInterval(c.tick); c.el.remove(); cards.delete(id); }
}

/**
 * Abstimm-Karten passend zum Spielstand: für jede laufende Abstimmung, bei der ich abstimmen darf und es
 * noch nicht getan habe, eine Karte mit Foto, Angabe und 👍/👎. Vorbei → Karte und Foto weg.
 */
export function syncVotes(votes: VoteView[], myId: string, cast: (id: string, ok: boolean) => Promise<string | null>) {
  const live = new Set(votes.map((v) => v.id));
  for (const id of [...pending.keys()]) if (!live.has(id)) pending.delete(id);
  for (const id of [...cards.keys()]) {
    const v = votes.find((x) => x.id === id);
    if (!v || v.voted.includes(myId)) dropCard(id);
  }
  for (const v of votes) {
    if (cards.has(v.id) || !v.voters.includes(myId) || v.voted.includes(myId)) continue;
    const m = pending.get(v.id);
    const el = document.createElement('div');
    el.className = 'votebox';
    el.innerHTML = `${m ? `<img src="${esc(m.image)}" alt="Beweisfoto von ${esc(v.name)}">` : ''}
      <div class="vtext"><b>📸 ${esc(v.name)} sagt: ${v.drank} ml getrunken</b>
        ${v.measured != null ? `<small>Seine eigene Messung am Foto: ≈ ${v.measured} ml</small>` : ''}
        <span>Stimmt die Angabe?</span><small class="vtime"></small>
        <div class="row"><button class="btn small" data-v="1" type="button">👍 Stimmt</button><button class="btn small bad" data-v="0" type="button">👎 Stimmt nicht</button></div>
        <small class="verr"></small></div>`;
    document.body.appendChild(el);
    const time = el.querySelector('.vtime')!;
    const paint = () => { time.textContent = `Noch ${Math.max(0, Math.ceil((v.deadline - Date.now()) / 1000))} s – wer nicht abstimmt, zählt als 👍`; };
    paint();
    const tick = window.setInterval(paint, 1000);
    cards.set(v.id, { el, tick });
    el.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((b) => (b.onclick = async () => {
      el.querySelectorAll<HTMLButtonElement>('[data-v]').forEach((x) => (x.disabled = true));
      const err = await cast(v.id, b.dataset.v === '1');
      if (err) { el.querySelector('.verr')!.textContent = err; if (/vorbei|schon/.test(err)) setTimeout(() => dropCard(v.id), 1500); }
      else dropCard(v.id);
    }));
  }
}

/** Alle Beweisfotos und Abstimm-Karten sofort entfernen (Spielende, Raum verlassen). */
export function clearProofs() {
  shown.forEach((el) => el.remove());
  shown.clear();
  pending.clear();
  for (const id of [...cards.keys()]) dropCard(id);
}
