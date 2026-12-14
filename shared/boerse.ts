// Kneipenbörse: Aktien auf Getränke. Die Kurse gelten für alle, schwanken von selbst, steigen mit Käufen (und mit
// Bestellungen am Zapfhahn) und fallen mit Verkäufen. Bezahlt wird in Korken – Spielgeld, wie alles hier.
export type AktieId = 'pils' | 'weizen' | 'radler' | 'korn' | 'sekt' | 'kakao';
export interface Aktie { id: AktieId; icon: string; name: string; text: string; start: number; /** Schwankung pro Kurs-Takt (Anteil). */ vol: number }
export const AKTIEN: Aktie[] = [
  { id: 'pils', icon: '🍺', name: 'Pils AG', text: 'Der Klassiker. Ruhig und zuverlässig.', start: 20, vol: 0.015 },
  { id: 'weizen', icon: '🌾', name: 'Weizen & Söhne', text: 'Steigt gern im Sommer und zum Oktoberfest.', start: 30, vol: 0.022 },
  { id: 'radler', icon: '🍋', name: 'Radler Holding', text: 'Hängt am Wetter. Hitzewelle = Kursfeuerwerk.', start: 12, vol: 0.035 },
  { id: 'korn', icon: '🥃', name: 'Korn KGaA', text: 'Spät abends gefragt, montags im Keller.', start: 45, vol: 0.03 },
  { id: 'sekt', icon: '🍾', name: 'Sekt-Kellerei', text: 'Teuer und launisch – Feiertage, Jubiläen, Pleiten.', start: 80, vol: 0.05 },
  { id: 'kakao', icon: '☕', name: 'Kakao Startup', text: 'Keiner weiß, warum es an der Börse ist. Wild.', start: 5, vol: 0.09 },
];
export const aktie = (id: unknown) => AKTIEN.find((x) => x.id === id) ?? null;

export const BOERSE = {
  /** Alle 2 Minuten ein neuer Kurs, die letzten 180 bleiben (6 Stunden). */
  tickMs: 120_000,
  history: 180,
  /** Gebühr beim Kaufen und Verkaufen (Anteil). */
  fee: 0.02,
  /** Höchstens so viele Stück je Aktie im Depot. */
  maxStueck: 1000,
  /** So stark bewegt ein gehandeltes Stück den Kurs (Anteil). */
  impact: 0.0015,
  /** Ein Bier am Zapfhahn hebt den Kurs der Sorte um so viel (Anteil). */
  zapf: 0.002,
  min: 0.5,
  max: 5000,
};
/** Stückzahlen zum Anklicken. */
export const BOERSE_MENGEN = [1, 10, 50, 100];

export interface BoerseView {
  kurse: Record<AktieId, number>;
  verlauf: Record<AktieId, number[]>;
  depot: Partial<Record<AktieId, { n: number; cost: number }>>;
  news: { at: number; text: string }[];
  /** Wann der nächste Kurs kommt. */
  next: number;
}

/** Was Kaufen kostet bzw. Verkaufen bringt (mit Gebühr, auf ganze Korken gerundet). */
export const kaufPreis = (kurs: number, n: number) => Math.ceil(kurs * n * (1 + BOERSE.fee));
export const verkaufErloes = (kurs: number, n: number) => Math.floor(kurs * n * (1 - BOERSE.fee));
export const fmtKurs = (k: number) => k.toLocaleString('de-DE', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
