// Betreiber-Seite (nur Hendrik): Korken an Konten und in Stammtisch-Kassen vergeben.
// Der Server prüft selbst, ob das Konto der Betreiber ist – hier wird nur angezeigt.
import { api, currentAccount, patchAccount } from './auth';
import type { AccountView } from '../shared/types';
import { START_KORKEN } from '../shared/korken';
import { KK, WALL, esc, toast } from './ui';
import { korkenCall, paintKorken } from './shop';
import { HAPPY, HAPPY_TEXT, TURNIER_BONUS_MAX, TURNIER_FEE_MAX, TURNIER_GAMES, TURNIER_GAME_NAME, TURNIER_SIZES, TURNIER_SPLIT_TEXT, type HappyView, type TurnierSplit, type TurnierView } from '../shared/events';
import { refreshTicker, ticker, when } from './ticker';

interface AdminTisch { id: string; name: string; icon: string; kasse: number; members: number }
interface AdminView { names: string[]; tische: AdminTisch[] }

export function renderAdmin(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  let v: AdminView | null = null;
  let turniere: TurnierView[] = [];
  const loadTurniere = () => api<{ list: TurnierView[] }>('/api/turnier').then((r) => { turniere = r.list; draw(); }).catch(() => {});

  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a?.admin) return back();
    if (!v) { app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade…</div></div>`; return; }
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><h2 style="margin:0">🛠️ Betreiber</h2>
        <p class="muted" style="margin:0">Korken verschenken – an einzelne Konten oder in die Kasse eines Stammtischs. Der Empfänger bekommt eine Nachricht. <span class="tag">Nur du siehst das</span></p></div>
      <form class="card stack" id="fkonto"><h3>${KK} An ein Konto</h3>
        <label class="field" for="aname">Name</label>
        <input id="aname" class="text" list="anames" autocomplete="off" placeholder="Name des Kontos" required>
        <datalist id="anames">${v.names.map((n) => `<option value="${esc(n)}">`).join('')}</datalist>
        <label class="field" for="aamount">Korken</label>
        <input id="aamount" class="text" type="number" inputmode="numeric" min="1" max="100000" placeholder="z. B. 500" required>
        <button class="btn primary" type="submit">🎁 Korken geben</button></form>
      <form class="card stack" id="ftisch"><h3>💰 In eine Stammtisch-Kasse</h3>
        ${v.tische.length ? `<label class="field" for="ttisch">Stammtisch</label>
        <select id="ttisch" class="text">${v.tische.map((t) => `<option value="${esc(t.id)}">${t.icon} ${esc(t.name)} · Kasse ${t.kasse} · ${t.members} Leute</option>`).join('')}</select>
        <label class="field" for="tamount">Korken</label>
        <input id="tamount" class="text" type="number" inputmode="numeric" min="1" max="100000" placeholder="z. B. 1000" required>
        <button class="btn primary" type="submit">🎁 In die Kasse legen</button>` : '<p class="muted" style="margin:0">Es gibt noch keinen Stammtisch.</p>'}</form>
      ${happyCard()}
      ${turnierCard()}
      <div class="card stack"><h3>🧹 Eigenes Konto zurücksetzen</h3>
        <p class="muted">Setzt <b>nur dein Konto</b> auf Anfang: ${START_KORKEN} Korken, alles Gekaufte (Accessoires, Korken, Flaschen, Walzen-Designs) weg, Statistik und Titel auf null, Tresen neu, Tagesbonus wieder frei. Deinen Stammtisch verlässt du (bist du allein, ist er weg), das Quiz dieser Woche darfst du nochmal spielen. Name, Passwort, Anmeldung, Freunde und <b>alle Betreiber-Rechte bleiben</b>.</p>
        <button class="btn ghost" id="resetself" type="button">🧹 Mein Konto zurücksetzen</button></div>
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelectorAll<HTMLButtonElement>('[data-happy]').forEach((b) => (b.onclick = async () => {
      const m = Number(b.dataset.happy);
      if (m && !confirm(`Happy Hour für ${m} Minuten ausrufen? Alle bekommen sofort Bescheid.`)) return;
      try {
        await api<HappyView>('/api/admin/happy', { minutes: m });
        await refreshTicker();
        toast(m ? `🍻 Happy Hour läuft – ${m} Minuten` : 'Ausgerufene Happy Hour beendet', 'info');
        draw();
      } catch (err) { toast((err as Error).message, 'error'); }
    }));
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { stop(); back(); };
    wireTurnier();
    app.querySelector<HTMLButtonElement>('#resetself')!.onclick = async () => {
      if (!confirm('Dein Konto wirklich auf Anfang setzen? Korken, Gekauftes, Statistik und Stammtisch sind danach weg – das lässt sich nicht rückgängig machen. Die Betreiber-Rechte bleiben.')) return;
      try {
        await korkenCall('/api/admin/reset-self');
        toast(`🧹 Konto zurückgesetzt – ${START_KORKEN} Korken, Betreiber bleibst du.`, 'info');
        draw();
      } catch (err) { toast((err as Error).message, 'error'); }
    };
    const fk = app.querySelector<HTMLFormElement>('#fkonto')!;
    fk.onsubmit = async (e) => {
      e.preventDefault();
      const name = fk.querySelector<HTMLInputElement>('#aname')!.value.trim();
      const amount = Number(fk.querySelector<HTMLInputElement>('#aamount')!.value);
      if (!confirm(`${amount} Korken an ${name} geben?`)) return;
      try {
        const r = await api<{ name: string; korken: number; me: AccountView }>('/api/admin/korken', { name, amount });
        patchAccount(r.me);
        paintKorken();
        toast(`🎁 ${r.name} hat jetzt ${r.korken} Korken`, 'info');
        fk.reset();
      } catch (err) { toast((err as Error).message, 'error'); }
    };
    const ft = app.querySelector<HTMLFormElement>('#ftisch')!;
    ft.onsubmit = async (e) => {
      e.preventDefault();
      const sel = ft.querySelector<HTMLSelectElement>('#ttisch');
      if (!sel) return;
      const amount = Number(ft.querySelector<HTMLInputElement>('#tamount')!.value);
      if (!confirm(`${amount} Korken in die Kasse von „${sel.selectedOptions[0]?.textContent?.split(' · ')[0]}“ legen?`)) return;
      try {
        const r = await api<{ name: string; kasse: number; tische: AdminTisch[] }>('/api/admin/kasse', { tisch: sel.value, amount });
        v!.tische = r.tische;
        toast(`🎁 Kasse von ${r.name}: jetzt ${r.kasse} Korken`, 'info');
        draw();
      } catch (err) { toast((err as Error).message, 'error'); }
    };
  };

  /** Happy Hour: läuft sie, bis wann? Ausrufen für 30/60/120 Minuten (verlängert), ausgerufene beenden. */
  const happyCard = () => {
    const h = ticker()?.happy;
    const on = !!h?.until && h.until > Date.now();
    const until = on ? new Date(h!.until!).toLocaleTimeString('de-DE', { hour: '2-digit', minute: '2-digit' }) : '';
    return `<div class="card stack"><h3>🍻 Happy Hour</h3>
      <p class="muted" style="margin:0">Feste Zeit: ${HAPPY_TEXT}. Dann gibt es doppelte Korken (Leberschuss, Dart-Bonus, Trinkgeld, Tagesbonus). ${on ? `<b>Läuft gerade bis ${until} Uhr${h!.special ? ' (von dir ausgerufen)' : ''}.</b>` : 'Gerade keine.'}</p>
      <div class="row">${HAPPY.adminMinutes.map((m) => `<button class="btn small primary" data-happy="${m}" type="button">${on ? '+' : ''}${m} Min</button>`).join('')}</div>
      ${h?.special ? '<button class="btn small ghost" data-happy="0" type="button">Ausgerufene Happy Hour beenden</button>' : ''}</div>`;
  };
  /** Kneipen-Turnier planen: Name, Spiel, Datum + Uhrzeit, Plätze, Startgeld, Extra-Preisgeld, Aufteilung, Ansage. */
  const turnierCard = () => {
    const d = new Date(Date.now() + 86_400_000);
    d.setHours(20, 0, 0, 0);
    const day = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    const open = turniere.filter((t) => t.state === 'geplant' || t.state === 'laeuft');
    return `<form class="card stack" id="fturnier"><h3>🏆 Kneipen-Turnier planen</h3>
      <p class="muted" style="margin:0">Erscheint bei allen ganz oben als kleine Leiste zum Anmelden. Ist es voll, kann man sich zum Zuschauen eintragen. Zur Startzeit wird gelost (K.-o., Freilose wenn nötig); unter 2 Anmeldungen fällt es aus und alle bekommen das Startgeld zurück.</p>
      <label class="field" for="tuname">Name</label>
      <input id="tuname" class="text" maxlength="40" placeholder="z. B. Freitags-Billard-Cup" required>
      <label class="field" for="tugame">Spiel</label>
      <select id="tugame" class="text">${TURNIER_GAMES.map((g) => `<option value="${g}">${TURNIER_GAME_NAME[g]}</option>`).join('')}</select>
      <div class="row2"><div><label class="field" for="tuday">Datum</label><input id="tuday" class="text" type="date" value="${day}" required></div>
        <div><label class="field" for="tutime">Uhrzeit</label><input id="tutime" class="text" type="time" value="20:00" required></div></div>
      <div class="row2"><div><label class="field" for="tumax">Spieler</label><select id="tumax" class="text">${TURNIER_SIZES.map((n) => `<option value="${n}" ${n === 8 ? 'selected' : ''}>${n} Plätze</option>`).join('')}</select></div>
        <div><label class="field" for="tufee">Startgeld (Korken)</label><input id="tufee" class="text" type="number" inputmode="numeric" min="0" max="${TURNIER_FEE_MAX}" value="50" required></div></div>
      <div class="row2"><div><label class="field" for="tubonus">Extra vom Wirt (Korken)</label><input id="tubonus" class="text" type="number" inputmode="numeric" min="0" max="${TURNIER_BONUS_MAX}" value="0"></div>
        <div><label class="field" for="tusplit">Preisgeld</label><select id="tusplit" class="text">${(Object.keys(TURNIER_SPLIT_TEXT) as TurnierSplit[]).map((s) => `<option value="${s}" ${s === '70-30' ? 'selected' : ''}>${TURNIER_SPLIT_TEXT[s]}</option>`).join('')}</select></div></div>
      <label class="field" for="tutext">Ansage (optional)</label>
      <input id="tutext" class="text" maxlength="200" placeholder="z. B. Freibier für den Sieger!">
      <button class="btn primary" type="submit">📣 Turnier ankündigen</button>
      ${open.length ? `<div class="divider">geplant & laufend</div>${open.map((t) => `<div class="aturnier"><div><b>${esc(t.name)}</b><small>${TURNIER_GAME_NAME[t.game]} · ${when(t.start)} Uhr · ${t.players.length}/${t.max} · ${t.fee} Korken · Topf ${t.pot}${t.state === 'laeuft' ? ' · läuft' : ''}</small></div>
        <div class="row">${t.state === 'geplant' ? `<button class="btn small" type="button" data-tstart="${t.id}">▶ Jetzt starten</button>` : ''}<button class="btn small ghost" type="button" data-tcancel="${t.id}">Absagen</button></div></div>`).join('')}` : ''}
    </form>`;
  };
  const wireTurnier = () => {
    const f = app.querySelector<HTMLFormElement>('#fturnier');
    if (!f) return;
    const val = (id: string) => f.querySelector<HTMLInputElement | HTMLSelectElement>(`#${id}`)!.value;
    f.onsubmit = async (e) => {
      e.preventDefault();
      const start = new Date(`${val('tuday')}T${val('tutime')}`).getTime();
      const body = { name: val('tuname'), game: val('tugame'), start, max: Number(val('tumax')), fee: Number(val('tufee')), bonus: Number(val('tubonus') || 0), split: val('tusplit'), text: val('tutext') };
      if (!confirm(`„${body.name}" für ${when(start)} Uhr ankündigen? Alle sehen es sofort oben.`)) return;
      try {
        turniere = (await api<{ list: TurnierView[] }>('/api/admin/turnier', body)).list;
        await refreshTicker();
        toast('📣 Turnier angekündigt', 'info');
        draw();
      } catch (err) { toast((err as Error).message, 'error'); }
    };
    const act = (sel: string, path: string, ask: (t: TurnierView) => string, done: string) =>
      f.querySelectorAll<HTMLButtonElement>(`[${sel}]`).forEach((b) => (b.onclick = async () => {
        const t = turniere.find((x) => x.id === b.getAttribute(sel));
        if (!t || !confirm(ask(t))) return;
        try {
          turniere = (await api<{ list: TurnierView[] }>(path, { id: t.id })).list;
          await refreshTicker();
          toast(done, 'info');
          draw();
        } catch (err) { toast((err as Error).message, 'error'); }
      }));
    act('data-tstart', '/api/admin/turnier/start', (t) => `„${t.name}" jetzt sofort starten (${t.players.length} angemeldet)?`, '▶ Turnier gestartet');
    act('data-tcancel', '/api/admin/turnier/cancel', (t) => `„${t.name}" absagen? Alle bekommen ihr Startgeld zurück.`, 'Turnier abgesagt');
  };
  const stop = () => { alive = false; };
  draw();
  void loadTurniere();
  api<AdminView>('/api/admin').then((r) => { v = r; draw(); }).catch((e) => { toast((e as Error).message, 'error'); back(); });
  return stop;
}
