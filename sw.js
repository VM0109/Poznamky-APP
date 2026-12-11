// Service worker: ukládá jen soubory samotné stránky, aby se rychle otevírala.
// Data (poznámky, soubory, kalendář) jdou vždy rovnou z Googlu a NEukládají se sem.
const CACHE = 'poznamky-v5';
const ASSETS = [
  './',
  './index.html',
  './styles.css',
  './manifest.webmanifest',
  './icons/icon-192.png',
  './js/app.js',
  './js/api.js',
  './js/auth.js',
  './js/calendar.js',
  './js/chart.js',
  './js/config.js',
  './js/drafts.js',
  './js/drive.js',
  './js/gmail.js',
  './js/home-ui.js',
  './js/markets.js',
  './js/news.js',
  './js/todos.js',
  './js/weather.js',
  './js/welcome.js',
  './js/sync.js',
  './js/util.js',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ASSETS)));
  self.skipWaiting();
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

// Nejdřív síť (aby byla vždy nejnovější verze), bez internetu uložená kopie.
self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== self.location.origin) return;
  e.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok) {
          const copy = res.clone();
          caches.open(CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req, { ignoreSearch: true }))
  );
});
