const cacheName = 'ielts-538-saved-v1';
const start = new URL(self.registration.scope);
const offlinePage = new URL('ielts-538.html', start);
const offlineAssets = ['manifest.webmanifest', 'app-192.png', 'app-512.png']
  .map(path => new URL(path, start).href);

self.addEventListener('install', event => event.waitUntil(self.skipWaiting()));
self.addEventListener('activate', event => event.waitUntil(self.clients.claim()));

async function saveStudyApp() {
  const paths = [...offlineAssets, offlinePage.href];
  const controller = new AbortController();
  const deadline = setTimeout(() => controller.abort(), 25000);
  try {
    const responses = await Promise.all(paths.map(path =>
      fetch(path, {cache: 'reload', signal: controller.signal})
    ));
    if (responses.some(response => !response.ok || new URL(response.url).origin !== start.origin)) {
      throw new Error('Download failed');
    }
    const page = responses.at(-1);
    const html = await page.text();
    if (!html.includes('id="audio-bank">{"gb":{') || !html.includes('id="today-check-in"')) {
      throw new Error('Incomplete offline page');
    }
    const cache = await caches.open(cacheName);
    await Promise.all(offlineAssets.map((path, index) => cache.put(path, responses[index])));
    await cache.put(offlinePage.href, new Response(html, {
      headers: {'Content-Type': 'text/html; charset=utf-8'},
    }));
  } finally {
    clearTimeout(deadline);
  }
}

self.addEventListener('message', event => {
  const port = event.ports[0];
  const action = event.data?.action;
  if (!port || !['save', 'status'].includes(action)) return;
  event.waitUntil((async () => {
    try {
      if (action === 'save') await saveStudyApp();
      const cached = await caches.match(offlinePage.href, {cacheName});
      port.postMessage({ready: Boolean(cached)});
    } catch {
      port.postMessage({error: true});
    }
  })());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  if (url.origin !== start.origin) return;
  const isMainNavigation = request.mode === 'navigate' && (
    url.pathname === start.pathname || url.pathname === new URL('index.html', start).pathname
  );
  if (isMainNavigation) {
    event.respondWith((async () => {
      // Online visitors reach the new site while saved copies still open offline.
      const controller = new AbortController();
      const deadline = setTimeout(() => controller.abort(), 3500);
      let response;
      try {
        response = await fetch(request, {cache: 'reload', signal: controller.signal});
        if (response.ok) return response;
      } catch {
        // A browser with a saved copy can open it while disconnected.
      } finally {
        clearTimeout(deadline);
      }
      const saved = await caches.match(offlinePage.href, {cacheName});
      return saved || response || Response.error();
    })());
  } else if (url.pathname === offlinePage.pathname || offlineAssets.includes(url.href)) {
    event.respondWith((async () => {
      const saved = await caches.match(url.href, {cacheName});
      return saved || fetch(request);
    })());
  }
});
