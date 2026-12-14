// Andere Orte für die Kneipe: mit der eigenen Rakete zum Mond oder Mars, mit dem U-Boot auf den Meeresgrund,
// mit der Zeitmaschine aus dem Keller ins Jahr 1985 (nur auf der Erde zu sehen).
// Das ist alles nur ein anderes Aussehen (Himmel, Boden, Farben, Fahrzeuge beim Rennen) – alle Spiele bleiben gleich.
export type Ort = 'erde' | 'mond' | 'mars' | 'meer';
export const ORTE: { id: Ort; icon: string; name: string; auf: string; text: string; fahrzeug: string; mit: 'rakete' | 'uboot' }[] = [
  { id: 'erde', icon: '🌍', name: 'Erde', auf: 'auf der Erde', text: 'Die gute alte Eckkneipe. Holzwand, Lichterkette, Parkplatz hinterm Haus.', fahrzeug: 'Auto', mit: 'rakete' },
  { id: 'mond', icon: '🌕', name: 'Mond', auf: 'auf dem Mond', text: 'Graue Krater, schwarzer Himmel, die Erde hängt über dem Tresen. Gefahren wird im Mondauto.', fahrzeug: 'Mondauto', mit: 'rakete' },
  { id: 'mars', icon: '🔴', name: 'Mars', auf: 'auf dem Mars', text: 'Roter Staub, rosa Himmel, zwei kleine Monde. Gefahren wird im Mars-Rover.', fahrzeug: 'Mars-Rover', mit: 'rakete' },
  { id: 'meer', icon: '🐠', name: 'Meeresgrund', auf: 'auf dem Meeresgrund', text: 'Blaues Licht, Luftblasen, Fische vorm Fenster. Gefahren wird im Mini-U-Boot.', fahrzeug: 'Mini-U-Boot', mit: 'uboot' },
];
export const ortInfo = (o: Ort | undefined | null) => ORTE.find((x) => x.id === o) ?? ORTE[0];
export const RAKETE_PREIS = 3000;
export const UBOOT_PREIS = 2500;
export const ZEITMASCHINE_PREIS = 1985;
