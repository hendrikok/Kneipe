// Wo die Kneipe ihre Daten ablegt (Konten, Profilbilder, Stammtische, Postfach): außerhalb des Projektordners,
// damit nichts verloren geht, wenn der Code ausgetauscht oder der Ordner umbenannt wird.
// Standard: ~/.kneipe. Früher hieß der Ordner ~/.leberschuss – er wird beim ersten Start einmalig umbenannt.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

/** Umgebungsvariable KNEIPE_… (die alten Namen LEBERSCHUSS_… gelten weiter). */
export const env = (key: string): string | undefined => process.env[`KNEIPE_${key}`] ?? process.env[`LEBERSCHUSS_${key}`];

/** Tests: nichts lesen, nichts schreiben. */
export const MEMORY_ONLY = !!env('NO_SAVE');

const OLD_DIR = path.join(os.homedir(), '.leberschuss');
const NEW_DIR = path.join(os.homedir(), '.kneipe');

function pick(): string {
  const set = env('DATA');
  if (set) return set;
  if (!MEMORY_ONLY && !fs.existsSync(NEW_DIR) && fs.existsSync(OLD_DIR)) {
    try {
      fs.renameSync(OLD_DIR, NEW_DIR);
      console.log(`Daten umgezogen: ${OLD_DIR} → ${NEW_DIR}`);
    } catch (e) {
      console.error(`Umzug nach ${NEW_DIR} ging nicht – die Daten bleiben in ${OLD_DIR}.`, e);
      return OLD_DIR;
    }
  }
  return NEW_DIR;
}

/** Ordner mit allen gespeicherten Daten. */
export const DATA_DIR = pick();
