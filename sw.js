// Service worker: keeps the app shell and its two CDN libraries on the device, so LifeVault opens with no network.
// Strategy: serve from cache at once, and refresh the cache in the background (stale-while-revalidate).
// Bump CACHE when a file's contents change, so old caches are dropped on activation.

const CACHE = 'lifevault-v10';

const SHELL = [
  'index.html',
  'manifest.webmanifest',
  'css/styles.css',
  'js/app.js',
  'js/router.js',
  'js/db.js',
  'js/status.js',
  'js/reminders.js',
  'js/files.js',
  'js/crypto.js',
  'js/lock.js',
  'js/backup.js',
  'js/ui/dashboard.js',
  'js/ui/documents.js',
  'js/ui/form.js',
  'js/ui/detail.js',
  'js/ui/settings.js',
  'js/ui/dom.js',
  'js/i18n.js',
  'js/install.js',
  'js/ui/format.js',
  'js/ui/status-chart.js',
  'assets/icons/icon-192.png',
  'assets/icons/icon-512.png',
];

// Pinned to the same versions as the page imports (PLAN.md section 2).
const CDN = [
  'https://cdn.jsdelivr.net/npm/dexie@4.4.7/dist/dexie.mjs',
  'https://cdn.jsdelivr.net/npm/chart.js@4.6.1/dist/chart.umd.js',
];

const INDEX_URL = new URL('index.html', self.registration.scope).href;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    const local = SHELL.map((path) => new URL(path, self.registration.scope).href);
    await cache.addAll([...local, ...CDN]);
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  if (request.method !== 'GET') return;

  const url = new URL(request.url);
  const ours = url.origin === self.location.origin;
  const cdn = url.origin === 'https://cdn.jsdelivr.net';
  if (!ours && !cdn) return;

  event.respondWith(staleWhileRevalidate(event));
});

async function staleWhileRevalidate(event) {
  const request = event.request;
  const cache = await caches.open(CACHE);
  // A page navigation (including #/dashboard, #/doc/... routes) always gets the app shell.
  const key = request.mode === 'navigate' ? INDEX_URL : request;
  const cached = await cache.match(key);

  const refresh = fetch(request)
    .then((response) => {
      if (response.ok && (response.type === 'basic' || response.type === 'cors')) {
        cache.put(key, response.clone());
      }
      return response;
    })
    .catch(() => null);

  if (cached) {
    // Refresh in the background; the cached copy answers now.
    event.waitUntil(refresh);
    return cached;
  }

  const fresh = await refresh;
  if (fresh) return fresh;
  return Response.error();
}
