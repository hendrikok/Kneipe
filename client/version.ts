// Spielversion und Änderungen – unten rechts auf der Startseite (antippen klappt die Liste auf).
// Neue Version: oben in VERSIONS eintragen; die erste Zeile ist die aktuelle Version.
import { esc } from './ui';

export interface VersionNote { v: string; date: string; changes: string[] }

export const VERSIONS: VersionNote[] = [
  {
    v: '1.3', date: '14.12.2026', changes: [
      '🍺 Leberschuss: Wer die nächste Runde anfängt, wechselt jetzt wie die Reihenfolge beim Schnippen – schräg gegenüber, dann der Teamkollege, dann wieder schräg gegenüber (statt im Uhrzeigersinn)',
      '🎨 Aufgeräumter Look: Leberschuss bleibt die große Kachel, die anderen Bereiche stehen als Zeilen darunter. Überschriften ohne Emojis, überall eckige Pixel-Kästen. Neue Töne: Korken klimpern ins Glas, der Wirt läutet die Tresenglocke, die Stammgäste klopfen auf den Tisch',
      '🌦️ Wetter für alle: Sonne, Regen, Gewitter, Schnee, Nebel oder Hitze – wechselt alle 3 Stunden. Bewegt die Kneipenbörse und macht den Parkplatz nass oder glatt',
      '🐈 Kneipenkatze Korki läuft ab und zu durchs Bild – antippen und streicheln bringt Korken (3-mal am Tag)',
      '⚓ Neu draußen: Hafen – eigenes U-Boot kaufen und mit der ganzen Kneipe auf den Meeresgrund tauchen. Beim Rennen fährst du Mini-U-Boot',
      '🕰️ Im Keller: die Zeitmaschine – ab ins Jahr 1985 mit Röhrenfernseher-Look und Oldtimer auf dem Parkplatz',
      '🏠 Eigene Kneipe: Zweigstelle eröffnen, Name, Wandfarbe, Deko und Musik aussuchen. Freunde stoßen bei dir an und bringen dir Korken',
      '📈 Neu am Tresen: Kneipenbörse – Aktien auf Pils, Weizen, Radler, Korn, Sekt und Kakao. Kurse für alle, mit Nachrichten; was gezapft wird, steigt',
      '🔦 Neu am Tresen: Keller – jeden Tag ein neuer Raum, 3 Batterien für die Taschenlampe. Korken, Fässer, Ratten, Schätze und 5 verschollene Stammgäste für den Zapfmeister',
      '🚀 Neue Kategorie Draußen: Raketenstartplatz – eigene Rakete kaufen und mit der ganzen Kneipe zum Mond oder Mars fliegen (nur das Aussehen ändert sich)',
      '🏎️ Parkplatz: Rennen um den Block gegen den Wirt (mit Einsatz) oder gegen den Geist deiner Freunde – auf dem Mond im Mondauto, auf dem Mars im Rover',
      '🎳 Neu: Kegelbahn – „In die Vollen“ mit neun Kegeln, bis 4 auf der Bahn, online oder gegen Bots. Schieben in drei Tipps: Startstelle, Richtung, Kraft. Alle Neune und Kranz (12 Punkte)!',
    ],
  },
  {
    v: '1.2', date: '11.12.2026', changes: [
      '🚬 Neu im Hinterzimmer: „Unter der Theke“ – Koks, Marihuana und Heroin, rein virtuell und nur für Korken',
      '❄️ Koks: 10 Minuten blinkt und leuchtet die ganze Kneipe',
      '🌿 Marihuana: 20 Minuten Zielhilfe – Flugbahn bei Leberschuss, ruhigere Linien und Trefferpunkt beim Dart, alle Laufwege beim Billard',
      '💉 Heroin: 15 Minuten wackelt und schwankt alles',
      '💥 Koks + Heroin zusammen: Speedball mit umgekehrten Farben in Zeitlupe',
      '🤢 Nach jeder Droge 1 Minute Kater',
      '🏆 Im Turnier wirkt nichts – und wer im Turnier spielt, kriegt nichts',
      '🎰 Kein Tageslimit mehr beim Glücksspiel – Automaten, Lotto, Rubbellose und Wetten ohne Obergrenze',
    ],
  },
  {
    v: '1.1', date: '10.12.2026', changes: [
      '🎯 Dart schwieriger: Werfen in drei Tipps – Linie links-rechts stoppen, Linie oben-unten stoppen, dann die Kraft. Die Schwierigkeit (Leicht, Mittel, Schwer = Tempo) wird vor dem Spiel gewählt und gilt für den ganzen Tisch',
      '🤬 Bot-Sprüche einstellbar: nett, frech oder derb – derbe Bots beleidigen dich mit Namen und kontern im Chat',
      '👥 Freundesliste zeigt, wo jemand gerade ist: in welchem Spiel oder nur im Menü',
      '💬 Der Wirt antwortet jetzt auf Hilfe-Anfragen und Vorschläge – die Antwort steht unter „Hilfe & Vorschläge“',
    ],
  },
  {
    v: '1.0', date: '09.12.2026', changes: [
      '🍀 Neue Kategorie Glücksspiel: Kneipen-Lotto (5 aus 30, jeden Abend um 20 Uhr, wachsender Jackpot) und vier Rubbellose bis 10.000 Korken',
      '🏇 Pferderennen im Glücksspielautomaten',
      '🃏 Poker-Abend: Texas Hold\'em vom Wirt angekündigt, blinkt oben auf der Startseite',
      '🎟️ Wettbüro im Hinterzimmer: wetten auf laufende Spiele, Turniere und Stammtisch-Fehden (statt der alten Wett-Knöpfe im Spiel)',
      '🏆 Kneipen-Turnier jetzt auch mit Leberschuss (1 gegen 1)',
      '🛢️ Hausbrauerei unter dem Tresen: eigenes Bier brauen, verkaufen oder an den Zapfhahn hängen',
      '📂 Kategorien auf der Startseite lassen sich auf- und zuklappen',
      '📨 Einladungen-Ordner, Freunde zu allen Spielen einladen',
      '📱 Einheitliche Breite auf Handy und PC, kein Zoomen mehr',
      '🔄 Nach einem Update lädt jeder Browser sofort den neuen Stand',
    ],
  },
];
export const VERSION = VERSIONS[0].v;

/** Kleines Versions-Schild mit aufklappbarer Änderungsliste. */
export function versionHtml(): string {
  return `<details class="version">
    <summary title="Was ist neu?">Version ${esc(VERSION)} <span aria-hidden="true">▾</span></summary>
    <div class="vlist">${VERSIONS.map((x) => `<div class="vitem"><b>Version ${esc(x.v)}</b><small>${esc(x.date)}</small>
      <ul>${x.changes.map((c) => `<li>${esc(c)}</li>`).join('')}</ul></div>`).join('')}</div>
  </details>`;
}
