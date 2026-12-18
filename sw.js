const CACHE_NAME = 'stagecraft-offline-v32';
const ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './styles/main.css',
  './src/namespace.js',
  './src/icons.js',
  './src/demo-data.js',
  './src/zip.js',
  './src/storage.js',
  './src/gdrive.js',
  './src/nuudle.js',
  './src/state.js',
  './src/stage.js',
  './src/animator.js',
  './src/fountain.js',
  './src/blocking-ui.js',
  './src/script-ui.js',
  './src/director-ui.js',
  './src/reading-ui.js',
  './src/notes-ui.js',
  './src/app.js'
];

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) =>
      Promise.all(
        ASSETS.map((url) =>
          fetch(new Request(url, { cache: 'reload' })).then((res) => {
            if (res && res.ok) return cache.put(url, res);
          })
        )
      )
    ).then(() => self.skipWaiting())
  );
});

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches.keys().then((keys) =>
      Promise.all(keys.filter((k) => k !== CACHE_NAME).map((k) => caches.delete(k)))
    ).then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (event) => {
  if (event.request.method !== 'GET') return;
  const reqUrl = new URL(event.request.url);
  if (reqUrl.origin !== self.location.origin) return;
  event.respondWith(
    fetch(event.request).then((res) => {
      if (res && res.status === 200 && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CACHE_NAME).then((cache) => cache.put(event.request, copy));
      }
      return res;
    }).catch(() =>
      caches.match(event.request, { ignoreSearch: true }).then((cached) =>
        cached || caches.match('./index.html')
      )
    )
  );
});
