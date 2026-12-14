// Hintergrundmusik: eine Spotify-Playlist im kleinen Player („Kurven-Radio“).
// Spotify wird erst nach einem Klick geladen (fremder Dienst mit eigenen Cookies).
// Der Player hängt direkt am <body>, damit die Musik beim Wechsel der Bildschirme weiterläuft.
import { iconLabel } from './ui';

/** Standard: „Football Anthems & Indie Classics“ – Britpop, Madchester, Terrace-Hymnen. */
export const DEFAULT_PLAYLIST = '20vN6VpKFfZzmeA0iDHCK3';
const KEY = 'kneipe-playlist';
const API = 'https://open.spotify.com/embed/iframe-api/v1';

type State = 'off' | 'open' | 'hidden';
interface SpotifyController {
  play(): void;
  loadUri(uri: string): void;
  destroy(): void;
  addListener(ev: string, cb: (e: unknown) => void): void;
}
interface SpotifyApi {
  createController(el: HTMLElement, opts: { uri: string; width: string; height: number }, cb: (c: SpotifyController) => void): void;
}

let state: State = 'off';
let box: HTMLElement | null = null;
let controller: SpotifyController | null = null;
let api: Promise<SpotifyApi> | null = null;
const listeners = new Set<() => void>();

/** Liest eine Playlist-ID aus einem Spotify-Link, einer spotify:-URI oder der reinen ID. */
export function playlistId(input: string): string | null {
  const s = input.trim();
  const m = s.match(/playlist[/:]([A-Za-z0-9]{22})/) || s.match(/^([A-Za-z0-9]{22})$/);
  return m ? m[1] : null;
}
export const currentPlaylist = () => playlistId(localStorage.getItem(KEY) || '') || DEFAULT_PLAYLIST;

export const musicState = () => state;
export const musicLabel = () => (state === 'off' ? '🎵 Musik' : state === 'open' ? '🎵 Player ▾' : '🎵 läuft ♪');
export function onMusicChange(cb: () => void) {
  listeners.add(cb);
  return () => listeners.delete(cb);
}

function loadApi(): Promise<SpotifyApi> {
  if (!api) {
    api = new Promise((resolve, reject) => {
      (window as unknown as { onSpotifyIframeApiReady: (a: SpotifyApi) => void }).onSpotifyIframeApiReady = resolve;
      const s = document.createElement('script');
      s.src = API;
      s.async = true;
      s.onerror = () => { api = null; reject(new Error('Spotify nicht erreichbar')); };
      document.head.appendChild(s);
    });
  }
  return api;
}

function setState(next: State) {
  state = next;
  ensureBox().dataset.state = next;
  box!.querySelector<HTMLButtonElement>('.music-fab')!.innerHTML = iconLabel(musicLabel());
  listeners.forEach((cb) => cb());
}

function ensureBox(): HTMLElement {
  if (box) return box;
  box = document.createElement('div');
  box.id = 'music';
  box.dataset.state = 'off';
  box.innerHTML = `
    <div class="music-panel" role="region" aria-label="Kurven-Radio">
      <div class="music-head">
        <span class="music-title">📻 Kurven-Radio</span>
        <button class="btn small ghost" type="button" data-m="change" title="Eigene Spotify-Playlist">Playlist</button>
        <button class="btn small ghost" type="button" data-m="hide" title="Einklappen – Musik läuft weiter">▾</button>
        <button class="btn small ghost" type="button" data-m="off" title="Musik aus">✕</button>
      </div>
      <div class="music-frame"><div class="music-embed"></div></div>
      <p class="music-note">Auf ▶ tippen, falls es nicht von selbst startet. Ohne Spotify-Login spielt Spotify nur 30-Sekunden-Ausschnitte.</p>
    </div>
    <button class="btn small music-fab" type="button" title="Musik" aria-label="Musik">${iconLabel(musicLabel())}</button>`;
  document.body.appendChild(box);
  box.querySelector<HTMLButtonElement>('.music-fab')!.onclick = toggleMusic;
  box.querySelector<HTMLButtonElement>('[data-m="hide"]')!.onclick = () => setState('hidden');
  box.querySelector<HTMLButtonElement>('[data-m="off"]')!.onclick = stopMusic;
  box.querySelector<HTMLButtonElement>('[data-m="change"]')!.onclick = changePlaylist;
  return box;
}

/** Öffnet den Player (lädt Spotify beim ersten Mal), klappt ihn ein oder wieder auf. */
export function toggleMusic() {
  if (state === 'open') return setState('hidden');
  if (state === 'hidden') return setState('open');
  setState('open');
  const host = ensureBox().querySelector<HTMLElement>('.music-embed')!;
  loadApi()
    .then((a) => a.createController(host, { uri: `spotify:playlist:${currentPlaylist()}`, width: '100%', height: 80 }, (c) => {
      controller = c;
      c.addListener('ready', () => c.play());
    }))
    .catch(() => {
      host.innerHTML = '<p class="music-note">Spotify ist gerade nicht erreichbar.</p>';
    });
}

export function stopMusic() {
  controller?.destroy();
  controller = null;
  const frame = ensureBox().querySelector('.music-frame')!;
  frame.innerHTML = '<div class="music-embed"></div>';
  setState('off');
}

/** Eine bestimmte Playlist abspielen (z. B. die Musik einer Freundes-Kneipe). Die eigene Auswahl bleibt gespeichert. */
export function playPlaylist(id: string) {
  if (controller) { controller.loadUri(`spotify:playlist:${id}`); controller.play(); if (state === 'hidden') setState('open'); return; }
  setState('open');
  const host = ensureBox().querySelector<HTMLElement>('.music-embed')!;
  loadApi()
    .then((a) => a.createController(host, { uri: `spotify:playlist:${id}`, width: '100%', height: 80 }, (c) => {
      controller = c;
      c.addListener('ready', () => c.play());
    }))
    .catch(() => { host.innerHTML = '<p class="music-note">Spotify ist gerade nicht erreichbar.</p>'; });
}

function changePlaylist() {
  const input = prompt('Link zu einer Spotify-Playlist einfügen (leer lassen = Standard-Playlist):', `https://open.spotify.com/playlist/${currentPlaylist()}`);
  if (input === null) return;
  const id = input.trim() ? playlistId(input) : DEFAULT_PLAYLIST;
  if (!id) { alert('Das ist kein Link zu einer Spotify-Playlist.'); return; }
  localStorage.setItem(KEY, id);
  if (controller) { controller.loadUri(`spotify:playlist:${id}`); controller.play(); }
}

/** Den Musik-Knopf anlegen (einmal beim Start). */
export function initMusic() {
  ensureBox();
}
