// Offline-Cache für Flowtomation: erst Netz (für Updates), sonst gespeicherte Version
const CACHE = 'flowtomation-v2';
const FILES = ['./', 'index.html', 'engine.js?v=1.2', 'scenarios.js?v=1.2', 'importer.js?v=1.2', 'baukasten.js?v=1.2', 'manifest.json', 'icon.png', 'apple-touch-icon.png'];

self.addEventListener('install', e => { self.skipWaiting(); e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES.map(f => new Request(f, { cache: 'reload' }))))); });
self.addEventListener('activate', e => e.waitUntil(
  caches.keys().then(keys => Promise.all(keys.filter(k => k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim())
));
const same = req => new URL(req.url).origin === location.origin;
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET') return;
  e.respondWith(
    // immer beim Server nachfragen (nicht aus dem Browser-Cache), damit Updates sofort ankommen
    (same(e.request) ? fetch(new Request(e.request.url, { cache: 'no-cache', credentials: 'same-origin' })) : fetch(e.request)).then(r => {
      if (r.ok && same(e.request)) {
        const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy));
      }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }))
  );
});
