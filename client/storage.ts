// Einmaliger Umzug der im Browser gespeicherten Sachen von „leberschuss-…“ auf „kneipe-…“
// (Anmeldung, Ton, Musik, Einstellungen). Muss vor allen anderen Modulen laufen – main.ts lädt es zuerst.
const MOVES: [Storage, string, string][] = [
  [localStorage, 'leberschuss-auth', 'kneipe-auth'],
  [localStorage, 'leberschuss-sound', 'kneipe-sound'],
  [localStorage, 'leberschuss-playlist', 'kneipe-playlist'],
  [localStorage, 'leberschuss-voice', 'kneipe-voice'],
  [localStorage, 'leberschuss-solo', 'kneipe-leberschuss-solo'],
  [localStorage, 'leberschuss-online', 'kneipe-leberschuss-online'],
  [localStorage, 'leberschuss-practice', 'kneipe-leberschuss-practice'],
  [localStorage, 'leberschuss-drinks', 'kneipe-leberschuss-drinks'],
  [sessionStorage, 'leberschuss-session', 'kneipe-session'],
];
try {
  for (const [store, from, to] of MOVES) {
    const v = store.getItem(from);
    if (v === null) continue;
    if (store.getItem(to) === null) store.setItem(to, v);
    store.removeItem(from);
  }
} catch { /* Speicher gesperrt (z. B. privater Modus) – dann eben nicht */ }
