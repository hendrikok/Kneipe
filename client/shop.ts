// Korken im Browser: Anzeige, Tagesbonus und der Korken-Shop.
// Korken gibt es nur im Spiel – nie für echtes Geld, und auszahlen lassen kann man sie auch nicht.
import { DAILY_BONUS, SHOP, SLOT_FACE, fmtKorken, numKorken, type ShopItem, type SlotSkin } from '../shared/korken';
import { tischCan, type AccountView } from '../shared/types';
import { api, currentAccount, patchAccount, saveLook } from './auth';
import { listen } from './net';
import { KK, WALL, esc, keepScroll, toast } from './ui';

/** Korken-Stand als kleines Schild (data-korken wird live aktualisiert). */
let held: number | null = null;
export const korkenPill = (a: AccountView | null) => (a ? `<span class="kpill" title="Deine Korken">${KK}<span data-korken>${numKorken(held ?? a.korken)}</span></span>` : '');

/** Alle Korken-Schilder auf der Seite neu beschriften. */
export function paintKorken() {
  const a = currentAccount();
  if (a) document.querySelectorAll('[data-korken]').forEach((el) => (el.textContent = numKorken(held ?? a.korken)));
}
/** Anzeige kurz auf einem Stand festhalten (Rubbellos noch nicht aufgedeckt, Rennen läuft noch), null = wieder echt. */
export function holdKorken(n: number | null) { held = n; paintKorken(); }

// Gewinne, Runden vom Stammtisch usw. kommen live: Stand übernehmen und kurz zeigen
listen({
  korken: (m) => {
    patchAccount({ korken: m.korken });
    paintKorken();
    if (m.why) toast(`${m.delta > 0 ? '+' : '−'}${fmtKorken(Math.abs(m.delta))} · ${m.why}`, 'info');
  },
});

/** Anfrage, die das eigene Konto zurückgibt (oder { me }), und das Konto übernehmen. */
export async function korkenCall<T extends object>(url: string, body: object = {}): Promise<T> {
  const r = await api<T & { me?: AccountView }>(url, body);
  const me = (r as { me?: AccountView }).me ?? ('korken' in r && 'name' in r ? (r as unknown as AccountView) : null);
  if (me) patchAccount(me);
  paintKorken();
  return r;
}

export async function claimBonus() {
  try {
    await korkenCall('/api/korken/bonus'); // den Hinweis „+50 · Tagesbonus“ schickt der Server
  } catch (e) { toast((e as Error).message, 'error'); }
}

// ---------------------------------------------------------------- Shop
const KIND_TEXT: Record<ShopItem['kind'], string> = {
  cork: 'Leberschuss', bottle: 'Leberschuss', theme: 'Leberschuss', deko: 'Profil', wimpel: 'Stammtisch', slots: 'Spielautomat',
};

export function renderShop(app: HTMLElement, back: () => void): () => void {
  let alive = true;
  const draw = () => {
    if (!alive) return;
    const a = currentAccount();
    if (!a) return back();
    const owns = (id: string) => a.items.includes(id);
    const card = (s: ShopItem) => {
      const have = owns(s.id);
      let extra = '';
      if (have && s.kind === 'deko') extra = `<button class="btn small ${a.deko ? 'primary' : 'ghost'}" data-deko type="button">${a.deko ? '✓ Angelegt' : 'Anlegen'}</button>`;
      if (have && s.kind === 'slots') {
        const skin = s.id.replace('slots-', '') as SlotSkin;
        extra = `<button class="btn small ${a.slotSkin === skin ? 'primary' : 'ghost'}" data-skin="${skin}" type="button">${a.slotSkin === skin ? '✓ Aktiv' : 'Benutzen'}</button>`;
      }
      if (have && s.kind === 'cork') extra = `<button class="btn small ${a.cork === 'gold' ? 'primary' : 'ghost'}" data-look="cork" data-brew="gold" type="button">${a.cork === 'gold' ? '✓ Aktiv' : 'Benutzen'}</button>`;
      if (have && s.kind === 'bottle') extra = `<button class="btn small ${a.bottle === 'sekt' ? 'primary' : 'ghost'}" data-look="bottle" data-brew="sekt" type="button">${a.bottle === 'sekt' ? '✓ Aktiv' : 'Benutzen'}</button>`;
      if (have && s.kind === 'theme') extra = '<small class="muted">In der Leberschuss-Lobby wählen</small>';
      const preview = s.kind === 'slots' ? `<span class="spreview">${Object.values(SLOT_FACE[s.id.replace('slots-', '') as SlotSkin]).slice(0, 4).join('')}</span>` : '';
      const buy = s.tisch
        ? `<small class="muted">${tischCan(a.tisch?.role, 'kasse') ? 'Kaufst du in der Stammtisch-Kasse' : 'Kauft der Wirt oder Kassenwart aus der Stammtisch-Kasse'}</small>`
        : have ? '<span class="tag">Gekauft ✓</span>'
          : `<button class="btn small primary" data-buy="${s.id}" type="button" ${a.korken < s.price ? 'disabled' : ''}>Kaufen · ${fmtKorken(s.price)}</button>`;
      return `<div class="shopitem ${have ? 'have' : ''}"><span class="sicon">${s.icon}</span><div class="sbody"><b>${esc(s.name)}</b>${preview}
        <small>${esc(s.text)}</small><small class="muted">Für: ${KIND_TEXT[s.kind]}</small></div><div class="sbuy">${buy}${extra}</div></div>`;
    };
    keepScroll(app, 'shop');
    app.innerHTML = `<div class="screen">${WALL}
      <div class="card stack"><h2>🛒 Korken-Shop</h2>
        <div class="kasse"><span class="kbig">${KK}<span data-korken>${numKorken(a.korken)}</span></span><small>deine Kronkorken</small></div>
        ${a.bonusReady ? `<button class="btn primary" id="bonus" type="button">🎁 Tagesbonus abholen<small>+${fmtKorken(DAILY_BONUS)} – einmal am Tag</small></button>` : ''}
        <p class="muted small-note" style="margin:0">Korken verdienst du in Leberschuss, an den Automaten, beim Dart, am Tresen und im Kneipenquiz. Kaufen kann man sie nicht, auszahlen auch nicht – sie sind nur für die Kneipe.</p>
      </div>
      <div class="card stack">${SHOP.map(card).join('')}</div>
      <div class="card stack"><button class="btn ghost" id="back" type="button">← Zur Kneipe</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = () => { stop(); back(); };
    app.querySelector<HTMLButtonElement>('#bonus')?.addEventListener('click', async () => { await claimBonus(); draw(); });
    app.querySelectorAll<HTMLButtonElement>('[data-buy]').forEach((b) => (b.onclick = async () => {
      const s = SHOP.find((x) => x.id === b.dataset.buy)!;
      if (!confirm(`${s.icon} ${s.name} für ${fmtKorken(s.price)} kaufen?`)) return;
      b.disabled = true;
      try { await korkenCall('/api/shop/buy', { id: s.id }); toast(`${s.icon} ${s.name} gehört jetzt dir!`, 'big'); } catch (e) { toast((e as Error).message, 'error'); }
      draw();
    }));
    app.querySelector<HTMLButtonElement>('[data-deko]')?.addEventListener('click', async () => {
      try { await korkenCall('/api/shop/equip', { deko: !currentAccount()!.deko }); } catch (e) { toast((e as Error).message, 'error'); }
      draw();
    });
    app.querySelectorAll<HTMLButtonElement>('[data-skin]').forEach((b) => (b.onclick = async () => {
      const skin = currentAccount()!.slotSkin === b.dataset.skin ? 'klassik' : b.dataset.skin;
      try { await korkenCall('/api/shop/equip', { slotSkin: skin }); } catch (e) { toast((e as Error).message, 'error'); }
      draw();
    }));
    app.querySelectorAll<HTMLButtonElement>('[data-look]').forEach((b) => (b.onclick = async () => {
      const a2 = currentAccount()!;
      const kind = b.dataset.look as 'cork' | 'bottle';
      const next = a2[kind] === b.dataset.brew ? 'pils' : b.dataset.brew!;
      try { await saveLook({ [kind]: next }); } catch (e) { toast((e as Error).message, 'error'); }
      draw();
    }));
  };
  const unlisten = listen({ korken: () => draw() });
  const stop = () => { alive = false; unlisten(); };
  draw();
  return stop;
}
