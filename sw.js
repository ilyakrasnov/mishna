/* Mishnayot service worker.
 *  - App shell, the catalogue and the explanations: served from cache, refreshed in the background
 *    (so a new deploy shows up on the next open, with no version to bump by hand).
 *  - The 63 large text files (data/<masechet>.json) never change: cache first, network only once.
 *    Bump TEXT if the Mishnah/Bartenura data is ever rebuilt.
 */
const SHELL = 'mishnayot-shell-v1';
const TEXT = 'mishnayot-text-v1';

const SHELL_FILES = [
  './', 'index.html', 'styles.css', 'app.js', 'manifest.webmanifest', 'data/index.json',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png',
  'fonts/frank-ruhl-libre-hebrew-wght-normal.woff2', 'fonts/frank-ruhl-libre-latin-wght-normal.woff2',
  'fonts/heebo-hebrew-wght-normal.woff2', 'fonts/heebo-latin-wght-normal.woff2',
];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(SHELL).then(cache => cache.addAll(SHELL_FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(k => k.startsWith('mishnayot-') && k !== SHELL && k !== TEXT).map(k => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

const isText = url => /\/data\/[a-z]+\.json$/.test(url.pathname) && !url.pathname.endsWith('/data/index.json');

async function cacheFirst(request) {
  const cache = await caches.open(TEXT);
  const hit = await cache.match(request.url);
  if (hit) return hit;
  const res = await fetch(request.url);
  if (res.ok) await cache.put(request.url, res.clone());
  return res;
}

async function staleWhileRevalidate(event) {
  const request = event.request;
  const cache = await caches.open(SHELL);
  const hit = await cache.match(request.url) || (request.mode === 'navigate' ? await cache.match('index.html') : undefined);
  const refresh = fetch(request.url, { cache: 'no-cache' })
    .then(res => { if (res.ok) cache.put(request.url, res.clone()); return res; });
  if (hit) { event.waitUntil(refresh.catch(() => {})); return hit; }
  return refresh;
}

self.addEventListener('fetch', event => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin) return;
  event.respondWith(isText(url) ? cacheFirst(event.request) : staleWhileRevalidate(event));
});
