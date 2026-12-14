// Eigene Kneipe („Zweigstelle“): einmal eröffnen, dann Namen, Wandfarbe, Deko und Musik selbst aussuchen.
// Freunde können vorbeischauen und einmal am Tag „Prost“ sagen – das bringt dem Wirt ein paar Korken.
export const BAR_PREIS = 5000;
export const BAR_PLAETZE = 8;
export const BAR_NAME_MIN = 3, BAR_NAME_MAX = 28;
/** Was ein Besuch (einmal pro Freund und Tag) dem Wirt bringt. */
export const BAR_PROST_KORKEN = 10;

export type WandId = 'eiche' | 'kachel' | 'pluesch' | 'hafen' | 'rocker' | 'tapete70' | 'kneipe';
export const WAENDE: { id: WandId; name: string; a: string; b: string }[] = [
  { id: 'eiche', name: 'Eiche rustikal', a: '#6b3d1e', b: '#8a5129' },
  { id: 'kachel', name: 'Kachelgrün', a: '#2f5d4a', b: '#3f7a62' },
  { id: 'pluesch', name: 'Plüschrot', a: '#6e1a24', b: '#8f2633' },
  { id: 'hafen', name: 'Hafenblau', a: '#1d3c5c', b: '#285079' },
  { id: 'rocker', name: 'Rockerschwarz', a: '#17171a', b: '#26262b' },
  { id: 'tapete70', name: '70er-Tapete', a: '#8a5a12', b: '#c0821f' },
  { id: 'kneipe', name: 'Nikotin-Gelb', a: '#8c7a3a', b: '#a89548' },
];

export interface Deko { id: string; icon: string; name: string; preis: number }
export const DEKO: Deko[] = [
  { id: 'wimpel', icon: '🚩', name: 'Vereinswimpel', preis: 150 },
  { id: 'katzenkorb', icon: '🧺', name: 'Katzenkorb', preis: 200 },
  { id: 'dartscheibe', icon: '🎯', name: 'Dartscheibe', preis: 200 },
  { id: 'palme', icon: '🌴', name: 'Plastikpalme', preis: 250 },
  { id: 'geweih', icon: '🦌', name: 'Hirschgeweih', preis: 300 },
  { id: 'fernseher', icon: '📺', name: 'Röhrenfernseher', preis: 350 },
  { id: 'aquarium', icon: '🐠', name: 'Aquarium', preis: 400 },
  { id: 'neon', icon: '💡', name: 'Neonschild', preis: 500 },
  { id: 'jukebox', icon: '📻', name: 'Jukebox', preis: 600 },
  { id: 'kicker', icon: '⚽', name: 'Kickertisch', preis: 700 },
  { id: 'flipper', icon: '🕹️', name: 'Flipper', preis: 800 },
  { id: 'discokugel', icon: '🪩', name: 'Discokugel', preis: 900 },
  { id: 'pokal', icon: '🏆', name: 'Pokalvitrine', preis: 1000 },
  { id: 'ruestung', icon: '🛡️', name: 'Ritterrüstung', preis: 1200 },
  { id: 'kronleuchter', icon: '🕯️', name: 'Kronleuchter', preis: 1500 },
];
export const deko = (id: unknown) => DEKO.find((d) => d.id === id);

/** Was Gäste in deiner Kneipe sagen können (feste Sprüche, kein freier Text). */
export const PROST_SPRUECHE = ['🍻 Prost!', '🔥 Geiler Laden!', '🎵 Gute Musik!', '🍺 Ein Pils, bitte!', '🧹 Mal wieder putzen!', '❤️ Wie zu Hause', '🕺 Wann ist Party?', '🐈 Wo ist die Katze?'];

export interface BarData {
  name: string;
  wand: WandId;
  deko: string[];
  plaetze: (string | null)[];
  musik: string | null;
  seit: number;
  besuche: number;
  prost: { id: string; name: string; spruch: number; at: number }[];
  prostTag: { day: string; ids: string[] };
}
export interface BarView {
  id: string;
  wirt: string;
  avatar: string | null;
  mein: boolean;
  name: string;
  wand: WandId;
  deko: string[];
  plaetze: (string | null)[];
  musik: string | null;
  seit: number;
  besuche: number;
  prost: { name: string; spruch: number; at: number }[];
  /** Hast du heute schon Prost gesagt? (nur beim Besuch) */
  prostHeute: boolean;
}
export interface BarListe { meine: BarView | null; freunde: { id: string; wirt: string; avatar: string | null; name: string; online: boolean }[] }

/** Name einer Kneipe prüfen (null = in Ordnung, sonst die Fehlermeldung). */
export function barNameFehler(raw: string): string | null {
  const s = raw.trim().replace(/\s+/g, ' ');
  if (s.length < BAR_NAME_MIN || s.length > BAR_NAME_MAX) return `Der Name braucht ${BAR_NAME_MIN} bis ${BAR_NAME_MAX} Zeichen.`;
  if (!/^[\p{L}\p{N} '’&.,!?„“"-]+$/u.test(s)) return 'Bitte nur Buchstaben, Zahlen und einfache Satzzeichen.';
  return null;
}
