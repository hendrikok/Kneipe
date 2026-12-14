// Eigene Kneipe (Zweigstelle): eröffnen, einrichten, Freunde besuchen lassen.
// Gäste können einmal am Tag „Prost“ sagen (fester Spruch), das bringt dem Wirt ein paar Korken.
import { BAR_PLAETZE, BAR_PREIS, BAR_PROST_KORKEN, PROST_SPRUECHE, WAENDE, barNameFehler, deko, type BarData, type BarListe, type BarView } from '../shared/meinekneipe';
import { dayKey } from '../shared/korken';
import { Account, AuthError, addKorken, areFriends, avatarUrl, byId, saveAccounts, takeKorken } from './accounts';

const cleanName = (raw: unknown) => {
  const s = String(raw ?? '').trim().replace(/\s+/g, ' ');
  const f = barNameFehler(s);
  if (f) throw new AuthError(f);
  return s;
};
const barOf = (a: Account) => {
  if (!a.bar) throw new AuthError('Du hast noch keine eigene Kneipe.');
  return a.bar;
};

export function barEroeffnen(a: Account, rawName: unknown, now = Date.now()) {
  if (a.bar) throw new AuthError('Du hast schon eine Kneipe.');
  const name = cleanName(rawName);
  takeKorken(a, BAR_PREIS, `🏠 Eigene Kneipe „${name}“ eröffnet`);
  a.bar = { name, wand: 'eiche', deko: [], plaetze: Array(BAR_PLAETZE).fill(null), musik: null, seit: now, besuche: 0, prost: [], prostTag: { day: '', ids: [] } };
  saveAccounts(true);
}

export function dekoKaufen(a: Account, id: unknown) {
  const b = barOf(a);
  const d = deko(id);
  if (!d) throw new AuthError('Diese Deko gibt es nicht.');
  if (b.deko.includes(d.id)) throw new AuthError(`${d.name} hast du schon.`);
  takeKorken(a, d.preis, `🏠 Deko: ${d.name}`);
  b.deko.push(d.id);
  // gleich an den ersten freien Platz stellen
  const frei = b.plaetze.indexOf(null);
  if (frei >= 0) b.plaetze[frei] = d.id;
  saveAccounts();
}

/** Einrichten: Name, Wandfarbe, was auf welchem Platz steht, Musik (Spotify-Playlist oder keine). */
export function barAendern(a: Account, d: Record<string, unknown>) {
  const b = barOf(a);
  if (d.name !== undefined) b.name = cleanName(d.name);
  if (d.wand !== undefined) {
    const w = WAENDE.find((x) => x.id === d.wand);
    if (!w) throw new AuthError('Diese Wandfarbe gibt es nicht.');
    b.wand = w.id;
  }
  if (d.platz !== undefined) {
    const i = Number(d.platz);
    if (!Number.isInteger(i) || i < 0 || i >= BAR_PLAETZE) throw new AuthError('Diesen Platz gibt es nicht.');
    const id = d.deko === null || d.deko === '' ? null : String(d.deko);
    if (id && !b.deko.includes(id)) throw new AuthError('Das hast du noch nicht gekauft.');
    // Jedes Stück steht nur einmal: vom alten Platz wegnehmen
    if (id) b.plaetze = b.plaetze.map((x) => (x === id ? null : x));
    b.plaetze[i] = id;
  }
  if (d.musik !== undefined) {
    const m = d.musik === null || d.musik === '' ? null : String(d.musik);
    if (m && !/^[A-Za-z0-9]{22}$/.test(m)) throw new AuthError('Das ist keine Spotify-Playlist.');
    b.musik = m;
  }
  saveAccounts();
}

function view(viewer: Account, owner: Account): BarView {
  const b = owner.bar!;
  const mein = viewer.id === owner.id;
  return {
    id: owner.id, wirt: owner.name, avatar: avatarUrl(owner), mein, name: b.name, wand: b.wand, deko: [...b.deko], plaetze: [...b.plaetze],
    musik: b.musik, seit: b.seit, besuche: b.besuche, prost: b.prost.map(({ name, spruch, at }) => ({ name, spruch, at })),
    prostHeute: !mein && b.prostTag.day === dayKey() && b.prostTag.ids.includes(viewer.id),
  };
}

export function barListe(a: Account, isOnline: (id: string) => boolean): BarListe {
  const freunde = a.friends.map((id) => byId(id)).filter((x): x is Account => !!x?.bar)
    .map((x) => ({ id: x.id, wirt: x.name, avatar: avatarUrl(x), name: x.bar!.name, online: isOnline(x.id) }))
    .sort((x, y) => Number(y.online) - Number(x.online) || x.name.localeCompare(y.name, 'de'));
  return { meine: a.bar ? view(a, a) : null, freunde };
}

/** Kneipe ansehen: die eigene oder die eines Freundes. */
export function barBesuch(a: Account, id: unknown): BarView {
  const o = byId(String(id ?? ''));
  if (!o?.bar) throw new AuthError('Diese Kneipe gibt es nicht.');
  if (o.id !== a.id && !areFriends(a, o)) throw new AuthError('Nur Freunde dürfen rein.');
  return view(a, o);
}

export function prost(a: Account, id: unknown, rawSpruch: unknown, now = Date.now()): BarView {
  const o = byId(String(id ?? ''));
  if (!o?.bar) throw new AuthError('Diese Kneipe gibt es nicht.');
  if (o.id === a.id) throw new AuthError('In der eigenen Kneipe prostet man sich nicht selbst zu. 😉');
  if (!areFriends(a, o)) throw new AuthError('Nur Freunde dürfen rein.');
  const spruch = Number(rawSpruch);
  if (!Number.isInteger(spruch) || spruch < 0 || spruch >= PROST_SPRUECHE.length) throw new AuthError('Diesen Spruch gibt es nicht.');
  const b: BarData = o.bar;
  const d = dayKey();
  if (b.prostTag.day !== d) b.prostTag = { day: d, ids: [] };
  if (b.prostTag.ids.includes(a.id)) throw new AuthError('Hier hast du heute schon angestoßen. Morgen wieder!');
  b.prostTag.ids.push(a.id);
  b.besuche++;
  b.prost.unshift({ id: a.id, name: a.name, spruch, at: now });
  b.prost.length = Math.min(b.prost.length, 12);
  addKorken(o, BAR_PROST_KORKEN, `🍻 ${a.name} hat in „${b.name}“ angestoßen`);
  saveAccounts();
  return view(a, o);
}
