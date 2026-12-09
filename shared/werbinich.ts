// „Wer bin ich?": Worterkennung mit Tippfehler-Toleranz (Browser und Server).
// Jeder denkt sich für seinen Nachbarn eine Figur aus (echt oder erfunden, tot oder lebendig).
// Bekannte Figuren werden bei kleinen Tippfehlern auf die richtige Schreibweise korrigiert,
// und beim Raten zählen auch Nachname, Spitzname oder ein Buchstabendreher.

/** Bekannte Figuren: erste Schreibweise = richtig, danach Spitznamen und andere Schreibweisen. */
export const FIGUREN: string[][] = [
  // Wissenschaft, Geschichte
  ['Albert Einstein', 'Einstein'], ['Isaac Newton', 'Newton'], ['Marie Curie', 'Curie'], ['Charles Darwin', 'Darwin'], ['Galileo Galilei', 'Galilei', 'Galileo'],
  ['Stephen Hawking', 'Hawking'], ['Nikola Tesla', 'Tesla'], ['Leonardo da Vinci', 'Da Vinci', 'Leonardo'], ['Christoph Kolumbus', 'Kolumbus', 'Columbus'],
  ['Julius Caesar', 'Caesar', 'Cäsar'], ['Kleopatra', 'Cleopatra'], ['Napoleon', 'Napoleon Bonaparte'], ['Karl der Große', 'Karl der Grosse', 'Charlemagne'],
  ['Martin Luther', 'Luther'], ['Martin Luther King', 'MLK'], ['Mahatma Gandhi', 'Gandhi'], ['Nelson Mandela', 'Mandela'], ['Abraham Lincoln', 'Lincoln'],
  ['George Washington', 'Washington'], ['John F. Kennedy', 'Kennedy', 'JFK'], ['Otto von Bismarck', 'Bismarck'], ['Konrad Adenauer', 'Adenauer'],
  ['Willy Brandt'], ['Helmut Kohl', 'Kohl'], ['Helmut Schmidt'], ['Angela Merkel', 'Merkel'], ['Queen Elizabeth', 'Elizabeth II', 'Die Queen', 'Queen Elizabeth II'],
  ['Prinzessin Diana', 'Lady Di', 'Diana'], ['König Charles', 'Charles III', 'Prinz Charles'], ['Barack Obama', 'Obama'], ['Donald Trump', 'Trump'],
  ['Wladimir Putin', 'Putin', 'Vladimir Putin'], ['Papst Franziskus', 'Franziskus'], ['Jesus', 'Jesus Christus'], ['Moses'], ['Buddha'], ['Sokrates', 'Socrates'],
  ['Aristoteles'], ['Platon', 'Plato'], ['Karl Marx', 'Marx'], ['Sigmund Freud', 'Freud'], ['Johannes Gutenberg', 'Gutenberg'], ['Jeanne d’Arc', 'Jeanne d Arc', 'Johanna von Orleans'],
  ['Neil Armstrong', 'Armstrong'], ['Juri Gagarin', 'Gagarin', 'Yuri Gagarin'], ['Elon Musk', 'Musk'], ['Steve Jobs'], ['Bill Gates'], ['Mark Zuckerberg', 'Zuckerberg'],
  // Kunst, Musik
  ['Wolfgang Amadeus Mozart', 'Mozart'], ['Ludwig van Beethoven', 'Beethoven'], ['Johann Sebastian Bach', 'Bach'], ['Johann Wolfgang von Goethe', 'Goethe'],
  ['Friedrich Schiller', 'Schiller'], ['William Shakespeare', 'Shakespeare'], ['Pablo Picasso', 'Picasso'], ['Vincent van Gogh', 'Van Gogh'], ['Frida Kahlo', 'Kahlo'],
  ['Elvis Presley', 'Elvis'], ['Michael Jackson'], ['Madonna'], ['Freddie Mercury'], ['John Lennon', 'Lennon'], ['Paul McCartney', 'McCartney'], ['Bob Marley', 'Marley'],
  ['Jimi Hendrix', 'Hendrix'], ['Kurt Cobain', 'Cobain'], ['Amy Winehouse', 'Winehouse'], ['Taylor Swift'], ['Beyoncé', 'Beyonce'], ['Rihanna'], ['Lady Gaga'],
  ['Ed Sheeran', 'Sheeran'], ['Helene Fischer'], ['Udo Lindenberg', 'Lindenberg'], ['Herbert Grönemeyer', 'Grönemeyer', 'Groenemeyer'], ['Nena'],
  ['Dieter Bohlen', 'Bohlen'], ['Heino'], ['Roland Kaiser'], ['DJ Ötzi', 'DJ Oetzi'], ['Falco'], ['Rammstein-Sänger Till Lindemann', 'Till Lindemann', 'Lindemann'],
  ['Eminem'], ['Snoop Dogg'], ['Drake'], ['Billie Eilish'], ['Adele'], ['Elton John'], ['Mick Jagger', 'Jagger'], ['Ozzy Osbourne', 'Ozzy'],
  // Film, Fernsehen
  ['Marilyn Monroe', 'Monroe'], ['Charlie Chaplin', 'Chaplin'], ['Arnold Schwarzenegger', 'Schwarzenegger', 'Arnie'], ['Leonardo DiCaprio', 'DiCaprio'],
  ['Brad Pitt'], ['Angelina Jolie'], ['Tom Cruise'], ['Tom Hanks'], ['Johnny Depp'], ['Will Smith'], ['Keanu Reeves'], ['Jackie Chan'], ['Bruce Lee'],
  ['Meryl Streep'], ['Scarlett Johansson'], ['Til Schweiger', 'Schweiger'], ['Thomas Gottschalk', 'Gottschalk'], ['Günther Jauch', 'Jauch', 'Guenther Jauch'],
  ['Stefan Raab', 'Raab'], ['Heidi Klum', 'Klum'], ['Jan Böhmermann', 'Böhmermann'], ['Hape Kerkeling', 'Kerkeling'], ['Loriot'], ['Otto Waalkes', 'Otto'],
  ['Mr. Bean', 'Mister Bean'], ['Barbara Schöneberger', 'Schöneberger'], ['Bud Spencer'], ['Terence Hill'], ['David Hasselhoff', 'Hasselhoff', 'The Hoff'],
  // Sport
  ['Michael Schumacher', 'Schumi', 'Schumacher'], ['Franz Beckenbauer', 'Beckenbauer', 'Der Kaiser'], ['Thomas Müller', 'Thomas Mueller'], ['Manuel Neuer', 'Neuer'],
  ['Lionel Messi', 'Messi'], ['Cristiano Ronaldo', 'Ronaldo', 'CR7'], ['Diego Maradona', 'Maradona'], ['Pelé', 'Pele'], ['Muhammad Ali', 'Ali'], ['Usain Bolt', 'Bolt'],
  ['Michael Jordan'], ['Dirk Nowitzki', 'Nowitzki'], ['Boris Becker'], ['Steffi Graf'], ['Roger Federer', 'Federer'], ['Serena Williams'], ['Sebastian Vettel', 'Vettel'],
  ['Lewis Hamilton', 'Hamilton'], ['Tiger Woods'], ['Mike Tyson', 'Tyson'], ['Wladimir Klitschko', 'Klitschko'], ['Jürgen Klopp', 'Klopp', 'Juergen Klopp'],
  ['Michael Phelps', 'Phelps'], ['Oliver Kahn', 'Kahn'], ['David Beckham', 'Beckham'], ['Zlatan Ibrahimović', 'Zlatan', 'Ibrahimovic'],
  // Erfundene Figuren
  ['Harry Potter'], ['Hermine Granger', 'Hermine', 'Hermione'], ['Ron Weasley'], ['Albus Dumbledore', 'Dumbledore'], ['Lord Voldemort', 'Voldemort'],
  ['Frodo Beutlin', 'Frodo', 'Frodo Baggins'], ['Gandalf'], ['Gollum', 'Sméagol', 'Smeagol'], ['Darth Vader', 'Vader', 'Anakin Skywalker'], ['Luke Skywalker'],
  ['Yoda', 'Meister Yoda'], ['Han Solo'], ['Prinzessin Leia', 'Leia'], ['Chewbacca', 'Chewie'], ['James Bond', '007'], ['Sherlock Holmes', 'Sherlock'],
  ['Indiana Jones', 'Indy'], ['Batman', 'Bruce Wayne'], ['Superman', 'Clark Kent'], ['Spider-Man', 'Spiderman', 'Peter Parker'], ['Iron Man', 'Tony Stark'],
  ['Wonder Woman'], ['Der Joker', 'Joker'], ['Hulk'], ['Thor'], ['Captain America'], ['Deadpool'], ['Wolverine'], ['Catwoman'],
  ['Micky Maus', 'Mickey Mouse', 'Mickey Maus'], ['Donald Duck'], ['Dagobert Duck', 'Onkel Dagobert', 'Dagobert'], ['Goofy'], ['Bugs Bunny'],
  ['Homer Simpson', 'Homer'], ['Bart Simpson', 'Bart'], ['Marge Simpson'], ['SpongeBob', 'SpongeBob Schwammkopf', 'Spongebob'], ['Patrick Star'],
  ['Pumuckl'], ['Biene Maja', 'Maja'], ['Heidi'], ['Pippi Langstrumpf', 'Pippi'], ['Der kleine Prinz', 'Kleiner Prinz'], ['Rotkäppchen', 'Rotkaeppchen'],
  ['Schneewittchen'], ['Aschenputtel', 'Cinderella'], ['Dornröschen'], ['Rapunzel'], ['Hänsel', 'Haensel'], ['Gretel'], ['Rumpelstilzchen'],
  ['Der Weihnachtsmann', 'Weihnachtsmann', 'Santa Claus', 'Nikolaus'], ['Osterhase'], ['Zahnfee'], ['Pinocchio'], ['Peter Pan'], ['Tinker Bell', 'Tinkerbell'],
  ['Shrek'], ['Esel', 'Der Esel aus Shrek'], ['Nemo'], ['Dorie', 'Dory'], ['Simba'], ['König der Löwen'], ['Elsa', 'Elsa aus Frozen'], ['Olaf'],
  ['Winnie Puuh', 'Winnie Pooh', 'Pu der Bär'], ['Garfield'], ['Snoopy'], ['Asterix'], ['Obelix'], ['Lucky Luke'], ['Tim und Struppi', 'Tim'],
  ['Pikachu'], ['Super Mario', 'Mario'], ['Luigi'], ['Prinzessin Peach', 'Peach'], ['Bowser'], ['Sonic'], ['Lara Croft'], ['Pac-Man', 'Pacman'], ['Link'], ['Zelda'],
  ['Dracula', 'Graf Dracula'], ['Frankenstein', 'Frankensteins Monster'], ['Robin Hood'], ['König Artus', 'King Arthur', 'Artus'], ['Merlin'], ['Zorro'],
  ['Tarzan'], ['Mowgli'], ['Pippi'], ['Captain Jack Sparrow', 'Jack Sparrow'], ['Forrest Gump'], ['Rocky Balboa', 'Rocky'], ['Terminator'], ['E.T.', 'ET'],
  ['Barbie'], ['Ken'], ['Kermit', 'Kermit der Frosch'], ['Miss Piggy'], ['Krümelmonster', 'Kruemelmonster', 'Cookie Monster'], ['Bernd das Brot'], ['Die Maus', 'Sendung mit der Maus'],
  ['Sandmännchen', 'Sandmann'], ['Benjamin Blümchen', 'Benjamin Bluemchen'], ['Bibi Blocksberg', 'Bibi'], ['Biene Willi'], ['Der Grinch', 'Grinch'],
  ['Walter White', 'Heisenberg'], ['Jon Snow'], ['Daenerys Targaryen', 'Daenerys', 'Khaleesi'], ['Eleven', 'Elfi'], ['Rick Sanchez', 'Rick'], ['Morty'],
  ['Gott'], ['Der Teufel', 'Teufel', 'Satan', 'Luzifer'], ['Zeus'], ['Herkules', 'Hercules', 'Herakles'], ['Odin'], ['Medusa'], ['Achilles'],
];

// Wörter, die beim Vergleich keine Rolle spielen
const FILL = new Set(['der', 'die', 'das', 'den', 'dem', 'ein', 'eine', 'einen', 'the', 'a', 'an', 'von', 'van', 'de', 'da', 'aus', 'und', 'mr', 'mrs', 'herr', 'frau']);

/** Kleinschreibung, ohne Akzente und Satzzeichen, ä → ae usw. vereinheitlicht, Füllwörter raus. */
export function norm(s: string): string {
  const t = String(s ?? '').toLowerCase()
    .replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss')
    .normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
  const words = t.split(' ').filter(Boolean);
  const kept = words.filter((w) => !FILL.has(w));
  return (kept.length ? kept : words).join(' ');
}
/** Ohne Leerzeichen („spider man" = „spiderman"). */
const tight = (s: string) => s.replace(/ /g, '');

/** Tippfehler-Abstand: Einfügen, Löschen, Ersetzen, Vertauschen zweier Nachbarn (je 1). */
export function dist(a: string, b: string, max = 99): number {
  if (a === b) return 0;
  if (Math.abs(a.length - b.length) > max) return max + 1;
  const n = a.length, m = b.length;
  let prev2 = new Array(m + 1).fill(0);
  let prev = Array.from({ length: m + 1 }, (_, j) => j);
  for (let i = 1; i <= n; i++) {
    const cur = [i];
    let best = i;
    for (let j = 1; j <= m; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1;
      let v = Math.min(prev[j] + 1, cur[j - 1] + 1, prev[j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, prev2[j - 2] + 1);
      cur[j] = v;
      if (v < best) best = v;
    }
    if (best > max) return max + 1;
    prev2 = prev;
    prev = cur;
  }
  return prev[m];
}
/** Wie viele Tippfehler bei dieser Länge noch durchgehen. */
const tol = (len: number) => (len <= 3 ? 0 : len <= 6 ? 1 : len <= 12 ? 2 : 3);
const close = (a: string, b: string) => {
  const x = tight(a), y = tight(b);
  if (!x || !y) return false;
  return dist(x, y, 3) <= tol(Math.max(x.length, y.length));
};

/** Beim Korrigieren vorsichtiger als beim Raten: kurze Namen nie „verbessern“. */
const tolFix = (len: number) => (len <= 4 ? 0 : len <= 7 ? 1 : len <= 12 ? 2 : 3);

/** Die bekannte Figur zu einem Namen (auch mit Tippfehlern), sonst null. */
export function findFigur(s: string, strict = false): string[] | null {
  const n = norm(s);
  if (!n) return null;
  let best: string[] | null = null, bestD = 99;
  for (const f of FIGUREN) {
    for (const alias of f) {
      const x = tight(norm(alias)), y = tight(n);
      if (x === y) return f;
      const d = dist(x, y, 3);
      if (d <= (strict ? tolFix : tol)(Math.max(x.length, y.length)) && d < bestD) { best = f; bestD = d; }
    }
  }
  return best;
}

/** Eingabe für den Nachbarn: bekannte Figur → richtige Schreibweise. */
export function correctFigur(raw: string): { name: string; corrected: boolean } {
  const name = String(raw ?? '').replace(/\s+/g, ' ').trim();
  const f = findFigur(name, true);
  if (!f) return { name, corrected: false };
  // Spitzname oder richtig geschrieben: so lassen, wie es eingegeben wurde
  if (f.some((alias) => alias.toLowerCase() === name.toLowerCase())) return { name, corrected: false };
  const canon = f.find((alias) => close(norm(alias), norm(name))) ?? f[0];
  return { name: canon, corrected: canon !== name };
}

/** Ist das geratene die gesuchte Figur? Ganzer Name, Nachname, Spitzname – kleine Tippfehler egal. */
export function sameFigur(guess: string, target: string): boolean {
  const g = norm(guess), t = norm(target);
  if (!g || !t) return false;
  if (close(g, t)) return true;
  // Bekannte Figur: alle Schreibweisen gelten
  const f = findFigur(target);
  if (f && f.some((alias) => close(g, norm(alias)))) return true;
  // Unbekannte Figur mit mehreren Wörtern: Nachname reicht (wenn er nicht zu kurz ist)
  const words = t.split(' ');
  const last = words[words.length - 1];
  if (words.length > 1 && last.length >= 4 && close(g, last)) return true;
  return false;
}

/** „Bin ich Albert Einstein?" → „Albert Einstein" (sonst null: dann ist es eine normale Frage). */
export function guessIn(question: string): string | null {
  const m = /^\s*(?:also\s+|dann\s+)?(?:bin\s+ich|ich\s+bin|ist\s+es)\s+(?:etwa\s+|vielleicht\s+)?(.+?)\s*[?!.]*\s*$/i.exec(question);
  if (!m) return null;
  const rest = m[1];
  // Fragen nach Eigenschaften sind kein Raten („Bin ich ein Mann?", „Bin ich tot?")
  if (/^(ein|eine|einer|eines|männlich|weiblich|tot|echt|real|erfunden|alt|jung|berühmt|bekannt|deutsch|lebendig|noch|schon|im|in|auf|aus|mit|ohne|aelter|älter|groß|gross|klein|reich|arm|nicht)\b/i.test(rest)) return null;
  return rest;
}

/** Zufällige Figur, wenn jemand sich nichts ausdenkt. */
export const randomFigur = (rnd: (n: number) => number) => FIGUREN[rnd(FIGUREN.length)][0];

export const WER_MAX_LEN = 40;
export const WER_Q_LEN = 120;
