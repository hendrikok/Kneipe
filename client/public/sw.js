// Service Worker der Kneipe: nur für Mitteilungen aufs Handy (private Nachrichten, Stammtisch-Chat).
// Der Server klopft ohne Inhalt an; hier werden die Mitteilungen abgeholt und angezeigt. Kein Zwischenspeicher für Seiten.
self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => e.waitUntil(self.clients.claim()));

self.addEventListener('push', (e) => {
  e.waitUntil((async () => {
    let notes = [];
    try {
      const sub = await self.registration.pushManager.getSubscription();
      if (sub) notes = await (await fetch('/api/push/inbox?e=' + encodeURIComponent(sub.endpoint), { cache: 'no-store' })).json();
    } catch { /* offline – unten ein allgemeiner Hinweis */ }
    if (!Array.isArray(notes) || !notes.length) notes = [{ title: '🍺 Kneipe', body: 'Es gibt Neuigkeiten für dich.', tag: 'kneipe', url: '/' }];
    await Promise.all(notes.slice(-4).map((n) => self.registration.showNotification(n.title, {
      body: n.body, tag: n.tag, renotify: true, icon: '/icon.svg', badge: '/icon.svg', data: { url: n.url || '/' },
    })));
  })());
});

self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const url = (e.notification.data && e.notification.data.url) || '/';
  e.waitUntil((async () => {
    const wins = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const w of wins) {
      if (new URL(w.url).origin !== self.location.origin) continue;
      await w.focus();
      w.postMessage({ go: url });
      return;
    }
    await self.clients.openWindow(url);
  })());
});
