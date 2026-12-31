/* Holiday Dialysis service worker.
   Network only: never cache API responses, documents, letters, or page data. */
const SW_VERSION = 'hdp-sw-2';

self.addEventListener('install', (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.map((k) => caches.delete(k)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (url.origin !== self.location.origin) return;
  event.respondWith(fetch(event.request));
});

self.addEventListener('push', (event) => {
  let data = { title: 'Holiday Dialysis Portal', body: '', requestId: null };
  try { data = { ...data, ...(event.data ? event.data.json() : {}) }; } catch { /* keep defaults */ }
  event.waitUntil(self.registration.showNotification(data.title || 'Holiday Dialysis Portal', {
    body: data.body || '',
    icon: '/icon-192.png',
    badge: '/icon-192.png',
    data: { requestId: data.requestId || null },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const requestId = event.notification.data?.requestId;
  const url = requestId ? `/requests/${requestId}` : '/notifications';
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    for (const client of windows) {
      if ('focus' in client) {
        await client.focus();
        if ('navigate' in client) await client.navigate(url);
        return;
      }
    }
    await self.clients.openWindow(url);
  })());
});

self.addEventListener('message', (event) => {
  if (event.origin !== self.location.origin) return;
  if (event.data === 'version') event.source?.postMessage({ version: SW_VERSION });
});
