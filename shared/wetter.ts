// Wetter in der Kneipe: für alle gleich, wechselt alle 3 Stunden, passend zur Jahreszeit.
// Ausgerechnet aus der Uhrzeit (gleiche Rechnung im Browser und auf dem Server, nichts wird gespeichert).
// Wirkt aufs Aussehen (Regen, Schnee, Nebel, Blitze), auf die Kneipenbörse und auf den Parkplatz (Glätte, Nebel).
// Nur auf der Erde (auch 1985) – auf dem Mond, dem Mars und unter Wasser gibt es kein Wetter.
export type WetterId = 'sonne' | 'wolken' | 'regen' | 'gewitter' | 'schnee' | 'nebel' | 'hitze';
export interface Wetter { id: WetterId; icon: string; name: string; text: string }
export const WETTER: Record<WetterId, Omit<Wetter, 'id'>> = {
  sonne: { icon: '☀️', name: 'Sonne', text: 'Biergartenwetter – Radler läuft' },
  wolken: { icon: '☁️', name: 'Bewölkt', text: 'Grau, aber trocken' },
  regen: { icon: '🌧️', name: 'Regen', text: 'Alle drängen rein – Korn statt Radler, Parkplatz nass' },
  gewitter: { icon: '⛈️', name: 'Gewitter', text: 'Das Licht flackert, der Parkplatz schwimmt' },
  schnee: { icon: '❄️', name: 'Schnee', text: 'Glühwein-Wetter – Parkplatz spiegelglatt' },
  nebel: { icon: '🌫️', name: 'Nebel', text: 'Man sieht den Tresen kaum – auf dem Parkplatz erst recht nicht' },
  hitze: { icon: '🥵', name: 'Hitzewelle', text: 'Radler und Weizen sind heiß begehrt' },
};
export const WETTER_MS = 3 * 3600_000;

/** Fester Zufall aus einer ganzen Zahl (nur Ganzzahl-Rechnung: überall gleich). */
function hash(n: number) {
  let x = (n ^ 0x9e3779b9) >>> 0;
  x = Math.imul(x ^ (x >>> 16), 0x85ebca6b) >>> 0;
  x = Math.imul(x ^ (x >>> 13), 0xc2b2ae35) >>> 0;
  return ((x ^ (x >>> 16)) >>> 0) / 0x1_0000_0000;
}

/** Vom Betreiber eingestelltes Wetter: gilt von ab bis bis für alle, danach wieder automatisch. */
export interface WetterWahl { id: WetterId; ab: number; bis: number }
export const WETTER_STUNDEN = [1, 3, 12, 24];

/** Wetter zu einer Zeit (Zeitfenster von 3 Stunden), außer der Betreiber hat etwas eingestellt. */
export function wetterAm(t = Date.now(), wahl?: WetterWahl | null): Wetter & { temp: number; bis: number; gemacht: boolean } {
  const slot = Math.floor(t / WETTER_MS);
  const gemacht = !!wahl && WETTER[wahl.id] && t >= wahl.ab && t < wahl.bis;
  const month = new Date(slot * WETTER_MS).getUTCMonth(); // 0 = Januar
  const winter = month <= 1 || month === 11, sommer = month >= 5 && month <= 7, uebergang = !winter && !sommer;
  // Gewichte je Jahreszeit
  const w: [WetterId, number][] = winter
    ? [['sonne', 2], ['wolken', 4], ['regen', 2], ['schnee', 4], ['nebel', 3], ['gewitter', 0], ['hitze', 0]]
    : sommer
      ? [['sonne', 6], ['wolken', 2], ['regen', 2], ['gewitter', 2], ['hitze', 3], ['nebel', 0], ['schnee', 0]]
      : [['sonne', 4], ['wolken', 4], ['regen', 4], ['gewitter', 1], ['nebel', 2], ['schnee', uebergang && (month === 2 || month === 10) ? 1 : 0], ['hitze', 0]];
  const sum = w.reduce((s, [, n]) => s + n, 0);
  let r = hash(slot) * sum, id: WetterId = 'wolken';
  for (const [k, n] of w) { if (r < n) { id = k; break; } r -= n; }
  if (gemacht) id = wahl!.id;
  const base = winter ? 1 : sommer ? 23 : 12;
  const temp = Math.round(base + (hash(slot + 7777) - 0.5) * 10 + (id === 'hitze' ? 10 : id === 'schnee' ? -5 : id === 'sonne' ? 3 : id === 'regen' ? -2 : 0));
  return { id, ...WETTER[id], temp, bis: gemacht ? wahl!.bis : (slot + 1) * WETTER_MS, gemacht };
}

/** Wie das Wetter die Börse bewegt (Anteil pro Kurs-Takt). */
export const WETTER_BOERSE: Partial<Record<WetterId, Partial<Record<string, number>>>> = {
  sonne: { radler: 0.003, weizen: 0.0015 },
  hitze: { radler: 0.007, weizen: 0.004, korn: -0.003 },
  regen: { radler: -0.004, korn: 0.003 },
  gewitter: { radler: -0.005, korn: 0.003, kakao: 0.004 },
  schnee: { korn: 0.005, kakao: 0.005, radler: -0.006, sekt: 0.002 },
  nebel: { kakao: 0.002 },
};

/** Straße beim Parkplatz-Rennen. */
export const belagVon = (id: WetterId): 'trocken' | 'nass' | 'glatt' => (id === 'schnee' ? 'glatt' : id === 'regen' || id === 'gewitter' ? 'nass' : 'trocken');
