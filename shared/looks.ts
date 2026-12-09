// Konten: Titel und freischaltbare Korken- und Flaschendesigns.
import { PlayerStats } from './types';

/** gold (nur Korken) und sekt (nur Flasche) gibt es nur im Korken-Shop. */
export type Brew = 'pils' | 'weizen' | 'radler' | 'alt' | 'wiesn' | 'gluehwein' | 'gold' | 'sekt';
export const BREWS: Brew[] = ['pils', 'weizen', 'radler', 'alt', 'wiesn', 'gluehwein'];
export interface Goal { text: string; value: (s: PlayerStats) => number; goal: number }
/** Saison-Designs: nur zur passenden Jahreszeit (oder mit viel Fleiß) freischaltbar. */
export const SEASON_BREWS: Brew[] = ['wiesn', 'gluehwein'];
export const BREW_NAME: Record<Brew, string> = { pils: 'Pils', weizen: 'Weizen', radler: 'Radler', alt: 'Alt', wiesn: 'Wiesn-Märzen', gluehwein: 'Glühwein', gold: 'Gold', sekt: 'Sekt' };
/** Designs aus dem Korken-Shop: Design → Artikel im Shop. */
export const SHOP_CORKS: Partial<Record<Brew, string>> = { gold: 'cork-gold' };
export const SHOP_BOTTLES: Partial<Record<Brew, string>> = { sekt: 'bottle-sekt' };
const SHOP_ONLY: Goal = { text: 'Im Korken-Shop', value: () => 0, goal: Infinity };

/** Saison eines Datums: Wiesn-Zeit (September/Oktober) oder Glühwein-Zeit (Dezember). */
export function seasonOf(d: Date): 'wiesn' | 'winter' | null {
  const m = d.getMonth();
  return m === 8 || m === 9 ? 'wiesn' : m === 11 ? 'winter' : null;
}
/** Saison-Ziele: in der Saison spielen – oder außerhalb mit viel Einsatz. */
const seasonGoal = (season: 'wiesn' | 'winter', alt: (s: PlayerStats) => number, altGoal: number) => (s: PlayerStats) =>
  (s[season] ?? 0) > 0 ? altGoal : Math.min(altGoal, alt(s));


/** Was man für ein Design schaffen muss (alle Spiele zählen, auch Solo). */
export const CORK_UNLOCK: Record<Brew, Goal> = {
  pils: { text: 'Von Anfang an dabei', value: () => 0, goal: 0 },
  weizen: { text: 'Spiele 2 Spiele', value: (s) => s.games, goal: 2 },
  radler: { text: 'Triff 20 Punkte', value: (s) => s.points, goal: 20 },
  alt: { text: 'Gewinne 3 Spiele', value: (s) => s.wins, goal: 3 },
  wiesn: { text: 'Spiel zur Wiesn-Zeit (Sept./Okt.) – oder triff 150 Punkte', value: seasonGoal('wiesn', (s) => s.points, 150), goal: 150 },
  gluehwein: { text: 'Spiel im Dezember – oder trink 100 Schlücke', value: seasonGoal('winter', (s) => s.sips, 100), goal: 100 },
  gold: SHOP_ONLY,
  sekt: SHOP_ONLY,
};
export const BOTTLE_UNLOCK: Record<Brew, Goal> = {
  pils: { text: 'Von Anfang an dabei', value: () => 0, goal: 0 },
  weizen: { text: 'Trink 30 Schlücke', value: (s) => s.sips, goal: 30 },
  radler: { text: 'Mach 2 Leberknaller beim Gegner', value: (s) => s.leberknaller, goal: 2 },
  alt: { text: 'Gewinne 5 Spiele', value: (s) => s.wins, goal: 5 },
  wiesn: { text: 'Spiel zur Wiesn-Zeit (Sept./Okt.) – oder gewinne 8 Spiele', value: seasonGoal('wiesn', (s) => s.wins, 8), goal: 8 },
  gluehwein: { text: 'Spiel im Dezember – oder wehre 30 Punkte ab', value: seasonGoal('winter', (s) => s.defended ?? 0, 30), goal: 30 },
  gold: SHOP_ONLY,
  sekt: SHOP_ONLY,
};

export interface Title extends Goal { id: string; icon: string; name: string }
/** Nach Ansehen sortiert: der erste erreichte ist der Standard-Titel. */
export const TITLES: Title[] = [
  { id: 'tresenmeister', icon: '🏆', name: 'Tresenmeister', text: 'Gewinne 10 Spiele', value: (s) => s.wins, goal: 10 },
  { id: 'leberkoenig', icon: '💥', name: 'Leberknaller-König', text: 'Mach 10 Leberknaller beim Gegner', value: (s) => s.leberknaller, goal: 10 },
  { id: 'eiserneleber', icon: '🛢️', name: 'Eiserne Leber', text: 'Trink insgesamt 10 Biere aus', value: (s) => Math.floor(s.drunk), goal: 10 },
  { id: 'scharfschuetze', icon: '🎯', name: 'Scharfschütze', text: 'Triff 100 Punkte', value: (s) => s.points, goal: 100 },
  { id: 'schluckspecht', icon: '🐦', name: 'Schluckspecht', text: 'Trink 150 Schlücke', value: (s) => s.sips, goal: 150 },
  { id: 'stammgast', icon: '🍺', name: 'Stammgast', text: 'Spiele 10 Spiele', value: (s) => s.games, goal: 10 },
  { id: 'abwehrchef', icon: '🛡️', name: 'Abwehrchef', text: 'Wehre 40 Punkte ab', value: (s) => s.defended ?? 0, goal: 40 },
  { id: 'pechvogel', icon: '🙈', name: 'Pechvogel', text: 'Schieß 3 Eigentore', value: (s) => s.ownGoals, goal: 3 },
  { id: 'verschlucker', icon: '😵', name: 'Verschlucker', text: 'Verschluck dich 10-mal', value: (s) => s.chokes, goal: 10 },
  { id: 'frischling', icon: '🐣', name: 'Frischling', text: 'Einfach mal mitspielen', value: () => 0, goal: 0 },
];

export const reached = (g: Goal, s: PlayerStats) => g.value(s) >= g.goal;
export const titleText = (t: Title) => `${t.icon} ${t.name}`;

/** Gewählter Titel, falls erreicht, sonst der beste erreichte. */
export function activeTitle(s: PlayerStats, chosen: string | null | undefined): Title {
  const pick = TITLES.find((t) => t.id === chosen);
  if (pick && reached(pick, s)) return pick;
  return TITLES.find((t) => reached(t, s))!;
}

export const emptyStats = (name = ''): PlayerStats => ({ name, games: 0, wins: 0, points: 0, leberknaller: 0, ownGoals: 0, sips: 0, drunk: 0, bestSip: 0, chokes: 0, defended: 0, wiesn: 0, winter: 0 });

/** Aussehen eines Spielers am Tisch. */
export interface Look { cork: Brew; bottle: Brew; title: string | null }
export const DEFAULT_LOOK: Look = { cork: 'pils', bottle: 'pils', title: null };
