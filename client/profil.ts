// „Mein Profil“: Statistik, Titel, Stammtisch, Korken- und Flaschendesigns des Kontos.
import { BOTTLE_UNLOCK, BREWS, BREW_NAME, Brew, CORK_UNLOCK, Goal, SHOP_BOTTLES, SHOP_CORKS, TITLES, activeTitle, reached } from '../shared/looks';
import { fmtKorken, shopItem } from '../shared/korken';
import { TISCH_ROLES, type AccountView } from '../shared/types';
import { reloadAccount, saveLook } from './auth';
import { KK, avatarHtml, ownDeko } from './ui';
import { drawLookPreview } from './render';
import { WALL, esc, keepScroll, tischChip, toast } from './ui';

const progress = (g: Goal, p: AccountView) => `${Math.min(g.value(p.all), g.goal)}/${g.goal}`;

export async function renderProfil(app: HTMLElement, back: () => void) {
  app.innerHTML = `<div class="screen">${WALL}<div class="card center muted">Lade dein Profil…</div></div>`;
  let p: AccountView;
  try {
    p = await reloadAccount();
  } catch (e) {
    app.innerHTML = `<div class="screen">${WALL}<div class="card stack"><p>${esc((e as Error).message)}</p><button class="btn" id="back" type="button">← Zurück</button></div></div>`;
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    return;
  }

  const tiles = (kind: 'cork' | 'bottle', table: Record<Brew, Goal>, current: Brew) =>
    `<div class="looks">${[...BREWS, ...(Object.keys(kind === 'cork' ? SHOP_CORKS : SHOP_BOTTLES) as Brew[])].map((b) => {
      const shopId = (kind === 'cork' ? SHOP_CORKS : SHOP_BOTTLES)[b];
      const ok = shopId ? p.items.includes(shopId) : reached(table[b], p.all);
      const lockText = shopId ? `🛒 Im Korken-Shop · ${fmtKorken(shopItem(shopId)?.price ?? 0)}` : `🔒 ${esc(table[b].text)} · ${progress(table[b], p)}`;
      return `<button class="look ${b === current ? 'on' : ''} ${ok ? '' : 'locked'}" data-kind="${kind}" data-brew="${b}" type="button" ${ok ? '' : 'aria-disabled="true"'}>
        <canvas data-prev="${kind}" data-brew="${b}"></canvas><b>${BREW_NAME[b]}</b>
        <small>${ok ? (b === current ? 'Ausgewählt' : shopId ? 'Gekauft' : 'Freigeschaltet') : lockText}</small></button>`;
    }).join('')}</div>`;

  const draw = () => {
    const s = p.all;
    const title = activeTitle(s, p.title);
    keepScroll(app, 'profil');
    app.innerHTML = `
    <div class="screen">${WALL}
      <div class="card stack stammtisch">
        <h2>👤 Mein Profil</h2>
        <div class="whoami">${avatarHtml(p.name, p.avatar, 'big', ownDeko(p))}<div class="wname">${esc(p.name)}</div><div class="wtitle">${title.icon} ${esc(title.name)}</div>
          <div class="wtisch">${p.tisch ? `🍻 Stammtisch ${tischChip(p.tisch)}${p.tisch.role && p.tisch.role !== 'gast' ? ` · ${TISCH_ROLES[p.tisch.role].icon} ${TISCH_ROLES[p.tisch.role].name}` : ''}` : '<span class="muted">An keinem Stammtisch – in der Kneipe kannst du einen gründen oder beitreten.</span>'}</div></div>
        <div class="statgrid">
          <div><b>${s.games}</b><small>Spiele</small></div><div><b>${s.wins}</b><small>Siege</small></div>
          <div><b>${s.points}</b><small>Punkte</small></div><div><b>${s.leberknaller}</b><small>Leberknaller</small></div>
          <div><b>${s.sips}</b><small>Schlücke</small></div><div><b>${s.drunk.toFixed(1).replace('.', ',')}</b><small>Biere</small></div>
        </div>
        <p class="muted small-note" style="margin-top:0">Zählt alle Spiele, auch Solo. Die Rangliste wertet nur Online-Spiele (${p.online.games} bisher).</p>

        <h3>🏷️ Titel</h3>
        <div class="titles">${TITLES.map((t) => {
          const ok = reached(t, s);
          return `<button class="ttl ${t.id === title.id ? 'on' : ''} ${ok ? '' : 'locked'}" data-title="${t.id}" type="button" ${ok ? '' : 'aria-disabled="true"'}>
            <span class="ti">${ok ? t.icon : '🔒'}</span><span><b>${esc(t.name)}</b><small>${esc(t.text)}${ok ? '' : ` · ${progress(t, p)}`}</small></span></button>`;
        }).join('')}</div>

        <h3>${KK} Kronkorken</h3>
        ${tiles('cork', CORK_UNLOCK, p.cork)}
        <h3>🍾 Flaschen am Leberknaller</h3>
        <p class="muted small-note" style="margin-top:-6px">Jede der beiden Flaschen gehört dem Spieler auf ihrer Seite.</p>
        ${tiles('bottle', BOTTLE_UNLOCK, p.bottle)}

        <button class="btn ghost" id="back" type="button">← Zurück</button>
      </div>
    </div>`;
    app.querySelectorAll<HTMLCanvasElement>('canvas[data-prev]').forEach((c) => drawLookPreview(c, c.dataset.prev as 'cork' | 'bottle', c.dataset.brew as Brew));
    app.querySelector<HTMLButtonElement>('#back')!.onclick = back;
    const choose = async (look: { cork?: string; bottle?: string; title?: string }) => {
      try { p = await saveLook(look); draw(); } catch (e) { toast((e as Error).message, 'error'); }
    };
    app.querySelectorAll<HTMLButtonElement>('.look').forEach((b) => (b.onclick = () => {
      if (b.classList.contains('locked')) return toast('Noch gesperrt – ' + b.querySelector('small')!.textContent!.replace('🔒 ', ''), 'info');
      choose({ [b.dataset.kind!]: b.dataset.brew });
    }));
    app.querySelectorAll<HTMLButtonElement>('.ttl').forEach((b) => (b.onclick = () => {
      if (b.classList.contains('locked')) return toast('Noch nicht erreicht', 'info');
      choose({ title: b.dataset.title });
    }));
  };
  draw();
}
