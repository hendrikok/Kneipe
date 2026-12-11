// Hinterzimmer: Drogen unter der Theke – rein virtuell, nur für Korken. Die Wirkung (Blinken, Zielhilfe, Wackeln, Kater)
// macht der Browser; hier wird nur bezahlt und gemerkt, bis wann es wirkt.
// Der Betreiber kann das Hinterzimmer dichtmachen (dann wirkt bei allen nichts und es gibt nichts)
// und seine eigene Wirkung jederzeit beenden.
import { DROGEN } from '../shared/korken';
import { Account, AuthError, saveAccounts, takeKorken } from './accounts';
import { jsonStore } from './store';
import { imTurnier } from './turnier';

const store = jsonStore<{ aus: boolean }>('hinterzimmer.json', { aus: false });
/** Hat der Betreiber die Drogen abgeschaltet? */
export const drogenAus = () => store.data.aus;
export function setDrogenAus(aus: boolean) {
  store.data.aus = !!aus;
  store.save();
}

/** Droge nehmen: kostet Korken, nochmal nehmen verlängert. Im laufenden Turnier gibt es nichts. */
export function nimmDroge(a: Account, rawId: unknown, now = Date.now()) {
  const d = DROGEN.find((x) => x.id === rawId);
  if (!d) throw new AuthError('Das gibt es hier nicht.');
  if (drogenAus()) throw new AuthError('Der Wirt hat das Hinterzimmer dichtgemacht – hier gibt es gerade nichts. 🚫');
  if (imTurnier(a.id)) throw new AuthError('Du spielst gerade im Turnier – der Wirt passt auf, hier gibt es nichts. 🏆');
  takeKorken(a, d.price, `${d.icon} ${d.name}`);
  const r = (a.rausch ??= {});
  r[d.id] = Math.max(now, r[d.id] ?? 0) + d.min * 60_000;
  saveAccounts();
}

/** Sofort nüchtern: alle Wirkungen (und der Kater) sind weg. */
export function nuechtern(a: Account) {
  a.rausch = {};
  saveAccounts();
}
