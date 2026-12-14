// Eigene Kneipe (Zweigstelle): eröffnen, Name, Wandfarbe, Deko auf 8 Plätzen, eigene Musik.
// Freunde besuchen und einmal am Tag mit einem festen Spruch anstoßen (bringt dem Wirt Korken).
import {
  BAR_NAME_MAX, BAR_PLAETZE, BAR_PREIS, BAR_PROST_KORKEN, DEKO, PROST_SPRUECHE, WAENDE, barNameFehler, deko, type BarListe, type BarView,
} from '../shared/meinekneipe';
import { fmtKorken } from '../shared/korken';
import { api, currentAccount } from './auth';
import { playPlaylist, playlistId } from './music';
import { korkenCall, korkenPill } from './shop';
import { WALL, avatarHtml, esc, keepScroll, toast } from './ui';

const datum = (t: number) => new Date(t).toLocaleDateString('de-DE', { day: 'numeric', month: 'long', year: 'numeric' });
const wann = (t: number) => {
  const m = Math.round((Date.now() - t) / 60_000);
  return m < 1 ? 'gerade eben' : m < 60 ? `vor ${m} Min.` : m < 1440 ? `vor ${Math.round(m / 60)} Std.` : `vor ${Math.round(m / 1440)} Tagen`;
};

/** Die Kneipe als Bild: Neonschild mit Namen, oben 4 Wandplätze, Theke, unten 4 Bodenplätze. */
function szene(v: BarView, edit: boolean): string {
  const w = WAENDE.find((x) => x.id === v.wand) ?? WAENDE[0];
  const platz = (i: number) => {
    const d = deko(v.plaetze[i]);
    return `<${edit ? 'button type="button"' : 'div'} class="bplatz ${d ? 'voll' : ''} ${i < BAR_PLAETZE / 2 ? 'wand' : 'boden'}" data-platz="${i}" title="${d ? esc(d.name) : 'Leerer Platz'}">
      ${d ? `<span class="bdeko d-${d.id}">${d.icon}</span>` : edit ? '<span class="bleer">＋</span>' : ''}</${edit ? 'button' : 'div'}>`;
  };
  const half = BAR_PLAETZE / 2;
  return `<div class="barszene" style="--wa:${w.a};--wb:${w.b}">
    <div class="bschild"><span>${esc(v.name)}</span></div>
    <div class="breihe">${Array.from({ length: half }, (_, i) => platz(i)).join('')}</div>
    <div class="btheke" aria-hidden="true"><span>🍺</span><span>🍷</span><span>🥃</span><span>🍺</span></div>
    <div class="breihe">${Array.from({ length: half }, (_, i) => platz(half + i)).join('')}</div>
  </div>`;
}

function gaestebuch(v: BarView): string {
  return `<div class="card stack"><h3 style="margin:0">📖 Gästebuch · ${v.besuche} ${v.besuche === 1 ? 'Prost' : 'Prosts'}</h3>
    ${v.prost.length ? `<ul class="gbuch">${v.prost.map((p) => `<li><b>${esc(p.name)}</b> ${esc(PROST_SPRUECHE[p.spruch] ?? '🍻')}<small>${wann(p.at)}</small></li>`).join('')}</ul>`
      : `<p class="muted" style="margin:0">${v.mein ? 'Noch keiner da. Sag deinen Freunden Bescheid – jedes Prost bringt dir ' + fmtKorken(BAR_PROST_KORKEN) + '.' : 'Noch keiner hat hier angestoßen. Sei der Erste!'}</p>`}</div>`;
}

export function renderMeineKneipe(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let busy = false;
  let liste: BarListe | null = null;
  let besuch: BarView | null = null;
  let platzWahl: number | null = null;

  const load = async () => {
    try { liste = await api<BarListe>('/api/bar'); } catch (e) { toast((e as Error).message, 'error'); }
    draw();
  };
  /** Server-Aufruf, danach neu zeichnen. */
  const call = async (url: string, body: object, ok?: string) => {
    if (busy) return;
    busy = true;
    try {
      const r = await korkenCall<BarListe>(url, body);
      liste = { meine: r.meine, freunde: r.freunde };
      if (ok) toast(ok, 'info');
    } catch (e) { toast((e as Error).message, 'error'); }
    busy = false;
    draw();
  };

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    keepScroll(app, besuch ? `bar-${besuch.id}` : 'meinekneipe');
    if (!liste) { app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`; return; }
    if (besuch) return drawBesuch(besuch);
    const m = liste.meine;
    const freunde = liste.freunde.length
      ? `<div class="shoplist">${liste.freunde.map((f) => `<div class="shopitem"><span class="sicon">${avatarHtml(f.wirt, f.avatar, 'small')}</span><div class="sbody"><b>${esc(f.name)}</b><small>Wirt: ${esc(f.wirt)}${f.online ? ' · 🟢 online' : ''}</small></div>
          <div class="sbuy"><button class="btn small primary" data-besuch="${f.id}" type="button">🚪 Reingehen</button></div></div>`).join('')}</div>`
      : '<p class="muted" style="margin:0">Noch hat keiner deiner Freunde eine eigene Kneipe.</p>';
    const head = `<div class="card stack"><div class="hrow"><h2 style="margin:0">🏠 Eigene Kneipe</h2>${korkenPill(a)}</div>
      <p class="muted" style="margin:0">Deine eigene Zweigstelle: Name, Wandfarbe, Deko und Musik suchst du aus. Freunde können reinschauen und einmal am Tag anstoßen – jedes Prost bringt dir ${fmtKorken(BAR_PROST_KORKEN)}.</p></div>`;
    if (!m) {
      app.innerHTML = `<div class="screen">${WALL}${head}
        <div class="card stack"><h3 style="margin:0">🔑 Kneipe eröffnen</h3>
          <label class="field"><span>Wie soll sie heißen?</span><input id="barname" maxlength="${BAR_NAME_MAX}" placeholder="z. B. Zum durstigen Korken" autocomplete="off"></label>
          <button class="btn primary big" id="eroeffnen" type="button" ${a.korken < BAR_PREIS ? 'disabled' : ''}>🏠 Eröffnen · ${fmtKorken(BAR_PREIS)}${a.korken < BAR_PREIS ? `<small>Dir fehlen noch ${fmtKorken(BAR_PREIS - a.korken)}</small>` : ''}</button></div>
        <div class="card stack"><h3 style="margin:0">🍻 Kneipen deiner Freunde</h3>${freunde}</div>
        <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    } else {
      const wahl = platzWahl !== null ? `<div class="card stack platzwahl"><div class="hrow"><h3 style="margin:0">${platzWahl < BAR_PLAETZE / 2 ? '🖼️ Wandplatz' : '🪑 Bodenplatz'} ${platzWahl + 1}</h3><button class="btn small ghost" id="wahlzu" type="button">✕</button></div>
          ${m.deko.length ? `<div class="dekowahl">${m.deko.map((id) => { const d = deko(id)!; return `<button class="btn ${m.plaetze[platzWahl!] === id ? 'primary' : ''}" data-stelle="${id}" type="button">${d.icon}<small>${esc(d.name)}</small></button>`; }).join('')}
            ${m.plaetze[platzWahl] ? '<button class="btn ghost" data-stelle="" type="button">🧹<small>Wegräumen</small></button>' : ''}</div>` : '<p class="muted" style="margin:0">Du hast noch keine Deko. Kauf unten welche!</p>'}</div>` : '';
      app.innerHTML = `<div class="screen">${WALL}${head}
        <div class="card stack">${szene(m, true)}<small class="muted center">Seit ${datum(m.seit)} geöffnet · Tipp auf einen Platz, um etwas hinzustellen.</small></div>
        ${wahl}
        <div class="card stack"><h3 style="margin:0">🎨 Einrichten</h3>
          <label class="field"><span>Name</span><span class="hrow" style="gap:8px"><input id="barname" maxlength="${BAR_NAME_MAX}" value="${esc(m.name)}" autocomplete="off"><button class="btn small" id="namesave" type="button">Speichern</button></span></label>
          <div><b>Wandfarbe</b><div class="wandwahl">${WAENDE.map((w) => `<button class="wfarbe ${w.id === m.wand ? 'on' : ''}" data-wand="${w.id}" type="button" style="--wa:${w.a};--wb:${w.b}" title="${esc(w.name)}"><span>${esc(w.name)}</span></button>`).join('')}</div></div>
          <label class="field"><span>🎵 Musik (Link zu einer Spotify-Playlist)</span><span class="hrow" style="gap:8px"><input id="barmusik" placeholder="https://open.spotify.com/playlist/…" value="${m.musik ? `https://open.spotify.com/playlist/${m.musik}` : ''}" autocomplete="off"><button class="btn small" id="musiksave" type="button">Speichern</button></span>
            <small class="muted">Freunde können die Musik deiner Kneipe mit einem Knopf abspielen.</small></label></div>
        <div class="card stack"><h3 style="margin:0">🛒 Deko kaufen</h3>
          <div class="shoplist">${DEKO.map((d) => { const hat = m.deko.includes(d.id); return `<div class="shopitem ${hat ? 'have' : ''}"><span class="sicon">${d.icon}</span><div class="sbody"><b>${esc(d.name)}</b></div>
            <div class="sbuy">${hat ? '<span class="tag">gekauft ✓</span>' : `<button class="btn small primary" data-kauf="${d.id}" type="button" ${a.korken < d.preis ? 'disabled' : ''}>${fmtKorken(d.preis)}</button>`}</div></div>`; }).join('')}</div></div>
        ${gaestebuch(m)}
        <div class="card stack"><h3 style="margin:0">🍻 Kneipen deiner Freunde</h3>${freunde}</div>
        <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    }
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    app.querySelector<HTMLButtonElement>('#eroeffnen')?.addEventListener('click', () => {
      const name = app.querySelector<HTMLInputElement>('#barname')!.value.trim();
      const f = barNameFehler(name);
      if (f) return toast(f, 'error');
      if (!confirm(`„${name}“ für ${BAR_PREIS} Korken eröffnen?`)) return;
      void call('/api/bar/eroeffnen', { name }, `🏠 „${name}“ hat geöffnet! Jetzt noch einrichten.`);
    });
    app.querySelector<HTMLButtonElement>('#namesave')?.addEventListener('click', () => void call('/api/bar/aendern', { name: app.querySelector<HTMLInputElement>('#barname')!.value }, '✏️ Neuer Name hängt draußen.'));
    app.querySelector<HTMLButtonElement>('#musiksave')?.addEventListener('click', () => {
      const raw = app.querySelector<HTMLInputElement>('#barmusik')!.value.trim();
      const id = raw ? playlistId(raw) : '';
      if (id === null) return toast('Das ist kein Link zu einer Spotify-Playlist.', 'error');
      void call('/api/bar/aendern', { musik: id }, id ? '🎵 Die Musik läuft jetzt in deiner Kneipe.' : '🔇 Keine eigene Musik mehr.');
    });
    app.querySelectorAll<HTMLButtonElement>('[data-wand]').forEach((b) => (b.onclick = () => void call('/api/bar/aendern', { wand: b.dataset.wand })));
    app.querySelectorAll<HTMLButtonElement>('[data-kauf]').forEach((b) => (b.onclick = () => {
      const d = deko(b.dataset.kauf)!;
      if (confirm(`${d.icon} ${d.name} für ${d.preis} Korken kaufen?`)) void call('/api/bar/deko', { id: d.id }, `${d.icon} ${d.name} steht jetzt in deiner Kneipe.`);
    }));
    app.querySelectorAll<HTMLButtonElement>('button[data-platz]').forEach((b) => (b.onclick = () => { platzWahl = Number(b.dataset.platz); draw(); app.querySelector('.platzwahl')?.scrollIntoView({ block: 'nearest', behavior: 'smooth' }); }));
    app.querySelector<HTMLButtonElement>('#wahlzu')?.addEventListener('click', () => { platzWahl = null; draw(); });
    app.querySelectorAll<HTMLButtonElement>('[data-stelle]').forEach((b) => (b.onclick = () => { const p = platzWahl; platzWahl = null; void call('/api/bar/aendern', { platz: p, deko: b.dataset.stelle || null }); }));
    app.querySelectorAll<HTMLButtonElement>('[data-besuch]').forEach((b) => (b.onclick = async () => {
      try { besuch = await api<BarView>('/api/bar/besuch', { id: b.dataset.besuch }); window.scrollTo(0, 0); } catch (e) { toast((e as Error).message, 'error'); }
      draw();
    }));
  };

  const drawBesuch = (v: BarView) => {
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><div class="hrow"><h2 style="margin:0">🚪 ${esc(v.name)}</h2></div>
        <p class="muted hrow" style="margin:0;justify-content:flex-start;gap:8px">${avatarHtml(v.wirt, v.avatar, 'small')} Wirt: <b>${esc(v.wirt)}</b> · seit ${datum(v.seit)} geöffnet</p></div>
      <div class="card stack">${szene(v, false)}
        ${v.musik ? '<button class="btn" id="barmusik" type="button">🎵 Musik dieser Kneipe abspielen</button>' : ''}</div>
      <div class="card stack"><h3 style="margin:0">🍻 Anstoßen</h3>
        ${v.prostHeute ? '<p class="muted" style="margin:0">Hier hast du heute schon angestoßen. Morgen wieder! 🍺</p>'
          : `<p class="muted" style="margin:0">Einmal am Tag – ${esc(v.wirt)} bekommt dafür ${fmtKorken(BAR_PROST_KORKEN)}.</p>
            <div class="sprueche">${PROST_SPRUECHE.map((s, i) => `<button class="btn small" data-spruch="${i}" type="button">${esc(s)}</button>`).join('')}</div>`}</div>
      ${gaestebuch(v)}
      <div class="card stack"><button class="btn ghost" id="raus" type="button">← Wieder raus</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#raus')!.onclick = () => { besuch = null; void load(); };
    app.querySelector<HTMLButtonElement>('#barmusik')?.addEventListener('click', () => { playPlaylist(v.musik!); toast(`🎵 Es läuft die Musik aus „${v.name}“.`, 'info'); });
    app.querySelectorAll<HTMLButtonElement>('[data-spruch]').forEach((b) => (b.onclick = async () => {
      if (busy) return;
      busy = true;
      try { besuch = await api<BarView>('/api/bar/prost', { id: v.id, spruch: Number(b.dataset.spruch) }); toast(`${PROST_SPRUECHE[Number(b.dataset.spruch)]} – ${v.wirt} freut sich!`, 'info'); } catch (e) { toast((e as Error).message, 'error'); }
      busy = false;
      draw();
    }));
  };

  draw();
  void load();
  return () => { alive = false; };
}
