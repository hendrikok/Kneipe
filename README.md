# Kneipe 🍻 – mit Leberschuss 🍺

Eine Kneipe im Browser für Handy und PC. Das Hauptspiel ist **Leberschuss**, das Kronkorken-Trinkspiel: 2 gegen 2, jeder auf seinem eigenen Gerät.

## Die Kneipe (Startbildschirm)

- Beim Öffnen der Seite kommt man in die **Kneipe**. Hier meldet man sich an (**ein Konto für die ganze Kneipe**), findet ✉️ Nachrichten, 👥 Freunde, 🍻 Stammtische, ⚙️ Konto-Einstellungen und 💬 Hilfe & Vorschläge (beim Betreiber: 📥 Postfach).
- **Leiste ganz oben:** steht ein Kneipen-Turnier oder ein **🃏 Poker-Abend** an oder läuft einer (der Poker-Abend blinkt, auch als grüne Karte oben auf der Startseite), zeigt eine schmale Leiste auf jeder Seite Name, Zeit, Plätze und Startgeld – antippen öffnet die Turnierseite. Eine **Happy Hour** steht nur als kleines Schild oben rechts in der Ecke (antippen = Erklärung).
- Unter dem Konto: der **Korken-Stand**, der **🎁 Tagesbonus** (einmal am Tag) und der **🛒 Korken-Shop**.
- Vier Kategorien zum **Auf- und Zuklappen** (▾; rechts stehen die Symbole als Vorschau, der Zustand wird im Browser gemerkt – neu ist nur „Spiele“ offen), alles für alle spielbar:
  - **🎲 Spiele:** 🍺 Leberschuss (öffnet das Leberschuss-Menü), 🎯 Dart, 🎱 Billard, 🎲 Mäxchen, 🤔 Wer bin ich?.
  - **🍀 Glücksspiel:** 🎰 Glücksspielautomaten, 🎱 Kneipen-Lotto, 🎟️ Rubbellose.
  - Jedes Spiel hat ein **Menü wie bei Leberschuss**: Online (offene Tische, Tisch erstellen, Code/Link), Solo gegen Bots (wo es Bots gibt), 📜 Regeln, ← Kneipe.
- **🎯 Meistgesucht:** Wer ein Kopfgeld auf sich hat, steht mit Kopfgeld und Restzeit auf der Startseite – ohne Knopf oder Link: Man muss ihm in einem Spiel begegnen (siehe Klauen).
  - **🍻 Tresen:** 🍺 Zapfmeister, 🛢️ Hausbrauerei.
  - **🚪 Hinterzimmer:** 🧠 Kneipenquiz, 🏆 Kneipen-Turnier, 🃏 Poker-Abend, 🎟️ Wettbüro.
- Neue Bereiche können in `KATEGORIEN` (`client/kneipe.ts`) mit `status: 'bald'` eingetragen werden – dann sind sie „Bald verfügbar“, nur das Betreiber-Konto **Hendrik** kommt rein und sieht Fortschritt und Notizen.

## Korken (Spielgeld)

- Jedes Konto startet mit 100 Korken. Korken kann man **nicht kaufen und nicht auszahlen** – sie sind nur für die Kneipe. Alle Gewinne rechnet der Server aus (`shared/korken.ts` hat alle Zahlen).
- **Verdienen:** Leberschuss online 10 (+15 für einen Sieg, + erzielte Punkte bis 20), solo 3 (+5); Tagesbonus 50; Dart-Bonus (höchstens 250 am Tag); Trinkgeld am Tresen; 3 pro richtiger Quizantwort; Gewinne an den Automaten.
- **Ausgeben:** Korken-Shop, Stammgäste und Upgrades am Tresen, Einzahlungen in die Stammtisch-Kasse.
- **Korken-Shop:** 🥇 Goldkorken (750), 🍾 Sektflaschen (600), 🌃 Tisch-Look „Neon-Kellerbar“ (1100, in der Lobby nur für Käufer wählbar), 🎩 Profil-Rahmen + Hut (450, an- und ablegbar), Walzen-Designs „Wiesn“ (400), „Neon“ (550), „Gold“ (900); 🚩 Stammtisch-Wimpel (1500, kauft der Wirt aus der Kasse: eigene Farbe am Stammtisch-Schild und 8 exklusive Zeichen).

## 🎰 Glücksspielautomaten

- **Der Automat:** ein Spielautomat mit Lauflichtern. Auf der Auswahl-Walze (▲▼, wischen oder 🎲 Zufall) das Spiel wählen, dann Hebel ziehen oder ▶ START.
- **Kneipen-Walze:** 3 × 3 Walzen, 1, 3 oder 5 Gewinnlinien, Einsatz 1/2/5/10/25 pro Linie. Drei Gleiche auf einer Linie zahlen 8× (🍺) bis 160× (Leber); der **Joker** ersetzt jedes Zeichen, drei Joker zahlen 500×. **3 Tickets** irgendwo = 7 **Freirunden** mit gleichem Einsatz. Nach einem Gewinn: **Risikoleiter** – Rot oder Schwarz, richtig = doppelt, falsch = weg (bis 1000 Korken), oder einsacken. **Auto**-Modus (stoppt bei großem Gewinn, Freirunden oder wenn der Tab im Hintergrund ist). Auszahlungsquote ≈ 93 %.
- **Blackjack:** am grünen Filztisch gegen die Bank (6 Decks, neu gemischt pro Hand), Bank zieht bis 16. Gewinn 1:1, Blackjack 3:2, Verdoppeln mit den ersten zwei Karten. Einsatz 5–100.
- **Roulette:** europäischer Kessel (0–36). Chips 1/5/10/25/50 auf Zahlen, Rot/Schwarz, Gerade/Ungerade, 1–18/19–36, Dutzende und Kolonnen setzen; Rückgängig, Löschen, Nochmal, ×2. Zahl 36×, Dutzend/Kolonne 3×, einfache Chancen 2× (Einsatz inklusive). Höchstens 500 pro Dreh; die letzten 12 Zahlen stehen daneben.
- **Mäxchen:** Würfel-Bluff gegen 1–5 Bots oder online mit Freunden und dem Stammtisch (bis 6). Jeder hat 3 Bierdeckel. Ansagen müssen steigen (31 … 65, Päsche, Mäxchen 21). Glauben = selbst würfeln (Mäxchen glauben kostet einen Deckel), Aufdecken = wer falsch lag, gibt einen Deckel ab (beim Mäxchen zwei). Einsatz 0–100 pro Person in den Topf, der Sieger bekommt ihn; gegen Bots legt die Bank für die Bots dazu.
- **Pferderennen:** sechs Pferde mit festen Quoten (2,5 bis 15); Gewinnchance je nach Quote, die Bank behält rund 16 %. Einsatz 5–100, das Rennen läuft als Animation, der Gewinn zeigt sich erst im Ziel.
- Höchstens **1500 Korken Einsatz pro Tag** an den Automaten (Mäxchen, Risikoleiter, Roulette, Pferderennen, Lotto, Rubbellose und Wettbüro eingeschlossen).

## 🍀 Kneipen-Lotto und Rubbellose

- **Kneipen-Lotto:** 5 aus 30, Ziehung **jeden Abend um 20 Uhr** (Serverzeit). Ein Schein kostet 10 Korken (Quicktipp möglich), höchstens 5 pro Ziehung. 30 % jedes Scheins gehen in den **Jackpot** (Start 1000) für 5 Richtige – mehrere teilen; sonst wächst er weiter. 4 Richtige 1500, 3 Richtige 100, 2 Richtige 15. Gewinner bekommen einen Hinweis; gespeichert in `lotto.json`.
- **Rubbellose:** vier Lose – Kleiner Durst (5 Korken, bis 100), Kronkorken-Glück (10, bis 500), Goldenes Fass (25, bis 2.500), Stammtisch-Jackpot (50, bis 10.000). 6 Felder mit Finger oder Maus freirubbeln (oder „Alles aufdecken“); dreimal derselbe Betrag gewinnt ihn. Auszahlung rund 66–70 %. Der Server legt das Los beim Kauf fest; Korken-Stand und Gewinn zeigen sich erst nach dem Aufdecken.

## 🎯 Dart

- **Rund um die Uhr** allein: 1 bis 20, dann Bull – je weniger Pfeile, desto mehr Korken (90 minus Pfeile, 5–50).
- **301** gegen einen Bot (Leicht/Mittel/Profi) oder online mit bis zu 4 Leuten: genau auf 0, Überwerfen setzt die Aufnahme zurück. Einsatz wie bei Mäxchen, dazu ein Sieg-Bonus.
- **Werfen in drei Tipps** (auf die Scheibe oder den Knopf 🎯 Tippen): 1. eine senkrechte Linie läuft links-rechts – tippen stoppt sie; 2. eine waagrechte Linie läuft oben-unten – tippen stoppt sie, wo sich beide kreuzen, sitzt das Fadenkreuz; 3. der **Kraftbalken** läuft – im grünen Feld fliegt der Pfeil genau, zu fest = er steigt nach oben, zu schwach = er fällt nach unten. Die **Schwierigkeit** bestimmt das Tempo von Linien und Kraftbalken: 🐢 Leicht (langsam), 🎯 Mittel, 🔥 Schwer (schnell). Sie wird **vor dem Spiel** gewählt (im Dart-Menü für „Rund um die Uhr“, bei Solo und beim Erstellen eines Online-Tisches), gilt für alle am Tisch und lässt sich während des Spiels nicht ändern – sie steht oben als Schild. Der Server streut den Wurf noch ein kleines bisschen.
- **Bot-Sprüche** (beim Erstellen des Tisches, wie bei Leberschuss): nett, frech oder derb. Die Bots lästern bei schlechten Würfen, Überwerfen, verlorenen Deckeln (Mäxchen) und Fouls (Billard) und erscheinen als Sprechblase über dem Spiel.
- Wer dran ist und nichts tut, für den wirft nach 45 Sekunden der Server (wie ein schwacher Bot; offline schon nach 6 Sekunden).

## 🎱 Billard

- 8-Ball, **nur 1 gegen 1**: gegen einen Bot (Training: Leicht/Mittel/Profi) oder online – mit Lobby wie bei Leberschuss (offene Tische, Code, Link, Einladung an Freunde und Stammtisch). Einsatz 0–100.
- Zielen: auf den Tisch tippen (oder ziehen), wohin die Weiße laufen soll; mit ‹ › um 0,1° / 1° fein nachdrehen (gedrückt halten = weiter), Stärke am Regler (1–100 %), dann **🎱 Stoßen**. Am Computer auch mit Tasten: ← → drehen (Umschalt = 1°), ↑ ↓ Stärke, Enter stößt. Bei Ball in der Hand erst die Weiße hinziehen.
- Zielhilfe: Laufweg der Weißen, Geisterkugel am Treffpunkt, Weg der getroffenen Kugel bis zur Bande (gelb) und wohin die Weiße danach abprallt. Die Physik rechnet jeden Kugelkontakt auf den exakten Berührpunkt zurück – die Kugel läuft auf < 0,5° genau dorthin, wo die gelbe Linie zeigt, auch bei vollem Stoß.
- Nach einem Foul mit versenkter Weißer kommt sie auf den Kopfpunkt – liegt dort eine Kugel, gleich daneben. Der Server rechnet den Stoß, alle sehen dieselbe (weich überblendete) Animation.

## 🤔 Wer bin ich?

- 2–8 Leute online (keine Bots, kein Einsatz). Jeder denkt sich eine Figur für **seinen Nachbarn** aus – echt oder erfunden, tot oder lebendig. Die eigene Figur sieht man nicht, die der anderen schon.
- **Worterkennung:** kleine Tippfehler werden erkannt und korrigiert („Darth Vadr“ → „Meintest du Darth Vader?“; beim Raten zählt „Einstain“ als Einstein, auch Nachname oder bekannter Beiname). Kurze Namen werden nicht „verbessert“.
- Wer dran ist, stellt eine Ja/Nein-Frage, die anderen antworten (Mehrheit zählt; bei „Ja“ darf man weiterfragen). „Bin ich …?“ mit der richtigen Figur gilt sofort als erraten. Erkennt das Spiel einen Rateversuch nicht, stimmen die anderen ab, ob er zählt. Eigene Notizen mit allen Antworten, 🏳️ Aufgeben geht auch. Wer zuerst errät, gewinnt.

## 🏆 Kneipen-Turnier

- Plant **nur der Betreiber** (🛠️ Betreiber → Kneipen-Turnier planen): Name, Spiel (Leberschuss 1 gegen 1, Billard, Dart, Mäxchen), Datum, Uhrzeit, 4/8/16/32 Plätze, Startgeld (0–1000), Extra vom Wirt, Preisaufteilung (alles / 70-30 / 60-30-10) und ein Text. Dort auch ▶ Jetzt starten und Absagen (Startgeld zurück).
- Alle sehen es in der Leiste oben und melden sich an (Startgeld wird abgebucht, Abmelden bis zum Start mit Erstattung). Ist es voll, kann man sich **zum Zuschauen** eintragen (rückt nach, wenn ein Platz frei wird).
- Zur Startzeit wird ein **K.-o.-Baum** gelost (Freilose, wenn nötig; unter 2 Anmeldungen fällt es aus). Jedes Spiel läuft 1 gegen 1 an einem eigenen Tisch; wer dran ist, bekommt ein Fenster „Jetzt spielen“. Wer nach **5 Minuten** nicht da ist, verliert kampflos (und bekommt keinen Preis). Der Turnierbaum ist live auf der Turnierseite, laufende Spiele kann man anschauen.

## ✉️ Private Nachrichten

- Über ✉️ in der Kneipe oder bei Freunden: Postfach mit allen Gesprächen (ungelesene als Zahl), Gespräch mit Live-Nachrichten, „gelesen“-Hinweis, Enter schickt ab (Shift+Enter = neue Zeile). Neue Nachrichten kommen auch als kurzer Hinweis an.
- Höchstens 500 Zeichen, Bremse gegen Spam (20 pro Minute), 🚫 Blockieren. Je Gespräch bleiben die letzten 200 Nachrichten (`dms.json`).

## 🍻 Happy Hour

- Fest **Fr & Sa 20–22 Uhr**, dazu kann der Betreiber spontan eine ausrufen (+30/60/120 Min). Dann gibt es **doppelte Korken** für Leberschuss, Dart-Bonus, Trinkgeld und Tagesbonus. Angezeigt nur als kleines Schild oben in der Ecke.

## 🃏 Poker-Abend

- Plant **nur der Betreiber** (🛠️ Betreiber → Poker-Abend planen): Name, Datum, Uhrzeit, 2–8 Plätze, Buy-in (0–500 Korken), Extra vom Wirt, Ansage. Danach blinkt er bei allen oben in der Leiste und als Karte auf der Startseite.
- **Texas Hold'em als Turnier:** Jeder startet mit 1000 Spielchips, Blinds 10/20 und alle 5 Minuten höher. Passen, Schieben, Mitgehen, Erhöhen (Schieberegler, Min/Pot) und All-in; Side-Pots werden richtig aufgeteilt. 25 Sekunden Bedenkzeit (dann wird geschoben bzw. gepasst); wer zweimal nicht reagiert, gilt als abwesend und wird schnell weitergeschoben.
- Wer keine Chips mehr hat, ist raus. **Preisgeld** (Buy-ins + Extra): bis 3 Spieler alles an den Sieger, 4–5: 70/30, ab 6: 60/30/10. Unter 2 Anmeldungen fällt der Abend aus, Buy-ins zurück. Der Stand liegt in `poker.json` und übersteht einen Neustart.

## 🎟️ Wettbüro (Hinterzimmer)

- Hier steht alles, worauf man gerade wetten kann: **laufende Online-Spiele** (Leberschuss-Räume, Mäxchen, Dart, Billard, Wer bin ich?), **Turnierspiele** und der **Turniersieger** sowie **Stammtisch-Fehden** – mit 👀 Zuschauen, wo es geht. Filter: Alles / Spiele / Turniere / Fehden.
- **Totalisator:** Einsätze 5/10/25/50/100/250, eine Wette pro Sache. Wer richtig liegt, teilt sich den Topf im Verhältnis der Einsätze (5 % an die Bank); die Quote steht live dabei. Ohne Gegenwette oder bei Abbruch gibt es den Einsatz zurück.
- Wetten sind offen: bei Spielen 3 Minuten nach Beginn, beim Turniersieger 15 Minuten, bei Fehden ein Drittel der Fehde-Dauer. Mitspieler (bei Fehden: Mitglieder der beiden Stammtische) wetten nicht. Abgerechnete Wetten bleiben 30 Minuten stehen. Gespeichert in `wetten.json`; offene Spiel-Wetten gehen nach einem Neustart zurück.
- Die alten Wett-Knöpfe im Spiel und am Spieltisch gibt es nicht mehr.

## 🍺 Tresen: Zapfmeister

- Eine **Schicht** hat 8 Bestellungen deiner Stammgäste. **Pils:** halten, Schaum setzen lassen, nachzapfen. **Weizen:** Glas beim Einschenken aufrichten. **Radler:** halb Bier, halb Limo. Je besser das Bier, desto mehr Trinkgeld.
- **Stammgäste** (mehr Trinkgeld): Erwin (gratis), Gabi 150, Bernd 300, Doris 500, Kalle 800, der Professor 1200 (zahlt nur für sehr gute Biere).
- **Upgrades:** Zapfanlage (mehr Spielraum, weniger Schaum), Glas-Designs (+10/20/35 % Trinkgeld), Aushilfe (5/12/25 Korken pro Stunde, auch offline – höchstens 8 Stunden, dann abholen).

## 🛢️ Hausbrauerei (Tresen)

- Sud ansetzen: Rezept wählen und **Malz**, **Hopfen** (je 1–5) und **Maischtemperatur** (60–75 °C) einstellen. Je näher am Rezept, desto höher die **Güte** (40–100 %, etwas Glück dabei); der Braumeister gibt nur grobe Tipps.
- Rezepte: Kneipen-Helles (20 Korken, 1 h), Hauspils (ab 2 Suden), Hefeweizen (ab 5), Dunkles (ab 10), Kneipen-IPA (ab 15), Starkbier-Bock (ab 25, 10 h).
- Fertig: **verkaufen** (Korken nach Güte) oder **an den Zapfhahn** – dann geben die nächsten 25 Gäste beim Zapfmeister +10 bis +50 % Trinkgeld. Bis zu 3 Sudkessel (2. für 300, 3. für 800 Korken).

## 🧠 Kneipenquiz (Hinterzimmer)

- Jede Woche (Montag bis Sonntag, abgerechnet in der Nacht auf Montag) 10 Fragen aus `server/quizfragen.ts`, für alle gleich. Jeder spielt **einmal pro Woche**, 20 Sekunden pro Frage: 10 Punkte plus bis zu 5 für Tempo, 3 Korken pro richtiger Antwort.
- Der Wirt meldet den Stammtisch über die Kasse an (50 Korken Startgeld). Es zählen die **besten 3** Ergebnisse jedes Stammtischs.
- Topf = Startgelder + 100 Korken von der Kneipe. Platz 1–3 bekommen 50/30/20 % in die **Stammtisch-Kasse** und 30/20/10 **Ranglisten-Punkte**. Gespeichert in `quiz.json`.

## 🍻 Stammtische

- Ein **Stammtisch** ist eine feste Gruppe in der Kneipe (Knopf direkt unter dem eigenen Konto). Jeder kann einen **gründen** (Name 3–24 Zeichen, eindeutig, dazu ein Zeichen wie 🦊 oder 🎯) und ist dann der **Wirt** 👑.
- Wer dazu will, schickt eine **Beitrittsanfrage**; der Wirt nimmt sie unter „👥 Leute“ an oder lehnt ab. Jeder sitzt an **höchstens einem** Stammtisch und hat höchstens eine offene Anfrage (eine neue ersetzt die alte). Höchstens 30 Leute pro Stammtisch.
- **Ämter** (unter „👥 Leute“ vergibt der Wirt sie über das Feld unter jedem Namen; alle sehen sie als Schild, Änderungen stehen im Chat):
  - 👑 **Wirt** (genau einer): darf alles – Ämter vergeben, das Wirt-Amt übergeben (er wird dann selbst Ersatzwirt), den Stammtisch auflösen.
  - 🎩 **Ersatzwirt** (bis 2): Anfragen annehmen/ablehnen, Leute rausnehmen (nicht den Wirt und keine anderen Ersatzwirte), aus der Kasse ausgeben, Fehden ansagen/annehmen, Name & Zeichen ändern.
  - 💰 **Kassenwart** (bis 2): aus der Kasse ausgeben (Runde, Freibier, Plätze, Quiz, Wimpel).
  - 🚪 **Türsteher** (bis 3): Beitrittsanfragen annehmen oder ablehnen.
  - 🍺 **Stammgast**: chatten, einzahlen, abstimmen, mitspielen.
- Geht der Wirt, übernimmt der erste Ersatzwirt (sonst wer am längsten dabei ist); geht der Letzte, ist der Stammtisch aufgelöst. Wer geht oder rausfliegt, verliert sein Amt.
- **Stammtisch-Chat:** nur für Mitglieder, live, mit Hinweisen (beigetreten, gegangen …). Neue Nachrichten zeigen eine Zahl am Stammtisch-Knopf.
- **Spieleinladungen:** In der Leberschuss-Lobby stehen unter „📣 Leute an den Tisch holen“ zuerst die **Freunde**, dann der **Stammtisch-Chat** (letzte Nachrichten, Schreiben, „📣 Ganzen Stammtisch einladen“), erst danach Link und QR-Code. Die Einladung landet bei allen im **📨 Einladungen-Ordner** (nicht mehr im Chat); wer online ist, bekommt sie zusätzlich als Fenster.
- **Punkte:** Jedes Online-Spiel eines Mitglieds bringt dem Stammtisch die erzielten Punkte, ein Sieg zusätzlich 5. Die Rangliste hat dafür den Reiter **🍻 Stammtische**. Solo-Spiele zählen nicht.
- **Am Namen:** Der Stammtisch steht als kleines Schild am Namen – in der Kneipe, in der Lobby, in Freundeslisten, in der Spieler-Rangliste, im ⚙️ Konto und in „👤 Mein Profil“.
- **💰 Kasse:** Mitglieder zahlen Korken ein (nicht zurückholbar), alle sehen das **Kassenbuch**. Wirt, Ersatzwirte und Kassenwarte geben aus: 🍻 Runde (je 5/10/25 Korken für alle, die gerade online sind), 🍺 Freibier-Stunde (300, doppelte Leberschuss-Korken für alle Mitglieder), 🪑 +10 Plätze (500, bis 60), 🧠 Quiz-Startgeld (50), 🚩 Wimpel (1500). **Ab 500 Korken stimmt der Stammtisch ab** (24 Stunden, mehr als die Hälfte muss zustimmen; der Wirt zählt als Ja). Punkte und Korken bleiben getrennt.
- **⚔️ Fehde:** Der Wirt (oder ein Ersatzwirt) sagt einem anderen Stammtisch die Fehde an (Reiter „⚔️ Fehde“): 50/100/250/400 Korken Einsatz aus der Kasse, 24/48/72 Stunden. Der andere Wirt nimmt innerhalb von 24 Stunden an (dann geht sein Einsatz auch aus der Kasse) oder lehnt ab; sonst gibt es den Einsatz zurück. Solange sie läuft, zählen alle Stammtisch-Punkte aus Online-Spielen auch für die Fehde. Wer am Ende mehr hat, bekommt beide Einsätze in die Kasse und 25 Ranglisten-Punkte; bei Gleichstand gehen die Einsätze zurück. Jeder Stammtisch steckt in höchstens einer Fehde.
- Gespeichert in `stammtische.json` neben den Konten (mit `.bak`).

## 🦝 Klauen und Schlägerei

- In der Kneipe unter **🦝 Klauen** kann man **Freunde** oder **fremde Stammtisch-Kassen** beklauen (nicht den eigenen Stammtisch).
- Ein Coup sind **5 Minispiele** in zufälliger Reihenfolge, jedes mit Zeitlimit: 🔢 Zahlenschloss (5-stelligen Code knapp 3 s lang merken), 🚨 Alarmanlage (6 Lichter nachtippen), 🧮 Kassensturz (2 kleine Rechnungen wie 7 × 4 + 12), 🥤 Hütchenspiel (3 Becher, 7 Wechsel), 🔐 Tresor (Nadel im breiten grünen Feld stoppen). Bei Stammtischen etwas schwerer (6-stelliger Code, 7 Lichter, 3 Rechnungen, 4 Becher mit 9 Wechseln, 2 Tresor-Felder).
- Vorher wird eine **Kaution** einbehalten: Freunde 15, Stammtische 40 Korken. Ein Fehler oder zu langsam → erwischt, Kaution weg. Alle 5 geschafft → Kaution zurück plus **Beute**: Freunde 12 % ihrer Korken (5–80), Stammtische 20 % der Kasse (20–250).
- Danach 20 Minuten Pause für den Dieb; das Opfer ist 2 Stunden (Stammtisch 4 Stunden) geschützt. Ziele brauchen mindestens 20 Korken (Stammtisch-Kasse 60).
- Der **Beklaute** bekommt sofort Bescheid (Hinweis, rote Karte „🚨 Du wurdest beklaut!“ in der Kneipe; beim Stammtisch auch im Chat und im Kassenbuch). Auch ein erwischter Versuch wird gemeldet.
- **Schlägerei (freiwillig):** 24 Stunden lang kann der Beklaute (bzw. ein Mitglied des Stammtischs) sich einmal mit dem Dieb prügeln. 3 Runden: im grünen Feld zuschlagen. Chance = 25 % + 20 % pro Treffer (höchstens 85 %). Gewonnen → die geklauten Korken kommen zurück (so viele, wie der Dieb noch hat). Verloren → sie bleiben weg. Der Dieb bekommt in beiden Fällen Bescheid.
- **🎯 Kopfgeld:** Statt (oder nach einer verlorenen) Schlägerei kann der Beklaute – beim Stammtisch jedes Mitglied – ein **Kopfgeld** von 10 bis 500 Korken auf den Dieb aussetzen (erhöhbar). Es gilt **48 Stunden**, danach ist der Status weg und die Einzahler bekommen ihr Geld zurück.
- Gesuchte tragen überall ein **🎯 Gesucht**-Abzeichen (Lobby, Spieltische, Spielfeld) und stehen auf der Startseite unter **Meistgesucht** – dort kann man sie aber nicht erreichen.
- Nach einem **Online-Spiel mit einem Gesuchten** bekommen alle anderen Mitspieler 30 Minuten lang die Chance, ihn zur Schlägerei herauszufordern. **Der Schnellste** bekommt ihn, für alle anderen ist die Chance dann weg. Gewinnt er (wie bei der Schlägerei: 3 Runden, 25 % + 20 % pro Treffer), bekommt er das ganze Kopfgeld, und jeder Beklaute bekommt **20 % der Korken des Diebs** zurück (geteilt durch die Zahl seiner Kopfgelder, höchstens so viel, wie geklaut wurde). Verliert er, bleibt das Kopfgeld stehen.
- Der Server erzeugt und prüft alle Aufgaben und würfelt die Schlägerei. Gespeichert in `klau.json` neben den Konten.

## Starten (lokal)

Node.js liegt in `~/.local/node`. Einmal pro Terminal den Pfad setzen:

```bash
export PATH="$HOME/.local/node/bin:$PATH"
```

Dann starten:

```bash
npm run dev
```

- Am Mac: http://localhost:5173
- Am Handy im selben WLAN: die `Network`-Adresse, die Vite beim Start anzeigt (z. B. `http://172.20.10.2:5173`)

## Leberschuss-Menü

- **🔑 Konto** (Anmelden in der Kneipe): Online, Solo und „Mein Profil“ brauchen ein Konto (nur Benutzername + Passwort, keine E-Mail). Schnippen üben, Trinkspiele üben, Regeln und Rangliste gehen ohne. Unter ⚙️ lassen sich Name, Passwort (nur mit dem aktuellen Passwort) und Profilbild ändern. Siehe „Konten“ unten.
- **🍺 Echt-Bier** (Lobby und Solo, Schalter „Virtuell / Echt“): Für alle ohne Brett. Geschnippt wird im Spiel, getrunken echtes Bier aus der Flasche (die Gruppe wählt 0,2, 0,33 oder 0,5 l) statt Minispiel, Schlücke so groß man will. Siehe „Echt-Bier“ unten.
- **👥 Freunde:** Über 👥 in der Kneipe Freunde per Benutzername hinzufügen, Anfragen annehmen oder entfernen. Wer online ist, wird angezeigt – mit **wo er gerade ist**: in welchem Spiel (z. B. „🎯 spielt Dart gegen Bots“, „🍺 Leberschuss · wartet in der Lobby“, „🃏 spielt beim Poker-Abend“), an welcher Stelle (Automaten, Zapfhahn, Wettbüro …) oder „📋 im Menü“. Die Liste aktualisiert sich von selbst. In jeder Lobby (Leberschuss, Mäxchen, Dart, Billard, Wer bin ich?) gibt es „Freunde einladen“ mit allen Freunden und Online-Status: Wer online ist, bekommt ein Einladungs-Fenster und ist mit einem Tipp im Raum.
- **📨 Einladungen:** Alle Einladungen (von Freunden und an den ganzen Stammtisch) landen im Einladungen-Ordner auf der Startseite – auch wenn man gerade offline war (dann auf Wunsch als Mitteilung aufs Handy). Sie verschwinden, sobald man beitritt, das Spiel losgeht, der Tisch zu ist oder nach 3 Stunden.
- **🌍 Online spielen:** Zeigt alle **offenen Lobbys** (alle 3 Sekunden aktualisiert) zum Beitreten oder Zuschauen. Dazu: Raum erstellen oder per 4-stelligem Code beitreten. Jeder stellt sich auf eine Ecke, dann startet der Host. Der Host legt in der Lobby fest:
  - ob die Lobby **🌍 öffentlich** (steht in der Liste) oder **🔒 privat** ist (nur per Code, Link, QR-Code oder Freundes-Einladung);
  - wie schwer die Trink-Minispiele sind (Leicht, Mittel, Schwer);
  - wie groß ein Schluck höchstens ist (Regler 20–35 % eines Biers, Standard 25 %);
  - wie viele Strafschlücke ein Leberknaller gibt (0–15, Standard 5).
- **🤖 Solo gegen Bots:** Du und ein Bot-Kollege gegen zwei Bots. Die Bot-Stärke ist einstellbar (Leicht, Mittel, Schwer, Profi), dazu die gleichen Einstellungen wie online. Solo-Spiele zählen nicht für die Rangliste.
- **🎯 Schnippen üben:** Allein auf dem Spielfeld schnippen. Die Ecke ist frei wählbar, die Korken können liegen bleiben. Die Statistik bleibt im Browser gespeichert.
- **🍺 Trinkspiele üben:** Jedes der zehn Minispiele in jeder Schwierigkeit ausprobieren.
- **👤 Mein Profil:** Dein Konto mit Statistik, Stammtisch, Titeln und freischaltbaren Designs (siehe unten).
- **🏆 Rangliste** und **📜 Regeln.**
- **😀 Emojis:** Im Spiel über „😀 Emojis“ ein Emoji werfen (🍺 🔥 👏 😂 😱 🫣 🤡 💀). Es fliegt bei allen von deiner Ecke hoch. Bots werfen auch mal eins.
- **🔉 Sound:** Kronkorken-Klacken, Flaschenklirren, Pfiff beim Omern, Fanfare bei der Drei und beim Sieg, Gluckern beim Trinken. Alles wird im Browser erzeugt, es werden keine Dateien geladen. Der Knopf schaltet durch: Sound → Sound + Ansagen (vorgelesen) → Stumm.
- **🔁 Revanche:** Am Spielende fordern alle Spieler am Tisch per Knopf eine Revanche. Wollen alle, startet sofort ein neues Spiel mit denselben Plätzen und Einstellungen. Solo startet sie direkt.
- **💬 Chat (Tresen-Talk):** In der Lobby als Karte, im Spiel über den Knopf „💬 Chat“ unten in der Leiste. Neue Nachrichten erscheinen kurz als Sprechblase, der Knopf zeigt ungelesene an. Dazu gibt es Schnell-Sprüche zum Antippen. Im Solo-Spiel geben die Bots ab und zu ihren Senf dazu – wie, stellt man unter **Bot-Sprüche 💬** ein: 😇 nett, 😏 frech (Standard) oder 🤬 derb (ab 18: beleidigt dich mit Namen, flucht und kontert jede Chat-Nachricht). Die Sprüche stehen in `server/sprueche.ts`.
- **🎵 Musik (Kurven-Radio):** Der Knopf oben rechts (im Spiel unten in der Leiste) lädt eine Spotify-Playlist in einem kleinen Player. Standard ist „Football Anthems & Indie Classics“, über „Playlist“ lässt sich jeder Spotify-Playlist-Link eintragen. Spotify wird erst nach dem Klick geladen. Ohne Spotify-Login spielt Spotify nur 30-Sekunden-Ausschnitte, und Browser starten Musik manchmal erst nach einem Tipp auf ▶.

### Online-Raum mit Bots testen

Raum im Browser erstellen, auf eine Ecke stellen, dann in einem zweiten Terminal:

```bash
npm run bots -- CODE
```

Drei Bots treten bei und spielen mit. Sie melden sich mit eigenen Bot-Konten an (Passwort zufällig in `~/.kneipe/bots.secret`). Mit `npm run bots` (ohne Code) spielen vier Bots ein ganzes Spiel als Selbsttest.

### Tests

```bash
npm test
```

Die Tests prüfen:

- Physik, Zonen und Reihenfolge;
- Ecken-Bonus, Wegschießen und Berühren;
- Tischkante ohne Bande (auch hinter dem Leberknaller), Leberknaller zählt nur, wenn der Korken auf dem roten Feld liegen bleibt (auch seitlich vorbei; bei voller Kraft fliegt er hinten runter und zählt nicht; wer schon auf Rot lag, zählt nicht nochmal), und dass Strafschlücke sofort und mehrfach zählen;
- das Wegschnippen eines Leberknallers (nur das eigene Team kann ihn retten);
- Omern;
- Konten (Registrieren, Anmelden, Passwort- und Namensänderung, Profilbild, Freunde), öffentliche/private Lobbys;
- Einstellungen und Spieler, die offline gehen;
- Bot-Stärken, wer trinkt (Knöpfe, Würfeln, Vorschlag, Bedenkzeit, leeres Bier) und ein ganzes Bot-Spiel;
- Korken-Spiele: Automaten, Mäxchen, Dart, Stammtisch-Kasse und Fehde, Tresen, Quiz, Klauen, Schlägerei, Kopfgeld (der Schnellste, Auszahlung, 48 Stunden) Wettbüro (Spiele, Turniere, Fehden), Lotto, Rubbellose, Pferderennen und Hausbrauerei;
- Turniere: je ein komplettes 4er-Turnier mit allen Turnierspielen (Leberschuss, Billard, Dart, Mäxchen) wird wirklich durchgespielt (`turniertest.ts`);
- Poker: Handbewertung, Heads-up-Regeln, Side-Pots, Bedenkzeit und ganze Abende mit 2–8 Zufallsspielern bis zum Sieger (`pokertest.ts`).

## Konten, Freunde und Extras

### Konten

- Ein Konto besteht nur aus **Benutzername** (3–16 Zeichen, jeder Name nur einmal – auch „hendrik“, „Hëndrik“ oder „Hen-drik“ gelten als derselbe Name wie „Hendrik“) und **Passwort** (mindestens 6 Zeichen). Es gibt keine E-Mail und darum auch **keine Passwort-Wiederherstellung**: Passwort gut merken.
- Passwörter werden nur als scrypt-Hash mit Salt gespeichert. Angemeldet bleibt man über ein zufälliges Sitzungs-Token im Browser; der Server speichert davon nur einen Hash. Nach 5 falschen Versuchen wird die Anmeldung kurz gebremst.
- **Passwort ändern** geht nur mit dem aktuellen Passwort. Danach sind alle anderen Geräte abgemeldet.
- **Profilbild:** JPG, PNG oder WebP. Der Browser schneidet es quadratisch zu und verkleinert es auf 256 × 256. Ohne Bild gibt es einen farbigen Kreis mit Anfangsbuchstaben.
- **Alle Spiele** zählen fürs Konto (Titel, Designs), auch Solo. Die **Rangliste** wertet nur Online-Spiele.
- Die Statistiken der alten Profil-Codes werden nicht übernommen (die alte Datei `server/data/profiles.json` bleibt unbenutzt liegen).

**Wo die Konten liegen – und warum sie nicht verschwinden:**

- Die Daten liegen **außerhalb des Projektordners** in `~/.kneipe/` (anderer Ordner über die Umgebungsvariable `KNEIPE_DATA`): `accounts.json` mit den Konten, `avatars/` mit den Profilbildern, `stammtische.json`, `support.json`. Früher hieß der Ordner `~/.leberschuss/` – der Server benennt ihn beim ersten Start einmalig um. Die alten Variablennamen `LEBERSCHUSS_…` gelten weiter. Code-Änderungen, ein neuer Build oder ein neu kopierter Projektordner rühren sie nicht an.
- Jede Änderung wird sicher geschrieben (erst in eine Zwischendatei, dann umbenannt), die vorige Fassung bleibt als `accounts.json.bak`. Dazu kommt pro Tag eine gepackte Sicherung in `backups/` (`accounts-JJJJ-MM-TT.json.gz`, die letzten 30 Tage; zurückholen mit `gunzip`). Ist `accounts.json` kaputt, lädt der Server die `.bak`; geht beides nicht, startet er lieber nicht, statt die Konten zu überschreiben.
- Beim Beenden (Strg+C) und sogar bei einem Absturz wird noch Ungespeichertes geschrieben. Wichtige Änderungen (Konto, Passwort, Name, Bild, Freunde) werden sofort gespeichert, Spielstatistik nach 0,3 s, „zuletzt gesehen“ gesammelt nach 30 s. Die Tests (`KNEIPE_NO_SAVE=1`) lesen und schreiben nichts.

**Freischaltbar** (auswählbar unter „Mein Profil“):

| Design | Kronkorken | Flaschen am Leberknaller |
|---|---|---|
| Pils | von Anfang an | von Anfang an |
| Weizen | 2 Spiele | 30 Schlücke |
| Radler | 20 Punkte | 2 Leberknaller beim Gegner |
| Alt | 3 Siege | 5 Siege |
| 🥨 Wiesn-Märzen (Saison) | ein Spiel im Sept./Okt. – oder 150 Punkte | ein Spiel im Sept./Okt. – oder 8 Siege |
| ❄️ Glühwein (Saison) | ein Spiel im Dezember – oder 100 Schlücke | ein Spiel im Dezember – oder 30 abgewehrte Punkte |

Der Kern des Kronkorkens bleibt in Teamfarbe. Jede der beiden Flaschen eines Leberknallers zeigt das Design des Spielers auf ihrer Seite (oben X 1, unten X 2).

**Titel** (stehen in Lobby und Rangliste, auswählbar): 🐣 Frischling, 🍺 Stammgast (10 Spiele), 🎯 Scharfschütze (100 Punkte), 🐦 Schluckspecht (150 Schlücke), 🛢️ Eiserne Leber (10 Biere), 💥 Leberknaller-König (10 Leberknaller), 🏆 Tresenmeister (10 Siege), 🙈 Pechvogel (3 Eigentore), 😵 Verschlucker (10-mal verschluckt), 🛡️ Abwehrchef (40 abgewehrte Punkte).

### Extras

- **💬 Hilfe & Vorschläge** (in der Kneipe, mit Konto): Jeder kann eine Hilfe-Anfrage oder einen Vorschlag schreiben (3–1000 Zeichen, höchstens 5 in 10 Minuten). Lesen kann das **nur das Betreiber-Konto „Hendrik“** – bei ihm heißt der Knopf **📥 Postfach** (mit Zahl der ungelesenen). Dort: nach Hilfe/Vorschlägen filtern, gelesen/ungelesen, löschen; neue Nachrichten kommen live an (mit kurzem Hinweis). Mit **💬 Antworten** schreibt der Betreiber zurück (nochmal antworten ändert die Antwort). Der Absender bekommt sofort einen Hinweis (und eine Mitteilung aufs Handy, wenn die Kneipe zu ist), eine Zahl am Knopf „Hilfe & Vorschläge“ und sieht dort unter **📬 Deine Nachrichten** seine Anfragen mit den Antworten. Fremde Nachrichten sieht niemand außer dem Betreiber – auch nicht über die Schnittstelle (der Server prüft das). Gespeichert in `support.json` neben den Konten.
  - **🛠️ Betreiber** (nur Hendrik, Knopf unten in der Kneipe): Korken an ein Konto verschenken oder in die Kasse eines Stammtischs legen (1–100.000, mit Nachfrage). Der Empfänger bekommt einen Hinweis, beim Stammtisch steht es im Chat und im Kassenbuch.
  - Der Server merkt sich beim ersten Mal die **Konto-ID** von „Hendrik“. Benennt sich Hendrik um, bleibt er Betreiber; wer danach den Namen „Hendrik“ nimmt, bekommt das Postfach nicht. Anderer Name: Umgebungsvariable `KNEIPE_ADMIN`. Zurücksetzen: Server stoppen, in `support.json` den Eintrag `adminId` auf `null` setzen.
- **1 gegen 1** (Lobby und Solo): Jeder spielt beide Ecken seines Teams und hat zwei Biere. Im Spiel steckt dahinter eine „zweite Ecke“ (`twinOf`), die der Spieler mitsteuert. Wer trinkt, wird nicht gefragt: geteilt wird nach Füllstand.
- **Zeitlupe** (Einstellung „Aus / 💥 Leberknaller / 🎬 Highlights“): Nach dem Schuss läuft der große Moment nochmal mit 35 % Tempo, ohne Geräusche, mit Rahmen „ZEITLUPE“. Highlights = zusätzlich die Drei und Abwehr von mindestens 2 Punkten.
- **🙃 Flip-Korken** (an/aus, Standard an): Mit 1/25 Chance pro Schuss – bei 100 % Stärke **immer** – klappt der Korken beim Schnippen um. Er rutscht 10–36° schief und mit 60–105 % der Kraft los, schlingert gut eine halbe bis eine Sekunde (Drift plus Hin-und-her) und bremst dabei 1,8× stärker; man sieht ihn sich überschlagen (Deckel/Blech-Unterseite). Ansage „🙃 Geflippt!“ und Eintrag im Verlauf. Am Zielpfeil steht bei 100 % „flippt!“. Bots bleiben knapp unter 100 %. Gilt auch beim Schnippen-Üben (immer an).
- **Chaos-Runden** (an/aus): Jede Runde eine zufällige Karte: 🧊 glatter Tisch (Reibung × 0,55), 🍺 Bierlache (Pfütze, darin Reibung × 4), 🌬️ Rückenwind (quer über den Tisch, hilft keinem Team mehr), 2️⃣ doppelte Punkte, 💥 Leberknaller × 3. Die Bots rechnen mit denselben Regeln.
- **Tisch-Look** Kneipe / Biergarten / Wiesn: gilt für alle am Tisch, jeder Sitzende darf in der Lobby wechseln.
- **Ersatz-Bot**: Nach 20 s offline spielt ein Bot (Stärke wie in den Einstellungen) für den Spieler – schnippen, raten, omern, trinken –, bis er zurück ist.
- **Vibration** (nur Android, iPhones können das im Browser nicht): wenn du dran bist, bei Leberknaller, eigener Drei und Spielende. „Stumm“ schaltet auch die Vibration aus.
- **QR-Code** in der Lobby („📱 QR-Code“) mit dem Einladungslink – eigener Encoder in `client/qr.ts`, nichts wird nachgeladen.
- **Ranglisten am Spielende**: 🎯 Treffer (Punkte), 🛡️ Abwehr (abgewehrte Punkte), 🍺 Trinken (größter Schluck im Schnitt).

## Regeln, wie sie im Spiel umgesetzt sind

- **Start:** Ein zufälliger Spieler versteckt einen Kronkorken in einer Hand, das andere Team rät. Wer richtig liegt, bestimmt, welcher Spieler anfängt.
- **Reihenfolge:** Starter, dann der diagonal Gegenüber, dann der Teamkollege des Starters, zuletzt der Übrige.
- **Anfang wechselt:** Jede neue Runde beginnt der Nächste aus der Reihenfolge der ersten Runde, also wie beim Schnippen: Starter, schräg gegenüber, Teamkollege des Starters, wieder schräg gegenüber (z. B. Rot 1 → Blau 2 → Rot 2 → Blau 1 → Rot 1 …). Der Rest der Reihenfolge ergibt sich wieder wie oben.
- **Schnippen:** Den Korken auf der eigenen Ecke verschieben, dann irgendwo hinziehen und loslassen (Schleuder). Je weiter man zieht, desto fester der Schuss.
- **Punkte:** Feld 1, 2 oder 3 im gegnerischen Feld. Eine kleine Berührung reicht, es zählt immer das höhere Feld.
- **Jeder Korken im Feld zählt – egal wem er gehört:** Die Felder vor dem Tor eines Teams zählen immer für das andere Team. Bleibt dein eigener Korken in deinem eigenen Feld liegen (z. B. nach dem Abwehren), bekommen die Gegner diese Punkte. Ansage: „🎁 Eigenes Feld!“.
- **Abwehren:** Gegnerische Korken aus dem eigenen Feld schießen. Dabei aufpassen, dass der eigene Korken nicht selbst im eigenen Feld liegen bleibt.
- **Keine Bande:** An keiner Kante, auch nicht hinter den Flaschen. Wer über die Tischkante schnippt, dessen Korken fliegt sichtbar vom Tisch („Vom Tisch!“) und zählt nicht. **Leberknaller nur auf dem roten Feld:** Der Korken muss am Ende auf dem roten Feld hinter den Flaschen liegen. Fliegt er hinten runter, ist er einfach vom Tisch. Gilt in jedem Modus (online, Solo, Schnippen üben).
- **Promille-Modus** (Einstellung, standardmäßig aus): Je leerer dein Bier, desto mehr wackelt beim Zielen die Richtung und ein wenig die Kraft. Die Anzeige zeigt dazu deine „Promille“. Bots wackeln genauso.
- **Ecke:**
  - Wird ein wartender Korken von seiner Ecke geschossen, darf sein Spieler nicht mehr schnippen.
  - Wird ein *liegender* Korken auf der Ecke nur angestoßen, darf er nicht mehr verschoben werden.
  - Landet ein Korken auf der Ecke des anderen Teams, schnippt ihn der Spieler dieser Ecke am Rundenende nochmal. Die Punkte zählen dann für dessen Team.
- **Leberknaller:** Bleibt ein Korken auf dem roten Feld hinter den Flaschen liegen, bekommt das Team dieses Tores Strafschlücke (Standard 5).
  - Rot reicht: Egal ob der Korken zwischen den Flaschen durch oder seitlich vorbei kommt. Berühren reicht, wie bei den Punktefeldern.
  - Bleibt er nicht auf dem roten Feld liegen (daneben oder hinten vom Tisch), ist es kein Leberknaller. Ein Korken, der schon auf Rot lag und nur verschoben wird, zählt nicht nochmal.
  - Die Strafschlücke zählen sofort, auch in derselben Runde: Die Punkte des Teams werden zuerst damit verrechnet und nicht getrunken. Beispiel: 4 Punkte, aber 5 Strafschlücke → das Team trinkt nicht, 1 Strafschluck bleibt.
  - Mehrere Leberknaller zählen jeder voll.
  - **Wegschnippen:** Schnippt das Team, dessen Tor es ist, den Korken später wieder vom roten Feld (oder vom Tisch), verfällt der Leberknaller: Die Strafschlücke werden zurückgenommen. Das gilt auch für Leberknaller, die man sich selbst eingeschossen hat. Das andere Team kann ihn nicht wegschießen: Schießt es den Korken weg, zählt der Leberknaller trotzdem. Die Bots kennen die Regel und versuchen, Korken vom eigenen roten Feld zu schießen.
- **Omern:** Jedes Team darf einmal pro Spiel omern. Dann darf das andere Team in dieser Runde nicht trinken, seine Schlücke verfallen. Nach jeder Runde gibt es dafür 12 Sekunden Bedenkzeit, bevor getrunken wird.
- **Ansagen:** Meldungen am rechten Rand zeigen wie ein zweiter Chat, was passiert ist (Punkte, Leberknaller, Abgewehrt, Omern, wer dran ist). Neue kommen unten dazu, ältere blenden sich nach ein paar Sekunden aus. Sie liegen nie im Weg: Klicks gehen durch sie hindurch. Über den Sound-Knopf („Sound + Ansagen“) werden sie auch vorgelesen.
- **Knopfleiste:** Chat, Emojis, Musik, Sound und Verlassen bleiben immer klickbar, auch über Einblendungen wie Hand raten, Omern, Trinken oder Spielende.
- **Trinken:**
  - Jedes Team trinkt so viele Schlücke, wie es Punkte hat.
  - **Wer trinkt?** Vor dem ersten Schluck legt das Team per Knopfdruck fest, wer trinkt: 🙋 „Ich trinke alle“, 👉 „Partner trinkt alle“, 🤝 Teilen (Vorschlag nach Füllstand), 🎲 Würfeln (jeder Schluck einzeln ausgelost) oder ab 3 Schlücken selbst verteilen. Wer zuerst drückt, entscheidet für beide. Nach 30 Sekunden gilt der Vorschlag. Ist ein Bier leer, trinkt automatisch der andere, auch den Rest, wenn ein Bier mitten in der Runde leer wird.
  - Jeder Schluck ist ein Geschicklichkeits-Minispiel, und **jeder Schluck einer Runde ist ein anderes**: Bei 3 Schlücken gibt es 3 verschiedene Minispiele. Erst kommen alle zehn in zufälliger Reihenfolge dran, dann wird neu gemischt (nie zweimal dasselbe hintereinander):
    - **Ex-Meter:** halten zum Trinken, loslassen, bevor der Balken die rote Linie erreicht;
    - **Zielwasser:** den Zeiger im grünen Feld stoppen, je mittiger, desto mehr;
    - **Ruhige Hand:** den Schaum 3,5 Sekunden im grünen Bereich halten;
    - **Gluck-Gluck:** im Takt tippen, wenn ein Gluck den Ring trifft;
    - **Luft anhalten:** schnell tippen, aber rechtzeitig Luft holen;
    - **Zapfhahn:** halten zum Zapfen (läuft immer schneller), im grünen Bereich loslassen – zu voll = übergelaufen;
    - **Anstoßen:** dreimal tippen, wenn sich die Gläser in der Mitte treffen, jedes Mal schneller;
    - **Prost-Reflex:** nach dem Start auf „PROST!“ warten und so schnell wie möglich tippen; zu früh = nur genippt, ab Mittel gibt es Finten;
    - **Bierdeckel-Turm:** drei pendelnde Bierdeckel sauber stapeln; zu viel Versatz = umgekippt;
    - **Tresen-Rutsche:** Schwung holen, loslassen, das Glas muss im grünen Feld stehen bleiben; zu fest = vom Tresen.
  - Ein gut gespielter Schluck schafft bis zu 25 % eines Biers (in der Lobby einstellbar: 20–35 %). Wer patzt, verschluckt sich, verschüttet oder nippt nur (2 %).
  - Wer zuerst beide Biere leer hat, gewinnt.
- **Echt-Bier:**
  - **Flaschengröße:** Ist Echt-Bier an, wählt der Host (bzw. man selbst im Solo) **0,2 l, 0,33 l (Standard) oder 0,5 l**. Alle am Tisch trinken aus derselben Größe; Anzeige, Eingabe, Foto-Messung und Prognose rechnen damit. Während des Spiels lässt sie sich nicht ändern.
  - Man nimmt so viele echte Schlücke, wie man im Spiel trinken müsste – **jeder so groß, wie man will**, ohne Grenze. Die Einstellung „Schluckgröße“ (20–35 %) ist im Echt-Modus ausgeblendet und gilt nur noch für die Bots.
  - Wer trinkt, bekommt statt Minispiel ein Fenster: **getrunkene Menge in ml** eintippen oder per Regler einstellen (die Flasche zeigt den Rest). Mindestens 1 ml, höchstens was noch in der Flasche ist.
  - Wird die Flasche dabei leer, gibt man an, nach wie vielen der Schlücke – die übrigen trinkt der Partner.
  - **📷 Beweisfoto (optional):** für die anderen am Tisch. Nach dem Foto markiert man den Pegel (Boden, Schulter, Pegel antippen; Schätzung: ≈ 85 % des Inhalts bis zur Schulter, bei 0,33 l also ≈ 280 ml, der Rest im Hals). Ist noch nichts eingetragen, wird die Messung vorgeschlagen.
  - **Gegencheck (nur Hinweis):** Weicht die Angabe um mehr als 20 ml bzw. 25 % von der Foto-Messung ab, kommt vor dem Absenden ein Hinweis, z. B. „Der Schluck sieht auf dem Foto kleiner aus als angegeben (Foto ≈ 90 ml, angegeben 180 ml). Sicher, dass du ihn so bestätigen möchtest?“ – mit „Angabe ändern“ oder „Ja, bestätigen“. Das Spiel entscheidet nichts.
  - **Abstimmung:** Wird ein Foto geschickt, stimmen alle anderen Menschen am Tisch (keine Bots, keine Zuschauer) 30 Sekunden lang ab: 👍 stimmt / 👎 stimmt nicht. Sie sehen Foto, Angabe und die Foto-Messung des Trinkers. Wer nicht abstimmt, zählt als 👍, Gleichstand = stimmt. Mehrheit 👎 → **1 Strafschluck** für das Team des Trinkers, verrechnet wie ein Leberknaller-Strafschluck mit den Punkten der nächsten Runde. Das Spiel wartet nicht auf die Abstimmung. Ohne andere Menschen am Tisch (Solo) gibt es keine Abstimmung.
  - Das Foto wird verkleinert direkt an die anderen weitergereicht, **der Server speichert es nicht**. Bei den anderen verschwindet es mit dem Ende der Abstimmung, spätestens am Spielende oder beim Verlassen des Raums.
  - **🔮 Prognose** (Knopf unten, nur im Echt-Modus): Spieler auswählen → wie viele Schlücke er voraussichtlich noch bis zur leeren Flasche braucht. Gerechnet wird Restbier ÷ seine durchschnittliche Schluckgröße in diesem Spiel; hat er noch nicht getrunken, der Schnitt des Tisches, ganz am Anfang eine Annahme von 30 ml. Nur eine Anzeige bei dir, die anderen sehen davon nichts.
  - Zeit zum Trinken und Eintragen: 5 Minuten, danach gilt „nur genippt“. Bots (und Ersatz-Bots) trinken virtuell weiter.
- **Bot-Kollege (Solo):**
  - Du legst fest, wer trinkt (siehe oben). Der Vorschlag „Teilen“ richtet sich nach den Füllständen, bei Gleichstand bekommst du eher einen mehr (bei 3 Schlücken 2 für dich, 1 für ihn).
  - Der Bot trinkt genau die Schlücke, die du ihm gibst. Bist du nicht mehr verbunden, übernimmt er auch deine.

### Annahmen (bitte prüfen)

- Omern entscheidet man nach der Runde, bevor getrunken wird (12 Sekunden). Wer nicht entscheidet, omert nicht.
- Tempo: Nach dem letzten Schuss bleibt das Feld 2,5 Sekunden stehen, bevor die Runde ausgewertet wird. Nach dem Trinken sind es 5 Sekunden bis zur nächsten Runde. Bots lassen sich 2–4 Sekunden Zeit. Die Werte stehen in `TIMING` in `server/game.ts`.
- Ein Korken fliegt vom Tisch, sobald seine Mitte über die Kante geht.
- Die Trinkpause dauert höchstens 75 Sekunden. Danach wird für offene Schlücke nur noch genippt.
- Ist ein Spieler, der dran ist, 30 Sekunden offline, verfällt sein Zug.
- Feld 1 und 2 sind größer als auf der ersten Skizze, angelehnt an das Spielfeld-Bild. Die Maße stehen oben in `shared/geometry.ts`.

## Speicher, Ladezeit und Datenverbrauch

- **Startpaket klein:** Menü, Konto und Lobby laden zuerst (≈ 33 KB gepackt). Spielfeld, Minispiele und Übungen kommen als zweites Paket (≈ 26 KB) im Hintergrund nach, sobald der Browser Luft hat.
- **Zwischenspeicher:** Alle Dateien unter `/assets` tragen einen Hash im Namen und bleiben ein Jahr im Browser; nach einem Update lädt der Browser nur die geänderten Dateien neu. Profilbilder werden über ihre Version im Link ebenfalls dauerhaft zwischengespeichert. Der Server packt jede Datei nur einmal (Brotli, sonst Gzip) und merkt sich das Ergebnis.
- **Live-Verbindung gepackt:** Nachrichten ab 1 KB gehen komprimiert über die Leitung (ein ganzes Spiel ≈ 100 statt 350 KB). Der Chat-Verlauf kommt nur beim Betreten des Raums mit, danach jede Nachricht einzeln. Die Lobby-Liste meldet der Server nur, wenn sich etwas ändert, statt dass jeder Browser alle 3 Sekunden fragt.
- **Zeichnen:** Tisch, Felder, Tore und Flaschen werden einmal vorgezeichnet und pro Bild nur kopiert – etwa 7× weniger Rechenarbeit pro Bild, schont den Handy-Akku.
- **Server:** Anmeldung und Namenssuche über Nachschlage-Tabellen statt alle Konten zu durchsuchen; die Rangliste wird nur nach Änderungen neu berechnet; Profilbilder haben 192 × 192 px (WebP, sonst JPEG, höchstens etwa 60 KB).
- **Billard:** die Einzelbilder eines Stoßes (bis ≈ 30 KB) gehen nur mit dem Update direkt nach dem Stoß raus, nicht mehr mit jedem weiteren (Chat, Wetten, Uhr).
- **Gebündelt:** Einsatz und Gewinn an den Automaten kommen als eine Korken-Nachricht; Änderungen an Turnier und Happy Hour lösen je Browser nur einen Abruf der Leiste aus; Nachrichten werden gesammelt gespeichert. Die Leiste zeichnet nur neu, wenn sich etwas geändert hat, und Uhren laufen nicht in Tabs im Hintergrund.

## Aufbau

```
shared/   Regeln, Einstellungen, Spielfeld-Geometrie, Physik (Client und Server)
server/   Spielserver (Socket.IO), Spiellogik, Konten, Stammtische, Postfach, Bots, Rangliste, Tests;
          Korken: shop.ts, casino.ts (Walze, Blackjack, Roulette), spieltische.ts (Mäxchen, Dart, Billard, Wer bin ich?),
          wetten.ts (Wettbüro), turnier.ts (Kneipen-Turnier), poker.ts (Poker-Abend), lotto.ts, brauerei.ts, dms.ts (private Nachrichten), happyhour.ts,
          klau.ts (Klauen, Schlägerei, Kopfgeld), tresen.ts, quiz.ts + quizfragen.ts
client/   Oberfläche: Kneipe, Stammtische, Menü, Lobby, Canvas-Spielfeld, Trink-Minispiele, Übungsmodi,
          Korken-Shop, Automaten (automaten.ts), Spieltische, Billard, Wer bin ich?, Turnier, Nachrichten, Tresen, Kneipenquiz,
          Wettbüro (wettbuero.ts), Lotto + Rubbellose (gluecksspiel.ts), Poker (poker.ts), Hausbrauerei (brauerei.ts)
```
