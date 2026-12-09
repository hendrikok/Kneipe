// Kleine UI-Helfer für alle Bildschirme.
import { Team } from '../shared/types';
import { WETTE, type WettView } from '../shared/korken';

/** Knopftext als Symbol + Wort, damit am Handy nur das Symbol bleibt ("🎵 Musik" → 🎵). */
export function iconLabel(text: string, extra = ''): string {
  const i = text.indexOf(' ');
  if (i < 0) return esc(text) + extra;
  return `<span class="ic">${esc(text.slice(0, i))}</span><span class="lb">${esc(text.slice(i + 1))}</span>${extra}`;
}

export const esc = (s: string) =>
  s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export const TEAM_NAME: Record<Team, string> = { rot: 'Rot', blau: 'Blau' };


let toastBox: HTMLElement | null = null;
export function toast(text: string, kind: 'big' | 'error' | 'info' = 'big') {
  if (!toastBox || !document.body.contains(toastBox)) {
    toastBox = document.createElement('div');
    toastBox.id = 'toasts';
    document.body.appendChild(toastBox);
  }
  const el = document.createElement('div');
  el.className = `toast ${kind}`;
  el.textContent = text;
  toastBox.appendChild(el);
  setTimeout(() => el.remove(), kind === 'big' ? 1900 : 2600);
}

export const CAP_SVG = `<svg class="cap" viewBox="0 0 60 60" aria-hidden="true"><defs><radialGradient id="cg" cx=".35" cy=".35"><stop offset="0" stop-color="#fff6d0"/><stop offset=".55" stop-color="#d9b24a"/><stop offset="1" stop-color="#8a6a1c"/></radialGradient></defs><path fill="url(#cg)" stroke="#5c4410" d="${(() => {
  let d = '';
  for (let i = 0; i <= 42; i++) {
    const a = (i / 42) * Math.PI * 2, r = i % 2 ? 28 : 25;
    d += `${i ? 'L' : 'M'}${(30 + Math.cos(a) * r).toFixed(1)} ${(30 + Math.sin(a) * r).toFixed(1)}`;
  }
  return d + 'Z';
})()}"/><circle cx="30" cy="30" r="15" fill="#e0322a"/><circle cx="26" cy="26" r="4" fill="rgba(255,255,255,.35)"/></svg>`;

/** Gezeichneter Kronkorken als Symbol der Währung (so groß wie die Schrift drumherum). */
export const KK = `<svg class="kk" viewBox="0 0 60 60" role="img" aria-label="Korken"><path fill="#e2bb52" stroke="#5c4410" stroke-width="3" d="${(() => {
  let d = '';
  for (let i = 0; i <= 42; i++) {
    const a = (i / 42) * Math.PI * 2, r = i % 2 ? 28 : 24.5;
    d += `${i ? 'L' : 'M'}${(30 + Math.cos(a) * r).toFixed(1)} ${(30 + Math.sin(a) * r).toFixed(1)}`;
  }
  return d + 'Z';
})()}"/><circle cx="30" cy="30" r="15" fill="#e0322a" stroke="#7a1410" stroke-width="2"/><circle cx="25" cy="25" r="4.5" fill="rgba(255,255,255,.4)"/></svg>`;
/** Betrag mit gezeichnetem Kronkorken (für HTML; in reinem Text fmtKorken). */
export const kk = (n: number) => `<span class="kkn">${Math.round(n).toLocaleString('de-DE')}${KK}</span>`;

/** Logo im Stil des Bretts: LEBER fett, SCHUSS dünn. */
export const LOGO = `<div class="brand"><span class="leber">LEBER</span><span class="schuss">SCHUSS</span></div>`;

/** Segment-Umschalter. Auswahl über data-seg="<name>" data-val="<wert>". */
/** Schieberegler mit Wertanzeige (z. B. Schluckgröße). */
export function slider(name: string, value: number, min: number, max: number, unit = '', disabled = false): string {
  return `<div class="slider"><input type="range" data-range="${name}" min="${min}" max="${max}" step="1" value="${value}" ${disabled ? 'disabled' : ''} aria-label="${name}">
    <output data-range-out="${name}">${value}${unit}</output></div>`;
}

/** Regler verdrahten: beim Ziehen nur die Anzeige, beim Loslassen speichern. */
export function wireSliders(root: ParentNode, onChange: (name: string, value: number) => void, unit = '') {
  root.querySelectorAll<HTMLInputElement>('input[data-range]').forEach((el) => {
    const out = root.querySelector(`[data-range-out="${el.dataset.range}"]`);
    el.oninput = () => { if (out) out.textContent = el.value + unit; };
    el.onchange = () => onChange(el.dataset.range!, Number(el.value));
  });
}

export function segmented(name: string, options: { value: string; label: string }[], current: string, disabled = false): string {
  return `<div class="seg ${disabled ? 'disabled' : ''}" role="group">${options
    .map((o) => `<button type="button" class="${o.value === current ? 'on' : ''}" data-seg="${name}" data-val="${o.value}" ${disabled ? 'disabled' : ''}>${esc(o.label)}</button>`)
    .join('')}</div>`;
}

/** Plus/Minus-Feld. Buttons tragen data-step="<name>" data-delta="±1". */
export function stepper(name: string, value: number, min: number, max: number, disabled = false): string {
  return `<div class="stepper ${disabled ? 'disabled' : ''}">
    <button type="button" data-step="${name}" data-delta="-1" ${disabled || value <= min ? 'disabled' : ''} aria-label="weniger">−</button>
    <span class="val">${value}</span>
    <button type="button" data-step="${name}" data-delta="1" ${disabled || value >= max ? 'disabled' : ''} aria-label="mehr">+</button>
  </div>`;
}

/** Verdrahtet Segment- und Stepper-Buttons innerhalb von root. */
export function wireControls(root: ParentNode, onSeg: (name: string, val: string) => void, onStep: (name: string, delta: number) => void) {
  root.querySelectorAll<HTMLButtonElement>('[data-seg]').forEach((b) => (b.onclick = () => onSeg(b.dataset.seg!, b.dataset.val!)));
  root.querySelectorAll<HTMLButtonElement>('[data-step]').forEach((b) => (b.onclick = () => onStep(b.dataset.step!, Number(b.dataset.delta))));
}

// ---------------------------------------------------------------- Kurven-Deko (alles eigene Motive, keine echten Logos)

/** Fan-Schal mit Fransen, in den Teamfarben gestrickt. */
export const scarf = (text: string) => `<div class="scarf" aria-hidden="true"><span>${esc(text)}</span></div>`;

/** Aufnäher wie am Jackenärmel. */
export const PATCH = `<div class="patch" aria-hidden="true"><svg viewBox="0 0 20 20" class="patch-cap"><circle cx="10" cy="10" r="9" fill="#d9b24a" stroke="#5c4410"/><circle cx="10" cy="10" r="5" fill="#e0322a"/></svg><span><b>Leberschuss</b><small>Casuals</small></span></div>`;

const CREST = `<svg viewBox="0 0 120 140" class="crest-svg">
  <path d="M10 8h100v62c0 32-24 52-50 64C34 122 10 102 10 70z" fill="#0b0603"/>
  <path d="M16 14h88v56c0 28-21 46-44 57C37 116 16 98 16 70z" fill="#ff4f5e"/>
  <path d="M60 14h44v56c0 28-21 46-44 57z" fill="#3fc6ff"/>
  <rect x="16" y="14" width="88" height="22" fill="#ffb02e"/>
  <text x="60" y="30" text-anchor="middle" font-family="VT323, monospace" font-size="17" fill="#2a1503">TRESEN-KURVE</text>
  <circle cx="60" cy="74" r="25" fill="#d9b24a" stroke="#0b0603" stroke-width="3" stroke-dasharray="4 3"/>
  <circle cx="60" cy="74" r="14" fill="#e0322a" stroke="#0b0603" stroke-width="2"/>
  <text x="60" y="80" text-anchor="middle" font-family="VT323, monospace" font-size="18" fill="#fff1d6">LS</text>
  <text x="60" y="114" text-anchor="middle" font-family="VT323, monospace" font-size="13" fill="#fff1d6">EST. 2026</text>
</svg>`;

/** Aufkleber an der Kneipenwand – nur auf breiten Bildschirmen. */
export const WALL = `<div class="wall" aria-hidden="true">
  <div class="stk s-round"><b>Kein</b><b>Schluck</b><b>zurück</b></div>
  <div class="stk s-gegen"><small>Gegen</small><b>modernes</b><b>Bier</b></div>
  <div class="stk s-crest">${CREST}</div>
  <div class="stk s-steh"><b>100 %</b><small>Stehplatz</small></div>
  <div class="stk s-aus"><b>Auswärts</b><small>ist Pflicht</small></div>
  <div class="stk s-kork"><small>Korken sind</small><b>kein</b><b>Verbrechen</b></div>
  <div class="stk s-nocol"><small>No colours</small><b>nur Korken</b></div>
  <div class="stk s-tresen"><b>LS</b><small>Tresen-Mob</small></div>
</div>`;

// ---------------------------------------------------------------- Profilbilder
const AVA_COLORS = ['#c0392b', '#2471a3', '#1e8449', '#b9770e', '#7d3c98', '#117a65', '#a04000', '#2e4053'];
/** Profilbild oder – ohne Bild – ein Kreis mit Anfangsbuchstaben. */
export function avatarHtml(name: string, url: string | null | undefined, size: '' | 'small' | 'big' = '', deko = false): string {
  // Profil-Rahmen + Hut aus dem Korken-Shop
  if (deko) return `<span class="avawrap deko ${size}">${avatarHtml(name, url, size)}</span>`;
  if (url) return `<img class="ava ${size}" src="${esc(url)}" alt="" loading="lazy">`;
  let h = 0;
  for (const c of name) h = (h * 31 + c.codePointAt(0)!) >>> 0;
  const initials = name.trim().split(/\s+/).map((w) => [...w][0] ?? '').join('').slice(0, 2).toUpperCase() || '?';
  return `<span class="ava ${size}" style="background:${AVA_COLORS[h % AVA_COLORS.length]}" aria-hidden="true">${esc(initials)}</span>`;
}

/** Eigenes Konto trägt gerade Rahmen + Hut. */
export const ownDeko = (a: { deko?: boolean; items?: string[] } | null | undefined) => !!a?.deko && !!a.items?.includes('deko-hut');

/** Einladung eines Freundes: bleibt stehen, bis man reagiert (oder 45 s). */
/** Stammtisch am Namen als kleines Schild. */
/** Stammtisch-Schild am Namen; mit Wimpel in dessen Farbe. */
/** Abzeichen „Gesucht“ für Spieler mit Kopfgeld. */
export const wantedChip = (pot: number | undefined) => (pot ? ` <span class="wchip" title="Kopfgeld: ${pot} Korken">🎯 Gesucht</span>` : '');
export const tischChip = (t: { icon: string; name: string; color?: string | null } | null | undefined) =>
  t ? `<span class="tchip${t.color ? ' wimpel' : ''}"${t.color ? ` style="--wc:${esc(t.color)}"` : ''}>${t.color ? '🚩 ' : ''}${esc(t.icon)} ${esc(t.name)}</span>` : '';

const INVITE_GAME: Record<string, string> = { maexchen: '🎲 Mäxchen', dart: '🎯 Dart', billard: '🎱 Billard', werbinich: '🤔 Wer bin ich?' };
export function inviteBox(from: string, avatar: string | null, code: string, onJoin: () => void, via?: string, game?: string) {
  document.querySelectorAll('.invitebox').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'invitebox';
  el.setAttribute('role', 'alertdialog');
  el.innerHTML = `${avatarHtml(from, avatar)}<div class="itext"><b>${esc(from)}</b> ${via ? `lädt den Stammtisch ${esc(via)}` : 'lädt dich'} ${game ? `zu ${INVITE_GAME[game] ?? 'einem Spiel'} ein` : 'an den Tisch ein'}<small>${game ? 'Tisch' : 'Raum'} ${esc(code)}</small></div>
    <div class="ibtns"><button class="btn small primary joinbtn" type="button" data-join>Beitreten</button><button class="btn small ghost" type="button" data-no>Später</button></div>`;
  const close = () => el.remove();
  el.querySelector<HTMLButtonElement>('[data-join]')!.onclick = () => { close(); onJoin(); };
  el.querySelector<HTMLButtonElement>('[data-no]')!.onclick = close;
  document.body.append(el);
  setTimeout(close, 45_000);
}

/** Kneipen-Turnier: dein Spiel ist bereit – hinsetzen (sonst gewinnt der andere kampflos). */
export function turnierBox(text: string, onGo: () => void) {
  document.querySelectorAll('.invitebox').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'invitebox turnierbox';
  el.setAttribute('role', 'alertdialog');
  el.innerHTML = `<span class="tbico" aria-hidden="true">🏆</span><div class="itext"><b>${esc(text)}</b><small>Du hast 5 Minuten – sonst gewinnt dein Gegner kampflos.</small></div>
    <div class="ibtns"><button class="btn small primary joinbtn" type="button" data-join>▶ Jetzt spielen</button><button class="btn small ghost" type="button" data-no>Gleich</button></div>`;
  const close = () => el.remove();
  el.querySelector<HTMLButtonElement>('[data-join]')!.onclick = () => { close(); onGo(); };
  el.querySelector<HTMLButtonElement>('[data-no]')!.onclick = close;
  document.body.append(el);
  setTimeout(close, 4 * 60_000);
}

/** Kopfgeld nach einem Spiel: Wer zuerst „Herausfordern“ drückt, bekommt die Schlägerei. */
export function huntBox(wanted: string, avatar: string | null, pot: number, id: string, onGo: () => void) {
  document.querySelectorAll('.invitebox').forEach((x) => x.remove());
  const el = document.createElement('div');
  el.className = 'invitebox huntbox';
  el.dataset.hunt = id;
  el.setAttribute('role', 'alertdialog');
  el.innerHTML = `${avatarHtml(wanted, avatar)}<div class="itext"><b>🎯 ${esc(wanted)} wird gesucht!</b> Kopfgeld ${pot} Korken<small>Wer zuerst drückt, darf ihn herausfordern.</small></div>
    <div class="ibtns"><button class="btn small primary joinbtn" type="button" data-join>🥊 Los!</button><button class="btn small ghost" type="button" data-no>Lassen</button></div>`;
  const close = () => el.remove();
  el.querySelector<HTMLButtonElement>('[data-join]')!.onclick = () => { close(); onGo(); };
  el.querySelector<HTMLButtonElement>('[data-no]')!.onclick = close;
  document.body.append(el);
  setTimeout(close, 60_000);
}

/**
 * Vor dem Neuzeichnen einer Seite aufrufen: Wird dieselbe Seite (gleicher Name) neu gezeichnet – etwa nach einem Klick
 * in den Einstellungen oder einem Update vom Server –, bleibt die Scroll-Position erhalten, statt nach oben zu springen.
 * Wiederhergestellt wird direkt nach dem synchronen Neuzeichnen (Microtask, noch vor dem nächsten Bild).
 */
export function keepScroll(root: HTMLElement, view: string) {
  const old = root.querySelector<HTMLElement>(':scope > .screen');
  const top = old?.dataset.view === view ? old.scrollTop : 0;
  queueMicrotask(() => {
    const s = root.querySelector<HTMLElement>(':scope > .screen');
    if (!s) return;
    s.dataset.view = view;
    if (top) s.scrollTop = top;
  });
}

// ---------------------------------------------------------------- Zuschauer-Wetten
let wettAmount = WETTE.stakes[1]!;
/** Wett-Panel (Totalisator). myName: eigener Name (zum Finden der eigenen Wette); canBet: ich schaue nur zu. */
export function wettHtml(w: WettView, myName: string, canBet: boolean): string {
  const pool = w.options.reduce((n, o) => n + o.sum, 0);
  const left = Math.max(0, Math.ceil((w.closes - Date.now()) / 1000));
  const open = w.result === null && left > 0;
  const mine = w.bets.find((b) => b.name === myName);
  const label = (id: string) => w.options.find((o) => o.id === id)?.label ?? '?';
  const state = w.result === '' ? (pool ? 'Wette aufgehoben – alle Einsätze zurück' : 'Keine Wetten abgegeben')
    : w.result ? `Ausgang: <b>${esc(label(w.result))}</b>`
    : open ? `Wetten noch <b data-wclock="${w.closes}">${left}</b> s offen` : 'Wetten geschlossen – das Spiel läuft';
  const rows = w.options.map((o) => `<li class="${w.result === o.id ? 'won' : ''} ${mine?.option === o.id ? 'mine' : ''}">
      <span class="wl"><b>${esc(o.label)}</b><small>${o.n ? `${o.n} ${o.n === 1 ? 'Wette' : 'Wetten'} · ${kk(o.sum)}` : 'noch keiner'}</small></span>
      <span class="wq" title="Auszahlung je gesetztem Korken">${o.quote ? `×${o.quote.toLocaleString('de-DE')}` : '–'}</span>
      ${open && canBet && !mine ? `<button class="btn small primary" data-wopt="${esc(o.id)}" type="button">Setzen</button>` : ''}</li>`).join('');
  let foot = '';
  if (mine) {
    foot = `<p class="wmine">Dein Tipp: ${kk(mine.amount)} auf <b>${esc(label(mine.option))}</b>${mine.win === undefined ? '' : w.result === '' ? ' – zurück' : mine.win ? ` – <b class="wwin">+${kk(mine.win)}</b> gewonnen 🎉` : ' – leider daneben'}</p>`;
  } else if (open && canBet) {
    foot = `<div class="wamt"><span>Einsatz</span>${WETTE.stakes.map((n) => `<button class="btn small ${n === wettAmount ? 'on' : ''}" data-wamt="${n}" type="button">${n}</button>`).join('')}</div>`;
  } else if (!canBet && w.result === null) foot = '<p class="muted small-note" style="margin:0">Wer mitspielt, wettet nicht.</p>';
  return `<div class="wett"><div class="whead"><b>💰 ${esc(w.title)}</b><small>${state} · Topf ${kk(pool)}</small></div>
    <ul class="wopts">${rows}</ul>${foot}
    <p class="muted small-note" style="margin:0">Zuschauer wetten untereinander: Wer richtig liegt, teilt sich den Topf (5 % an die Bank). Ohne Gegenwette gibt es den Einsatz zurück.</p></div>`;
}
/** Knöpfe im Wett-Panel verdrahten. */
export function wireWette(root: HTMLElement, bet: (option: string, amount: number) => void) {
  root.querySelectorAll<HTMLButtonElement>('[data-wamt]').forEach((b) => (b.onclick = () => {
    wettAmount = Number(b.dataset.wamt);
    root.querySelectorAll<HTMLButtonElement>('[data-wamt]').forEach((x) => x.classList.toggle('on', x === b));
  }));
  root.querySelectorAll<HTMLButtonElement>('[data-wopt]').forEach((b) => (b.onclick = () => { b.disabled = true; bet(b.dataset.wopt!, wettAmount); }));
}
// Countdown der Wetten (alle Panels auf der Seite)
setInterval(() => {
  if (document.hidden) return;
  document.querySelectorAll<HTMLElement>('[data-wclock]').forEach((el) => {
    const s = Math.max(0, Math.ceil((Number(el.dataset.wclock) - Date.now()) / 1000));
    el.textContent = String(s);
    if (!s) el.closest('.wett')?.querySelectorAll<HTMLButtonElement>('[data-wopt],[data-wamt]').forEach((b) => (b.disabled = true));
  });
}, 1000);
