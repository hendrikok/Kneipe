// Weltraum-Kneipe: eine eigene Rakete kaufen und mit der ganzen Kneipe zum Mond oder Mars fliegen.
// Das ist nur ein anderes Aussehen (Himmel, Boden, Farben, Fahrzeuge beim Rennen) – alle Spiele bleiben gleich.
export type Ort = 'erde' | 'mond' | 'mars';
export const ORTE: { id: Ort; icon: string; name: string; text: string; fahrzeug: string }[] = [
  { id: 'erde', icon: '🌍', name: 'Erde', text: 'Die gute alte Eckkneipe. Holzwand, Lichterkette, Parkplatz hinterm Haus.', fahrzeug: 'Auto' },
  { id: 'mond', icon: '🌕', name: 'Mond', text: 'Graue Krater, schwarzer Himmel, die Erde hängt über dem Tresen. Gefahren wird im Mondauto.', fahrzeug: 'Mondauto' },
  { id: 'mars', icon: '🔴', name: 'Mars', text: 'Roter Staub, rosa Himmel, zwei kleine Monde. Gefahren wird im Mars-Rover.', fahrzeug: 'Mars-Rover' },
];
export const ortInfo = (o: Ort | undefined | null) => ORTE.find((x) => x.id === o) ?? ORTE[0];
export const RAKETE_PREIS = 3000;
