// Korken-Shop und Korken für Leberschuss-Spiele.
import { leberschussKorken, shopItem, SLOT_SKINS, SlotSkin } from '../shared/korken';
import { Account, AuthError, addKorken, byId, saveAccounts, takeKorken } from './accounts';
import { freibierFor } from './stammtische';
import { happyNow } from './happyhour';

/** Artikel kaufen (nicht den Wimpel – den kauft der Wirt aus der Stammtisch-Kasse). Gekauftes wird gleich angelegt. */
export function buy(a: Account, id: unknown) {
  const item = shopItem(String(id ?? ''));
  if (!item) throw new AuthError('Diesen Artikel gibt es nicht.');
  if (item.tisch) throw new AuthError('Den Wimpel kaufen Wirt oder Kassenwart aus der Stammtisch-Kasse (Stammtisch → Kasse).');
  if (a.items.includes(item.id)) throw new AuthError('Das hast du schon.');
  takeKorken(a, item.price, `Gekauft: ${item.name}`);
  a.items.push(item.id);
  if (item.kind === 'cork') a.cork = 'gold';
  if (item.kind === 'bottle') a.bottle = 'sekt';
  if (item.kind === 'deko') a.deko = true;
  if (item.kind === 'slots') a.slotSkin = item.id.slice(6) as SlotSkin;
  saveAccounts(true);
}

/** Gekauftes an- oder ablegen: Hut/Rahmen, Walzen-Design. */
export function equip(a: Account, want: { deko?: unknown; slotSkin?: unknown }) {
  if (typeof want.deko === 'boolean') {
    if (want.deko && !a.items.includes('deko-hut')) throw new AuthError('Den Hut gibt es im Korken-Shop.');
    a.deko = want.deko;
  }
  if (typeof want.slotSkin === 'string') {
    const s = want.slotSkin as SlotSkin;
    if (!SLOT_SKINS.includes(s) || (s !== 'klassik' && !a.items.includes(`slots-${s}`))) throw new AuthError('Dieses Walzen-Design gehört dir nicht.');
    a.slotSkin = s;
  }
  saveAccounts(true);
}

export const owns = (a: Account | null | undefined, id: string) => !!a && a.items.includes(id);

/** Korken nach einem Leberschuss-Spiel (in der Freibier-Stunde des Stammtischs und in der Happy Hour doppelt, zusammen auch nur doppelt). */
export function rewardLeberschuss(accountId: string, online: boolean, won: boolean, points: number) {
  const a = byId(accountId);
  if (!a) return 0;
  const free = freibierFor(accountId), happy = happyNow();
  const n = leberschussKorken(online, won, points) * (free || happy ? 2 : 1);
  return addKorken(a, n, `Leberschuss${won ? '-Sieg' : ''}${happy ? ' · Happy Hour ×2' : free ? ' · Freibier ×2' : ''}`);
}
