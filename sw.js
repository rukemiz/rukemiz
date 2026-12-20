const CACHE_NAME = 'magnit-kuzbass-v31';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './css/style.css',
  './js/app.js',
  './js/db.js',
  './js/map.js',
  './js/search.js',
  './js/acts.js',
  './js/tasks.js',
  './js/sync.js',
  './data/stores_merged.json',
  './data/geocoded_addresses.json'
];

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(caches.open(CACHE_NAME).then(cache => cache.addAll(ASSETS)));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k !== CACHE_NAME).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.location.origin)) {
    return;
  }

  // Игнорируем запросы иконки и служебные пути Live Server
  if (e.request.url.endsWith('favicon.ico') || e.request.url.includes('/ws')) {
    return;
  }

  // Для тяжелых JSON-справочников используем кэш, для кода (HTML/JS/CSS) — сначала сеть
  if (e.request.url.includes('/data/')) {
    e.respondWith(
      caches.match(e.request).then(cached => cached || fetch(e.request))
    );
    return;
  }

  e.respondWith(
    fetch(e.request)
      .then(networkRes => {
        if (networkRes && networkRes.status === 200) {
          const resClone = networkRes.clone();
          caches.open(CACHE_NAME).then(cache => cache.put(e.request, resClone));
        }
        return networkRes;
      })
      .catch(() => caches.match(e.request).then(r => r || new Response('', { status: 404 })))
  );
});
