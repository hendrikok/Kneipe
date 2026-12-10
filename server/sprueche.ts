// Was Bots im Chat sagen – in drei Tonlagen: nett, frech und derb (beleidigend, nur wenn so eingestellt).
// {n} = Name des Menschen, den der Spruch trifft. Sprüche mit {n} kommen nur, wenn es so jemanden gibt.
import type { BotTon } from '../shared/types';

export type SpruchArt =
  // Leberschuss
  | 'three' | 'hit' | 'omer' | 'omered' | 'win' | 'lose' | 'defended' | 'konter'
  // Spieltische (Dart, Mäxchen, Billard)
  | 'gut' | 'mies' | 'bust' | 'deckel' | 'foul';

type Liste = Partial<Record<SpruchArt, string[]>>;

const NETT: Liste = {
  three: ['Drei! Steht auf! 🍺', 'Genau so. 😎', 'Die Drei gehört uns.', 'Wie am Stammtisch geübt.'],
  hit: ['Autsch, meine Leber 😵', 'Das gibt Ärger …', 'Wer hat da geschnippt?!', 'Oha. Das war knapp daneben – also voll drin.'],
  omer: ['Tresen zu! 🛑', 'Heute nicht, Freunde.', 'Kalt geomert. 🧊'],
  omered: ['Frechheit! 😤', 'Das merken wir uns.', 'Gemein. Aber clever.'],
  win: ['Tresenmeister! 🏆', 'GG, nächste Runde geht auf euch. 🍻', 'Prost, das war schön!'],
  lose: ['Revanche! Sofort!', 'Nächstes Mal, versprochen.', 'Gut gespielt. Prost 🍻'],
  defended: ['Hinten steht die Null!', 'Nicht mit uns.', 'Raus da! 🧹'],
  konter: ['Prost! 🍻', 'Ganz meine Meinung.', 'Erst trinken, dann reden. 🍺', 'Hihi.'],
  gut: ['Läuft bei mir. 😎', 'Schön getroffen, oder?', 'So macht das Spaß!'],
  mies: ['Kopf hoch, {n}!', 'Das wird schon, {n}.', 'Passiert den Besten.'],
  bust: ['Ui, überworfen. 😅', 'Knapp vorbei ist auch daneben.'],
  deckel: ['Deckel weg – Prost! 🍺', 'Tja, das war nix.'],
  foul: ['Huch, Foul! 😬', 'Kann passieren.'],
};

const FRECH: Liste = {
  three: ['DREI! Und ihr so: 🤡', 'Lernt mal von mir.', 'Schnipp, Drei, Bier her. Danke.', 'Zu einfach. Gähn. 🥱'],
  hit: ['Wer schnippt hier so wie ein Pinguin?!', 'Na toll, danke auch.', 'Meine Leber schreibt dir eine Rechnung, {n}.'],
  omer: ['Omer! Heul doch. 😭', 'Platz da, Amateure.', 'Weggeomert wie Pfandflaschen.'],
  omered: ['Na warte, {n} …', 'Das war link, {n}. Merk ich mir.', 'Billig. Aber gut, billig kannst du.'],
  win: ['Gewonnen. War auch nicht schwer bei euch. 🏆', 'Prost, ihr Lappen 🍻', 'Nächstes Mal spielt ihr mit Stützrädern?'],
  lose: ['Nur Glück. Pures Glück.', 'Ich war abgelenkt, okay?!', 'Der Tisch ist schief, ich schwör.'],
  defended: ['Nix da! Zurück zu Mama.', 'Hinten dicht, {n}.', 'Abgewehrt. Weint leise.'],
  konter: ['Laber nicht, schnipp.', 'Ja ja, {n}. Erzähl das deinem Bierdeckel.', 'Mehr Text als Treffer, typisch.', 'Hat dich wer gefragt? 🙄', 'Schreib weniger, trink mehr.'],
  gut: ['Und so macht man das, {n}. 😎', 'Lehrstunde, kostenlos.', 'Schon wieder ich. Langweilig, oder?'],
  mies: ['Das war ein Wurf, {n}? Ernsthaft?', 'Hast du die Brille vergessen, {n}?', 'Uff. {n}, das tat weh beim Zuschauen.', 'Mit links wär das besser gewesen.'],
  bust: ['Überworfen! {n} kann nicht rechnen. 🤓', 'Mathe ist nicht so deins, {n}, hm?'],
  deckel: ['Deckel her, {n}! 😂', 'Erwischt, {n}. Bluffen kannst du auch nicht.', 'So schlecht lügen muss man erst mal können.'],
  foul: ['Foul! {n}, das war peinlich.', 'Weiße Kugel versenkt – Talent, {n}!'],
};

/** Derb: richtig beleidigend. Nur, wenn am Tisch so eingestellt. */
const DERB: Liste = {
  three: ['DREI, ihr Flachpfeifen! 🖕', 'Leckt mich, das war die Drei.', 'Schaut her, ihr Lappen, SO geht das.', 'Drei. Und jetzt haltet die Fresse und trinkt.'],
  hit: ['Wer war das? Ich hau dir gleich den Deckel um die Ohren, {n}!', 'Verdammte Scheiße, meine Leber!', '{n}, du Vollpfosten, ziel gefälligst woanders hin!', 'Dreckskorken. Dreckstisch. Dreckskneipe.'],
  omer: ['Omer! Geh nach Hause und heul ins Kissen, {n}.', 'Weg da, du Lauch.', 'Kalt geomert, du Wurst. 🌭', 'Raus aus der Ecke, Amateur!'],
  omered: ['{n}, du hinterhältige Ratte!', 'Das gibt Rache, {n}, du Mistsau.', 'Feiger Omer von einem feigen Loser.'],
  win: ['Gewonnen, ihr erbärmlichen Würstchen! 🏆', 'Ab nach Hause, ihr Lappen. Und schämt euch.', 'Das war so einseitig, das sollte verboten sein. Ihr Nieten.', '{n}, du warst der schwächste Mensch, den ich je gesehen hab. Prost.'],
  lose: ['Scheißspiel. Scheißtisch. Scheiß {n}.', 'Ihr habt bestimmt beschissen, ihr Ratten.', 'Pures Dusel, ihr Glückspilze. Fresst Korken.', 'Ich geh kotzen. Wegen euch.'],
  defended: ['Verpiss dich aus meiner Hälfte, {n}!', 'Hinten dicht, du Pfeife.', 'Nix da, Freundchen. Zurück in die Gosse.'],
  konter: ['Halt die Klappe, {n}, und schnipp endlich.', 'Wer hat dich gefragt, du Schwätzer?', 'Laber mich nicht voll, {n}. Du kannst ja nicht mal schnippen.', 'Boah, {n}, du nervst mehr als ein leeres Bier.', 'Mund zu, Glas auf, {n}.', 'Schreib noch einen Satz und ich spuck in dein Bier, {n}.'],
  gut: ['Und jetzt du, {n}, du Nulpe. 😏', 'Lern was, du Flasche.', 'Gegen mich bist du ein Pappaufsteller, {n}.'],
  mies: ['{n}, was war DAS denn für ein Dreck?!', 'Mit den Wurstfingern triffst du nicht mal das Klo, {n}.', 'Meine Oma wirft besser – und die ist seit zehn Jahren tot.', '{n}, geh lieber Mikado spielen, du Flasche.', 'So ein Müll, {n}. Ehrlich, ich schäm mich für dich.'],
  bust: ['Überworfen, du Rechenschwächling! 🤡', '{n}, hast du in Mathe nur gefressen?', 'Zähl erst mal bis drei, du Lappen.'],
  deckel: ['Deckel her, du mieser Lügner! 😂', '{n}, du bluffst wie ein Besoffener auf Klassenfahrt.', 'Erwischt, du Pfeife. Gib den Deckel und schäm dich.'],
  foul: ['Foul, du Blindfisch! 🙈', '{n}, du triffst die Weiße öfter als jede andere. Respekt, du Nulpe.', 'Scheiße gespielt, {n}. Echt jetzt.'],
};

const TONE: Record<BotTon, Liste> = { nett: NETT, frech: FRECH, derb: DERB };

/** Ein Spruch passend zu Tonlage und Anlass – oder null, wenn es keinen gibt. */
export function spruch(ton: BotTon, art: SpruchArt, target?: string | null): string | null {
  const all = TONE[ton]?.[art] ?? NETT[art] ?? [];
  const usable = target ? all : all.filter((l) => !l.includes('{n}'));
  if (!usable.length) return null;
  const line = usable[Math.floor(Math.random() * usable.length)];
  return target ? line.replace(/\{n\}/g, target) : line;
}
