// Anleitungen der Trink-Minispiele – klein und eigenständig, damit die Regelseite
// sie zeigen kann, ohne das ganze Spielfeld zu laden.
import type { MiniGameId } from '../shared/types';

export const HOW_TO: Record<MiniGameId, string> = {
  exmeter: 'Halten zum Trinken – loslassen, bevor der Balken die rote Linie erreicht.',
  zielwasser: 'Stopp den Zeiger im grünen Feld. Je mittiger, desto größer der Schluck.',
  ruhigehand: 'Halte den Schaum 3,5 s im grünen Bereich: drücken = hoch, loslassen = runter.',
  gluckgluck: 'Tippe genau dann, wenn ein Gluck den Ring trifft. 6 Glucks im Takt = großer Schluck.',
  luftanhalten: 'Tippe schnell zum Schlucken. Die Luft wird knapp – kurz Pause machen zum Atmen!',
  zapfhahn: 'Halten zum Zapfen – loslassen, wenn das Bier im grünen Bereich steht. Zu voll = übergelaufen.',
  anstossen: 'Tippe genau, wenn sich die Gläser in der Mitte treffen. Dreimal hintereinander – jedes Mal schneller.',
  reflex: 'Tippe zum Start, dann warte auf „PROST!“ und tippe so schnell du kannst. Zu früh = nur genippt.',
  bierdeckel: 'Der Bierdeckel pendelt – tippe, um ihn fallen zu lassen. Drei Deckel sauber auf den Turm stapeln.',
  rutsche: 'Halten = Schwung holen, loslassen = Glas über den Tresen schieben. Es muss im grünen Feld stehen bleiben.',
};
