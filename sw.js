// === SERVICE WORKER: offline cache + standard Web Push ===
// Sieć ma pierwszeństwo, cache pozwala otworzyć aplikację offline.
const CACHE = 'lifeos-v45';
const FILES = ['./', './index.html', './app.js?v=20261121-ai-guided-interview-1', './produkty.js', './manifest.json', './icon.svg', './icon-192.png', './icon-512.png', './firebase-config.js'];

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(FILES)));
  self.skipWaiting();
});

self.addEventListener('activate', event => {
  event.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(key => key !== CACHE).map(key => caches.delete(key)))));
  self.clients.claim();
});

self.addEventListener('push', event => {
  let payload = {};
  try { payload = event.data ? event.data.json() : {}; }
  catch (error) { payload = { body: event.data ? event.data.text() : '' }; }
  const title = typeof payload.title === 'string' && payload.title ? payload.title : 'Life OS';
  const scope = self.registration.scope;
  event.waitUntil(self.registration.showNotification(title, {
    body: typeof payload.body === 'string' && payload.body ? payload.body : 'Masz zaplanowane przypomnienie.',
    icon: new URL('./icon-192.png', scope).href,
    badge: new URL('./icon-192.png', scope).href,
    tag: typeof payload.reminderId === 'string' ? payload.reminderId : 'lifeos-reminder',
    data: { url: typeof payload.url === 'string' ? payload.url : scope }
  }));
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  let target = self.registration.scope;
  try {
    const requested = new URL(event.notification.data && event.notification.data.url || target, target);
    if (requested.origin === self.location.origin) target = requested.href;
  } catch (error) { /* use the app scope */ }
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(clients => {
    const existing = clients.find(client => client.url.startsWith(self.registration.scope));
    if (existing && 'focus' in existing) return existing.focus();
    return self.clients.openWindow(target);
  }));
});

self.addEventListener('fetch', event => {
  if (event.request.method !== 'GET') return;
  event.respondWith(
    fetch(event.request)
      .then(response => {
        const copy = response.clone();
        caches.open(CACHE).then(cache => cache.put(event.request, copy));
        return response;
      })
      .catch(() => caches.match(event.request).then(response => response || caches.match('./index.html')))
  );
});
