// The app's service worker (2026-12-01). It keeps only the app's own code and style files (/_next/static, whose names
// change with every release), so a second visit loads them from the phone. Pages, saves and data always go to the
// network: they hold each person's money, and phones get shared. With no internet, a page shows a short offline note.
// v2 (2026-12-02): drops files a dev server's copy had kept under names that do not change.
const CACHE = 'static-v2';
const KEEP = 400; // files; the oldest go first

const OFFLINE = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>No internet</title><style>body{font:16px/1.5 system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;color:#1b1f2a;background:#f6f7f9}
main{max-width:22rem;padding:24px;text-align:center}button{font:600 15px system-ui;padding:12px 20px;border:0;border-radius:8px;background:#3a56d4;color:#fff}</style></head>
<body><main><h1>No internet</h1><p>This page needs the internet. Nothing you saved is lost. Try again when you are back online.</p>
<button onclick="location.reload()">Try again</button></main></body></html>`;

self.addEventListener('install', () => self.skipWaiting());

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) if (key !== CACHE) await caches.delete(key);
    if (self.registration.navigationPreload) await self.registration.navigationPreload.enable();
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const request = event.request;
  const url = new URL(request.url);
  if (request.method !== 'GET' || url.origin !== self.location.origin) return;

  // Opening a page: always the network (started early by navigation preload); the offline note if there is none.
  if (request.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        return (await event.preloadResponse) || (await fetch(request));
      } catch {
        return new Response(OFFLINE, { headers: { 'content-type': 'text/html; charset=utf-8' } });
      }
    })());
    return;
  }

  // The app's own code and styles never change under the same name: from the phone when kept, else fetched and kept.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith((async () => {
      const cache = await caches.open(CACHE);
      const kept = await cache.match(request);
      if (kept) return kept;
      const response = await fetch(request);
      // Only files the server marks as never changing (a release's); a dev server's change under the same name.
      if (response.ok && /immutable/.test(response.headers.get('cache-control') ?? '')) {
        await cache.put(request, response.clone());
        const keys = await cache.keys();
        for (const old of keys.slice(0, Math.max(0, keys.length - KEEP))) await cache.delete(old);
      }
      return response;
    })());
  }
});
