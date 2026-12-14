// Keller: jeden Tag ein neuer, dunkler Raum. Mit der Taschenlampe (3 Batterien am Tag) leuchtet man in Ecken:
// Korken, alte Fässer, Ratten, ein Schatz – und manchmal ein verschollener Stammgast. Gefundene Stammgäste
// trinken danach am Tresen mit (Zapfmeister).
export const KELLER_LAMPE = 3;
export const KELLER_SPOTS = 6;

export interface KellerRaum { icon: string; name: string; text: string }
export const KELLER_RAEUME: KellerRaum[] = [
  { icon: '🛢️', name: 'Fasslager', text: 'Leere und volle Fässer bis unter die Decke. Es riecht nach 1983.' },
  { icon: '🍷', name: 'Weinkeller', text: 'Staubige Flaschen, eine davon älter als der Wirt.' },
  { icon: '⚫', name: 'Kohlenkeller', text: 'Alles schwarz. Auch deine Hände, gleich.' },
  { icon: '🔥', name: 'Heizungsraum', text: 'Der Kessel brummt und klopft. Oder klopft da jemand?' },
  { icon: '🕸️', name: 'Spinnenzimmer', text: 'Mehr Spinnweben als Wand. Irgendwas bewegt sich.' },
  { icon: '🏛️', name: 'Altes Gewölbe', text: 'Steinbögen aus der Zeit, als die Kneipe noch ein Kloster war.' },
  { icon: '🚪', name: 'Geheimgang', text: 'Hinter einem Regal geht es weiter. Wohin? Keiner weiß es.' },
  { icon: '🧹', name: 'Rumpelkammer', text: 'Kaputte Barhocker, Dartpfeile ohne Spitze, ein ausgestopfter Fuchs.' },
  { icon: '🥶', name: 'Kühlraum', text: 'Hier lagert das Fassbier. Und vielleicht noch wer anders.' },
  { icon: '🎳', name: 'Alte Kegelbahn', text: 'Die Kegelbahn von früher, halb zugemauert.' },
];
export const KELLER_ECKEN = [
  'hinter dem Fass', 'unter der Treppe', 'in der Kohlenkiste', 'im hohen Regal', 'hinter den Spinnweben', 'in der dunklen Ecke',
  'unter der Plane', 'im alten Schrank', 'hinter dem Kessel', 'im Kriechgang', 'unter den Bierkisten', 'im Gully',
];

export type FundArt = 'nichts' | 'korken' | 'fass' | 'ratte' | 'schatz' | 'gast';
export interface Fund { art: FundArt; text: string; icon: string; korken?: number; gast?: string }

export interface KellerView {
  day: string;
  raum: KellerRaum;
  ecken: { label: string; fund: Fund | null }[];
  lampe: number;
  /** Gefundene verschollene Stammgäste (IDs aus GUESTS mit keller). */
  found: string[];
}
